// Compact, non-modal queue manager living inside the existing Studio dialog.
const make=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;};
const btn=(label,fn,cls='')=>{const b=make('button','vs-button '+cls,label);b.type='button';b.addEventListener('click',fn);return b;};
function raw(e,text){e.dataset.vsRaw='true';e.textContent=text;return e;}
function icon(path,size=14){
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),p=document.createElementNS('http://www.w3.org/2000/svg','path');
    for(const [k,v] of Object.entries({viewBox:'0 0 24 24',width:String(size),height:String(size),fill:'none',stroke:'currentColor','stroke-width':'2','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))svg.setAttribute(k,v);
    p.setAttribute('d',path);svg.append(p);return svg;
}
const xIcon=()=>icon('M6 6l12 12M18 6L6 18');
export class QueuePanel{
    constructor(view,monitor,describe,beforeRunning){
        this.view=view;this.monitor=monitor;this.describe=describe;this.beforeRunning=beforeRunning;
        this.open=false;this.feedback='';this.feedbackError=false;this.confirmIds=null;this.renderKey=null;
        this.button=btn('',()=>this.toggle(),'vs-queue-toggle');this.button.setAttribute('aria-haspopup','dialog');this.button.setAttribute('aria-expanded','false');this.button.setAttribute('aria-controls','vs-execution-queue');
        this.dot=make('span','vs-queue-dot');this.dot.setAttribute('aria-hidden','true');this.count=make('span','vs-queue-count','— active');
        this.button.append(this.dot,this.count,icon('M6 15l6-6 6 6',12));
        this.panel=make('section','vs-queue-panel');this.panel.id='vs-execution-queue';this.panel.hidden=true;this.panel.setAttribute('role','dialog');this.panel.setAttribute('aria-modal','false');this.panel.setAttribute('aria-label','Execution Queue');
        const head=make('header','vs-queue-head'),title=make('h2','','Execution Queue'),close=btn('',()=>this.hide(true),'vs-queue-close');
        close.append(xIcon());close.title='Close queue';close.setAttribute('aria-label','Close queue');head.append(title,close);
        this.summary=make('p','vs-queue-summary','Synchronizing native queue…');this.summary.setAttribute('role','status');
        this.notice=make('p','vs-queue-notice');this.notice.hidden=true;this.notice.setAttribute('role','status');
        this.list=make('div','vs-queue-list');this.list.setAttribute('role','list');
        this.feedbackEl=make('p','vs-queue-feedback');this.feedbackEl.hidden=true;this.feedbackEl.setAttribute('role','status');
        this.foot=make('footer','vs-queue-foot');this.panel.append(head,this.summary,this.notice,this.list,this.feedbackEl,this.foot);
        this.onUpdate=()=>{if(!this.view.closed)this.render();};
        this.outside=e=>{if(this.open&&!this.panel.contains(e.target)&&!this.button.contains(e.target))this.hide();};
        this.resize=()=>{if(this.open)this.position();};
    }
    mount(){
        this.view.root.append(this.panel);
        this.view.root.addEventListener('pointerdown',this.outside,true);window.addEventListener('resize',this.resize);
        this.unsubscribe=this.monitor.subscribe(this.onUpdate);this.render();
    }
    close(){
        this.hide();this.unsubscribe?.();this.unsubscribe=null;
        this.view.root.removeEventListener('pointerdown',this.outside,true);window.removeEventListener('resize',this.resize);
    }
    toggle(){if(this.open)this.hide(true);else this.show();}
    show(){
        if(this.view.closed||this.view.suspended)return;
        this.open=true;this.panel.hidden=false;this.button.setAttribute('aria-expanded','true');this.confirmIds=null;this.renderKey=null;
        this.monitor.setOpen(this.onUpdate,true);this.render();this.position();
        this.panel.querySelector('.vs-queue-close')?.focus({preventScroll:true});
    }
    hide(focus=false){
        if(!this.open)return;
        this.open=false;this.confirmIds=null;this.panel.hidden=true;this.button.setAttribute('aria-expanded','false');this.monitor.setOpen(this.onUpdate,false);
        if(focus&&!this.view.closed)this.button.focus({preventScroll:true});
    }
    position(){
        const r=this.button.getBoundingClientRect(),w=window.innerWidth,h=window.innerHeight;
        if(!Number.isFinite(r.top)||!Number.isFinite(r.right))return;
        this.panel.style.right=Math.max(8,Math.min(w-Math.min(360,w-16)-8,w-r.right))+'px';
        this.panel.style.bottom=Math.max(8,h-r.top+8)+'px';
        this.panel.style.maxHeight=Math.max(100,Math.min(520,h*.7,r.top-12))+'px';
    }
    render(){
        const q=this.monitor,{running,pending}=q.snapshot,count=q.count;
        const countText=count==null?'— active':count+' active';
        this.count.textContent=countText;
        this.button.dataset.tone=q.error?'unknown':running.length?'running':count>0?'queued':'idle';
        this.button.title=q.error?'Native queue unavailable. Click to retry.':'Open the native execution queue';
        this.button.setAttribute('aria-label',countText+' · Execution Queue');
        if(!this.open)return;
        this.position();
        const status=q.error?'Native queue unavailable. Click Refresh to retry.':!q.fresh?'Synchronizing native queue…':q.cancelSupport===false&&running.length?'Targeted interruption is unavailable. Use Interrupt for the current execution.':'';
        this.notice.hidden=!status;this.notice.textContent=status;
        this.summary.textContent=q.fresh?running.length+' running · '+pending.length+' queued':countText;
        // Keep the scroll position and keyboard focus on stable prompt IDs.
        const items=[...running,...pending].map(job=>({job,description:this.describe(job,q.progress.get(job.id))})),descriptions=new Map(items.map(i=>[i.job.id,i.description]));
        const key=JSON.stringify([items,q.fresh,q.error,q.mutating,this.confirmIds,this.feedback,this.feedbackError,q.cancelSupport]);
        if(key===this.renderKey)return;this.renderKey=key;
        const scroll=this.list.scrollTop,focused=document.activeElement,focusedId=focused?.dataset?.vsQueueJob,focusedAction=focused?.dataset?.queueAction;
        this.list.replaceChildren();
        for(const [phase,group,label] of [['running',running,'Running'],['queued',pending,'Queued']]){
            if(!group.length)continue;
            const groupLabel=make('h3','vs-queue-group',label);this.list.append(groupLabel);
            for(const [idx,job] of group.entries()){
                const d=descriptions.get(job.id);
                const row=make('article','vs-queue-row');row.dataset.phase=phase;row.dataset.promptId=job.id;row.setAttribute('role','listitem');
                const body=make('div','vs-queue-row-body'),line=make('div','vs-queue-row-title');
                const name=make('strong','vs-queue-name',d.name||'Unknown Workflow');if(d.name)raw(name,d.name);
                name.title=d.path||d.name||'Unknown Workflow';line.append(name);
                const tag=make('span','vs-queue-job-id',job.id.slice(0,8));tag.dataset.vsRaw='true';tag.title=job.id;line.append(tag);
                body.append(line);
                if(phase==='queued')body.append(make('span','vs-queue-detail','Queue position '+(idx+1)));
                else{
                    if(d.node){const node=raw(make('span','vs-queue-detail'),d.node);node.title=d.node;body.append(node);}
                    if(Number.isFinite(d.fraction)){const progress=make('progress','vs-queue-progress');progress.max=1;progress.value=d.fraction;const labelText='Current node progress: '+Math.round(d.fraction*100)+'%';progress.title=labelText;progress.setAttribute('aria-label',labelText);const rowProgress=make('div','vs-queue-progress-row');rowProgress.append(progress,make('span','vs-queue-percent',Math.round(d.fraction*100)+'%'));body.append(rowProgress);}
                }
                const cancel=btn('',()=>this.perform(()=>q.cancel(job.id,this.beforeRunning)),'vs-queue-cancel');cancel.append(xIcon());cancel.dataset.vsQueueJob=job.id;cancel.title=phase==='running'?'Cancel this running execution':'Cancel this queued execution';cancel.setAttribute('aria-label',cancel.title);
                if(phase==='running'&&q.cancelSupport===false){cancel.disabled=true;cancel.title='Targeted interruption is unavailable. Use Interrupt for the current execution.';cancel.setAttribute('aria-label',cancel.title);}
                else cancel.disabled=q.mutating||q.error;
                row.append(body,cancel);this.list.append(row);
            }
        }
        if(!items.length)this.list.append(make('p','vs-queue-empty',q.fresh?'No active executions.':q.error?'Queue details unavailable.':'Waiting for queue details…'));
        this.list.scrollTop=scroll;
        this.feedbackEl.textContent=this.feedback;this.feedbackEl.hidden=!this.feedback;this.feedbackEl.dataset.tone=this.feedbackError?'error':'neutral';
        this.foot.replaceChildren();
        const refresh=btn('Refresh',()=>q.invalidate(true));refresh.dataset.queueAction='refresh';refresh.disabled=q.mutating;
        this.foot.append(refresh);
        if(this.confirmIds){
            const confirmBox=make('div','vs-queue-confirm');confirmBox.append(make('p','','Remove '+this.confirmIds.length+' pending runs? Running executions will not be interrupted.'));
            const actions=make('div','vs-queue-confirm-actions'),back=btn('Cancel',()=>{this.confirmIds=null;this.render();}),apply=btn('Clear Pending',()=>{const ids=this.confirmIds;this.confirmIds=null;void this.perform(()=>q.clearPending(ids));},'vs-queue-danger');
            back.dataset.queueAction='back';apply.dataset.queueAction='apply';apply.disabled=q.mutating||q.error;actions.append(back,apply);confirmBox.append(actions);this.foot.append(confirmBox);
        }else{
            const clear=btn('Clear Pending',()=>{if(!q.fresh||q.error||q.mutating)return;this.confirmIds=q.snapshot.pending.map(j=>j.id);this.feedback='';this.render();},'vs-queue-danger');clear.dataset.queueAction='clear';clear.disabled=!q.fresh||!pending.length||q.mutating||q.error;this.foot.append(clear);
        }
        const controls=[...this.panel.querySelectorAll('button')],next=focusedId?controls.find(b=>b.dataset.vsQueueJob===focusedId):focusedAction?controls.find(b=>b.dataset.queueAction===focusedAction):null;
        if(next&&!next.disabled)next.focus({preventScroll:true});
        else if(focusedId||focusedAction)this.panel.querySelector('.vs-queue-close')?.focus({preventScroll:true});
    }
    async perform(action){
        if(this.view.closed||!this.view.alive()||this.view.suspended||this.monitor.mutating||this.monitor.error)return;
        this.feedback='Updating native queue…';this.feedbackError=false;this.render();
        try{
            const message=await action();this.feedback=message;this.feedbackError=message.startsWith('Targeted interruption is unavailable');
        }catch(e){
            console.warn('[VicNodes Studio] native queue action',e);
            this.feedback='Queue action failed. Refresh the queue before trying again.';this.feedbackError=true;
        }
        if(!this.view.closed){this.render();this.view.syncRunControls();}
    }
}
