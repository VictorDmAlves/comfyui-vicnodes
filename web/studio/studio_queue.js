// Studio is a viewer/controller of the native ComfyUI queue. Retain only
// compact descriptions, never the serialized prompts, inputs or extra data.
const cleanText=(value,max=300)=>typeof value==='string'&&value.trim()?value.trim().slice(0,max):null;
export const queueJobId=d=>cleanText(d?.prompt_id??d?.jobId??d?.promptId,256);
export const queueCount=d=>{
    const n=d?.exec_info?.queue_remaining??d?.status?.exec_info?.queue_remaining;
    return Number.isSafeInteger(n)&&n>=0?n:null;
};
const order=(a,b)=>a.priority-b.priority||(a.id<b.id?-1:a.id>b.id?1:0);
export function parseQueueSnapshot(data){
    if(!Array.isArray(data?.queue_running)||!Array.isArray(data?.queue_pending))throw Error('Invalid native queue response');
    const seen=new Set();
    const read=(items,phase)=>items.map(tuple=>{
        if(!Array.isArray(tuple)||typeof tuple[1]!=='string'||!tuple[1]||tuple[1].length>256||!Number.isFinite(tuple[0]))throw Error('Invalid native queue item');
        const [priority,id,,extra]=tuple;
        if(seen.has(id))throw Error('Duplicate native queue ID');
        seen.add(id);
        const wf=extra?.extra_pnginfo?.workflow,meta=extra?.workflow_metadata;
        return {id,priority,phase,workflowId:cleanText(meta?.workflow_id??wf?.id,256),workflowName:cleanText(meta?.workflow_name??wf?.workflow_name)};
    }).sort(order);
    const running=read(data.queue_running,'running'),pending=read(data.queue_pending,'queued');
    return {running,pending,count:running.length+pending.length};
}
const empty=()=>({running:[],pending:[],count:0});
const requestOptions=(body)=>({method:'POST',headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
const unsupported=r=>r?.status===404||r?.status===405||r?.status===501;
const ERROR='Could not synchronize the native queue. Retry in a moment.';
export class NativeQueueMonitor{
    constructor(api,onSnapshot=()=>{}){
        this.api=api;this.onSnapshot=onSnapshot;this.watchers=new Set();this.openWatchers=new Set();
        this.snapshot=empty();this.count=null;this.fresh=false;this.error=false;this.loading=false;
        this.revision=0;this.generation=0;this.progress=new Map();this.events=[];this.pendingTask=null;
        this.lastRequest=0;this.mutating=false;this.cancelSupport=null;
    }
    notify(){for(const fn of this.watchers){try{fn();}catch(e){console.warn('[VicNodes Studio] queue observer',e);}}}
    subscribe(fn){
        const first=!this.watchers.size;this.watchers.add(fn);
        if(first){this.generation++;this.attach();this.invalidate(true);}
        else fn();
        return ()=>{this.openWatchers.delete(fn);this.watchers.delete(fn);if(!this.watchers.size)this.stop();};
    }
    setOpen(fn,open){
        if(open){this.openWatchers.add(fn);this.invalidate(true);}
        else this.openWatchers.delete(fn);
    }
    stop(){
        clearTimeout(this.timer);this.timer=null;this.generation++;
        this.abort?.abort();this.abort=null;this.pendingTask=null;this.loading=false;this.fresh=false;this.count=null;this.error=false;this.snapshot=empty();this.progress.clear();
        for(const [name,fn] of this.events)this.api?.removeEventListener?.(name,fn);
        this.events=[];this.lastRequest=0;this.currentId=null;this.cancelSupport=null;
    }
    attach(){
        const on=(name,fn)=>{const listener=e=>fn(e.detail);this.api?.addEventListener?.(name,listener);this.events.push([name,listener]);};
        on('status',d=>{const count=queueCount(d);if(count!=null){this.count=count;this.invalidate();}});
        for(const name of ['execution_start','promptQueued','execution_success','execution_error','execution_interrupted','reconnected','reconnecting']){
            on(name,d=>{
                const id=queueJobId(d);if(id&&name==='execution_start'){this.currentId=id;this.progress.set(id,{node:null,fraction:null});}
                if(id&&['execution_success','execution_error','execution_interrupted'].includes(name)){this.progress.delete(id);if(this.currentId===id)this.currentId=null;}
                if(name==='reconnecting'){this.error=true;this.fresh=false;this.count=null;}
                this.invalidate();
            });
        }
        const track=(d,node,fraction)=>{
            const id=queueJobId(d)??this.currentId;if(!id)return;
            if(node!=null&&typeof node!=='string'&&typeof node!=='number')return;
            const old=this.progress.get(id);this.progress.delete(id);this.progress.set(id,{node:node??old?.node??null,fraction});
            while(this.progress.size>200)this.progress.delete(this.progress.keys().next().value);
        };
        on('executing',d=>{const node=typeof d==='object'?d?.display_node??d?.node:d;if(node!=null)track(d,node,null);});
        on('progress',d=>{if(Number.isFinite(d?.value)&&Number.isFinite(d?.max)&&d.max>0)track(d,d.display_node??d.node,Math.max(0,Math.min(1,d.value/d.max)));});
        on('progress_state',d=>{const n=Object.values(d?.nodes??{}).find(n=>n?.state==='running'&&Number.isFinite(n.value)&&n.max>0);if(n)track(d,n.display_node_id??n.node_id,Math.max(0,Math.min(1,n.value/n.max)));});
    }
    schedule(delay){
        if(!this.watchers.size)return;
        clearTimeout(this.timer);
        this.timer=setTimeout(()=>{this.timer=null;void this.refresh();},Math.max(0,delay));
    }
    invalidate(immediate=false){
        if(!this.watchers.size)return;
        this.revision++;this.fresh=false;this.notify();
        // Status bursts from Batch Count are coalesced; no request per sample.
        this.schedule(immediate?0:Math.max(100,450-(Date.now()-this.lastRequest)));
    }
    async read(signal){
        const r=await this.api.fetchApi('/queue',{cache:'no-store',signal});
        if(!r?.ok)throw Error(ERROR);
        return parseQueueSnapshot(await r.json());
    }
    refresh(){
        if(this.pendingTask)return this.pendingTask;
        if(!this.watchers.size)return Promise.resolve(null);
        clearTimeout(this.timer);this.timer=null;
        const gen=this.generation,rev=this.revision,abort=new AbortController();
        this.abort=abort;this.lastRequest=Date.now();this.loading=true;this.notify();
        // Don't allow a hung HTTP request to permanently block refresh/mutations.
        const timeout=setTimeout(()=>abort.abort(),8000);
        let task;
        task=(async()=>{
            try{
                const data=await this.read(abort.signal);
                if(gen!==this.generation)return null;
                if(rev!==this.revision){this.schedule(120);return null;}
                this.snapshot=data;this.count=data.count;this.fresh=true;this.error=false;
                const live=new Set(data.running.map(j=>j.id));
                for(const id of this.progress.keys())if(!live.has(id))this.progress.delete(id);
                if(this.currentId&&!live.has(this.currentId))this.currentId=null;
                try{this.onSnapshot(data);}catch(e){console.warn('[VicNodes Studio] queue snapshot',e);}
                return data;
            }catch(e){
                if(gen===this.generation){this.fresh=false;this.error=true;}
                return null;
            }finally{
                clearTimeout(timeout);
                if(gen===this.generation){
                    if(this.pendingTask===task)this.pendingTask=null;
                    this.loading=false;this.abort=null;this.notify();
                    // Broadcast status normally drives this. A relaxed poll repairs
                    // missed events/reconnects; only an open panel gets faster polling.
                    if(!this.timer)this.schedule(rev!==this.revision?120:this.openWatchers.size?4000:12000);
                }
            }
        })();
        this.pendingTask=task;return task;
    }
    async readForAction(){
        const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),8000);
        try{return await this.read(abort.signal);}finally{clearTimeout(timer);}
    }
    async post(route,body){
        const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),8000);
        try{return await this.api.fetchApi(route,{...requestOptions(body),signal:abort.signal});}finally{clearTimeout(timer);}
    }
    // Actions re-read the actual queue, never act on a stale row number, and
    // never use a global interrupt to implement a per-ID cancellation.
    async cancel(id,beforeRunning=()=>{}){
        if(this.mutating)return 'Queue action already in progress.';
        this.mutating=true;this.notify();
        try{
            const now=await this.readForAction(),running=now.running.some(j=>j.id===id),pending=now.pending.some(j=>j.id===id);
            if(!running&&!pending)return 'Run is no longer active.';
            if(this.cancelSupport!==false&&/^[a-zA-Z0-9_-]+$/.test(id)){
                const r=await this.post('/jobs/'+encodeURIComponent(id)+'/cancel');
                if(r?.ok){
                    this.cancelSupport=true;
                    // The native response reports whether anything was dispatched.
                    const result=await r.json();
                    if(typeof result?.cancelled!=='boolean')throw Error('Invalid native cancellation response');
                    if(result.cancelled&&running)beforeRunning();
                    return result.cancelled?'Cancellation requested.':'Run is no longer active.';
                }
                if(!unsupported(r))throw Error('Native cancellation refused');
                this.cancelSupport=false;
            }
            if(running)return 'Targeted interruption is unavailable. Use Interrupt for the current execution.';
            const r=await this.post('/queue',{delete:[id]});
            if(!r?.ok)throw Error('Native queue deletion refused');
            const after=await this.readForAction();
            if(after.running.some(j=>j.id===id))return 'This run has started. Use its running action or Interrupt.';
            if(after.pending.some(j=>j.id===id))throw Error('Run is still pending');
            return 'Run is no longer queued.';
        }finally{this.mutating=false;this.invalidate(true);}
    }
    async clearPending(ids){
        if(this.mutating)return 'Queue action already in progress.';
        this.mutating=true;this.notify();
        try{
            const now=await this.readForAction(),selected=new Set(ids);
            const targets=now.pending.filter(j=>selected.has(j.id)).map(j=>j.id);
            if(!targets.length)return 'No selected runs remain pending.';
            // Use pending-only deletion. Unlike state-agnostic job cancellation,
            // a run that starts during the request is not interrupted.
            const r=await this.post('/queue',{delete:targets});
            if(!r?.ok)throw Error('Native queue deletion refused');
            const after=await this.readForAction();
            if(after.pending.some(j=>targets.includes(j.id)))throw Error('Selected runs are still pending');
            return after.running.some(j=>selected.has(j.id))?'Pending queue updated. Runs that started were not interrupted.':'Selected runs are no longer pending.';
        }finally{this.mutating=false;this.invalidate(true);}
    }
}
