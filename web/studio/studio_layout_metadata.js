// A versioned, bounded presentation-only snapshot, independent of Workflow JSON.
// Metadata comes from potentially untrusted images: copy only known Builder fields.
export const STUDIO_LAYOUT_KEY='vicnodes_studio_layout';
const MAX_BYTES=1024*1024,MAX_ENTRIES=10000;
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const safeKey=k=>typeof k==='string'&&k.length>0&&k.length<=1024&&!['__proto__','constructor','prototype'].includes(k);
const text=v=>typeof v==='string'&&v.length<=1024;
function limited(v){try{return new TextEncoder().encode(JSON.stringify(v)).byteLength<=MAX_BYTES;}catch{return false;}}
function keyList(v){return Array.isArray(v)&&v.length<=MAX_ENTRIES&&v.every(safeKey);}
function settings(v,strings,flags){
    if(!plain(v))return null;
    const out={};
    for(const key of strings)if(Object.hasOwn(v,key)){if(!text(v[key]))return null;out[key]=v[key];}
    for(const key of flags)if(Object.hasOwn(v,key)){if(typeof v[key]!=='boolean')return null;out[key]=v[key];}
    return out;
}
function cleanLayout(v){
    if(!plain(v)||!Array.isArray(v.sections)||v.sections.length>MAX_ENTRIES||!plain(v.nodes)||!keyList(v.order)||!limited(v))return null;
    const result={sections:[],nodes:Object.create(null),order:[...v.order]};
    const sections=new Set();
    for(const s of v.sections){
        if(!plain(s)||!safeKey(s.id)||!text(s.name)||sections.has(s.id))return null;
        sections.add(s.id);result.sections.push({id:s.id,name:s.name});
    }
    const entries=Object.entries(v.nodes);
    if(entries.length>MAX_ENTRIES)return null;
    let count=0;
    for(const [key,cfg] of entries){
        if(!safeKey(key))return null;
        const clean=settings(cfg,['name','section'],['hidden','expanded']);
        if(!clean)return null;
        if(Object.hasOwn(cfg,'fieldOrder')){
            if(!keyList(cfg.fieldOrder))return null;
            clean.fieldOrder=[...cfg.fieldOrder];
        }
        if(Object.hasOwn(cfg,'fields')){
            if(!plain(cfg.fields))return null;
            clean.fields=Object.create(null);
            for(const [field,value] of Object.entries(cfg.fields)){
                if(!safeKey(field)||++count>MAX_ENTRIES)return null;
                const f=settings(value,['name'],['hidden','advanced']);
                if(!f)return null;
                clean.fields[field]=f;
            }
        }
        result.nodes[key]=clean;
    }
    return result;
}
export function createLayoutSnapshot(shape,layout){
    if(typeof shape!=='string'||!shape)return null;
    const clean=cleanLayout(layout);
    if(!clean)return null;
    const snapshot={version:1,shape,layout:clean};
    return limited(snapshot)?snapshot:null;
}
// The caller derives both shapes from the embedded and live native Workflows.
export function layoutSnapshotFromMetadata(metadata,embeddedShape,liveShape=embeddedShape){
    const snapshot=metadata?.[STUDIO_LAYOUT_KEY];
    if(!plain(snapshot)||snapshot.version!==1||!embeddedShape||snapshot.shape!==embeddedShape||liveShape!==embeddedShape||!limited(snapshot))return null;
    return createLayoutSnapshot(embeddedShape,snapshot.layout);
}
// Preserve native submission data, including workflow, prompt, auth and other extensions.
export function attachLayoutSnapshot(body,snapshot){
    if(!plain(body)||!plain(body.extra_data)||!plain(body.extra_data.extra_pnginfo)||!plain(body.extra_data.extra_pnginfo.workflow)||Object.hasOwn(body.extra_data.extra_pnginfo,STUDIO_LAYOUT_KEY)||!snapshot)return body;
    return {...body,extra_data:{...body.extra_data,extra_pnginfo:{...body.extra_data.extra_pnginfo,[STUDIO_LAYOUT_KEY]:snapshot}}};
}
