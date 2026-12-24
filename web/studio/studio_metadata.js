// Read bounded ComfyUI PNG metadata without loading or executing a Workflow.
import { STUDIO_LAYOUT_KEY } from './studio_layout_metadata.js';
const LIMIT=8*1024*1024;
const decoder=new TextDecoder();
async function inflate(bytes){
    if(typeof DecompressionStream!=='function')return null;
    const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
    const chunks=[];let size=0;
    try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>LIMIT)return null;chunks.push(value);}return decoder.decode(await new Blob(chunks).arrayBuffer());}
    finally{await reader.cancel().catch(()=>{});}
}
export async function readPngMetadata(file){
    const out={};
    try{
        if(!file||typeof file.slice!=='function'||file.size<8)return out;
        const signature=new Uint8Array(await file.slice(0,8).arrayBuffer());
        if(signature.join(',')!=='137,80,78,71,13,10,26,10')return out;
        let offset=8,used=0;
        for(let count=0;count<20000&&offset+12<=file.size;count++){
            const header=new Uint8Array(await file.slice(offset,offset+8).arrayBuffer()),len=new DataView(header.buffer).getUint32(0),kind=decoder.decode(header.slice(4));
            if(offset+12+len>file.size||kind==='IEND')break;
            if(['tEXt','zTXt','iTXt'].includes(kind)&&len<=LIMIT&&used+len<=2*LIMIT){
                used+=len;const data=new Uint8Array(await file.slice(offset+8,offset+8+len).arrayBuffer()),sep=data.indexOf(0),key=sep>=0?decoder.decode(data.slice(0,sep)):'';
                if(['prompt','workflow',STUDIO_LAYOUT_KEY].includes(key)&&!Object.hasOwn(out,key)){
                    let value=null;
                    if(kind==='tEXt')value=decoder.decode(data.slice(sep+1));
                    else if(kind==='zTXt'&&data[sep+1]===0)value=await inflate(data.slice(sep+2));
                    else if(kind==='iTXt'){
                        const flag=data[sep+1],method=data[sep+2],lang=data.indexOf(0,sep+3),translated=lang<0?-1:data.indexOf(0,lang+1);
                        if(translated>=0&&method===0)value=flag===0?decoder.decode(data.slice(translated+1)):flag===1?await inflate(data.slice(translated+1)):null;
                    }
                    if(value&&value.length<=LIMIT){try{const parsed=JSON.parse(value);if(parsed&&typeof parsed==='object')out[key]=parsed;}catch{}}
                }
            }
            if(out.prompt&&out.workflow&&out[STUDIO_LAYOUT_KEY])break;offset+=12+len;
        }
    }catch(e){console.debug('[VicNodes Studio] image metadata unavailable',e);}
    return out;
}
const plain=v=>v&&typeof v==='object'&&!Array.isArray(v);
const norm=s=>String(s??'').toLowerCase().replace(/[^a-z0-9]/g,'');
const link=(v,p)=>Array.isArray(v)&&v.length===2&&['string','number'].includes(typeof v[0])&&Number.isInteger(v[1])&&Object.hasOwn(p,String(v[0]));
// API prompt is authoritative for routing. Use named inputs, not titles or
// arbitrary strings (model names, style labels and filenames are not prompts).
function apiFromWorkflow(w){
    if(!Array.isArray(w?.nodes)||!Array.isArray(w.links))return null;
    const p=Object.create(null),links=new Map(w.links.filter(Array.isArray).map(l=>[String(l[0]),l]));
    for(const n of w.nodes.slice(0,10000)){
        if(!n||n.mode===2||n.mode===4)continue;
        const inputs=Object.create(null);
        for(const input of Array.isArray(n.inputs)?n.inputs:[]){const l=links.get(String(input.link));if(l&&typeof input.name==='string')inputs[input.name]=[String(l[1]),l[2]];}
        // Workflow-only fallback never guesses arbitrary widget indices.
        if(norm(n.type)==='cliptextencode'&&typeof n.widgets_values?.[0]==='string'&&!Object.hasOwn(inputs,'text'))inputs.text=n.widgets_values[0];
        p[String(n.id)]={class_type:n.type,inputs};
    }
    return p;
}
export function extractPrompts(metadata){
    const api=plain(metadata?.prompt)&&Object.values(metadata.prompt).some(n=>plain(n?.inputs))?metadata.prompt:null;
    const p=api||apiFromWorkflow(metadata?.workflow);
    if(!p)return [];
    const entries=Object.entries(p);if(entries.length>10000)return [];
    const textKeys=/^(text|textg|textl|prompt|positive|negative|positivetext|negativetext|positiveprompt|negativeprompt|string|inputtext|rawtext|processedtext|wildcardtext|populatedtext)$/;
    const routeKeys=/^(conditioning\d*|conditioningto|conditioningfrom|cond\d*|positive|negative|baseconditioning|inputconditioning|guider|text|prompt|string|inputtext|positivetext|negativetext|positiveprompt|negativeprompt|textg|textl)$/;
    let visits=0;
    function trace(value,side,seen,depth=0){
        if(typeof value==='string')return value.trim()?[value]:[];
        if(!link(value,p)||depth>40||++visits>4000)return [];
        const id=String(value[0]),key=id+':'+value[1]+':'+side;if(seen.has(key))return [];
        const n=p[id];if(!plain(n?.inputs))return [];
        const next=new Set(seen);next.add(key);
        const type=norm(n.class_type),input=n.inputs;
        if(type==='conditioningzeroout')return [];
        if(type==='vicstylestringinjector'||type==='stylestringinjector'){
            // The actual output slot determines the selected encoder. Slot 2
            // is zero conditioning, not the negative text. Style text is not
            // in the API metadata; never read an external style file.
            if(value[1]!==0&&value[1]!==1)return [];
            return trace(input[value[1]===0?'positive':'negative'],side,next,depth+1);
        }
        if(/reroute/.test(type)&&link(input.input,p))return trace(input.input,side,next,depth+1);
        let result=[];
        // Positive/negative branches of dual encoders must not cross.
        const specific=Object.entries(input).filter(([k])=>new RegExp('^'+side+'(text|prompt|conditioning)?$').test(norm(k)));
        const candidates=specific.length?specific:Object.entries(input).filter(([k])=>{
            const s=norm(k);return !s.startsWith(side==='positive'?'negative':'positive')&&(textKeys.test(s)||routeKeys.test(s));
        });
        for(const [k,v] of candidates){
            const s=norm(k);
            if(typeof v==='string'&&textKeys.test(s)&&(/cliptextencode|stylestringinjector|textencode|prompt|string|wildcard|text/.test(type)||specific.length))result.push(v);
            else if(link(v,p))result.push(...trace(v,side,next,depth+1));
        }
        return [...new Set(result.filter(x=>typeof x==='string'&&x.trim()))];
    }
    const results=[],seenPairs=new Set();
    for(const [id,n] of entries){
        if(!plain(n?.inputs))continue;
        const i=n.inputs,t=norm(n.class_type);
        const isSampler=/sampler/.test(t)&&!/(selector|loader|scheduler)$/.test(t);
        if(!isSampler)continue;
        const guider=link(i.guider,p)?p[String(i.guider[0])]?.inputs:null;
        const positive=i.positive??guider?.positive??guider?.conditioning,negative=i.negative??guider?.negative;
        const pos=trace(positive,'positive',new Set()),neg=trace(negative,'negative',new Set());
        if(!pos.length&&!neg.length)continue;
        const key=JSON.stringify([pos,neg]);if(seenPairs.has(key))continue;seenPairs.add(key);
        results.push({label:(n._meta?.title||n.class_type||'Sampler')+' · #'+id,positive:pos.join('\n\n'),negative:neg.join('\n\n'),source:api?'Execution metadata':'Workflow metadata'});
        if(results.length>=30)break;
    }
    return results;
}
