import { app, ComfyApp } from '../../../scripts/app.js';
import { noteKind, noteText, renderNote } from './note_render.js';
import { readPngMetadata, extractPrompts } from './studio_metadata.js';
import { STUDIO_LAYOUT_KEY, createLayoutSnapshot, layoutSnapshotFromMetadata, attachLayoutSnapshot } from './studio_layout_metadata.js';
import { translate, bindLocale, unbindLocale, formatLocalDateTime } from './studio_i18n.js';
import { assetsDefault, flowEnabled, preference, preferenceSettings, applyTheme, changeTheme, changeLanguage, installThemePreview, THEME_SETTING, LANGUAGE_SETTING } from './studio_preferences.js';
import { updateExecutionTrace } from './studio_trace.js';
import { NativeQueueMonitor, queueCount, queueJobId } from './studio_queue.js';
import { QueuePanel } from './studio_queue_panel.js';

// VicNodes Studio v1.3.2 - Native execution queue and cancellation.
// Native user-data and queue APIs; no graph serialization overrides or custom backend routes.
const VERSION = '1.3.2';
const LIVE_SETTING='VicNodes.Studio.DynamicPreview';
const TOOLBAR_SETTING='VicNodes.Studio.ShowToolbarButton';
function updateToolbarVisibility(value){
    try{const enabled=value??app.extensionManager?.setting?.get?.(TOOLBAR_SETTING)??app.ui?.settings?.getSettingValue?.(TOOLBAR_SETTING)??true;document.documentElement.classList.toggle('vs-hide-studio-toolbar',enabled===false);}catch{}
}
let fallbackBatch=1;
function liveEnabled(){try{return (app.extensionManager?.setting?.get?.(LIVE_SETTING) ?? app.ui?.settings?.getSettingValue?.(LIVE_SETTING))!==false;}catch{return true;}}
// Optional native Pinia bridge; no simulated auto-queue loop. Only use the verified store shape.
function nativeQueueSettings(){
    try {
        for(const root of document.querySelectorAll('#app,[data-v-app]')){
            const store=root?.__vue_app__?.config?.globalProperties?.$pinia?._s?.get('queueSettingsStore');
            if(store && Number.isInteger(store.batchCount) && ['disabled','change','instant-idle','instant-running'].includes(store.mode))return store;
        }
    }catch{}return null;
}
// The native R command refreshes both node definitions and model/assets
// stores on current frontends; older frontends expose the combo refresh.
function nativeCommandAction(id){
    const manager=app.extensionManager?.command;
    const command=Array.isArray(manager?.commands)&&manager.commands.find(c=>c.id===id);
    if(typeof command?.function==='function')return ()=>command.function();
    if(command&&typeof manager.execute==='function')return ()=>manager.execute(command.id);
    return null;
}
function nativeRefreshAction(){
    return nativeCommandAction('Comfy.RefreshNodeDefinitions')||
        (typeof app.refreshComboInNodes==='function'?()=>app.refreshComboInNodes():null);
}
const MEMORY_COMMANDS={
    models:{id:'Comfy.Memory.UnloadModels',label:'Unload Models',help:'Unload models from memory (keep node execution cache).'},
    cache:{id:'Comfy.Memory.UnloadModelsAndExecutionCache',label:'Free Model and Node Cache',help:'Unload models and free the node execution cache.'}
};
function nativeRunActive(){if(nativeQueue.fresh)return nativeQueue.snapshot.running.length>0;return !!(activeSocketJob||[...executionViews.values()].some(v=>v.phase==='running')||(!nativeQueue.error&&nativeQueue.snapshot.running.length));}
function batchValue(v){const n=Number(v);return Number.isFinite(n)?Math.min(100,Math.max(1,Math.trunc(n))):1;}
function graphSignature(g,canvasGroups=discoverCanvasGroups(g)){return JSON.stringify([nodes(g).map(n=>[n.id,title(n),n.mode,noteKind(n)?noteText(n):null,executionFields(n).map(f=>[f.key,f.label,f.state,f.disabled]),(n.widgets||[]).map(w=>[w.name,kind(n,w)]),actionWidgets(n,adapterFor(n)).map(actionName),multiImageActionState(n),(n.inputs||[]).map(i=>[i.name,i.link])]),canvasGroups.map(item=>[item.key,item.label,item.parentKey,item.visualMembers.map(n=>[n.id,n.mode])])]);}

const ID = 'vicnodes-studio';
const api = app.api;
const el = (tag, cls, text) => {
    const item = document.createElement(tag);
    if (cls) item.className = cls;
    if (text !== undefined) item.textContent = text;
    return item;
};
const button = (text, handler, cls = '') => {
    const b = el('button', `vs-button ${cls}`, text);
    b.type = 'button'; b.addEventListener('click', handler); return b;
};
// Compact native-looking toolbar actions; visible tooltips and accessible names.
function presetIconButton(label,handler,path){
    const b=button('',handler,'vs-preset-icon');b.setAttribute('aria-label',label);b.title=label;
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    for(const [key,value] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',focusable:'false'}))svg.setAttribute(key,value);
    const shape=document.createElementNS('http://www.w3.org/2000/svg','path');shape.setAttribute('d',path);svg.append(shape);b.append(svg);return b;
}
const graph = () => app.rootGraph ?? app.graph;
const nodes = g => Array.isArray(g?._nodes) ? g._nodes : Array.isArray(g?.nodes) ? g.nodes : [];
const title = n => String(n.title || n.type || n.comfyClass || 'Node');
const inactive = n => n.mode === 2 || n.mode === 4;
const pretty = s => String(s).replaceAll('_', ' ').replace(/\b\w/g, c => c.toUpperCase());
const scalar = v => ['string', 'number', 'boolean'].includes(typeof v) && (typeof v !== 'number' || Number.isFinite(v));
const same = (a,b) => Object.is(a,b);
const GROUPS = ['Models & LoRAs', 'Prompt', 'Image & Input', 'Sampling', 'Utilities', 'Output', 'Execution Controls'];
// Match stable node types/classes/categories, not a renamed canvas title.
const normalize = value => String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g,'');
const nodeIdentity = n => [n.comfyClass,n.type,n.constructor?.comfyClass].filter(Boolean).map(normalize);
const ADAPTERS = [
    {name:'Spatial LoRA',match:/spatiallora|multilora|multibboxtomask|bboxtomask/,group:2,actions:/^(open)?(spatial|bbox|region|mask)(editor|manager|picker)$|^openeditor$|^edit(regions|bboxes|boxes)$/},
    {name:'Spatial Prompt',match:/ideogram.*spatial|spatialprompt|krea.*bbox/,group:2,actions:/^(open)?(spatial|prompt|bbox|reference|region)(editor|manager|picker)$|^openeditor$|^edit(regions|bboxes|boxes)$/},
    {name:'Latent Size Picker',match:/latentsizepicker/,group:2,actions:/^(open|select|choose)?(latent)?(size|resolution|aspectratio)(picker|selector|editor)?$/},
    {name:'Style String Injector',match:/stylestringinjector/,group:1,actions:/^(open|select|choose|browse|view)?style(s|picker|selector|editor|browser|gallery|library)?(button)?$|^style(s)?(select|browse|open|picker)(button)?$/},
    {name:'Image Loader',match:/loadmultiimage|multiimageload|multimageload|vicloadimage/,group:2,actions:/^(upload|replace|add|select|choose)(image|images|file)?$|^(open|edit)(mask|maskeditor|imageeditor)$|^(previous|next)(image)?$/},
    {name:'Persistent Save Image',match:/persistentsaveimage|persistentsave|persistentgallery/,group:5,actions:/^open(gallery|viewer)$|^viewgallery$/},
    {name:'Visual Compare',match:/visualcompare/,group:5,actions:/^(open|launch)(visualcompare|compare|comparison|viewer|editor)$|^openexternalviewer$|^opencomparisonviewer$/},
    {name:'Experiment Studio',match:/experimentstudio|xystudio/,group:4,actions:/^(open|launch)(experimentstudio|studio|editor|experiment|xyplot|viewer|manager)$|^openexperimenteditor$|^openxystudio$/},
    {name:'Unified Model Loader',match:/unified(?:model|checkpoint)loader/,group:0},
    {name:'Sampler',match:/smartsampler|hybridsampler|unifiedsamplerselector|customsamplerselector/,group:3,actions:/^(open|select|choose)(sampler|samplerselector|samplerpicker)$/},
    {name:'Video Tools',match:/vicloadvideo|vicvideoload|vicvideocombine|vicvideostitch/,group:2,actions:/^(upload|replace|select|choose)(video|file)?$|^open(player|viewer)$/},
    {name:'Fast Groups Control',match:/^fastgroupscontrol(bypasser|muter)?$/,group:6,actions:/^open(groupmanager|manager|editor)$/},
    {name:'rgthree Execution Control',match:/^fast(groups)?(bypasser|muter)rgthree$/,group:6},
    {name:'Ollama Bridge',match:/ollamabridge/,group:4},
    {name:'Keyword Wildcard Processor',match:/keywordwildcard/,group:1},
    {name:'VAE Encode (Resize)',match:/vaeencoderesize|vaeencodewithresize/,group:2},
    {name:'Load Image',match:/^loadimage(mask|output)?$/,group:2,actions:/^(choosefiletoupload|uploadimage|upload|editmask|openmaskeditor)$/}
];
function adapterFor(n) {
    const ids=nodeIdentity(n);
    return ADAPTERS.find(a=>ids.some(id=>a.match.test(id))) ?? null;
}
// Execution controls are presentation adapters, never serialized widgets.
// Native graph mode remains the single source of truth. Third-party handlers
// own target discovery, restrictions, propagation and notifications.
const MODE_LABELS={0:'Active',2:'Muted',4:'Bypassed'};
const nativeMode=n=>!noteKind(n) && !n.isVirtualNode && [0,2,4].includes(n.mode);
const stateLabel=(state,off)=>state==='on'?'Active':state==='mixed'?'Mixed':state==='empty'?'Empty':off===2?'Muted':'Bypassed';
// Canvas groups are control descriptors only, never graph nodes. Ask LiteGraph
// for live membership rather than inferring it from widget names or geometry.
function canvasGroupBounds(group){
    const b=group.boundingRect??group._bounding;
    const p=group.pos??group._pos,z=group.size??group._size;
    const v=b?.length>=4?Array.from(b).slice(0,4):p?.length>=2&&z?.length>=2?[p[0],p[1],z[0],z[1]]:null;
    return v&&v.every(Number.isFinite)&&v[2]>0&&v[3]>0?v:null;
}
function containsGroupBounds(a,b){
    return !!(a&&b&&a[0]<=b[0]&&a[1]<=b[1]&&a[0]+a[2]>=b[0]+b[2]&&a[1]+a[3]>=b[1]+b[3]&&(a[2]>b[2]||a[3]>b[3]));
}
function discoverCanvasGroups(g){
    const source=Array.isArray(g?.groups)?g.groups:Array.isArray(g?._groups)?g._groups:[];
    const all=new Set(nodes(g)), seen=new Map(), result=[];
    for(const group of [...source]){
        if(!group||group.graph&&group.graph!==g)continue;
        try{group.recomputeInsideNodes?.(1);}catch(e){continue;}
        const visualMembers=[...new Set(Array.isArray(group.nodes)?group.nodes:Array.isArray(group._nodes)?group._nodes:[])].filter(n=>all.has(n));
        const label=String(group.title||'Untitled Group'),id=group.id??group._id;
        const base=id!=null&&String(id)!=='-1'?'id:'+id:'title:'+label;
        const i=seen.get(base)||0;seen.set(base,i+1);
        const key='canvas-group:'+JSON.stringify([base,i]),bounds=canvasGroupBounds(group);
        const children=group.children??group._children;
        result.push({group,key,label,visualMembers,bounds,area:bounds?bounds[2]*bounds[3]:Infinity,children:children&&typeof children[Symbol.iterator]==='function'?new Set(children):new Set(),parentKey:null,depth:0});
    }
    const byKey=new Map(result.map(item=>[item.key,item]));
    // Closest containing group wins. Strict containment prevents equal-sized
    // overlapping groups from becoming each other's parents.
    for(const item of result){
        const parents=result.filter(p=>p!==item&&(containsGroupBounds(p.bounds,item.bounds)||(!p.bounds||!item.bounds)&&p.children.has(item.group)&&!item.children.has(p.group)));
        parents.sort((a,b)=>a.area-b.area||a.visualMembers.length-b.visualMembers.length||a.key.localeCompare(b.key));
        item.parentKey=parents[0]?.key??null;
    }
    for(const item of result){
        const visited=new Set([item.key]);let p=item.parentKey;
        while(p){if(visited.has(p)){item.parentKey=null;break;}visited.add(p);p=byKey.get(p)?.parentKey;}
    }
    for(const item of result){
        let p=item.parentKey;while(p){item.depth++;p=byKey.get(p)?.parentKey;}
    }
    // Include nested members even on frontend versions that return only
    // direct group children. A Set prevents double mode changes.
    for(const item of [...result].sort((a,b)=>b.depth-a.depth)){
        if(item.parentKey){const p=byKey.get(item.parentKey);p.visualMembers=[...new Set([...p.visualMembers,...item.visualMembers])];}
    }
    for(const item of result){
        item.members=item.visualMembers.filter(nativeMode);
        const modes=new Set(item.members.map(n=>n.mode));
        item.state=!item.members.length?'empty':modes.size===1?item.members[0].mode:'mixed';
    }
    return result.filter(item=>item.visualMembers.length);
}
function canvasGroupField(item){return {key:'exec:group-mode',label:'Group Execution Mode',provider:'canvas-group',state:item.state};}
function applyCanvasGroupMode(g,item,value,canApply){
    if(![0,2,4].includes(value)||!canApply())return false;
    // Re-resolve by the original live object, never a stale title or ID.
    const fresh=discoverCanvasGroups(g).find(x=>x.group===item.group);
    if(!fresh||!canApply())return false;
    const snapshot=fresh.members.map(n=>[n,n.mode]);
    if(snapshot.every(([,mode])=>mode===value))return false;
    try{
        for(const [n] of snapshot){if(n.mode===value)continue;if(typeof n.changeMode==='function')n.changeMode(value);else n.mode=value;}
        if(snapshot.some(([n])=>n.mode!==value))throw Error('Group mode was not applied to every supported member.');
    }catch(error){
        // Avoid leaving a half-applied group on a failed mode setter.
        for(const [n,mode] of snapshot){try{if(n.mode!==mode){if(typeof n.changeMode==='function')n.changeMode(mode);else n.mode=mode;}}catch(e){console.warn('[VicNodes Studio] group mode rollback failed',e);}}
        throw error;
    }
    return true;
}
function executionController(n){
    const ids=nodeIdentity(n);
    if(ids.some(id=>/^fastgroupscontrol(bypasser|muter)?$/.test(id)))return 'fgc';
    if(ids.some(id=>/^fast(groups)?(bypasser|muter)rgthree$/.test(id)))return 'rg';
    return null;
}
function executionFields(n){
    const provider=executionController(n);
    if(provider==='fgc'){
        return (Array.isArray(n._fgcItems)?n._fgcItems:[]).filter(it=>it?.record?.key&&it.record.visible!==false).map(it=>({
            key:'exec:fgc:'+it.record.key,label:it.record.alias||it.title,provider,state:it.fgcStatus?.state||'empty',
            disabled:!!it.record.locked||it.fgcStatus?.state==='empty'||![2,4].includes(n.fgcOffMode),off:n.fgcOffMode
        }));
    }
    if(provider==='rg'){
        const counts=new Map();
        return (n.widgets||[]).filter(w=>typeof w?.doModeChange==='function'&&!w.hidden&&!w.disabled&&!w.options?.disabled&&!w.options?.hidden&&
            (typeof w.toggled==='boolean'||typeof w.value?.toggled==='boolean'||typeof w.value==='boolean')).map(w=>{
            const label=String(w.label||w.name||'Enable');
            const group=w.group, gid=group?.id??group?._id, graphId=group?.graph?.id??'root';
            const base=group&&gid!=null&&String(gid)!=='-1'?'group:'+graphId+':'+gid:'label:'+label;
            const count=counts.get(base)||0;counts.set(base,count+1);
            return {key:'exec:rg:'+base+':'+count,label,provider,w,state:(w.toggled??w.value?.toggled??w.value)?'on':'off',off:n.modeOff===2||nodeIdentity(n).some(x=>x.includes('muter'))?2:4,disabled:!!w.options?.readOnly};
        });
    }
    return nativeMode(n)?[{key:'exec:mode',label:'Execution Mode',provider:'native',state:n.mode}]:[];
}
function executionField(n,key){return executionFields(n).find(f=>f.key===key);}
let fgcCoreTask;
function fgcCore(){return fgcCoreTask??=(import('../fast_groups_control/groups_core.js').catch(e=>{fgcCoreTask=null;throw e;}));}
async function applyExecutionField(n,key,value,canApply){
    if(!canApply())return false;
    let f=executionField(n,key);
    if(!f||f.disabled||inactive(n)&&f.provider!=='native')return false;
    if(f.provider==='fgc'){
        const core=await fgcCore();
        if(!canApply()||inactive(n))return false;
        n.fgcRefresh?.();
        f=executionField(n,key);
        if(!f||f.disabled)return false;
        const it=n._fgcItems.find(it=>'exec:fgc:'+it.record.key===key);
        if(!it||it.record.locked||!it.record.visible)return false;
        // Native panel semantics: mixed/disabled -> enable; fully active -> disable.
        const state=core.groupState(it,n.fgcOffMode).state;
        if(state==='empty')return false;
        if((state==='on')===value)return false;
        core.changeGroup(it,n.fgcOffMode,value,new Set(),core.lockedMembers(n));
        core.notifyChange(n);
        n.fgcRefresh?.();
        return true;
    }
    if(f.provider==='rg'){
        // Do not assign value or invoke a generic widget callback: rgthree's
        // native handler enforces its own restrictions, including "always one".
        if(typeof value!=='boolean'||f.state===(value?'on':'off'))return false;
        f.w.doModeChange(value);
        return true;
    }
    if(![0,2,4].includes(value)||value===n.mode)return false;
    if(typeof n.changeMode==='function')n.changeMode(value);else n.mode=value;
    return true;
}
const BUTTON_SELECTOR='button, input[type=button], [role=button]';
function actionElement(w) {
    for (const root of [w?.element,w?.inputEl,w?.button]) {
        if (root?.matches?.(BUTTON_SELECTOR) && typeof root.click==='function') return root;
        const buttons=root?.querySelectorAll?.(BUTTON_SELECTOR);
        // A widget with multiple buttons is ambiguous.
        if (buttons?.length===1 && typeof buttons[0].click==='function') return buttons[0];
    }
    return null;
}
// The VicNodes Persistent Save Image gallery uses a compound DOM widget
// (Reset Gallery + Download All). Resolve the exact reset button, never the
// other command and never an endpoint or synthetic mutation of the node.
function persistentGalleryReset(n){
    if(adapterFor(n)?.name!=='Persistent Save Image')return null;
    for(const w of n.widgets||[]){
        if(w.disabled||w.options?.disabled)continue;
        if(normalize(w.name)==='galleryactions'){
            for(const root of [w.element,w.inputEl,w.button]){
                const controls=root?.querySelectorAll?.(BUTTON_SELECTOR)||[];
                const b=[...controls].find(b=>normalize(b.textContent||b.getAttribute?.('aria-label'))==='resetgallery'&&typeof b.click==='function'&&!b.disabled&&b.getAttribute?.('aria-disabled')!=='true');
                if(b)return ()=>b.click();
            }
        }
        // Earlier versions exposed the reset as a standalone button.
        if([normalize(w.name),normalize(actionName(w))].some(v=>/^(reset|clear)(gallery|galleria)(button)?$/.test(v))){
            const b=actionElement(w);
            if(b&&!b.disabled&&b.getAttribute?.('aria-disabled')!=='true')return ()=>b.click();
            if(typeof w.callback==='function')return ()=>w.callback.call(w,w.value,app.canvas,n,[0,0],undefined);
        }
    }
    return null;
}
function persistentGalleryHasImages(n){
    return [app.nodeOutputs?.[String(n.id)]?.images,n.images,n.imgs].some(v=>Array.isArray(v)&&v.length>0);
}
async function resetPersistentGallery(n,alive){
    const reset=persistentGalleryReset(n);
    if(!reset||!alive())return false;
    const hadImages=persistentGalleryHasImages(n),version=n.__persistentGalleryExecutionVersion;
    await reset();
    // DOM click returns before the asynchronous native callback finishes.
    // Wait for its published empty preview (and, for a previously empty
    // gallery, the native completion version). A failed reset stays visible.
    const deadline=Date.now()+6000;
    while(alive()){
        if(!persistentGalleryHasImages(n)&&(hadImages||n.__persistentGalleryExecutionVersion!==version))return true;
        if(Date.now()>=deadline)break;
        await new Promise(resolve=>setTimeout(resolve,80));
    }
    return false;
}
function standaloneActionElement(w,dom) {
    return ![w?.element,w?.inputEl,w?.button].some(root=>root!==dom&&root?.contains?.(dom)&&root.querySelector('textarea,select,input:not([type=button]):not([type=hidden]):not([type=file]),[contenteditable=true]'));
}
function actionName(w) {
    const dom=actionElement(w);
    return String(w?.label || dom?.textContent?.trim() || dom?.getAttribute('aria-label') || (dom?.tagName==='INPUT'?dom.value:'') || w?.name || '');
}
function displayAction(w){return actionName(w).trim().replace(/^[a-z]/,c=>c.toUpperCase()).replace(/^Choose file to upload$/i,'Choose File to Upload');}
const imageFile=f=>!!f&&(f.type?.startsWith('image/')||/\.(png|jpe?g|webp|gif|bmp|avif|tiff?)$/i.test(f.name));
function fileDrag(e){return Array.from(e.dataTransfer?.types||[]).includes('Files');}
const VIDEO_EXT=/\.(mp4|webm|mov|m4v|mkv|avi|ogv|mpg|mpeg|3gp|3g2|ts|mts|m2ts|wmv|flv|mxf|asf)$/i;
const videoFile=f=>!!f&&VIDEO_EXT.test(f.name||'')&&(!f.type||f.type==='application/octet-stream'||f.type.startsWith('video/'));
const isVicVideoLoader=n=>nodeIdentity(n).includes('vicvideoload');
const isVideoLoader=n=>isVicVideoLoader(n)||nodeIdentity(n).some(id=>/^(?:vic)?loadvideo(?:upload)?$|^vhsloadvideo(?:ffmpeg)?$/.test(id));
const isVicVideoOutput=n=>nodeIdentity(n).some(id=>id==='vicvideocombine'||id==='vicvideostitch');
const VIC_VIDEO_EXT=/\.(mp4|mov|mkv|webm|avi|m4v|mpg|mpeg|gif)$/i;
const vicVideoFile=f=>!!f&&VIC_VIDEO_EXT.test(f.name||'')&&(!f.type||f.type==='application/octet-stream'||f.type.startsWith('video/')||/\.gif$/i.test(f.name)&&f.type==='image/gif');
const isNativeVideoLoader=n=>nodeIdentity(n).includes('loadvideo');
const isVhsCombine=n=>nodeIdentity(n).includes('vhsvideocombine');
const isVideoOutputNode=n=>!isVideoLoader(n)&&nodeIdentity(n).some(id=>/videocombine|savevideo|previewvideo|videooutput|vicvideostitch/.test(id));
function videoInputWidget(n){return isVideoLoader(n)?(n.widgets||[]).find(w=>['file','video','video_file'].includes(w.name)&&(typeof w.value==='string'||w.type==='combo')):null;}
function usableInputWidget(n,w){return !!w&&!linked(n,w)&&!w.disabled&&!w.options?.disabled&&!w.options?.readOnly&&!w.hidden&&!w.options?.hidden;}
function dropLoader(n){
    if(inactive(n)||!isInputImage(n,{}))return false;
    if(isVideoLoader(n))return usableInputWidget(n,videoInputWidget(n))&&(isNativeVideoLoader(n)||isVicVideoLoader(n)||typeof n.onDragDrop==='function'||kind(n,videoInputWidget(n))==='combo');
    return typeof n.onDragDrop==='function'||nodeIdentity(n).includes('loadimage');
}
function attentionDelta(){return .05;}
function adjustAttention(c,direction){
    const text=c.value;let a=c.selectionStart,b=c.selectionEnd;if(a==null||b==null)return false;
    if(a===b){const stack=[];let best=null;for(let i=0;i<text.length;i++){if(text[i]==='\\'){i++;continue;}if(text[i]==='(')stack.push(i);else if(text[i]===')'&&stack.length){const start=stack.pop();if(start<=a&&a<=i+1&&(!best||i-start<best[1]-best[0]))best=[start,i+1];}}if(best)[a,b]=best;else{const delim=/[\s.,/!?%^*;:{}=\-_`~()]/;while(a>0&&!delim.test(text[a-1]))a--;while(b<text.length&&!delim.test(text[b]))b++;}}
    while(b>a&&/\s/.test(text[b-1]))b--;if(a===b)return false;
    if(text[a-1]==='('&&text[b]===')'){a--;b++;}
    let token=text.slice(a,b),inner=token,weight=1;if(token.startsWith('(')&&token.endsWith(')')){inner=token.slice(1,-1);const match=inner.match(/^(.*):([+-]?(?:\d*\.)?\d+(?:[eE][+-]?\d+)?)$/s);if(match&&!/(?:^|\s)\d{1,2}:\d{2}$/.test(inner)){inner=match[1];weight=Number(match[2]);}}
    const next=Number((weight+direction*attentionDelta()).toFixed(10));const value=next===1?inner:`(${inner}:${next})`;c.setRangeText(value,a,b,'select');return true;
}
function adapterAction(w,adapter) {
    const label=normalize(actionName(w)),name=normalize(w?.name);
    return !!(adapter?.actions && (adapter.actions.test(label)||adapter.actions.test(name)));
}
function actionWidgets(n,adapter=adapterFor(n)) {
    if(noteKind(n))return [];
    return (n.widgets || []).filter(w=>{
        if (!w || !actionName(w).trim() || w.hidden || w.options?.hidden || w.disabled || w.options?.disabled || w.computedDisabled || w.options?.readOnly || linked(n,w)) return false;
        const type=String(w.type??'').toLowerCase();
        if(/hidden|converted/.test(type) || typeof w.doModeChange==='function')return false;
        const dom=actionElement(w),known=adapterAction(w,adapter);
        if(dom && (dom.disabled || dom.matches?.(':disabled') || dom.hidden || dom.getAttribute('aria-disabled')==='true' || dom.closest?.('[hidden],[aria-disabled=true]')))return false;
        // Regular value controls (including custom multiline inputs) are not actions.
        // A callback alone is never evidence of a button.
        if(dom)return known||(!kind(n,w)&&standaloneActionElement(w,dom));
        if(typeof w.callback!=='function')return false;
        // Standard and custom canvas buttons with an explicit button type.
        if(type==='button'||/^(custom[_ -]?button|button[_ -]?widget)$/.test(type))return true;
        if(kind(n,w) || choices(w,n) || textElement(w))return false;
        const label=normalize(actionName(w)),name=normalize(w.name);
        const verb=/^(open|select|choose|browse|view|upload|replace|edit|launch)|button$/;
        if(!/custom|button/.test(type))return false;
        // Preserve established adapters. For an unknown custom widget, require
        // explicit button metadata or a command label and no stored value.
        return (known && verb.test(label)) || w.isButton===true || w.options?.isButton===true ||
            ((w.value==null) && (verb.test(label)||verb.test(name)));
    });
}
const nodeDefs=new Map();
function help(n,w) {
    const def=nodeDefs.get(n.comfyClass || n.type) || n.constructor?.nodeData || n.constructor?.nodeDef;
    const spec=def?.input?.required?.[w.name] ?? def?.input?.optional?.[w.name] ?? def?.inputs?.[w.name];
    const input=(n.inputs||[]).find(i=>i.name===w.name || i.widget?.name===w.name);
    return [w.tooltip,w.options?.tooltip,w.options?.description,textElement(w)?.getAttribute('title'),actionElement(w)?.getAttribute('title'),input?.tooltip,spec?.[1]?.tooltip,spec?.tooltip].find(v=>typeof v==='string' && v.trim()) || '';
}
function applyHelp(element,text) { if(text) element.title=text; }
function connectedInputs(n,g) {
    return (n.inputs||[]).filter(i=>i.link!=null).map(i=>{
        let link;
        try { link=n.getInputLink?.((n.inputs||[]).indexOf(i)) ?? g.getLink?.(i.link) ?? g.links?.get?.(i.link) ?? g.links?.[i.link] ?? g._links?.get?.(i.link) ?? g._links?.[i.link]; } catch {}
        const originId=link?.origin_id ?? link?.originId ?? (Array.isArray(link)?link[1]:null);
        const slot=link?.origin_slot ?? link?.originSlot ?? (Array.isArray(link)?link[2]:null);
        const source=originId==null?null:(g.getNodeById?.(originId) ?? nodes(g).find(node=>String(node.id)===String(originId)));
        return {i,source,output:source?.outputs?.[slot]?.name || ''};
    });
}
function isInputImage(n,item) {
    const ids=nodeIdentity(n);
    // Legacy fixtures/older nodes can lack a type; use the title only then.
    if (!ids.length) ids.push(normalize(title(n)));
    return item.type==='input' || isVicMultiImage(n) || isVideoLoader(n) || ids.some(id=>/^(vic)?load(multi)?image|^(vic)?loadvideo|^multimageload/.test(id));
}
function section(n) {
    if(noteKind(n))return GROUPS[4];
    const adapter=adapterFor(n); if(adapter) return GROUPS[adapter.group];
    const s = `${n.type || ''} ${n.comfyClass || ''} ${title(n)}`.toLowerCase();
    if (/save.?(image|video)|preview.?(image|video)|visual.?compare|video.?combine|output|gallery/.test(s)) return GROUPS[5];
    if (/sampler|scheduler|guider|noise|sigmas/.test(s)) return GROUPS[3];
    if (/loader|checkpoint|lora|clip.?load|vae.?load/.test(s) && !/image|video|spatial/.test(s)) return GROUPS[0];
    if (/prompt|text.?encode|style|string.?inject|wildcard/.test(s)) return GROUPS[1];
    if (/image|latent|resize|video|mask|spatial|bbox|vae.?encode|vae.?decode/.test(s)) return GROUPS[2];
    return GROUPS[4];
}
function linked(n,w) {
    return (n.inputs || []).some(i => (i.name === w.name || i.widget?.name === w.name) && i.link != null);
}
function choices(w,n) {
    try {
        let values = w.options?.values;
        if (typeof values === 'function') values = values.call(w,w,n);
        return Array.isArray(values) && values.every(scalar) ? values : null;
    } catch { return null; }
}
// ComfyUI uses a DOM widget of type customtext for multiline STRINGs.
// Prefer the modern element property; retain inputEl for older frontends.
function textElement(w) {
    const input = w?.element ?? w?.inputEl;
    return ['TEXTAREA','INPUT'].includes(input?.tagName) ? input : null;
}
function syncTextElement(w,value) {
    const input = textElement(w);
    if (input && typeof value === 'string' && input.value !== value) input.value = value;
}
// The VicNodes loader's canvas-only pair draws MODEL and CLIP together,
// deliberately hiding their original serializable FLOAT widgets. Recognize
// only those backing values; never expose unrelated hidden/converted widgets.
const unifiedLoader=n=>nodeIdentity(n).some(id=>id==='vicunifiedmodelloader'||id==='vicunifiedcheckpointloader');
const strengthSlot=w=>/^strength_(clip_)?(0[1-4])$/.exec(w?.name??'');
function isStrengthPairBacking(n,w){
    return unifiedLoader(n)&&!!strengthSlot(w)&&w._vicStrengthPairHidden===true&&
        ['number','slider','float'].includes(String(w.type||'').toLowerCase())&&w.serialize!==false&&w.options?.serialize!==false;
}
function widgetLabel(n,w){
    const slot=unifiedLoader(n)&&strengthSlot(w);
    return slot?(slot[1]?'CLIP Strength ':'MODEL Strength ')+slot[2]:pretty(w.label||w.name);
}
function editableWidgetOrder(n,widgets){
    if(!unifiedLoader(n))return widgets;
    const after=new Map(),moved=new Set();
    for(const selector of widgets){
        const slot=/^lora_(0[1-4])$/.exec(selector.name);
        if(!slot)continue;
        const pair=['strength_'+slot[1],'strength_clip_'+slot[1]].map(name=>widgets.find(w=>w.name===name)).filter(Boolean);
        after.set(selector,pair);for(const w of pair)moved.add(w);
    }
    // Presentation order only: original widget array and serialization stay intact.
    return widgets.flatMap(w=>moved.has(w)?[]:[w,...(after.get(w)||[])]);
}
function kind(n,w) {
    if(noteKind(n))return null;
    if (!w || !w.name || w.disabled || w.options?.disabled || w.options?.readOnly || linked(n,w)) return null;
    if ((w.hidden || w.options?.hidden) && !isStrengthPairBacking(n,w)) return null;
    if(executionController(n)==='rg' && typeof w.doModeChange==='function')return null;
    const t = String(w.type || '').toLowerCase();
    const input = textElement(w);
    if (input?.readOnly || input?.disabled || input?.hidden) return null;
    // Explicit exception before rejecting unsupported custom widgets.
    if (t === 'customtext') return typeof w.value === 'string' ? 'multiline' : null;
    if (/hidden|converted|button|custom|image|canvas|file|upload/.test(t)) return null;
    if (t === 'combo') return choices(w,n) ? 'combo' : null;
    if (['toggle','boolean'].includes(t) && typeof w.value === 'boolean') return 'bool';
    if (['number','slider','int','float'].includes(t) && typeof w.value === 'number' && Number.isFinite(w.value)) return 'number';
    if (['text','string','textarea'].includes(t) && typeof w.value === 'string') return (t === 'textarea' || w.options?.multiline || input?.tagName === 'TEXTAREA' || /prompt|positive|negative|^text$/i.test(w.name)) ? 'multiline' : 'text';
    return null;
}
// Inspect the active graph's native diagnostic stores, not global canvas
// colors or other Workflow tabs. Fall back to current widget choices.
function nativeStore(id){
    try{for(const root of document.querySelectorAll('#app,[data-v-app]')){const store=root.__vue_app__?.config?.globalProperties?.$pinia?._s?.get(id);if(store)return store;}}catch{}
    return null;
}
function diagnosticMessage(value){return String(value?.exception_message??value?.message??value?.details??value??'Unknown error').slice(0,1800);}
function workflowDiagnostics(g,path){
    const result=new Map(),general=[],byId=new Map(nodes(g).map(n=>[String(n.id),n]));
    const add=(id,text)=>{const key=String(id??'');if(!byId.has(key)){if(text&&!general.includes(text))general.push(text);return;}const entry=result.get(key)||[];if(!entry.includes(text))entry.push(text);result.set(key,entry);};
    const errStore=nativeStore('executionError'),modelStore=nativeStore('missingModel'),rootId=g?.id;
    try{
        const missing=modelStore?.missingModelCandidatesFor?.(rootId)??[];
        for(const m of missing)if(m?.isMissing===true){const n=byId.get(String(m.nodeId));if(n&&inactive(n))continue;add(m.nodeId,'Missing model: '+m.name+(m.widgetName?' ('+m.widgetName+')':''));}
    }catch{}
    for(const n of byId.values()){
        if(inactive(n))continue;
        for(const w of n.widgets||[]){
            if(kind(n,w)!=='combo'||typeof w.value!=='string'||!w.value||/^\(?none\)?$/i.test(w.value))continue;
            const values=choices(w,n);
            if(unavailableChoice(g,n,w,values))add(n.id,'Unavailable choice: '+pretty(w.name)+' · '+w.value);
        }
    }
    try{
        const errors=typeof errStore?.nodeErrorsFor==='function'?errStore.nodeErrorsFor(rootId):g===graph()?(app.extensionManager?.lastNodeErrors??app.lastNodeErrors):null;
        for(const [id,entry] of Object.entries(errors||{}))for(const e of entry?.errors||[])add(id,diagnosticMessage(e)+(e.details&&e.details!==e.message?' · '+String(e.details).slice(0,700):''));
        const execution=typeof errStore?.executionErrorFor==='function'?errStore.executionErrorFor(rootId):g===graph()?(app.extensionManager?.lastExecutionError??app.lastExecutionError):null;
        if(execution)add(execution.display_node??execution.node_id??execution.node,diagnosticMessage(execution));
        const promptError=errStore?.promptErrorFor?.(rootId);if(promptError)general.push(diagnosticMessage(promptError));
    }catch{}
    const state=executionViews.get(path);
    if(state?.phase==='error'&&state.failure&&!state.interrupted)add(state.failure.node,state.failure.message);
    return {nodes:result,general:[...new Set(general)]};
}
function imageUrl(item,key) {
    if (!item || typeof item.filename !== 'string' || !item.filename) return null;
    const type = item.type || (key==='vic_video_input'?'input':'output');
    if (!['output','temp','input'].includes(type)) return null;
    const q = new URLSearchParams({filename:item.filename,subfolder:typeof item.subfolder === 'string' ? item.subfolder : '',type});
    const route=key==='vic_video'||key==='vic_video_input'?'/vicvideo/preview':'/view';
    const path = `${route}?${q}`;
    return typeof api?.apiURL === 'function' ? api.apiURL(path) : path;
}
// ComfyUI PreviewVideo deliberately uses the same images list as SaveImage.
// Classify individual files rather than the node name or animated flag (GIF,
// WebP and APNG are still images). VHS publishes its results as "gifs".
function resultMediaKind(item,key){
    if(!item||typeof item.filename!=='string')return null;
    const name=item.filename.toLowerCase(),format=String(item.format||item.mime_type||item.mimeType||'').toLowerCase();
    if(/\.(png|jpe?g|webp|gif|apng|bmp|avif|tiff?|ico|svg)$/.test(name))return 'image';
    if(VIDEO_EXT.test(name))return 'video';
    if(format.startsWith('video/'))return 'video';
    if(format.startsWith('audio/')||/\.(mp3|wav|flac|aac|m4a|opus|oga|ogg)$/.test(name))return null;
    if(key==='videos'||key==='vic_video'||key==='vic_video_input')return 'video';
    if(format.startsWith('image/')||key==='images')return 'image';
    return null;
}
const mediaFileKey=item=>JSON.stringify([item.type||'output',item.subfolder||'',item.filename]);
function mediaEntries(output){
    const result=[],seen=new Set();
    for(const key of ['vic_video','vic_video_input','images','videos','gifs']){
        if(!Array.isArray(output?.[key]))continue;
        for(const raw of output[key]){
            if(!raw||typeof raw.filename!=='string')continue;
            const item=key==='vic_video_input'&&!raw.type?{...raw,type:'input'}:raw;
            const mediaKind=resultMediaKind(item,key),url=imageUrl(item,key),id=mediaFileKey(item);
            if(!mediaKind||!url||seen.has(id))continue;
            seen.add(id);result.push({item,url,mediaKind,key});
        }
    }
    return result;
}
// VHS keeps a second preview record in the original node's DOM widget.
// Only read its server-file descriptor; never use fullpath, arbitrary URLs,
// serialized widget paths, or the node's filename_prefix to guess a file.
function validPreviewDescriptor(item){
    return !!item&&['output','temp'].includes(item.type)&&typeof item.filename==='string'&&item.filename.trim()&&!/[\\/]/.test(item.filename)&&item.filename!=='..'&&item.filename!=='.'&&
        (typeof item.subfolder!=='string'||!(/^(?:[\\/]|[a-z]:)/i.test(item.subfolder)||item.subfolder.split(/[\\/]/).some(p=>p==='..'||p==='.')));
}
function vhsPreviewEntries(n){
    if(!isVhsCombine(n))return [];
    try{
        const item=(n.widgets||[]).find(w=>w.name==='videopreview')?.value?.params;
        return validPreviewDescriptor(item)?mediaEntries({gifs:[item]}):[];
    }catch{return [];}
}
// VicNodes Video Tools v1.0.1 keeps a metadata-only preview across tabs and
// Workflow saves. Read exactly that descriptor, never its DOM video src.
function vicPreviewEntries(n){
    if(!isVicVideoOutput(n))return [];
    try{
        const item=n._vicPreview?.lastItem||n.properties?.vicvideo_last_preview;
        return validPreviewDescriptor(item)?mediaEntries({vic_video:[item]}):[];
    }catch{return [];}
}
function resultEntriesFor(g,n,path){
    const id=String(n.id);
    const native=mediaEntries(app.nodeOutputs?.[id]);
    // The legacy map is not guaranteed to retain custom UI fields (e.g. gifs).
    // Keep the received video result per live graph + Workflow, not globally by node ID.
    const events=resultSessions.get(g)?.get(path)?.eventMedia;
    const cached=events?.get(id);
    if(cached&&cached.node!==n)events.delete(id);
    const current=cached?.node===n?cached:null;
    const preview=[...vhsPreviewEntries(n),...vicPreviewEntries(n)],cachedEntries=current?.entries||[];
    const newest=current&&executionViews.get(path)?.id===current.job?[...preview,...cachedEntries]:[...cachedEntries,...preview];
    const unique=new Map();
    for(const entry of [...native,...newest]){const key=mediaFileKey(entry.item),old=unique.get(key);if(!old||entry.key==='vic_video'||entry.key==='vic_video_input'||!old.key.startsWith('vic_video'))unique.set(key,entry);}
    return [...unique.values()];
}
function rememberVideoResult(g,path,n,output,job){
    if(!g||!n||!output||isInputImage(n,{}))return;
    const entries=mediaEntries(output).filter(e=>!isInputImage(n,e.item)&&(e.mediaKind==='video'||e.key==='gifs'||e.key==='vic_video'));
    if(!entries.length)return;
    const session=resultSession(g,path);session.eventMedia??=new Map();
    const safe=entries.slice(-100).map(e=>({...e,item:{filename:e.item.filename,subfolder:e.item.subfolder,type:e.item.type}}));
    session.eventMedia.set(String(n.id),{node:n,entries:safe,job});
    // Bounded references; evict deleted/replaced nodes.
    const live=new Map(nodes(g).map(n=>[String(n.id),n]));
    for(const [id,value] of session.eventMedia)if(live.get(id)!==value.node)session.eventMedia.delete(id);
    while(session.eventMedia.size>100)session.eventMedia.delete(session.eventMedia.keys().next().value);
}
function collectMedia(g,input=false,path=activePath()) {
    const result = [];
    for (const n of nodes(g)) {
        for (const {item,url,mediaKind} of resultEntriesFor(g,n,path)) {
            if(isInputImage(n,item)===input)result.push({url,label:`${title(n)} · ${item.filename}`,nodeId:String(n.id),filename:item.filename,mediaKind});
        }
    }
    return result.slice(-100);
}
const outputMedia = (g,path=activePath()) => collectMedia(g,false,path);
// Same browser-native controls as ComfyUI Assets; use direct src so a new
// selection loads a new file, but repeated graph/progress updates never reload.
function videoElement(className,label,controls=true){
    const video=el('video',className);
    video.controls=controls;video.playsInline=true;video.preload='metadata';
    video.setAttribute('playsinline','');video.setAttribute('preload','metadata');
    if(controls){video.setAttribute('controls','');video.setAttribute('aria-label',label);video.tabIndex=0;}
    else {video.muted=true;video.setAttribute('muted','');video.setAttribute('aria-hidden','true');video.tabIndex=-1;}
    return video;
}
function pauseVideo(video){if(video&&!video.paused)try{video.pause();}catch{}}
function releaseVideo(video){
    if(!video)return;
    pauseVideo(video);
    if(video.hasAttribute('src')){video.removeAttribute('src');try{video.load();}catch{}}
}
function showMedia(image,video,error,src,kind){
    const isVideo=Boolean(src&&kind==='video');
    image.hidden=!src||isVideo;video.hidden=!isVideo;
    if(isVideo){
        image.removeAttribute('src');
        if(video.getAttribute('src')!==src){pauseVideo(video);error.hidden=true;video.src=src;}
    }else{
        releaseVideo(video);error.hidden=true;
        if(src){if(image.getAttribute('src')!==src)image.src=src;}
        else image.removeAttribute('src');
    }
}
function playbackError(video){
    const message=el('div','vs-video-error','Video cannot be played. The file may be unavailable or the browser may not support its codec. Use Save Video to download it.');
    message.hidden=true;message.setAttribute('role','status');
    video.addEventListener('error',()=>{if(!video.hidden&&video.hasAttribute('src'))message.hidden=false;});
    video.addEventListener('loadedmetadata',()=>{message.hidden=true;});
    return message;
}
// VicNodes Load Multi Image variants use numbered filename widgets and
// draw their own canvas preview; node.imgs is intentionally not populated.
function isVicMultiImage(n){return nodeIdentity(n).some(id=>/^multiimageloader(?:vae)?v1$/.test(id));}
// Both VicNodes loaders use two compound canvas widgets, not four
// ButtonWidgets. Dispatch their original mouse handler on the correct half;
// the loader remains responsible for slot count, wires, confirmation and masks.
function multiImageActionState(n){
    if(!isVicMultiImage(n))return null;
    const s=n.__mimg;
    if(!s||!Number.isInteger(s.current)||!Number.isInteger(s.count)||!Number.isInteger(s.max)||
        s.count<1||s.count>s.max||s.current<0||s.current>=s.count)return null;
    const valid=(w,name)=>w?.name===name&&typeof w.mouse==='function'&&(n.widgets||[]).includes(w)&&!w.hidden&&!w.options?.hidden&&!w.disabled&&!w.options?.disabled;
    if(!valid(s.navigation,'Image navigation')||!valid(s.slotActions,'Image slot actions'))return null;
    return [s.current,s.count,s.max,!!s.uploading];
}
function multiImageCommands(n){
    const st=multiImageActionState(n);
    if(!st)return [];
    const [current,count,max,uploading]=st,s=n.__mimg;
    const disabled=inactive(n)||uploading;
    return [
        {key:'previous',label:'◀ Previous',widget:s.navigation,half:0,disabled:disabled||current===0,help:'Select the previous image slot.'},
        {key:'next',label:'Next ▶',widget:s.navigation,half:1,disabled:disabled||current>=count-1,help:'Select the next image slot.'},
        {key:'add',label:'+ Add',widget:s.slotActions,half:0,disabled:disabled||count>=max,help:'Add an image slot and its native outputs.'},
        {key:'remove',label:count>1?'− Remove':'− Clear',widget:s.slotActions,half:1,disabled,help:count>1?'Remove the last image slot. Connected outputs require native confirmation.':'Clear the image without removing the last slot.'}
    ];
}
function multiImageSlots(n){
    if(!isVicMultiImage(n))return null;
    const widgets=(n.widgets||[]).map(w=>({w,slot:Number(/^image_([1-9]\d*)$/.exec(w?.name||'')?.[1])})).filter(x=>Number.isSafeInteger(x.slot)).sort((a,b)=>a.slot-b.slot);
    const count=[n.__mimg?.count,n.properties?.mimg_count].map(Number).find(v=>Number.isInteger(v)&&v>=1);
    // Widget visibility only identifies the currently viewed slot, not the
    // loaded inputs. A removed slot must not reappear through stale outputs.
    return widgets.filter(({slot,w})=>(count==null||slot<=count)&&!linked(n,w));
}
function selectedInputFile(value,defaultType='input'){
    if(typeof value!=='string'||!value.trim()||/^(none|\(none\))$/i.test(value.trim()))return null;
    const match=value.match(/\s*\[(input|output|temp)\]\s*$/i);
    const type=match?.[1].toLowerCase()||defaultType;
    const path=(match?value.slice(0,match.index):value).replaceAll('\\','/');
    const parts=path.split('/'),filename=parts.pop();
    if(!filename||/^(none|\(none\))$/i.test(filename.trim()))return null;
    return {filename,subfolder:parts.join('/'),type};
}
// Native Mask Editor saves a new input filename, but its combo list may not
// be refreshed yet. Treat actual preview loads as evidence, without issuing
// a second request or masking genuine graph validation/execution errors.
const inputImageProof=new WeakMap();
function imageSelectorType(n,w){
    if(w?.name==='image'&&nodeIdentity(n).some(id=>/^loadimage(mask|output)?$/.test(id)))return nodeIdentity(n).includes('loadimageoutput')?'output':'input';
    if(isVicMultiImage(n)&&multiImageSlots(n)?.some(slot=>slot.w===w))return 'input';
    return null;
}
function imageSelectorFile(n,w,value=w?.value){
    const type=imageSelectorType(n,w),file=type&&selectedInputFile(value,type);
    if(!file||!file.filename||!/\.(png|jpe?g|webp|gif|apng|bmp|avif|tiff?|ico|svg)$/i.test(file.filename))return null;
    const path=(file.subfolder?file.subfolder+'/':'')+file.filename;
    if(path.split('/').some(part=>!part||part==='.'||part==='..')||/[:\x00-\x1f]/.test(path)||String(value).replaceAll('\\','/').startsWith('/'))return null;
    return file;
}
function noteInputImageProof(g,url,ok){
    if(!g||!url)return;
    let map=inputImageProof.get(g);if(!map)inputImageProof.set(g,map=new Map());
    map.delete(url);map.set(url,ok);
    while(map.size>256)map.delete(map.keys().next().value);
}
function unavailableChoice(g,n,w,values){
    if(!values?.length||values.some(v=>same(v,w.value))||w.value==null||w.value===''||/^\(?none\)?$/i.test(String(w.value)))return false;
    const file=imageSelectorFile(n,w);
    if(!file)return true;
    if(values.some(v=>{const candidate=imageSelectorFile(n,w,v);return candidate&&mediaFileKey(candidate)===mediaFileKey(file);}))return false;
    // A file picker can be stale (including clipspace masks); only flag an
    // unlisted image when the corresponding Studio preview actually fails.
    return inputImageProof.get(g)?.get(imageUrl(file))===false;
}
const MASK_LABEL='Open in Mask Editor';
const MASK_UNAVAILABLE='The native Mask Editor is unavailable for this image. Open the node on the canvas.';
function multiMaskExtension(n){
    const name=nodeIdentity(n).includes('multiimageloadervaev1')?'VicNodes.LoadMultiImageVAE.V1':'VicNodes.LoadMultiImage.V1';
    try{return app.extensions?.find(e=>e.name===name&&typeof e.getNodeMenuItems==='function')??null;}catch{return null;}
}
function supportsMask(n){
    return isVicMultiImage(n)||nodeIdentity(n).some(id=>/^loadimage(mask|output)?$/.test(id));
}
function maskTarget(n){
    if(!supportsMask(n)||inactive(n))return null;
    let w;
    if(isVicMultiImage(n)){
        const state=n.__mimg;
        if(!state||state.uploading||!Number.isInteger(state.current)||state.current<0||state.current>=state.count)return null;
        w=multiImageSlots(n)?.find(item=>item.slot===state.current+1)?.w;
        if(!multiMaskExtension(n)||typeof ComfyApp.open_maskeditor!=='function')return null;
    }else{
        w=n.widgets?.find(w=>w.name==='image');
        if(!nativeCommandAction('Comfy.MaskEditor.OpenMaskEditor')&&typeof ComfyApp.open_maskeditor!=='function')return null;
    }
    if(!usableInputWidget(n,w))return null;
    const file=imageSelectorFile(n,w);
    return file?{w,value:w.value,file}:null;
}
// Reuse the actual Multi Image extension menu action, including its slot
// capture, native editor adapter and save guard. Request the preview-specific
// item without opening a canvas menu; restore the pointer and collapsed flag
// before invoking its callback. No fake graph nodes or duplicate save logic.
function multiMaskAction(n){
    const extension=multiMaskExtension(n);if(!extension)return null;
    const point=app.canvas?.graph_mouse,old=point?[point[0],point[1]]:null;
    const flags=n.flags,collapsed=flags?.collapsed;
    let items;
    try{
        if(flags&&collapsed)flags.collapsed=false;
        if(point&&Number.isFinite(point[0])&&Number.isFinite(point[1])){
            const fits=n.size?.[0]>24&&n.size?.[1]>n.__mimg.previewTop+41&&Number.isFinite(n.pos?.[0])&&Number.isFinite(n.pos?.[1]);
            point[0]=fits?n.pos[0]+n.size[0]/2:NaN;
            point[1]=fits?n.pos[1]+n.__mimg.previewTop+1:NaN;
        }
        items=extension.getNodeMenuItems(n);
    }finally{
        if(old){point[0]=old[0];point[1]=old[1];}
        if(flags&&collapsed)flags.collapsed=collapsed;
    }
    const item=items?.find?.(item=>item?.content===MASK_LABEL);
    return typeof item?.callback==='function'?()=>item.callback():null;
}
function nativeMaskAction(n){
    if(isVicMultiImage(n))return multiMaskAction(n);
    const command=nativeCommandAction('Comfy.MaskEditor.OpenMaskEditor');
    // openNative selects the actual node before calling the native command.
    if(command&&typeof app.canvas?.selectNode==='function')return command;
    if(typeof ComfyApp.open_maskeditor!=='function')return null;
    // Compatibility entry point used by older frontends and the Multi loader.
    return ()=>{
        const previous=ComfyApp.clipspace_return_node;
        try{
            if(n.imgs?.length&&typeof ComfyApp.copyToClipspace==='function')ComfyApp.copyToClipspace(n);
            ComfyApp.clipspace_return_node=n;
            return ComfyApp.open_maskeditor();
        }catch(error){
            if(ComfyApp.clipspace_return_node===n)ComfyApp.clipspace_return_node=previous??null;
            throw error;
        }
    };
}
function inputImages(g) {
    const reported=collectMedia(g,true);
    const result=[];
    for(const n of nodes(g)) {
        if(inactive(n) || !isInputImage(n,{})) continue;
        if(isVideoLoader(n)){
            // The current native file widget is authoritative, even before execution.
            // Never revive a previous preview when the widget is linked, empty or replaced.
            const w=videoInputWidget(n);
            if(w){
                if(!linked(n,w)){
                    const vic=isVicVideoLoader(n),file=w.value==='Upload a video first'?null:selectedInputFile(w.value);
                    if(file&&(!vic||VIC_VIDEO_EXT.test(file.filename)&&file.type==='input')){
                        const mediaKind=resultMediaKind(file,'videos');
                        const url=imageUrl(file,vic?'vic_video_input':undefined);
                        if(url&&mediaKind)result.push({url,label:`${title(n)} · ${file.filename}`,nodeId:String(n.id),filename:file.filename,mediaKind,inputKind:'video'});
                    }
                }
                continue;
            }
        }
        const slots=multiImageSlots(n);
        if(slots!==null){
            const label=title(n).replace(/\s*\[\d+\/\d+\]\s*$/,'');
            for(const {w,slot} of slots){
                const file=selectedInputFile(w.value);
                if(!file)continue;
                const url=imageUrl(file);
                if(url)result.push({url,label:`${label} · Image ${slot} · ${file.filename}`,nodeId:String(n.id),filename:file.filename,slot});
            }
            continue; // Current filename widgets are authoritative, even when all are empty.
        }
        const own=reported.filter(i=>i.nodeId===String(n.id));
        // Native LoadImage's selected filename is the authoritative input, even before a run.
        const native=nodeIdentity(n).some(id=>/^loadimage(mask|output)?$/.test(id));
        const w=(n.widgets||[]).find(w=>w.name==='image' && typeof w.value==='string' && !linked(n,w));
        if(native && w && w.value && !/^none$/i.test(w.value)) {
            const file=selectedInputFile(w.value,nodeIdentity(n).includes('loadimageoutput')?'output':'input');
            if(file) { const url=imageUrl(file); if(url){result.push({url,label:`${title(n)} · ${file.filename}`,nodeId:String(n.id)});continue;} }
        }
        if(own.length) result.push(...own);
        else if(Array.isArray(n.imgs)) for(const im of n.imgs) {
            // Only reuse native server image URLs; do not fetch arbitrary URLs from node data.
            try { const url=new URL(im.src,document.baseURI); if(url.origin===location.origin && /\/view$/.test(url.pathname) && resultMediaKind({filename:url.searchParams.get('filename')||''},'images')==='image') result.push({url:url.href,label:title(n),nodeId:String(n.id)}); } catch {}
        }
    }
    // Input-typed results from otherwise unknown custom nodes still belong in Input images.
    for(const item of reported) if(!nodes(g).some(n=>String(n.id)===item.nodeId && isInputImage(n,{}))) result.push(item);
    return result.slice(-100);
}
// A modal dialog is in the browser top layer; changing z-index on the native
// toast outside it cannot make the toast visible. Temporarily host only the
// native viewport inside Studio, retaining the original DOM/events/timers.
const TOAST_HOST_SELECTOR='[data-testid="toast-viewport"],.p-toast';
class NativeToastBridge {
    constructor(root){
        this.root=root;this.hosts=new Map();
        const Observer=window.MutationObserver;
        if(typeof Observer==='function'){
            this.observer=new Observer(records=>{
                if(records.some(m=>!this.root.contains(m.target))||[...this.hosts.keys()].some(h=>!h.isConnected))this.sync();
            });
            this.observer.observe(document.body,{childList:true,subtree:true});
        }
        this.sync();
    }
    sync(){
        if(!this.root.open||!this.root.isConnected||this.root.inert)return;
        for(const [host,anchor] of this.hosts){
            if(!host.isConnected||!this.root.contains(host)){host.classList.remove('vs-native-toast-host');anchor.remove();this.hosts.delete(host);}
        }
        for(const host of document.querySelectorAll(TOAST_HOST_SELECTOR)){
            if(this.root.contains(host)||host.closest('#'+ID)||!host.parentNode)continue;
            // Do not take a nested duplicate when a native host wraps another.
            if(host.parentElement?.closest(TOAST_HOST_SELECTOR))continue;
            const anchor=document.createComment('vicnodes-studio-native-toast');
            host.parentNode.insertBefore(anchor,host);this.hosts.set(host,anchor);
            host.classList.add('vs-native-toast-host');this.root.append(host);
        }
    }
    close(){
        this.observer?.disconnect();
        for(const [host,anchor] of this.hosts){
            host.classList.remove('vs-native-toast-host');
            if(this.root.contains(host)&&anchor.isConnected)anchor.parentNode.insertBefore(host,anchor);
            anchor.remove();
        }
        this.hosts.clear();
    }
}
// Native modal detection: only new or newly visible overlays, not pre-existing canvas UI.
function visibleOverlay(e) {
    if(!e.isConnected || e.hidden || e.id===ID || e.closest?.('#'+ID) || e.closest?.('.vs-return-native') || e.closest?.(TOAST_HOST_SELECTOR)) return false;
    const style=getComputedStyle(e), r=e.getBoundingClientRect();
    return style.display!=='none' && style.visibility!=='hidden' && style.opacity!=='0' && r.width>20 && r.height>20;
}
function nativeOverlays() {
    const candidates=new Set(document.querySelectorAll('dialog[open], [role=dialog], [aria-modal=true], [class*=modal i], [class*=overlay i], [class*=dialog i], [class*=popup i], [class*=editor i]'));
    for(const e of document.body.children) {
        if(e.id===ID || e.classList.contains('vs-return-native')) continue;
        const style=getComputedStyle(e);
        if(['fixed','absolute'].includes(style.position) && (Number(style.zIndex)>=100 || style.position==='fixed')) candidates.add(e);
    }
    return [...candidates].filter(e=>visibleOverlay(e) && !['INPUT','TEXTAREA','CANVAS','BUTTON'].includes(e.tagName));
}


// Open the native Settings command without recreating its controls or exposing
// the canvas. Demote only the existing Studio modal while Settings is visible;
// preserve the same DOM, graph, filters, presets, status and live job.
function settingsLogo(view){
    const b=el('button','vs-logo','V');b.type='button';b.title='Open ComfyUI Settings';b.setAttribute('aria-label','Open ComfyUI Settings');b.setAttribute('aria-haspopup','dialog');
    b.addEventListener('click',()=>openNativeSettings(view));return b;
}
function settingsMessage(view,text){if(!view.closed)view.message(text,view instanceof Studio?true:'error');}
function stopSettingsHandoff(view,resume=true,error=null){
    const h=view.settingsHandoff;if(!h)return;
    view.settingsHandoff=null;clearInterval(h.timer);
    for(const node of h.promoted)node.classList.remove('vs-native-front');
    view.root.classList.remove('vs-handoff','vs-settings-handoff');view.root.inert=false;view.suspended=false;
    if(!resume||view.closed)return;
    if(view instanceof Studio&&!view.alive()){view.close();return;}
    try{
        if(view.root.open)view.root.close();
        view.root.showModal();
        if(view instanceof Studio){
            view.toastBridge??=new NativeToastBridge(view.root);
            view.tick();view.renderFlow(executionViews.get(view.path));
        }
        if(h.focus?.isConnected)h.focus.focus({preventScroll:true});
    }catch(e){view.close();notifyLibraryError(e);return;}
    if(error)settingsMessage(view,error);
}
function openNativeSettings(view){
    if(view.closed||view.suspended||view.settingsHandoff||view.busy||view.presetBusy||view.refreshingModels||view.memoryRequest||view.executionPending||view.dropping||switching||view.builder?.open||view.dropDialog?.open||view.viewer?.open)return;
    const action=nativeCommandAction('Comfy.ShowSettingsDialog');
    if(!action){settingsMessage(view,'Native Settings unavailable on this frontend.');return;}
    const before=new Set(nativeOverlays()),focus=document.activeElement;
    const h={before,focus,promoted:new Set(),seen:false,quietAt:0,started:performance.now(),timer:null};
    view.settingsHandoff=h;view.suspended=true;for(const v of view.root.querySelectorAll('video'))pauseVideo(v);
    try{
        view.toastBridge?.close();if(view instanceof Studio)view.toastBridge=null;
        view.root.close();view.root.classList.add('vs-handoff','vs-settings-handoff');view.root.show();view.root.inert=true;
        const check=()=>{
            if(view.settingsHandoff!==h)return;
            if(view.closed||(view instanceof Studio&&!view.alive())){view.close();return;}
            const overlays=nativeOverlays().filter(e=>!before.has(e));
            if(overlays.length){
                h.seen=true;h.quietAt=0;
                for(const e of overlays.filter(node=>!overlays.some(outer=>outer!==node&&outer.contains(node)))){
                    if(e.tagName==='DIALOG'&&e.matches(':modal'))continue;
                    if(!e.classList.contains('vs-native-front')){e.classList.add('vs-native-front');h.promoted.add(e);}
                }
                return;
            }
            if(h.seen){
                if(!h.quietAt)h.quietAt=performance.now();
                if(performance.now()-h.quietAt>=180)stopSettingsHandoff(view);
            }else if(performance.now()-h.started>=5000)stopSettingsHandoff(view,true,'Could not open native Settings.');
        };
        h.timer=setInterval(check,100);
        // Invoke under the logo click gesture. A rejected command must restore
        // the existing modal, not strand the user on the Workflow canvas.
        const result=action();
        if(result===false)stopSettingsHandoff(view,true,'Could not open native Settings.');
        else if(result&&typeof result.then==='function')result.then(value=>{if(view.settingsHandoff===h&&value===false)stopSettingsHandoff(view,true,'Could not open native Settings.');}).catch(()=>{if(view.settingsHandoff===h)stopSettingsHandoff(view,true,'Could not open native Settings.');});
        check();
    }catch(e){console.warn('[VicNodes Studio] Settings command failed',e);stopSettingsHandoff(view,true,'Could not open native Settings.');}
}

const resultSessions = new WeakMap();
function resultSession(g,path) {
    let byPath=resultSessions.get(g); if(!byPath){byPath=new Map();resultSessions.set(g,byPath);}
    if(!byPath.has(path)) byPath.set(path,{groups:[],snapshot:new Map(),seq:0});
    return byPath.get(path);
}
const resultKey=i=>`${i.nodeId}|${i.url}|${i.filename||i.label}`;
function fitNode(n) {
    const c=app.canvas;if(!c)return;
    try {
        if(typeof c.selectItems==='function')c.selectItems([n]);
        else {c.deselectAllNodes?.();c.selectNode?.(n);}
        if(typeof c.fitViewToSelectionAnimated==='function') {c.fitViewToSelectionAnimated();return;}
        const command=app.extensionManager?.command;
        if(typeof command?.execute==='function') {Promise.resolve(command.execute('Comfy.Canvas.FitView')).catch(()=>c.centerOnNode?.(n));return;}
        const ds=c.ds, element=c.canvas || ds?.element;
        if(ds&&element&&n.pos&&n.size) {
            const w=element.clientWidth||element.width,h=element.clientHeight||element.height;
            const scale=Math.min(1.5,Math.max(ds.min_scale||0.1,Math.min(ds.max_scale||4,(w-100)/Math.max(1,n.size[0]),(h-100)/Math.max(1,n.size[1]+30))));
            ds.scale=scale;ds.offset[0]=w/(2*scale)-n.pos[0]-n.size[0]/2;ds.offset[1]=h/(2*scale)-n.pos[1]-n.size[1]/2;c.setDirty?.(true,true);
        } else c.centerOnNode?.(n);
    }catch{c.centerOnNode?.(n);}
}

// Studio presentation records live in the native per-user userdata directory.
// No changes to graph serialization or Workflow files; temporary imports inherit by UUID.
const LAYOUT_PREFIX='vicnodes.studio.layout.v1:', COVER_PREFIX='vicnodes.studio.cover.v1:';
const BUILDER_DIR='studio_builder';
const records=new Map(), recordSizes=new Map(), temporaryLayouts=new Map(), temporaryCovers=new Map(), importedIdentity=new WeakMap(), importedLayouts=new WeakMap();
let storageReady=false, storageTask=null, storageError=null;
const nodeKey=n=>JSON.stringify([String(n.id),String(n.comfyClass||n.type||'')]);
const defaultLayout=()=>({sections:[GROUPS[6],...GROUPS.slice(0,6)].map(name=>({id:name,name})),nodes:{},order:[]});
const cloneData=v=>JSON.parse(JSON.stringify(v));
function persistentPath(path){return typeof path==='string'&&/\.json$/i.test(path)&&!list(workspace()?.openWorkflows).some(w=>workflowPath(w)===path&&w.isTemporary);}
function validLayout(v){return !!(v&&Array.isArray(v.sections)&&v.nodes&&typeof v.nodes==='object'&&Array.isArray(v.order));}
function uuid(v){return typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)&&v!=='00000000-0000-0000-0000-000000000000'?v.toLowerCase():null;}
function identityOf(g){if(typeof g==='string'){try{g=JSON.parse(g);}catch{return {uuid:null,shape:null};}}if(!g)return {uuid:null,shape:null};const id=uuid(g.id);const ns=nodes(g);return {uuid:id,shape:ns.length?JSON.stringify(ns.map(n=>[String(n.id),String(n.type||n.comfyClass||'')]).sort((a,b)=>a[0].localeCompare(b[0])||a[1].localeCompare(b[1]))):null};}
function serializedIdentity(g){try{return identityOf(g?.serialize?.());}catch{return {uuid:null,shape:null};}}
function nativeIdentity(path){const w=path===activePath()?workspace()?.activeWorkflow:list(workspace()?.openWorkflows).find(w=>workflowPath(w)===path);const live=identityOf(path===activePath()?graph():w?.graph),saved=identityOf(w?.activeState),serial=live.uuid?{uuid:null,shape:null}:serializedIdentity(path===activePath()?graph():w?.graph);return {uuid:live.uuid||serial.uuid||saved.uuid,shape:live.shape||serial.shape||saved.shape};}
// Read the original PNG workflow metadata before native import can replace its UUID.
// Only inspect bounded text chunks. Never alter the image or the graph.
function imageIdentity(metadata){
    try{return identityOf(metadata?.workflow);}catch{return {uuid:null,shape:null};}
}
function embeddedLayout(metadata,shape){
    return layoutSnapshotFromMetadata(metadata,imageIdentity(metadata).shape,shape);
}
function installImportIdentity(){
    const original=app.handleFile;
    if(typeof original!=='function'||original.vsIdentityBridge)return;
    const wrapped=async function(file,...args){
        if(current?.alive()&&!current.suspended&&!current.builder?.open&&!switching&&(args[0]==='file_drop'||args[0]==null))return chooseDroppedFiles(current,[file],args[1]?.altHeld,args);
        const metadata=await readPngMetadata(file),source=imageIdentity(metadata);
        const before=workspace()?.activeWorkflow,oldGraph=graph(),oldNode=nodes(oldGraph)[0];
        const result=await original.call(this,file,...args);
        const w=workspace()?.activeWorkflow,path=activePath();
        if(result!==false&&w&&(before!==w||oldGraph!==graph()||oldNode!==nodes(graph())[0])){
            importedLayouts.delete(w);importedIdentity.delete(w);
            const live=nativeIdentity(path);
            if(source.shape&&source.shape===live.shape){
                if(!persistentPath(path))importedIdentity.set(w,source);
                const snapshot=embeddedLayout(metadata,live.shape);
                if(snapshot)importedLayouts.set(w,{snapshot,filename:String(file?.name||'')});
            }
        }
        return result;
    };
    wrapped.vsIdentityBridge=true;app.handleFile=wrapped;
}
// Add metadata at the final native request boundary, not to the live graph.
// Scope to an active Studio Workflow and verify the serialized inventory and UUID.
// Native queue validation, batch count, seed handling and caching remain untouched.
function installLayoutMetadata(){
    const original=api?.fetchApi;
    if(typeof original!=='function'||original.vsLayoutMetadataBridge)return;
    const wrapped=function(route,options,...rest){
        let acceptedOwner=null;
        try{
            const studio=current?.alive()&&!current.suspended&&!switching?current:null;
            const owner=pendingSubmission||studio&&{path:studio.path,graph:studio.g};
            if(owner&&owner.path===activePath()&&owner.graph===graph()&&['/prompt','/api/prompt'].includes(route)&&String(options?.method).toUpperCase()==='POST'&&typeof options.body==='string'){
                const body=JSON.parse(options.body),serialized=identityOf(body?.extra_data?.extra_pnginfo?.workflow),live=nativeIdentity(owner.path);
                if(serialized.shape&&serialized.shape===live.shape&&(!serialized.uuid||!live.uuid||serialized.uuid===live.uuid)){
                    acceptedOwner=owner.path;
                    const snapshot=createLayoutSnapshot(serialized.shape,readLayout(owner.path));
                    const enriched=attachLayoutSnapshot(body,snapshot);
                    if(enriched!==body)options={...options,body:JSON.stringify(enriched)};
                }
            }
        }catch(e){console.debug('[VicNodes Studio] layout metadata unavailable; continuing native queue',e);}
        const response=original.call(this,route,options,...rest);
        // Read a clone only, so batch/auto-queue responses are owned by their
        // actual accepted IDs without consuming or changing the native response.
        if(acceptedOwner)void Promise.resolve(response).then(async r=>{
            if(r?.ok&&typeof r.clone==='function'){
                const id=queueJobId(await r.clone().json());if(id)rememberQueueOwner(id,acceptedOwner);
            }
        }).catch(()=>{});
        return response;
    };
    wrapped.vsLayoutMetadataBridge=true;
    try{api.fetchApi=wrapped;}catch(e){console.debug('[VicNodes Studio] native metadata bridge unavailable',e);}
}

function activeIdentity(path){const live=nativeIdentity(path),w=path===activePath()?workspace()?.activeWorkflow:list(workspace()?.openWorkflows).find(w=>workflowPath(w)===path);const source=w&&importedIdentity.get(w);return !persistentPath(path)&&source?.uuid&&source.shape===live.shape?source:live;}
function recordName(path){let a=2166136261,b=0x9e3779b9;for(const c of path){const n=c.codePointAt(0);a=Math.imul(a^n,16777619);b=Math.imul(b^n,2246822519);}const slug=path.split('/').pop().replace(/\.json$/i,'').replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,60)||'workflow';return `${slug}-${(a>>>0).toString(16).padStart(8,'0')}${(b>>>0).toString(16).padStart(8,'0')}.studio.json`;}
function storageURL(name){return '/userdata/'+encodeURIComponent(BUILDER_DIR+'/'+name);}
async function nativeFetch(url,options){if(typeof api?.fetchApi!=='function')throw Error('Native user storage API is unavailable.');return api.fetchApi(url,options);}
const MAX_PRESETS=50;
// Applied preset identity is transient, scoped to the native open Workflow.
// Saving/selecting a preset does not imply it was applied to the live graph.
const appliedPresets=new WeakMap();
function presetFingerprint(preset){
    const byText=(a,b)=>a<b?-1:a>b?1:0;
    return JSON.stringify(preset.nodes.map(n=>[n.key,n.mode??null,n.widgets.map(w=>[w.name,w.kind,w.value]).sort((a,b)=>byText(a[0],b[0]))]).sort((a,b)=>byText(a[0],b[0])));
}
function validPreset(p){return !!(p&&typeof p.name==='string'&&p.name.length>0&&p.name.length<=80&&Array.isArray(p.nodes)&&p.nodes.length<=10000&&p.nodes.every(n=>n&&typeof n.key==='string'&&Array.isArray(n.widgets)&&n.widgets.every(w=>w&&typeof w.name==='string'&&typeof w.kind==='string'&&scalar(w.value))&&(n.mode==null||[0,2,4].includes(n.mode))));}
function readPresets(path){return cloneData((Array.isArray(records.get(path)?.presets)?records.get(path).presets:[]).filter(validPreset));}
async function writePresets(path,presets){if(!persistentPath(path))throw Error('Save the Workflow JSON before saving a preset.');if(!Array.isArray(presets)||presets.length>MAX_PRESETS||!presets.every(validPreset))throw Error('Invalid or too many presets.');return saveRecord(path,{presets:cloneData(presets)});}
// Preset snapshots contain scalar values and modes only, not Builder ordering or graph topology.
function capturePreset(g,name){
    return {name,nodes:nodes(g).filter(n=>!n.isVirtualNode&&!noteKind(n)).map(n=>({key:nodeKey(n),mode:nativeMode(n)?n.mode:null,widgets:(n.widgets||[]).flatMap(w=>{const k=kind(n,w);return k&&scalar(w.value)&&n.widgets.filter(x=>x.name===w.name).length===1?[{name:w.name,kind:k,value:w.value}]:[];})})).filter(n=>n.mode!=null||n.widgets.length)};
}
// Restore from the persisted Workflow JSON without configuring/reloading its
// graph. Modern LiteGraph saves named values as well as positional values;
// for legacy files use only a width-matched native serializable widget list.
function savedWorkflowPreset(g,saved){
    if(!saved||!Array.isArray(saved.nodes))throw Error('Saved file is not an editable Workflow JSON.');
    const byKey=new Map(saved.nodes.filter(n=>n&&n.id!=null&&typeof n.type==='string').map(n=>[JSON.stringify([String(n.id),n.type]),n]));
    const result={name:'Saved Workflow',nodes:[]};let skipped=0;
    for(const n of nodes(g)){
        if(n.isVirtualNode||noteKind(n))continue;
        const old=byKey.get(JSON.stringify([String(n.id),String(n.type||n.comfyClass||'')]))??byKey.get(nodeKey(n));
        if(!old){skipped+=(n.widgets||[]).filter(w=>kind(n,w)).length+(nativeMode(n)?1:0);continue;}
        const ws=(n.widgets||[]).filter(w=>w.serialize!==false&&(w.serialize!==undefined||w.options?.serialize!==false));
        const named=old.widgets_values_named&&typeof old.widgets_values_named==='object'&&!Array.isArray(old.widgets_values_named)?old.widgets_values_named:null;
        const positional=Array.isArray(old.widgets_values)&&old.widgets_values.length===ws.length?old.widgets_values:null;
        const restoredMode=!Object.hasOwn(old,'mode')?0:typeof old.mode==='string'&&/^[024]$/.test(old.mode)?Number(old.mode):old.mode;
        const entry={key:nodeKey(n),mode:nativeMode(n)&&[0,2,4].includes(restoredMode)?restoredMode:null,widgets:[]};
        if(nativeMode(n)&&entry.mode==null)skipped++;
        for(let index=0;index<ws.length;index++){
            const w=ws[index],k=kind(n,w);
            if(!k)continue;
            if((n.widgets||[]).filter(x=>x.name===w.name).length!==1||(Array.isArray(old.inputs)&&old.inputs.some(i=>i&&(i.name===w.name||i.widget?.name===w.name)&&i.link!=null))){skipped++;continue;}
            // Named values win, even when widget order has changed. A missing
            // name in a named snapshot is never guessed from another slot.
            const value=named?(Object.hasOwn(named,w.name)?named[w.name]:undefined):positional?.[index];
            if(!scalar(value)){skipped++;continue;}
            entry.widgets.push({name:w.name,kind:k,value});
        }
        if(entry.mode!=null||entry.widgets.length)result.nodes.push(entry);
    }
    return {preset:result,skipped};
}
async function savedWorkflowData(path){
    if(!persistentPath(path)||!safeWorkflowPath(path))throw Error('Save the Workflow JSON first.');
    const response=await nativeFetch('/userdata/'+encodeURIComponent(path),{cache:'no-store'});
    if(!response.ok)throw Error('Could not read saved Workflow ('+response.status+').');
    return response.json();
}
function presetValueValid(n,w,k,v){
    if(kind(n,w)!==k||!scalar(v))return false;
    if(k==='combo')return !!choices(w,n)?.some(x=>same(x,v));
    if(k==='bool')return typeof v==='boolean';
    if(k==='number')return typeof v==='number'&&Number.isFinite(v)&&(!Number.isFinite(w.options?.min)||v>=w.options.min)&&(!Number.isFinite(w.options?.max)||v<=w.options.max)&&(!(/^(seed|noise_seed)$/.test(w.name)||w.type==='int'||w.options?.precision===0)||Number.isSafeInteger(v));
    return typeof v==='string';
}
async function applyPreset(g,preset,alive){
    let applied=0,skipped=0,failed=0;const byKey=new Map(nodes(g).map(n=>[nodeKey(n),n]));
    g.beforeChange?.();
    try{
        for(const entry of preset.nodes){
            if(!alive())break;
            const n=byKey.get(entry.key);
            if(!n||!nodes(g).includes(n)){skipped+=entry.widgets.length+(entry.mode!=null?1:0);continue;}
            if(entry.mode!=null&&nativeMode(n)&&n.mode!==entry.mode){try{if(typeof n.changeMode==='function')n.changeMode(entry.mode);else n.mode=entry.mode;applied++;}catch{failed++;}}
            for(const saved of entry.widgets){
                if(!alive())break;
                const matching=(n.widgets||[]).filter(w=>w.name===saved.name),w=matching[0];
                if(matching.length!==1||!presetValueValid(n,w,saved.kind,saved.value)){skipped++;continue;}
                if(same(w.value,saved.value))continue;
                const old=w.value;
                try{w.value=saved.value;syncTextElement(w,saved.value);await w.callback?.call(w,saved.value,app.canvas,n,[0,0],undefined);applied++;}
                catch(e){failed++;try{w.value=old;syncTextElement(w,old);}catch{}console.warn('[VicNodes Studio] preset widget callback failed',e);}
            }
        }
    }finally{g.afterChange?.();g.change?.();app.canvas?.setDirty?.(true,true);}
    return {applied,skipped,failed};
}
function checkedRecord(r,name){return !!(r&&r.version===1&&typeof r.path==='string'&&recordName(r.path)===name&&(r.layout===null||validLayout(r.layout))&&(r.cover===null||typeof r.cover==='string'&&r.cover.startsWith('data:image/jpeg;base64,')));}
function inheritedRecord(path){const identity=activeIdentity(path);if(!identity.uuid)return null;const matches=[...records.values()].filter(r=>r.uuid===identity.uuid||r.runtimeUuid===identity.uuid);if(matches.length===1)return matches[0];const exact=matches.filter(r=>identity.shape&&r.shape===identity.shape);return exact.length===1?exact[0]:null;}
function lookupRecord(path){return (persistentPath(path)?records.get(path):null)||inheritedRecord(path);}
function legacy(path,prefix){try{return localStorage.getItem(prefix+path);}catch{return null;}}
function readLayout(path){if(!persistentPath(path)&&temporaryLayouts.has(path))return cloneData(temporaryLayouts.get(path));const r=lookupRecord(path);if(r)return r.layout?cloneData(r.layout):defaultLayout();if(persistentPath(path)){try{const v=JSON.parse(legacy(path,LAYOUT_PREFIX));if(validLayout(v))return v;}catch{}}return defaultLayout();}
function readCover(path){if(!persistentPath(path))return temporaryCovers.get(path)??null;const r=records.get(path);return r?r.cover:legacy(path,COVER_PREFIX);}
async function identityFor(path){const live=nativeIdentity(path);if(!persistentPath(path))return live;try{const res=await nativeFetch('/userdata/'+encodeURIComponent(path));if(res.ok){const saved=identityOf(await res.json());return {uuid:saved.uuid||live.uuid,shape:live.shape||saved.shape};}}catch{}return live;}
const recordWrites=new Map();
async function saveRecord(path,changes){if(!storageReady)await loadBuilderStorage();if(!storageReady)throw Error(storageError||'Server storage unavailable.');const previous=recordWrites.get(path)||Promise.resolve();const task=previous.catch(()=>{}).then(()=>saveRecordNow(path,changes));recordWrites.set(path,task);try{return await task;}finally{if(recordWrites.get(path)===task)recordWrites.delete(path);}}
async function saveRecordNow(path,changes){const own=records.get(path),base=own||inheritedRecord(path),identity=await identityFor(path);const r={version:1,path,uuid:identity.uuid||own?.uuid||null,runtimeUuid:nativeIdentity(path).uuid||own?.runtimeUuid||null,shape:identity.shape||own?.shape||null,layout:base?.layout??null,cover:own?.cover??null,presets:own?.presets??[],...changes,updatedAt:new Date().toISOString()};const name=recordName(path);const conflict=[...records.values()].find(other=>other.path!==path&&recordName(other.path)===name);if(conflict)throw Error('Builder file identity collision.');const payload=JSON.stringify(r);if(payload.length>16*1024*1024)throw Error('Builder profile exceeds 16 MB.');const res=await nativeFetch(storageURL(name),{method:'POST',body:payload,headers:{'Content-Type':'application/json'}});if(!res.ok)throw Error('Server save failed ('+res.status+').');records.set(path,r);recordSizes.set(path,new TextEncoder().encode(payload).byteLength);return r;}
async function writeLayout(path,draft){if(persistentPath(path))await saveRecord(path,{layout:cloneData(draft)});else temporaryLayouts.set(path,cloneData(draft));}
async function writeCover(path,value){if(persistentPath(path)){if(value===null&&!records.has(path)&&!legacy(path,COVER_PREFIX))return;await saveRecord(path,{cover:value});}else temporaryCovers.set(path,value);}
async function loadBuilderStorage(force=false){if(storageTask)return storageTask;if(storageReady&&!force)return;storageTask=(async()=>{try{const response=await nativeFetch('/userdata?dir='+BUILDER_DIR+'&recurse=false');if(!response.ok&&response.status!==404)throw Error('Builder storage listing failed ('+response.status+').');const names=response.status===404?[]:await response.json();if(!Array.isArray(names))throw Error('Invalid Builder storage listing.');const next=new Map(),nextSizes=new Map();for(const name of names){if(typeof name!=='string'||!/^[-a-zA-Z0-9_]+\.studio\.json$/.test(name))continue;const res=await nativeFetch(storageURL(name));if(!res.ok)throw Error('Could not read '+name+' ('+res.status+').');let r,bytes=null;try{if(typeof res.arrayBuffer==='function'){const raw=await res.arrayBuffer();bytes=raw.byteLength;r=JSON.parse(new TextDecoder().decode(raw));}else r=await res.json();}catch{console.warn('[VicNodes Studio] Invalid Builder JSON:',name);continue;}if(checkedRecord(r,name)){next.set(r.path,r);if(bytes!=null)nextSizes.set(r.path,bytes);}else console.warn('[VicNodes Studio] Invalid Builder record:',name);}records.clear();recordSizes.clear();for(const [k,v] of next)records.set(k,v);for(const [k,v] of nextSizes)recordSizes.set(k,v);storageReady=true;storageError=null;
        // Migrate v0.4.0 only after server storage is available. Never remove browser data until a successful write (or an existing server record).
        const paths=new Set();try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);for(const prefix of [LAYOUT_PREFIX,COVER_PREFIX])if(k?.startsWith(prefix))paths.add(k.slice(prefix.length));}}catch{}
        for(const path of paths){if(!persistentPath(path))continue;try{if(!records.has(path)){let layout=null;try{const v=JSON.parse(legacy(path,LAYOUT_PREFIX));if(validLayout(v))layout=v;}catch{}const cover=legacy(path,COVER_PREFIX);if(!layout&&!cover)continue;await saveRecord(path,{layout,cover:cover?.startsWith('data:image/jpeg;base64,')?cover:null});}localStorage.removeItem(LAYOUT_PREFIX+path);localStorage.removeItem(COVER_PREFIX+path);}catch(e){console.warn('[VicNodes Studio] Migration retained browser copy:',path,e);}}
    }catch(e){storageReady=false;storageError=String(e.message||e);console.warn('[VicNodes Studio]',storageError);}})();try{await storageTask;}finally{storageTask=null;}}
async function deleteRecord(path){await recordWrites.get(path)?.catch(()=>{});const r=records.get(path);if(!r)return;const res=await nativeFetch(storageURL(recordName(path)),{method:'DELETE'});if(!res.ok&&res.status!==404)throw Error('Delete failed ('+res.status+').');records.delete(path);recordSizes.delete(path);try{localStorage.removeItem(LAYOUT_PREFIX+path);localStorage.removeItem(COVER_PREFIX+path);}catch{}}
const CANVAS_SECTION='Workflow Groups';
function layoutSections(layout,hasGroups=false){
    const out=[],used=new Set(),saved=layout.sections||[];
    const extra=hasGroups&&!saved.some(x=>x?.id===CANVAS_SECTION)?[{id:CANVAS_SECTION,name:CANVAS_SECTION}]:[];
    for(const x of [...extra,...saved,...defaultLayout().sections]){
        if(!x||typeof x.id!=='string'||used.has(x.id)||x.id===CANVAS_SECTION&&!hasGroups)continue;
        used.add(x.id);out.push({id:x.id,name:String(x.name||x.id)});
    }
    return out;
}
function groupFor(item,cfg,sections){return sections.some(x=>x.id===cfg.section)?cfg.section:item.canvasGroup?CANVAS_SECTION:section(item.n);}
function builderLabel(item,name){return (name||title(item.n))+(item.canvasGroup?' · Group':' · #'+item.n.id);}
const orderIndex=(order,key)=>{const i=order.indexOf(key);return i===-1?Number.MAX_SAFE_INTEGER:i;};
// Sort only group positions among siblings. Do not reorder section headers,
// node rows, child membership, or the actual Workflow graph.
const GROUP_SORT_OPTIONS=[
    ['alpha-asc','Alphabetical (A–Z)'],['alpha-desc','Alphabetical (Z–A)'],
    ['natural-asc','Alphanumeric (1, 2, 10)'],['natural-desc','Alphanumeric (10, 2, 1)'],
    ['canvas','Original Workflow order']
];
function sortedGroupOrder(inventory,layout,mode){
    if(!GROUP_SORT_OPTIONS.some(([id])=>id===mode))return [...layout.order];
    const ordered=[...inventory].sort((a,b)=>orderIndex(layout.order,a.key)-orderIndex(layout.order,b.key));
    const keys=ordered.map(i=>i.key),partitions=new Map(),nativeOrder=new Map(inventory.map((i,index)=>[i.key,index]));
    for(const [index,item] of ordered.entries()){
        if(!item.canvasGroup)continue;
        const bucket=item.parentKey?JSON.stringify(['parent',item.parentKey]):JSON.stringify(['section',groupFor(item,layout.nodes[item.key]||{},layout.sections)]);
        if(!partitions.has(bucket))partitions.set(bucket,[]);
        partitions.get(bucket).push({index,item});
    }
    const collator=new Intl.Collator(undefined,{numeric:mode.startsWith('natural'),sensitivity:'base'});
    const label=item=>String(layout.nodes[item.key]?.name||title(item.n));
    const direction=mode.endsWith('-desc')?-1:1;
    for(const entries of partitions.values()){
        const sorted=[...entries].sort((a,b)=>mode==='canvas'?nativeOrder.get(a.item.key)-nativeOrder.get(b.item.key):direction*collator.compare(label(a.item),label(b.item)));
        for(let i=0;i<entries.length;i++)keys[entries[i].index]=sorted[i].item.key;
    }
    // Retain entries from older saved layouts even while nodes/groups are absent.
    return [...new Set([...keys,...layout.order])];
}
function groupOpenDefault(mode,cfg){return mode!==4&&cfg.expanded!==false;}
function groupOpenState(mode,cfg,previous,priorOpen){
    if(previous&&previous.mode!==mode){
        if(mode===4)return false;
        if(previous.mode===4||mode===0)return true;
    }
    return priorOpen??groupOpenDefault(mode,cfg);
}

function builderInventory(g,canvasGroups=discoverCanvasGroups(g),errorIds=new Set()){
    const memberships=new Map();
    for(const item of canvasGroups)for(const n of item.visualMembers){if(!memberships.has(n))memberships.set(n,[]);memberships.get(n).push(item);}
    const out=canvasGroups.map(item=>({key:item.key,n:{id:item.key,title:item.label,type:'Canvas Group'},canvasGroup:item,parentKey:item.parentKey,fields:[],actions:[],connections:[],exec:item.members.length?[canvasGroupField(item)]:[]}));
    for(const n of nodes(g)){
        const widgets=Array.isArray(n.widgets)?n.widgets:[],fields=editableWidgetOrder(n,widgets).map(w=>[w,kind(n,w)]).filter(([,k])=>k);
        const adapter=adapterFor(n),actions=actionWidgets(n,adapter),connections=connectedInputs(n,g).filter(({i})=>/prompt|positive|negative|^text$|string/i.test(i.name)||i.widget||widgets.some(w=>w.name===i.name));
        const memberGroups=(memberships.get(n)||[]).sort((a,b)=>b.depth-a.depth||a.area-b.area||a.visualMembers.length-b.visualMembers.length||a.key.localeCompare(b.key)),parentKey=memberGroups[0]?.key??null,exec=executionFields(n);
        const note=noteKind(n);
        if(errorIds.has(String(n.id))||note||fields.length||actions.length||adapter?.actions||connections.length||isInputImage(n,{})||executionController(n)||inactive(n)&&nativeMode(n)||parentKey&&nativeMode(n))out.push({key:nodeKey(n),n,fields,adapter,actions,connections,exec,memberGroups,parentKey,note});
    }
    return out;
}
async function thumbnailData(blob){if(!blob||blob.size>40*1024*1024)throw Error('Choose an image smaller than 40 MB.');const url=URL.createObjectURL(blob);try{const img=new Image();img.src=url;await img.decode();const scale=Math.min(1,640/Math.max(img.naturalWidth,img.naturalHeight));const c=el('canvas');c.width=Math.max(1,Math.round(img.naturalWidth*scale));c.height=Math.max(1,Math.round(img.naturalHeight*scale));const ctx=c.getContext('2d');ctx.fillStyle='#101216';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);return c.toDataURL('image/jpeg',.82);}finally{URL.revokeObjectURL(url);}}
function childDialog(root,cls,label){const d=el('dialog',cls);d.setAttribute('aria-label',label);d.addEventListener('keydown',e=>e.stopPropagation());d.addEventListener('keyup',e=>e.stopPropagation());d.addEventListener('dragover',e=>{if(fileDrag(e)){e.preventDefault();e.stopPropagation();}});d.addEventListener('drop',e=>{if(fileDrag(e)){e.preventDefault();e.stopPropagation();}});d.addEventListener('cancel',e=>{e.preventDefault();e.stopPropagation();d.close();});d.addEventListener('close',()=>d.remove());root.append(d);return d;}
function chooseCover(root,path,selected,onSaved){const d=childDialog(root,'vs-cover-dialog','Workflow Cover');const h=el('div','vs-builder-head');h.append(el('h2','','Workflow Cover'),button('Close',()=>d.close()));const body=el('div','vs-cover-body'),preview=el('img','vs-cover-preview');preview.alt='Workflow cover';const old=readCover(path);preview.hidden=!old;if(old)preview.src=old;const status=el('p','vs-summary','Choose a custom image. Saved Workflows use native server storage.');const file=el('input','vs-input');file.type='file';file.accept='image/*';file.setAttribute('aria-label','Upload Cover');const use=button('Use Current Output',async()=>{try{use.disabled=true;const r=await fetch(selected.url);if(!r.ok)throw Error('Output image unavailable.');await save(await r.blob());}catch(e){status.textContent=e.message;}finally{use.disabled=false;}});use.disabled=!selected||selected.mediaKind==='video';async function save(blob){const data=await thumbnailData(blob);if(!d.open)return;await writeCover(path,data);preview.src=data;preview.hidden=false;status.textContent=persistentPath(path)?'Cover saved.':'Cover saved for this session.';onSaved?.();}file.addEventListener('change',async()=>{if(!file.files?.[0])return;try{await save(file.files[0]);}catch(e){status.textContent='Could not save cover: '+e.message;}});body.append(preview,status,file,use,button('Remove Cover',async()=>{try{await writeCover(path,null);preview.removeAttribute('src');preview.hidden=true;status.textContent='Custom cover removed.';onSaved?.();}catch(e){status.textContent=e.message;}}));d.append(h,body);d.showModal();return d;}
function makeBuilder(studio){
    const d=childDialog(studio.root,'vs-builder','Studio Builder');let draft=readLayout(studio.path);const inventory=builderInventory(studio.g),hasGroups=inventory.some(i=>i.canvasGroup);draft.sections=layoutSections(draft,hasGroups);let selected=null, dragging=null;
    const head=el('div','vs-builder-head'),heading=el('div');heading.append(el('div','vs-kicker','STUDIO BUILDER'),el('h2','','Customize Workflow'));const actions=el('div','vs-builder-actions');
    const status=el('p','vs-summary','Changes affect Studio presentation only. Save Layout to apply.');
    const save=button('Save Layout',async()=>{if(!studio.alive()){status.textContent='Workflow changed. Reopen Builder.';return;}try{save.disabled=true;await writeLayout(studio.path,draft);if(d.open)d.close();if(studio.alive()){studio.rebuild();studio.message(persistentPath(studio.path)?'Studio layout saved':'Session layout saved · save the Workflow JSON before persisting a new profile');}}catch(e){status.textContent='Could not save layout: '+e.message;}finally{save.disabled=false;}},'vs-primary');
    actions.append(button('Load Saved Layout',()=>{
        const picker=childDialog(d,'vs-cover-dialog','Load Saved Layout'),h=el('div','vs-builder-head'),box=el('div','vs-cover-body');
        h.append(el('h2','','Load Saved Layout'),button('Cancel',()=>picker.close()));
        box.append(el('p','vs-summary','Choose the source explicitly. Only presentation settings are copied; the original profile and graph remain unchanged. Save Layout to apply.'));
        const shape=nativeIdentity(studio.path).shape;
        const apply=layout=>{
            if(!studio.alive()||nativeIdentity(studio.path).shape!==shape){feedback.textContent='Workflow changed. Reopen Builder.';return;}
            draft=cloneData(layout);draft.sections=layoutSections(draft,hasGroups);selected=firstItem();picker.close();render();
            status.textContent='Layout copied into draft. Save Layout to apply.';
        };
        const imported=importedLayouts.get(workspace()?.activeWorkflow);
        if(imported?.snapshot.shape===shape){
            const b=button('From Image Metadata',()=>apply(imported.snapshot.layout),'vs-primary');b.title=imported.filename;box.append(b);
        }
        const matches=[...records.values()].filter(r=>r.layout&&r.path!==studio.path&&shape&&r.shape===shape);
        for(const record of matches.sort((a,b)=>a.path.localeCompare(b.path))){
            const b=button(record.path,()=>apply(record.layout));b.title=record.path;box.append(b);
        }
        if(!matches.length&&imported?.snapshot.shape!==shape)box.append(el('p','vs-summary',[...records.values()].some(r=>r.layout&&r.path!==studio.path)?'No saved layout has the same node IDs and types.':'No other Builder layouts are saved.'));
        const file=el('input');file.type='file';file.accept='.png,image/png';file.hidden=true;file.setAttribute('aria-label','Choose PNG with Studio layout');
        const choose=button('Choose PNG with Studio Layout',()=>file.click());
        const feedback=el('p','vs-summary');feedback.setAttribute('role','status');
        file.addEventListener('change',async()=>{
            const selectedFile=file.files?.[0];if(!selectedFile)return;
            choose.disabled=true;feedback.textContent='Reading image metadata…';
            try{
                const metadata=await readPngMetadata(selectedFile);if(!picker.open)return;
                if(!metadata[STUDIO_LAYOUT_KEY]){feedback.textContent='This image does not contain a Studio layout.';return;}
                if(imageIdentity(metadata).shape!==shape){feedback.textContent='Image layout has different node IDs or types.';return;}
                const snapshot=embeddedLayout(metadata,shape);
                if(!snapshot){feedback.textContent='Image layout is invalid or unsupported.';return;}
                apply(snapshot.layout);
            }catch(e){feedback.textContent='Image layout is invalid or unsupported.';}finally{file.value='';choose.disabled=false;}
        });
        box.append(choose,file,feedback);picker.append(h,box);picker.showModal();
    }),button('Workflow Cover',()=>chooseCover(d,studio.path,studio.allAssets().find(i=>resultKey(i)===studio.selected)||studio.allAssets()[0],()=>{})),button('Reset Layout',()=>{if(!confirm(translate('Reset this draft to automatic layout?')))return;draft=defaultLayout();draft.sections=layoutSections(draft,hasGroups);selected=firstItem();render();}),button('Cancel',()=>d.close()),save);head.append(heading,actions);
    const body=el('div','vs-builder-grid'),left=el('div','vs-builder-list'),right=el('div','vs-builder-fields');body.append(left,right);d.append(head,status,body);
    const cfgFor=k=>draft.nodes[k]??(draft.nodes[k]={fields:{},fieldOrder:[]});
    const ordered=()=>[...inventory].sort((a,b)=>orderIndex(draft.order,a.key)-orderIndex(draft.order,b.key));
    const roots=sec=>ordered().filter(i=>!i.parentKey&&groupFor(i,draft.nodes[i.key]||{},draft.sections)===sec);
    const firstItem=()=>draft.sections.flatMap(sec=>roots(sec.id))[0]?.key||null;
    const reorder=(key,sectionId,before=null)=>{
        const item=inventory.find(i=>i.key===key),target=inventory.find(i=>i.key===before);
        if(!item||target&&target.parentKey!==item.parentKey||item.parentKey&&!target&&sectionId!=null)return;
        const keys=[...new Set([...ordered().map(i=>i.key),...draft.order])].filter(k=>k!==key),index=before===null?-1:keys.indexOf(before);
        keys.splice(index<0?keys.length:index,0,key);draft.order=keys;
        if(!item.parentKey&&sectionId!=null)cfgFor(key).section=sectionId;
        render();
    };
    const move=(array,index,delta)=>{const j=index+delta;if(j<0||j>=array.length)return;[array[index],array[j]]=[array[j],array[index]];};
    const textInput=(value,label,onChange)=>{const i=el('input','vs-input');i.value=value||'';i.placeholder=label;i.setAttribute('aria-label',label);i.maxLength=100;i.addEventListener('change',()=>onChange(i.value.trim()));return i;};
    const check=(label,checked,onChange)=>{const l=el('label','vs-builder-check'),i=el('input');i.type='checkbox';i.checked=!!checked;i.addEventListener('change',()=>onChange(i.checked));l.append(i,el('span','',label));return l;};
    const small=(text,label,cb,disabled=false)=>{const b=button(text,cb,'vs-builder-small');b.title=label;b.setAttribute('aria-label',label);b.disabled=disabled;return b;};
    function render(){const scroll=left.scrollTop,rs=right.scrollTop;left.replaceChildren();right.replaceChildren();const top=el('div','vs-builder-toolbar');const tools=el('div','vs-builder-toolbar-actions');top.append(el('h3','','Sections & Nodes'),tools);if(hasGroups){
            const sort=el('select','vs-input vs-builder-group-sort');sort.setAttribute('aria-label','Sort Groups');
            sort.title='Sort group labels within each section or parent group. Node order is unchanged.';
            const placeholder=el('option','','Sort Groups…');placeholder.value='';placeholder.disabled=true;placeholder.hidden=true;sort.append(placeholder);
            for(const [value,label] of GROUP_SORT_OPTIONS){const opt=el('option','',label);opt.value=value;sort.append(opt);}
            sort.value='';
            sort.addEventListener('change',()=>{if(!sort.value)return;draft.order=sortedGroupOrder(inventory,draft,sort.value);status.textContent='Groups sorted. Save Layout to apply; node order is unchanged.';render();});
            tools.append(sort);
        }
        tools.append(button('+ Add Section',()=>{draft.sections.push({id:'custom:'+Date.now()+':'+Math.random().toString(36).slice(2),name:'New Section'});render();}));
        left.append(top);
        for(const [idx,sec] of draft.sections.entries()){
            const group=el('section','vs-builder-section'),bar=el('div','vs-builder-section-head');const name=textInput(sec.name===sec.id||sec.name==='New Section'?translate(sec.name):sec.name,'Section name',v=>{sec.name=v||sec.id;});bar.append(name,small('↑','Move section up',()=>{move(draft.sections,idx,-1);render();},idx===0),small('↓','Move section down',()=>{move(draft.sections,idx,1);render();},idx===draft.sections.length-1));
            if(sec.id.startsWith('custom:'))bar.append(small('×','Remove custom section',()=>{draft.sections.splice(idx,1);for(const cfg of Object.values(draft.nodes))if(cfg.section===sec.id)delete cfg.section;render();}));group.append(bar);
            const members=roots(sec.id);
            group.addEventListener('dragover',e=>{if(dragging&&!inventory.find(i=>i.key===dragging)?.parentKey){e.preventDefault();e.stopPropagation();group.classList.add('vs-builder-drop');}});
            group.addEventListener('dragleave',e=>{if(!group.contains(e.relatedTarget))group.classList.remove('vs-builder-drop');});
            group.addEventListener('drop',e=>{if(dragging){e.preventDefault();e.stopPropagation();const k=dragging;dragging=null;if(!inventory.find(i=>i.key===k)?.parentKey)reorder(k,sec.id);}});
            function renderRows(container,siblings,parentKey=null){
                const sectionId=parentKey?null:sec.id;
                for(const [j,item] of siblings.entries()){
                    const cfg=cfgFor(item.key),row=el('div','vs-builder-node'+(item.key===selected?' vs-builder-selected':'')+(cfg.hidden?' vs-builder-hidden':'')+(item.canvasGroup?' vs-builder-group-row':''));
                    row.dataset.itemKey=item.key;
                    const grab=el('span','vs-builder-grab','⋮⋮');grab.title=parentKey?'Drag to reorder within canvas group':'Drag to reorder or move to another section';grab.draggable=true;
                    grab.addEventListener('dragstart',e=>{dragging=item.key;e.dataTransfer.setData('text/plain',item.key);e.dataTransfer.effectAllowed='move';});
                    grab.addEventListener('dragend',()=>{dragging=null;for(const x of left.querySelectorAll('.vs-builder-drop'))x.classList.remove('vs-builder-drop');});
                    const canDrop=()=>dragging&&dragging!==item.key&&inventory.find(i=>i.key===dragging)?.parentKey===item.parentKey;
                    row.addEventListener('dragover',e=>{if(dragging){e.stopPropagation();if(canDrop()){e.preventDefault();row.classList.add('vs-builder-drop');}}});
                    row.addEventListener('dragleave',()=>row.classList.remove('vs-builder-drop'));
                    row.addEventListener('drop',e=>{if(dragging){e.preventDefault();e.stopPropagation();const allowed=canDrop(),k=dragging;dragging=null;if(allowed)reorder(k,sectionId,item.key);else row.classList.remove('vs-builder-drop');}});
                    const pick=button(builderLabel(item,cfg.name),()=>{selected=item.key;render();},'vs-builder-pick');
                    row.append(grab,pick,check('Hide',cfg.hidden,v=>{cfg.hidden=v;render();}),small('↑','Move up',()=>reorder(item.key,sectionId,siblings[j-1].key),j===0),small('↓','Move down',()=>reorder(item.key,sectionId,siblings[j+2]?.key??null),j===siblings.length-1));container.append(row);
                    if(item.canvasGroup){
                        const child=el('div','vs-builder-group-children');child.dataset.parentKey=item.key;
                        renderRows(child,ordered().filter(i=>i.parentKey===item.key),item.key);
                        if(child.children.length)container.append(child);
                    }
                }
            }
            renderRows(group,members);
            if(!members.length)group.append(el('p','vs-builder-empty','Drop a node here'));left.append(group);
        }
        const item=inventory.find(i=>i.key===selected);if(!item){right.append(el('p','vs-notice','Select a node to customize its controls.'));return;}const cfg=cfgFor(item.key);right.append(el('h3','',item.canvasGroup?'Group Settings':'Node Settings'),el('p','vs-summary',builderLabel(item)+(!item.note&&inactive(item.n)?' · '+MODE_LABELS[item.n.mode]:'')),textInput(cfg.name,item.canvasGroup?'Custom group label':'Custom node label',v=>{cfg.name=v;const pick=left.querySelector('.vs-builder-selected .vs-builder-pick');if(pick)pick.textContent=builderLabel(item,v);}),check(item.canvasGroup?'Hide entire group':'Hide entire node',cfg.hidden,v=>{cfg.hidden=v;render();}));
        if(item.parentKey){const parent=inventory.find(i=>i.key===item.parentKey);right.append(el('p','vs-summary','Canvas group: '+(draft.nodes[item.parentKey]?.name||title(parent.n))+' · Reorder within the group; membership follows the Workflow.'));}
        else{const sel=el('select','vs-input');sel.setAttribute('aria-label','Node section');for(const sec of draft.sections){const o=el('option','',sec.name);if(sec.name!==sec.id&&sec.name!=='New Section')o.dataset.vsRaw='true';o.value=sec.id;sel.append(o);}sel.value=groupFor(item,cfg,draft.sections);sel.addEventListener('change',()=>reorder(item.key,sel.value));right.append(sel);}
        if(item.canvasGroup)right.append(check('Expand non-bypassed group by default',cfg.expanded!==false,v=>{cfg.expanded=v;render();}));
        if(item.note){right.append(check('Expand note by default',cfg.expanded!==false,v=>{cfg.expanded=v;render();}),el('p','vs-summary','Read-only Workflow note. Edit the original text on the canvas.'),renderNote(item.n));left.scrollTop=scroll;right.scrollTop=rs;return;}
        right.append(el('h3','','Controls'),el('p','vs-summary','Hidden controls retain their original values. Advanced controls are grouped into a collapsible panel.'));
        const fs=item.exec.map(f=>({key:f.key,label:f.label})).concat(item.fields.map(([w])=>({key:'w:'+w.name,label:widgetLabel(item.n,w)})),item.connections.map(({i})=>({key:'i:'+i.name,label:pretty(i.name)+' · Connected'})));cfg.fields??={};cfg.fieldOrder??=[];fs.sort((a,b)=>orderIndex(cfg.fieldOrder,a.key)-orderIndex(cfg.fieldOrder,b.key));
        for(const [idx,f] of fs.entries()){const opt=cfg.fields[f.key]??(cfg.fields[f.key]={});const r=el('div','vs-builder-field');r.append(el('strong','',f.label),textInput(opt.name,'Custom label for '+f.label,v=>{opt.name=v;}));const toggles=el('div','vs-builder-field-options');const shift=delta=>{cfg.fieldOrder=fs.map(f=>f.key);move(cfg.fieldOrder,idx,delta);render();};toggles.append(check('Hide',opt.hidden,v=>{opt.hidden=v;}),check('Advanced',opt.advanced,v=>{opt.advanced=v;}),small('↑','Move control up',()=>shift(-1),idx===0),small('↓','Move control down',()=>shift(1),idx===fs.length-1));r.append(toggles);right.append(r);}if(!fs.length)right.append(el('p','vs-summary','No editable or connected controls. Native tools remain available.'));left.scrollTop=scroll;right.scrollTop=rs;
    }
    selected=firstItem();render();d.showModal();left.scrollTop=0;right.scrollTop=0;return d;
}

class Studio {
    constructor() {
        this.g = graph(); this.path=activePath(); this.suspended=false; this.handoff=null; this.fields = []; this.busy = false; this.refreshingModels=false; this.memoryRequest=null; this.toastBridge=null; this.executionPending=false; this.closed = false;
        this.lastImages = ''; this.lastInputs = ''; this.selected = ''; this.assets=resultSession(this.g,this.path);this.listeners=[];this.liveJob=null;this.liveURL=null;this.railOpen=assetsDefault(app);this.followLatest=true;this.autoRail=false;this.assetRenderKey=''; 
        this.root = el('dialog','vs-dialog'); this.root.id = ID;
        this.root.setAttribute('aria-label','VicNodes Studio');
        this.root.addEventListener('cancel', e => { e.preventDefault(); if(this.queuePanel?.open)this.queuePanel.hide(true);else returnToCanvas(this); });
        this.root.addEventListener('keydown', e => {
            if(e.target.closest?.('.vs-native-toast-host'))return;
            if(e.key!=='Escape'&&this.queuePanel?.open&&this.queuePanel.panel.contains(e.target)){e.stopPropagation();return;}
            // Arrow keys and other media shortcuts belong to the focused native player.
            if(e.key!=='Escape'&&e.target.closest?.('video')){e.stopPropagation();return;}
            const f=this.fields.find(f=>f.control===e.target);
            if(f && (e.ctrlKey||e.metaKey) && !e.altKey && ['ArrowUp','ArrowDown'].includes(e.key) && (f.k==='multiline'||f.k==='text'&&section(f.n)==='Prompt')){
                const c=f.control;e.preventDefault();e.stopImmediatePropagation();if(adjustAttention(c,e.key==='ArrowUp'?1:-1))this.commit(f);return;
            }
            if((e.key==='r'||e.key==='R')&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey&&!e.repeat&&!e.target.closest?.('input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox]')&&!this.viewer?.open&&!this.builder?.open&&!this.suspended){
                e.preventDefault();e.stopImmediatePropagation();void this.refreshModels();return;
            }
            if(e.key==='Escape'){e.preventDefault();e.stopPropagation();if(this.viewer.open)this.viewer.close();else if(this.queuePanel?.open)this.queuePanel.hide(true);else returnToCanvas(this);return;}
            if(!e.target.closest?.('input,textarea,select,[contenteditable=true]') && ['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();this.stepImage(e.key==='ArrowRight'?1:-1);}
            e.stopPropagation();
        });
        this.root.addEventListener('keyup', e => e.stopPropagation());
        this.root.addEventListener('dragover',e=>{if(!fileDrag(e)||this.suspended)return;e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect='copy';this.markDrop(e.target.closest?.('.vs-node[data-drop-image]'));});
        this.root.addEventListener('dragleave',e=>{if(!this.root.contains(e.relatedTarget))this.markDrop(null);});
        this.root.addEventListener('drop',e=>{if(!fileDrag(e)||this.suspended)return;e.preventDefault();e.stopPropagation();this.markDrop(null);void this.handleDrop(e);});
        const head = el('header','vs-header');
        const brand = el('div','vs-brand'); brand.append(settingsLogo(this),el('div','vs-brand-title','VicNodes Studio'),el('span','vs-version',`v${VERSION}`));
        this.tabs=el('div','vs-tabs');this.tabs.setAttribute('role','tablist');this.tabs.setAttribute('aria-label','Open Workflows');
        this.status = el('div','vs-status vs-status-chip','Ready · active Workflow'); this.status.setAttribute('role','status');this.status.title=this.status.textContent;
        const actions = el('div','vs-actions');
        this.assetsButton=button('Assets',()=>{this.setRail(!this.railOpen,true)});this.assetsButton.setAttribute('aria-expanded','false');
        actions.append(button('Builder',()=>this.openBuilder()),button('Library',()=>openLibrary()),windowToolsButton(this.root,()=>this.path),button('Back to Workflow',()=>returnToCanvas(this),'vs-back'),this.assetsButton);
        head.append(brand,this.tabs,this.status,actions);this.head=head;
        const layout = el('div','vs-layout');
        const left = this.left = el('section','vs-controls');
        const intro = el('div','vs-intro'),workflowTitle=el('h1','',workspace()?.activeWorkflow?.filename || 'Generation Studio');if(workspace()?.activeWorkflow?.filename)workflowTitle.dataset.vsRaw='true';intro.append(el('div','vs-kicker','WORKFLOW CONTROLS'),workflowTitle,el('p','','Edit the live graph. Changes are applied to the original nodes.'));
        this.filter = el('input','vs-search'); this.filter.type='search'; this.filter.placeholder='Find a node or setting…'; this.filter.setAttribute('aria-label','Find a node or setting');
        this.filter.addEventListener('input',()=>this.applyFilter());
        this.summary = el('p','vs-summary'); this.sections = el('div','vs-sections');
        this.presetsPanel=el('section','vs-presets');this.presetsPanel.append(el('h2','vs-section-title','Presets'));
        this.presetSelect=el('select','vs-input');this.presetSelect.setAttribute('aria-label','Workflow preset');
        this.presetSave=presetIconButton('Save preset',()=>this.savePreset(),'M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h12l4 4v12a2 2 0 0 1-2 2ZM7 3v6h10V3M7 21v-8h10v8');
        this.presetLoad=presetIconButton('Load preset',()=>this.loadPreset(),'M3 8V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v3M12 6v12m-5-5 5 5 5-5M3 16v3a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-3');
        this.presetRestore=presetIconButton('Restore saved Workflow values',()=>this.restoreSavedWorkflow(),'M3 10a9 9 0 1 1 2.5 8.4M3 4v6h6M12 7v5l3 2');
        this.presetSave.title='Save a new preset or update an existing one';this.presetLoad.title='Load the selected preset into the live Workflow';this.presetRestore.title='Restore compatible values and execution modes from the saved Workflow JSON';
        const presetTools=el('div','vs-preset-tools');presetTools.append(this.presetSelect,this.presetSave,this.presetLoad,this.presetRestore);this.presetsPanel.append(presetTools);
        this.presetSelect.addEventListener('change',()=>this.syncPresets());
        this.diagnosticBox=el('div','vs-diagnostic-box');this.diagnosticBox.hidden=true;
        left.append(intro,this.filter,this.summary,this.presetsPanel,this.diagnosticBox,this.sections);this.syncPresets();
        const right = this.right = el('section','vs-results'); this.layout=layout;
        const rt = el('div','vs-result-top'),heading=el('div','vs-result-heading');heading.append(el('div','vs-kicker','WORKFLOW RESULTS'),el('h2','','Preview'));
        this.flow=el('div','vs-execution-flow');this.flow.setAttribute('role','list');this.flow.setAttribute('aria-label','Execution flow');this.flow.title='Execution flow';
        rt.append(heading,this.flow);this.renderFlow(executionViews.get(this.path));
        this.imageArea = el('div','vs-image-area'); this.preview = el('img','vs-preview'); this.preview.alt='Workflow output'; this.preview.hidden=true;
        this.video=videoElement('vs-preview-video','Workflow video');this.video.hidden=true;this.videoError=playbackError(this.video);
        this.empty = el('div','vs-empty','Run your Workflow to see image and video outputs here.'); this.imageArea.append(this.preview,this.video,this.empty,this.videoError);this.preview.addEventListener('click',()=>this.openViewer());
        this.imageCaption = el('p','vs-image-caption','Latest outputs from the active graph');
        this.gallery = el('div','vs-gallery');
        this.progressBox=el('div','vs-progress-box');this.progressBox.hidden=true;
        this.progressText=el('span','vs-progress-label','Waiting for execution');this.progressBar=el('progress','vs-progress');this.progressBar.max=1;this.progressBox.append(this.progressText,this.progressBar);head.append(this.progressBox);
        this.nav=el('div','vs-preview-nav');this.prev=button('← Previous',()=>this.stepImage(-1));this.next=button('Next →',()=>this.stepImage(1));this.counter=el('span','vs-summary');this.expand=button('Expand',()=>this.openViewer());this.download=button('Save Image',()=>this.downloadSelected());this.liveToggle=button('Live',()=>{this.followLatest=true;this.renderSelection();});this.nav.append(this.prev,this.counter,this.next,this.expand,this.download,this.liveToggle);
        this.rail=el('aside','vs-assets');this.rail.hidden=!this.railOpen;const railHead=el('div','vs-asset-header');railHead.append(el('h2','','Assets'),button('×',()=>this.setRail(false,true)));this.saveAll=button('Save All',()=>this.downloadAll());this.clearAll=button('Clear All',()=>this.clearAssets());this.clearAll.title='Clear the current gallery, not saved media files';const assetActions=el('div','vs-asset-actions');assetActions.append(this.saveAll,this.clearAll);this.rail.append(railHead,assetActions,this.gallery);
        this.viewer=el('dialog','vs-lightbox');this.viewerImg=el('img');this.viewerImg.alt='Expanded output';this.viewerVideo=videoElement('vs-viewer-video','Expanded video');this.viewerVideo.hidden=true;this.viewerVideoError=playbackError(this.viewerVideo);const viewerTools=el('div','vs-viewer-tools');this.viewerCounter=el('span','vs-viewer-counter','0 / 0');this.viewerPrev=button('←',()=>this.stepImage(-1));this.viewerNext=button('→',()=>this.stepImage(1));this.viewerDownload=button('Save Image',()=>this.downloadSelected());viewerTools.append(this.viewerCounter,this.viewerPrev,this.viewerNext,this.viewerDownload,button('Close',()=>this.viewer.close()));this.viewer.append(viewerTools,this.viewerImg,this.viewerVideo,this.viewerVideoError);this.viewer.addEventListener('close',()=>{if(this.viewer.open)return;releaseVideo(this.viewerVideo);this.viewerVideo.hidden=true;this.viewerVideoError.hidden=true;});this.viewer.addEventListener('cancel',e=>{e.preventDefault();this.viewer.close()});
        this.liveLabel = el('p','vs-summary','Generated and processed outputs reported by the active graph.');
        this.inputSection=el('section','vs-input-preview'); this.inputSection.hidden=true;
        this.inputSection.append(el('h2','','Input Images'),el('p','vs-summary','Source images from image loaders; not used as Workflow covers.'));
        this.inputGallery=el('div','vs-input-gallery'); this.inputSection.append(this.inputGallery);this.rail.append(this.inputSection);
        this.inputVideoSection=el('section','vs-input-preview');this.inputVideoSection.hidden=true;
        this.inputVideoSection.append(el('h2','','Input Videos'),el('p','vs-summary','Source videos from video loaders; separate from generated outputs.'));
        this.inputVideoGallery=el('div','vs-input-gallery vs-input-video-gallery');this.inputVideoSection.append(this.inputVideoGallery);this.rail.append(this.inputVideoSection);
        // Only one player plays audio at a time, including the input cards.
        this.root.addEventListener('play',e=>{if(e.target?.tagName==='VIDEO')for(const v of this.root.querySelectorAll('video'))if(v!==e.target)pauseVideo(v);},true);
        right.append(rt,this.imageArea,this.imageCaption,this.nav); // Input thumbnails remain on node cards and in a separate Assets section.
        layout.append(left,right,this.rail);
        const foot = el('footer','vs-footer vs-run-footer'); this.footerInfo = el('div','vs-footer-info','Native ComfyUI queue · no separate graph');
        const runTools=el('div','vs-run-tools');
        const batchLabel=el('label','vs-batch-label','Batch Count');this.batchCount=el('input','vs-input vs-batch-count');this.batchCount.type='number';this.batchCount.min='1';this.batchCount.max='100';this.batchCount.step='1';this.batchCount.setAttribute('aria-label','Batch Count');this.batchCount.title='Number of queued Workflow executions, not latent batch_size';this.batchCount.value=String(batchValue(nativeQueueSettings()?.batchCount??fallbackBatch));batchLabel.append(this.batchCount);this.batchCount.addEventListener('change',()=>{const v=batchValue(this.batchCount.value);this.batchCount.value=String(v);fallbackBatch=v;const q=nativeQueueSettings();if(q)q.batchCount=v;});
        this.runButton = button('Run',e=>this.run(e.shiftKey?-1:0),'vs-primary');this.runButton.title='Run Workflow (Shift: queue at front)';
        this.runMode=el('select','vs-input vs-run-mode');this.runMode.setAttribute('aria-label','Auto Queue mode');this.runMode.title='Native ComfyUI Auto Queue mode';for(const [v,t] of [['disabled','Disabled'],['instant-idle','Instant'],['change','On Change']]){const o=el('option','',t);o.value=v;this.runMode.append(o);}this.runMode.addEventListener('change',()=>{const q=nativeQueueSettings();if(q){q.mode=this.runMode.value;this.syncRunControls();}});
        this.frontButton=button('Run Front',()=>this.run(-1));this.frontButton.title='Queue Workflow at the front';this.interruptButton=button('×',()=>this.interrupt(),'vs-interrupt');this.interruptButton.replaceChildren();const xIcon=document.createElementNS('http://www.w3.org/2000/svg','svg');xIcon.setAttribute('viewBox','0 0 24 24');xIcon.setAttribute('width','16');xIcon.setAttribute('height','16');xIcon.setAttribute('aria-hidden','true');const xPath=document.createElementNS('http://www.w3.org/2000/svg','path');xPath.setAttribute('d','M6 6L18 18M18 6L6 18');xPath.setAttribute('stroke','currentColor');xPath.setAttribute('stroke-width','2');xPath.setAttribute('stroke-linecap','round');xPath.setAttribute('fill','none');xIcon.append(xPath);this.interruptButton.append(xIcon);this.interruptButton.title='Interrupt the current native execution';this.interruptButton.setAttribute('aria-label','Interrupt');
        this.refreshModelsButton=button('',()=>this.refreshModels(),'vs-refresh-models');
        const refreshIcon=document.createElementNS('http://www.w3.org/2000/svg','svg');
        for(const [k,v] of Object.entries({viewBox:'0 0 24 24',width:'16',height:'16','aria-hidden':'true',fill:'none',stroke:'currentColor','stroke-width':'2','stroke-linecap':'round','stroke-linejoin':'round'}))refreshIcon.setAttribute(k,v);
        const refreshPath=document.createElementNS('http://www.w3.org/2000/svg','path');refreshPath.setAttribute('d','M20 7v5h-5M20 12a8 8 0 1 0-2.34 5.66');refreshIcon.append(refreshPath);this.refreshModelsButton.append(refreshIcon);
        this.refreshModelsButton.title='Refresh models and node definitions (R)';this.refreshModelsButton.setAttribute('aria-label','Refresh models and node definitions');this.refreshModelsButton.setAttribute('aria-keyshortcuts','R');
        const memoryButton=(kind,path)=>{
            const spec=MEMORY_COMMANDS[kind],b=button('',()=>this.requestMemory(kind),'vs-memory-button');
            const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');
            for(const [k,v] of Object.entries({viewBox:'0 0 24 24',width:'16',height:'16','aria-hidden':'true',fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round'}))icon.setAttribute(k,v);
            const shape=document.createElementNS('http://www.w3.org/2000/svg','path');shape.setAttribute('d',path);icon.append(shape);b.append(icon);
            b.title=spec.help;b.setAttribute('aria-label',spec.label);return b;
        };
        this.unloadModelsButton=memoryButton('models','M5 3h14v12H5z M8 6h8v6H8z M2 6h3 M2 12h3 M19 6h3 M19 12h3 M12 15v7 M9 19l3 3 3-3');
        this.freeCacheButton=memoryButton('cache','M3 6l9-4 9 4-9 4-9-4 M3 11l9 4 5-2 M3 16l9 4 M17 16l5 5 M22 16l-5 5');
        this.queuePanel=new QueuePanel(this,nativeQueue,describeQueueJob,()=>{const q=nativeQueueSettings();if(q?.mode==='instant-running')q.mode='instant-idle';});
        const queueTools=el('div','vs-queue-toolbar');queueTools.append(this.refreshModelsButton,this.unloadModelsButton,this.freeCacheButton,this.interruptButton,this.queuePanel.button);
        runTools.append(batchLabel,this.runMode,this.runButton,this.frontButton,queueTools);foot.append(this.footerInfo,runTools);layout.append(foot);
        this.root.append(head,layout,this.viewer); document.body.append(this.root);applyTheme(this.root);bindLocale(this.root);this.setRail(this.railOpen);this.syncRunControls();
        this.rebuild();this.restoreView();this.renderTabs();
        this.root.showModal();this.flow.scrollLeft=this.flow.scrollWidth;this.toastBridge=new NativeToastBridge(this.root);
        this.bindExecution();this.queuePanel.mount();
        this.timer = setInterval(()=>this.tick(),650);
        this.tick();
    }
    renderFlow(state){
        if(!this.flow)return;
        const enabled=flowEnabled(app);this.flow.hidden=!enabled;if(!enabled)return;
        const trace=state?.trace,phase=state?.phase,old=this.flowTrace,oldPhase=this.flowPhase,omitted=state?.traceOmitted||0;
        if(old===trace&&oldPhase===phase&&this.flow.childNodes.length)return;
        this.flowTrace=trace;this.flowPhase=phase;
        const terminal=phase==='error'?(state.interrupted?'interrupted':'error'):phase==='success'?'success':'running';
        const setState=(node,item,status)=>{
            node.dataset.state=status;
            const description={running:'Current node',complete:'Completed node',success:'Completed node',error:'Failed node',interrupted:'Interrupted node'}[status];
            node.title=item.label+' · #'+item.id+' · '+description;node.setAttribute('aria-label',node.title);
        };
        const arrow=()=>{const e=el('span','vs-trace-arrow','→');e.setAttribute('aria-hidden','true');return e;};
        const tile=(item,status)=>{const node=el('div','vs-trace-node');node.setAttribute('role','listitem');node.dataset.nodeId=item.id;
            const label=el('span','vs-trace-name',item.label);label.dataset.vsRaw='true';node.append(label);setState(node,item,status);return node;};
        // Only the endpoint is updated at each normal step or terminal event.
        // Rebuild only for a new job, a changed trace window, or a newly opened view.
        const last=this.flow.lastElementChild;
        if(trace?.length&&old?.length&&last?.classList.contains('vs-trace-node')&&this.flowOmitted===omitted){
            if(trace===old){setState(last,trace.at(-1),terminal);return;}
            if(trace.length===old.length+1&&old.every((item,i)=>trace[i]===item)){
                setState(last,old.at(-1),'complete');this.flow.append(arrow(),tile(trace.at(-1),terminal));this.flow.scrollLeft=this.flow.scrollWidth;return;
            }
        }
        this.flowOmitted=omitted;this.flow.replaceChildren();
        if(!trace?.length){
            const text=phase==='running'||phase==='queued'?'Awaiting node execution…':phase==='success'?'No executed nodes reported':phase==='error'?state.label||'Execution failed':'Run the Workflow to see its execution flow';
            this.flow.append(el('span','vs-trace-idle',text));return;
        }
        if(omitted){const earlier=el('span','vs-trace-arrow','…');earlier.title=omitted+' earlier nodes';this.flow.append(earlier);}
        for(const [index,item] of trace.entries()){
            if(index||omitted)this.flow.append(arrow());
            this.flow.append(tile(item,index===trace.length-1?terminal:'complete'));
        }
        this.flow.scrollLeft=this.flow.scrollWidth;
    }
    message(text,error=false){this.lastMessage={text,error};this.paintStatus();}
    paintStatus(){
        const state=executionViews.get(this.path),diagnostics=this.diagnostics;
        const issues=(diagnostics?.nodes.size||0)+(diagnostics?.general.length||0);
        const last=this.lastMessage||{text:'Ready · active Workflow',error:false};
        let text=last.text,error=last.error;
        if(state?.phase!=='running'&&(issues||state?.phase==='error')){
            text=state?.phase==='error'?state.label||'Execution failed':issues+' Workflow issue'+(issues===1?'':'s');
            error=true;
            if(/^(Preset (saved|loaded|updated)|Saved Workflow values restored|Prompt copied)/.test(last.text)&&last.text!==text)text+=' · '+last.text;
        }
        this.status.textContent=text;this.status.title=[text,...(diagnostics?.general||[]),...(diagnostics?[...diagnostics.nodes].map(([id,msg])=>'#'+id+' · '+msg.join(' · ')):[]),last.text!==text?last.text:''].filter(Boolean).join('\n');
        this.status.classList.toggle('vs-error',error);this.status.dataset.tone=error?'error':/queued|submitting|waiting/i.test(text)?'queued':/complete|saved|loaded|cleared|updated|restored/i.test(text)?'success':/steps|running|executing|finalizing/i.test(text)?'running':'ready';
    }
    syncDiagnostics(){
        this.diagnostics=workflowDiagnostics(this.g,this.path);
        const {nodes:errors,general}=this.diagnostics;
        const visible=new Set();
        for(const item of this.cards||[]){
            const card=item.card,id=card.dataset.nodeId;
            if(item.canvasGroup){const descendants=[...card.querySelectorAll('.vs-node')].filter(c=>errors.has(c.dataset.nodeId));card.classList.toggle('vs-group-error',descendants.length>0);continue;}
            const messages=errors.get(id)||[];visible.add(id);card.classList.toggle('vs-node-error',messages.length>0);
            let box=card.querySelector(':scope > .vs-node-body > .vs-node-diagnostics');
            if(messages.length){if(!box){box=el('div','vs-node-diagnostics');card.querySelector(':scope > .vs-node-body')?.prepend(box);}box.textContent=messages.join(' · ');card.querySelector('summary').title=messages.join('\n');}
            else{box?.remove();card.querySelector('summary').title=item.nodeTitle||'';}
        }
        const hidden=[...errors].filter(([id])=>!visible.has(id)).map(([id,m])=>'#'+id+' · '+m.join(' · '));
        this.diagnosticBox.hidden=!general.length&&!hidden.length;this.diagnosticBox.textContent=[...general,...hidden].join('\n');
        for(const f of this.fields||[]){const values=f.k==='combo'&&!inactive(f.n)?choices(f.w,f.n):null;const invalid=unavailableChoice(this.g,f.n,f.w,values);f.control.classList.toggle('vs-field-error',!!invalid);if(invalid)f.control.setAttribute('aria-invalid','true');else f.control.removeAttribute('aria-invalid');}
        this.paintStatus();
    }
    presetAllowed(){return this.alive()&&!this.busy&&!this.executionPending&&!this.refreshingModels&&!this.memoryRequest&&!this.presetBusy&&!this.dropping&&!switching&&!nativeRunActive()&&executionViews.get(this.path)?.phase!=='queued';}
    presetOwner(){return workspace()?.activeWorkflow||this.g;}
    updatePresetSummary(presets=readPresets(this.path)){
        if(typeof this.summaryBase!=='string')return;
        const owner=this.presetOwner(),applied=appliedPresets.get(owner);
        const selected=applied?.path===this.path?presets.find(p=>p.name===applied.name):null;
        if(applied?.path===this.path&&!selected)appliedPresets.delete(owner);
        const label=selected?selected.name+(presetFingerprint(capturePreset(this.g,selected.name))===presetFingerprint(selected)?'':' (modified)'):'Base';
        const summary=this.summaryBase+' · Preset: '+label;
        if(this.summary.textContent!==translate(summary))this.summary.textContent=summary;
    }
    syncPresets(){
        const presets=readPresets(this.path),key=JSON.stringify(presets.map(p=>p.name));
        if(key!==this.presetKey){
            const previous=this.presetSelect.value;
            const previousName=this.presetKey!=null&&previous!==''?JSON.parse(this.presetKey)[Number(previous)]:null;
            this.presetSelect.replaceChildren();
            const placeholder=el('option','','Select preset…');placeholder.value='';this.presetSelect.append(placeholder);
            presets.forEach((p,i)=>{const o=el('option','',p.name);o.dataset.vsRaw='true';o.value=String(i);this.presetSelect.append(o);});
            const index=presets.findIndex(p=>p.name===previousName);
            this.presetSelect.value=index>=0?String(index):'';this.presetKey=key;
        }
        const allowed=this.presetAllowed(),saved=persistentPath(this.path);
        this.presetSelect.disabled=!presets.length||!!this.presetBusy;
        // Save remains available even at the limit so existing presets can be updated.
        this.presetSave.disabled=!saved||!allowed;
        this.presetLoad.disabled=!allowed||this.presetSelect.value===''||!presets[Number(this.presetSelect.value)];
        this.presetRestore.disabled=!saved||!allowed||!safeWorkflowPath(this.path);
        this.presetSave.title=!saved?'Save the Workflow JSON first':'Save a new preset or update an existing one';
        this.presetRestore.title=!saved?'Save the Workflow JSON first':'Restore compatible values and execution modes from the last saved Workflow JSON';
        this.presetLoad.title=this.presetSelect.value===''?'Select a preset to load':'Load the selected preset into the live Workflow';
        this.updatePresetSummary(presets);
    }
    savePreset(){
        if(!this.presetAllowed()||!persistentPath(this.path)||this.presetDialog?.open)return;
        const d=childDialog(this.root,'vs-cover-dialog vs-preset-dialog','Save Preset'),head=el('div','vs-builder-head'),body=el('div','vs-cover-body');
        this.presetDialog=d;d.addEventListener('close',()=>{if(this.presetDialog===d)this.presetDialog=null;});
        head.append(el('h2','','Save Preset'),button('Cancel',()=>d.close()));
        const input=el('input','vs-input');input.placeholder='Preset name';input.maxLength=80;input.setAttribute('aria-label','Preset name');
        const feedback=el('p','vs-summary');feedback.setAttribute('role','status');
        const updateSelect=el('select','vs-input');updateSelect.setAttribute('aria-label','Preset to overwrite');
        const initial=readPresets(this.path),placeholder=el('option','','Select preset…');placeholder.value='';updateSelect.append(placeholder);
        for(const preset of initial){const option=el('option','',preset.name);option.dataset.vsRaw='true';option.value=preset.name;updateSelect.append(option);}
        updateSelect.value=this.presetSelect.value!==''?initial[Number(this.presetSelect.value)]?.name||'':'';
        let save,update;
        const setBusy=busy=>{save.disabled=busy||initial.length>=MAX_PRESETS;input.disabled=busy||initial.length>=MAX_PRESETS;updateSelect.disabled=busy||!initial.length;update.disabled=busy||!updateSelect.value;};
        const persist=async overwrite=>{
            if(!this.presetAllowed())return;
            const presets=readPresets(this.path),name=overwrite?updateSelect.value:input.value.trim(),index=presets.findIndex(p=>p.name.toLowerCase()===name.toLowerCase());
            if(!name||(!overwrite&&index>=0)){feedback.textContent='Enter a unique preset name.';return;}
            if(overwrite&&(index<0||presets[index].name!==name)){feedback.textContent='Preset no longer exists. Reopen this dialog.';return;}
            if(!overwrite&&presets.length>=MAX_PRESETS){feedback.textContent='Preset limit reached. Update an existing preset instead.';return;}
            if(overwrite&&!confirm(translate('Overwrite preset "'+name+'" with current Workflow values and execution modes?')))return;
            this.presetBusy=true;setBusy(true);this.syncRunControls();
            try{
                const captured=capturePreset(this.g,name),next=[...presets];
                if(overwrite)next[index]=captured;else next.push(captured);
                await writePresets(this.path,next);
                if(this.alive()){this.syncPresets();this.presetSelect.value='';this.message((overwrite?'Preset updated · ':'Preset saved · ')+name);d.close();}
            }catch(e){feedback.textContent=diagnosticMessage(e);this.message('Preset save failed',true);}
            finally{this.presetBusy=false;setBusy(false);if(this.alive())this.syncRunControls();}
        };
        save=button('Save Preset',()=>persist(false),'vs-primary');update=button('Overwrite Preset',()=>persist(true));
        updateSelect.addEventListener('change',()=>setBusy(!!this.presetBusy));
        input.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();if(!save.disabled)save.click();}});
        body.append(input,save);
        if(initial.length){const group=el('div','vs-preset-overwrite');group.append(el('h3','','Overwrite Existing Preset'),updateSelect,update);body.append(group);}
        body.append(feedback);d.append(head,body);setBusy(false);d.showModal();if(!input.disabled)input.focus();
    }
    async loadPreset(){
        const entry=readPresets(this.path)[Number(this.presetSelect.value)];if(this.presetSelect.value===''||!entry||!this.presetAllowed())return;
        this.presetBusy=true;this.syncRunControls();
        try{const r=await applyPreset(this.g,entry,()=>this.alive()&&!this.suspended);if(this.alive()){appliedPresets.set(this.presetOwner(),{path:this.path,name:entry.name});this.rebuild();this.presetSelect.value='';this.message('Preset loaded · '+entry.name+(r.skipped||r.failed?' · '+r.skipped+' skipped, '+r.failed+' failed':''),!!r.failed);}}
        catch(e){if(this.alive())this.message('Preset load failed · '+diagnosticMessage(e),true);}
        finally{this.presetBusy=false;if(this.alive())this.syncRunControls();}
    }
    async restoreSavedWorkflow(){
        if(!this.presetAllowed()||!persistentPath(this.path)||!safeWorkflowPath(this.path))return;
        if(!confirm(translate('Restore compatible node values and execution modes from the last saved Workflow? Unsaved parameter changes will be replaced. Layout, connections and presets stay unchanged.')))return;
        if(this.root.contains(document.activeElement))document.activeElement.blur();
        if(!this.presetAllowed())return;
        this.presetBusy=true;this.syncRunControls();
        try{
            const saved=await savedWorkflowData(this.path);
            if(!this.alive()||this.suspended)return;
            const {preset,skipped}=savedWorkflowPreset(this.g,saved);
            const r=await applyPreset(this.g,preset,()=>this.alive()&&!this.suspended);
            if(this.alive()){
                appliedPresets.delete(this.presetOwner());this.rebuild();this.presetSelect.value='';
                const missing=skipped+r.skipped;
                this.message('Saved Workflow values restored'+(missing||r.failed?' · '+missing+' skipped, '+r.failed+' failed':''),!!r.failed);
            }
        }catch(e){if(this.alive())this.message('Restore failed · '+diagnosticMessage(e),true);}
        finally{this.presetBusy=false;if(this.alive())this.syncRunControls();}
    }
    saveView(){if(!this.path)return;viewSessions.set(this.path,{scroll:this.left.scrollTop,filter:this.filter.value,open:new Map((this.cards||[]).map(c=>[c.card.dataset.nodeId,{open:this.searchOpenStates?.get(c.card.dataset.nodeId)??c.card.open,mode:c.mode}])),rail:this.railOpen,auto:this.autoRail,selected:this.selected,follow:this.followLatest});}
    restoreView(){const v=viewSessions.get(this.path);if(!v)return;this.filter.value=v.filter;for(const c of this.cards||[])if(v.open.has(c.card.dataset.nodeId)){const saved=v.open.get(c.card.dataset.nodeId);if(saved.mode===c.mode)c.card.open=saved.open;}this.applyFilter();this.followLatest=v.follow;if(this.allAssets().some(i=>resultKey(i)===v.selected))this.selected=v.selected;this.renderSelection();requestAnimationFrame(()=>{this.left.scrollTop=v.scroll;});}
    renderTabs(){const opened=list(workspace()?.openWorkflows);const key=JSON.stringify(opened.map(w=>[workflowPath(w),!!w.isModified,workflowPath(w)===activePath(),queuePhaseForPath(workflowPath(w))]));if(key===this.tabsKey)return;this.tabsKey=key;this.tabs.replaceChildren();for(const w of opened){const path=workflowPath(w);if(!path)continue;const active=path===activePath(),name=path.split('/').pop().replace(/\.json$/i,'');const tab=el('div','vs-tab'+(active?' vs-tab-active':''));const phase=queuePhaseForPath(path);if(phase==='running'||phase==='queued'){tab.classList.add('vs-tab-'+phase);const dot=el('span','vs-tab-run-dot');dot.title=phase==='running'?'Running':'Queued';dot.setAttribute('aria-label',dot.title);tab.append(dot);}const select=button((w.isModified?'• ':'')+name,()=>switchStudioTab(path,false),'vs-tab-name');select.title=path+(phase==='running'?' · Running':phase==='queued'?' · Queued':'');select.setAttribute('role','tab');select.setAttribute('aria-selected',String(active));const close=button('×',()=>switchStudioTab(path,true),'vs-tab-close');close.title='Close '+name;close.setAttribute('aria-label','Close '+name);tab.addEventListener('mousedown',e=>{if(e.button===1){e.preventDefault();e.stopPropagation();}});
        tab.addEventListener('auxclick',e=>{if(e.button!==1)return;e.preventDefault();e.stopPropagation();void switchStudioTab(path,true);});
        tab.append(select,close);this.tabs.append(tab);if(active)requestAnimationFrame(()=>{if(tab.isConnected){const a=tab.getBoundingClientRect(),b=this.tabs.getBoundingClientRect();if(a.left<b.left)this.tabs.scrollLeft-=b.left-a.left;if(a.right>b.right)this.tabs.scrollLeft+=a.right-b.right;}});}}

    alive() { return !this.closed && graph() === this.g && activePath()===this.path; }
    close() {
        if (this.closed) return;
        // Explicitly commit the focused field before returning to the canvas.
        if (this.root.contains(document.activeElement)) document.activeElement.blur();
        this.dropDialog?.close();this.presetDialog?.close();this.builder?.close();this.saveView();this.closed=true;this.queuePanel?.close();stopSettingsHandoff(this,false);unbindLocale(this.root);this.toastBridge?.close();this.toastBridge=null; this.stopHandoff(); clearInterval(this.timer); this.unbindExecution();this.clearLive();clearTimeout(this.progressHideTimer);if(this.viewer.open)this.viewer.close();
        this.disposeVideoThumbs();for(const v of this.root.querySelectorAll('video'))releaseVideo(v);
        this.root.close(); this.root.remove(); if (current === this) current=null;
    }
    rebuild() {
        if (!this.alive()) { this.close(); return; }
        const oldCards=new Map((this.cards||[]).map(c=>[c.card.dataset.nodeId,c]));const openStates=new Map((this.cards||[]).map(c=>[c.card.dataset.nodeId,c.card.open]));const advancedStates=new Map((this.cards||[]).map(c=>[c.card.dataset.nodeId,c.card.querySelector(':scope > .vs-node-body > .vs-advanced')?.open]));
        const scroll=[this.left.scrollTop,this.right.scrollTop,this.layout.scrollTop];
        for(const v of this.sections.querySelectorAll('video'))releaseVideo(v);
        this.sections.replaceChildren(); this.fields=[]; this.cards=[]; this.inputSlots=new Map(); this.maskButtons=[]; this.sideInputsKey=null;
        const all = nodes(this.g); let hidden=0, disabled=0;
        const canvasGroups=discoverCanvasGroups(this.g),inventory=builderInventory(this.g,canvasGroups,new Set(workflowDiagnostics(this.g,this.path).nodes.keys())), layout=readLayout(this.path), sections=layoutSections(layout,canvasGroups.length>0), groups=new Map(sections.map(x=>[x.id,[]]));
        for(const n of all){if(noteKind(n))continue;if(inactive(n))disabled++;else {const actions=new Set([...actionWidgets(n),...multiImageCommands(n).map(c=>c.widget)]);hidden+=(n.widgets||[]).filter(w=>!kind(n,w)&&!actions.has(w)).length;}}
        const children=new Map();
        for(const item of inventory){const cfg=layout.nodes[item.key]||{};if(cfg.hidden)continue;const list=item.parentKey?(children.get(item.parentKey)||[]):groups.get(groupFor(item,cfg,sections));list.push({...item,cfg});if(item.parentKey)children.set(item.parentKey,list);}
        for(const group of [...groups.values(),...children.values()])group.sort((a,b)=>orderIndex(layout.order,a.key)-orderIndex(layout.order,b.key));
        for (const [id,group] of groups) {
            if (!group.length) continue;
            const sectionEl = el('section','vs-section'),sectionName=sections.find(x=>x.id===id),sectionTitle=el('h2','vs-section-title',sectionName.name);if(sectionName.id!==sectionName.name&&sectionName.name!=='New Section')sectionTitle.dataset.vsRaw='true';sectionEl.append(sectionTitle);
            const renderItem=({n,fields,adapter,actions,connections,exec,cfg,canvasGroup,parentKey,note},container)=>{
                const card = el('details','vs-node'); card.dataset.nodeId=String(n.id);
                const previous=oldCards.get(String(n.id)),mode=canvasGroup?canvasGroup.state:note?'note':n.mode;
                const priorOpen=this.searchOpenStates?.get(String(n.id))??openStates.get(String(n.id));
                card.open=canvasGroup?groupOpenState(mode,cfg,previous,priorOpen):note?priorOpen??cfg.expanded!==false:previous&&previous.mode!==mode?!inactive(n):priorOpen??!inactive(n);
                if(this.searchOpenStates&&previous&&previous.mode!==mode)this.searchOpenStates.set(String(n.id),card.open);
                card.classList.toggle('vs-node-inactive',!note&&(inactive(n)||canvasGroup?.state===2||canvasGroup?.state===4));
                if(note)card.classList.add('vs-note-card');
                if(canvasGroup)card.classList.add('vs-canvas-group');
                const heading=el('summary','vs-node-title');
                const memberMode=!canvasGroup&&exec.find(f=>f.provider==='native');
                const memberOpt=cfg.fields?.['exec:mode']||{};
                const memberHeader=!!memberMode&&!memberOpt.hidden&&!memberOpt.advanced;
                if(canvasGroup){
                    heading.classList.add('vs-group-heading');heading.append(el('span','vs-group-chevron'),el('span','vs-group-title',cfg.name||title(n)));
                    const opt=cfg.fields?.['exec:group-mode']||{},f=exec.find(f=>f.provider==='canvas-group');
                    if(f&&!opt.hidden&&!opt.advanced){
                        const control=this.executionControl(n,f,opt.name,canvasGroup);control.classList.add('vs-group-header-mode');control.dataset.state=String(mode);
                        control.addEventListener('click',e=>e.stopPropagation());heading.append(control);
                    }else if(mode!=='empty'){
                        const badge=el('span','vs-mode-badge vs-group-mode-badge',mode==='mixed'?'Mixed':MODE_LABELS[mode]);badge.dataset.state=String(mode);heading.append(badge);
                    }
                    heading.title=(cfg.name||title(n))+' · '+canvasGroup.visualMembers.length+' nodes';
                }else if(memberHeader){
                    // Each node retains its compact native mode selector in the
                    // summary, whether grouped or standalone, even when collapsed.
                    heading.classList.add('vs-member-heading');
                    heading.append(el('span','vs-group-chevron'),el('span','vs-member-title',cfg.name||title(n)),el('span','vs-node-id',`#${n.id}`));
                    const control=this.executionControl(n,memberMode,memberOpt.name,null);
                    control.classList.add('vs-group-header-mode','vs-member-header-mode');control.dataset.state=String(mode);
                    control.addEventListener('click',e=>e.stopPropagation());heading.append(control);
                }else{
                    const rawTitle=el('span','',cfg.name||title(n));rawTitle.dataset.vsRaw='true';heading.append(rawTitle,el('span','vs-node-id',`#${n.id}`));
                    if(!note&&inactive(n))heading.append(el('span','vs-mode-badge',MODE_LABELS[n.mode]));
                }
                if(!canvasGroup)heading.title=title(n);card.append(heading);
                const body = el('div','vs-node-body');
                if(note)body.append(renderNote(n));
                const advanced=el('details','vs-advanced');advanced.open=advancedStates.get(String(n.id))??false;advanced.append(el('summary','','Advanced Settings'));const advancedBody=el('div','vs-advanced-body');advanced.append(advancedBody);
                const controls=exec.map(f=>({key:f.key,exec:f})).concat(fields.map(([w,k])=>({key:'w:'+w.name,w,k})),connections.map(c=>({key:'i:'+c.i.name,c})));
                controls.sort((a,b)=>orderIndex(cfg.fieldOrder||[],a.key)-orderIndex(cfg.fieldOrder||[],b.key));
                for(const item of controls){const opt=cfg.fields?.[item.key]||{};if(opt.hidden||canvasGroup&&item.exec&&!opt.advanced||memberHeader&&item.exec?.provider==='native')continue;const dest=opt.advanced?advancedBody:body;if(item.exec){dest.append(this.executionControl(n,item.exec,opt.name,canvasGroup));continue;}if(item.w){dest.append(this.field(n,item.w,item.k,opt.name));continue;}
                const {i,source,output}=item.c;
                    const linkedRow=el('div','vs-linked');
                    const label=el('span','vs-field-label',`${opt.name||pretty(i.name)} · Connected`); applyHelp(label,help(n,{name:i.name}));
                    const description=el('span','vs-linked-source',source?`From ${title(source)}${output?' · '+output:''} (#${source.id})`:'Driven by a connected node');
                    linkedRow.append(label,description);
                    if(source) linkedRow.append(button('Go to Source',()=>this.goToSource(source),'vs-linked-jump'));
                    dest.append(linkedRow);
                }
                if(advancedBody.children.length)body.append(advanced);
                if(!canvasGroup&&executionController(n)&&!exec.length)body.append(el('p','vs-summary','No visible execution controls yet. Check the controller configuration on the canvas.'));
                if(!canvasGroup&&dropLoader(n))card.dataset.dropImage='true';
                if(!canvasGroup&&isVideoLoader(n)){card.dataset.videoLoader='true';card.addEventListener('toggle',()=>{if(!card.open)for(const v of card.querySelectorAll('video'))pauseVideo(v);});}
                if(!canvasGroup&&isInputImage(n,{})) {
                    const slot=el('div','vs-side-inputs'); slot.hidden=true; this.inputSlots.set(String(n.id),slot); body.append(slot);
                }
                if(!canvasGroup){
                    const tools=el('div','vs-native-tools');
                    const slotActions=multiImageCommands(n);
                    const mask=supportsMask(n)&&!actions.some(w=>/maskeditor/.test(normalize(actionName(w))));
                    if(actions.length||slotActions.length||mask)tools.append(el('span','vs-native-label','Native Tools'));
                    if(slotActions.length){
                        for(let i=0;i<slotActions.length;i+=2){
                            const row=el('div','vs-multi-image-actions');
                            for(const command of slotActions.slice(i,i+2)){
                                const b=button(command.label,()=>this.runMultiImageCommand(n,command),'vs-native-action');
                                b.disabled=command.disabled;b.title=command.help;
                                row.append(b);
                            }
                            tools.append(row);
                        }
                    }
                    for(const w of actions) { const b=button(displayAction(w),e=>this.openNative(n,w,e),'vs-native-action'); applyHelp(b,help(n,w)); b.disabled=inactive(n); tools.append(b); }
                    if(mask){const b=button(MASK_LABEL,e=>this.openMaskEditor(n,e),'vs-native-action');b.title=isVicMultiImage(n)?'Edit the selected image slot in the native Mask Editor.':'Edit the selected image in the native Mask Editor.';b.disabled=!maskTarget(n);this.maskButtons.push({n,b});tools.append(b);}
                    tools.append(button('Open Node on Canvas',()=>this.openNative(n,null),'vs-native-action'));
                    if(actions.length||mask)tools.append(el('p','vs-summary','Native editors open over Studio when supported.')); 
                    if(dropLoader(n))tools.append(el('p','vs-drop-hint',isVideoLoader(n)?'Drop a video onto this panel to load it.':'Drop an image onto this panel to load it.'));
                    const preview=this.inputSlots.get(String(n.id));
                    if(slotActions.length&&preview)body.insertBefore(tools,preview);else body.append(tools);
                }
                card.append(body);container.append(card);
                const item={card,nodeTitle:title(n),sectionEl,mode,parentKey,canvasGroup:!!canvasGroup,search:[cfg.name,title(n),n.type,...Object.values(cfg.fields||{}).map(x=>x.name||''),...exec.map(f=>f.label),mode==='mixed'?'Mixed':MODE_LABELS[mode],...fields.flatMap(([w])=>[w.name,widgetLabel(n,w)]),...actions.map(actionName),note?noteText(n):'',...connections.map(c=>`${c.i.name} ${c.source?title(c.source):''}`)].join(' ').toLowerCase()}; this.cards.push(item);
                if(canvasGroup){const holder=el('div','vs-group-children');body.append(holder);for(const child of children.get(canvasGroup.key)||[])renderItem(child,holder);}
            };
            for(const item of group)renderItem(item,sectionEl);
            this.sections.append(sectionEl);
        }
        this.summaryBase=`${all.length} nodes · ${this.fields.length} editable controls · ${hidden} linked or unsupported widgets · ${disabled} muted/bypassed nodes${inventory.some(i=>layout.nodes[i.key]?.hidden)?' · Custom layout':''}`;
        this.updatePresetSummary();
        if (!this.cards.length) this.sections.append(el('div','vs-notice','No supported editable controls found. Return to the canvas for custom widgets.'));
        this.runButton.disabled=this.busy || this.executionPending || this.refreshingModels || !!this.memoryRequest || !all.length;
        this.structureKey=graphSignature(this.g,canvasGroups);this.diagnosticCardKey=JSON.stringify([...workflowDiagnostics(this.g,this.path).nodes.keys()].sort());this.syncDiagnostics();this.applyFilter(); this.refreshImages(); this.refreshInputs();
        this.left.scrollTop=scroll[0];this.right.scrollTop=scroll[1];this.layout.scrollTop=scroll[2];
    }
    async openBuilder(){if(!this.alive()||this.builder?.open||this.presetBusy)return;await loadBuilderStorage(true);if(!this.alive()||this.builder?.open)return;this.builder=makeBuilder(this);}
    applyFilter() {
        const q=this.filter.value.trim().toLowerCase(),cards=this.cards||[],byId=new Map(cards.map(c=>[c.card.dataset.nodeId,c]));
        if(q){
            this.searchOpenStates??=new Map();
            for(const c of cards)if(!this.searchOpenStates.has(c.card.dataset.nodeId))this.searchOpenStates.set(c.card.dataset.nodeId,c.card.open);
            const matched=new Set(cards.filter(c=>c.search.includes(q)).map(c=>c.card.dataset.nodeId)),visible=new Set(matched);
            for(const c of cards){
                let p=c.parentKey;while(p){if(matched.has(p)){visible.add(c.card.dataset.nodeId);break;}p=byId.get(p)?.parentKey;}
            }
            for(const id of [...visible]){
                let p=byId.get(id)?.parentKey;while(p){visible.add(p);const parent=byId.get(p);if(!parent)break;parent.card.open=true;p=parent.parentKey;}
            }
            for(const c of cards)c.card.hidden=!visible.has(c.card.dataset.nodeId);
        }else{
            for(const c of cards){c.card.hidden=false;if(this.searchOpenStates?.has(c.card.dataset.nodeId))c.card.open=this.searchOpenStates.get(c.card.dataset.nodeId);}
            this.searchOpenStates=null;
        }
        for(const sec of this.sections.querySelectorAll('.vs-section'))sec.hidden=!cards.some(c=>c.sectionEl===sec&&!c.card.hidden);
    }
    revealCard(card){
        this.filter.value='';this.applyFilter();card.open=true;
        let parent=card.parentElement?.closest('.vs-canvas-group');while(parent){parent.open=true;parent=parent.parentElement?.closest('.vs-canvas-group');}
        card.scrollIntoView?.({block:'nearest',behavior:'auto'});
        card.querySelector('summary')?.focus({preventScroll:true});
        card.classList.add('vs-source-highlight');setTimeout(()=>card.classList.remove('vs-source-highlight'),1200);
    }
    goToSource(n) {
        const card=(this.cards||[]).find(c=>c.card.dataset.nodeId===String(n.id))?.card;
        if(!card){this.openNative(n,null);return;}
        this.revealCard(card);
    }
    executionControl(n,f,customName,canvasGroup){
        const row=el('label','vs-field vs-execution-field'),label=el('span','vs-field-label',customName||f.label);
        const modeSelect=f.provider==='native'||f.provider==='canvas-group';
        const control=modeSelect?el('select','vs-input vs-mode-select'):el('input','vs-execution-toggle');
        if(modeSelect){
            if(f.state==='mixed'){const o=el('option','','Mixed');o.value='mixed';o.disabled=true;control.append(o);}
            for(const [v,name] of Object.entries(MODE_LABELS)){const o=el('option','',name);o.value=v;control.append(o);}
            control.value=String(f.state);row.title=canvasGroup?'Set the mode of all supported nodes in this canvas group, like direct edits on the canvas. Controller-specific policies apply when using their own controls.':'Change the execution mode of the original node in ComfyUI.';
        }else{
            control.type='checkbox';control.checked=f.state==='on';control.indeterminate=f.state==='mixed';
            row.title=f.disabled?'Locked or empty group; native controller settings apply.':'Change the original controller; its filters and restrictions still apply.';
            label.append(el('small','vs-execution-state',stateLabel(f.state,f.off)+(f.disabled&&f.state!=='empty'?' · Locked':'')));
        }
        control.disabled=!!f.disabled||inactive(n)&&f.provider!=='native';
        control.setAttribute('aria-label',title(n)+': '+(customName||f.label));
        control.addEventListener('change',async()=>{
            const value=modeSelect?Number(control.value):control.checked;
            const canApply=()=>this.alive()&&!this.busy&&!this.presetBusy&&!this.refreshingModels&&!this.suspended&&(canvasGroup?true:nodes(this.g).includes(n));
            if(!canApply()||this.executionPending){if(this.alive())this.rebuild();return;}
            this.executionPending=true;this.syncRunControls();control.disabled=true;
            try{
                // FGC uses its own graph notification; bracket synchronous node
                // and rgthree changes with the same hooks as ordinary widgets.
                if(f.provider!=='fgc')this.g.beforeChange?.();
                const changed=canvasGroup?applyCanvasGroupMode(this.g,canvasGroup,value,canApply):await applyExecutionField(n,f.key,value,canApply);
                if(changed&&this.alive()&&!this.liveJob&&!this.busy&&executionViews.get(this.path)?.phase!=='queued')this.message('Execution controls updated');
            }catch(e){console.warn('[VicNodes Studio] execution control failed',e);if(this.alive())this.message('Could not change execution mode; inspect the native canvas.',true);}
            finally{
                if(f.provider!=='fgc'){try{this.g.afterChange?.();this.g.change?.();app.canvas?.setDirty?.(true,true);}catch(e){console.warn('[VicNodes Studio] graph notification',e);}}
                this.executionPending=false;
                if(this.alive()){this.syncRunControls();for(const item of nodes(this.g))if(executionController(item)==='fgc'){try{item.fgcRefresh?.();}catch(e){console.warn('[VicNodes Studio] group refresh failed',e);}}this.rebuild();}
            }
        });
        row.append(label,control);return row;
    }
    field(n,w,k,customName) {
        const row=el('label',`vs-field ${k==='multiline'?'vs-wide':''}`); const label=el('span','vs-field-label',customName||widgetLabel(n,w));if(customName)label.dataset.vsRaw='true';
        let control;
        if (k==='combo') control=el('select','vs-input');
        else if (k==='multiline') { control=el('textarea','vs-input'); control.rows=4; }
        else { control=el('input','vs-input'); control.type=k==='bool'?'checkbox':k==='number'?'number':'text'; }
        const tooltip=help(n,w); applyHelp(row,tooltip); applyHelp(label,tooltip); control.title=tooltip || String(w.name); control.setAttribute('aria-label',`${title(n)}: ${customName||w.name}`);
        if (k==='number') control.step='any';
        const f={n,w,k,control,choiceList:[],choiceKey:null}; this.fields.push(f); this.syncField(f,true);
        control.addEventListener('change',()=>this.commit(f)); row.append(label,control); return row;
    }
    syncField(f,force=false) {
        const {n,w,k,control:c}=f;
        if (!force && document.activeElement===c && !inactive(n)) return;
        c.disabled = !this.alive() || inactive(n) || kind(n,w)!==k || !(n.widgets || []).includes(w);
        if(c.disabled) return;
        if (k==='combo') {
            let list=choices(w,n) || [];
            if (scalar(w.value) && !list.some(v=>same(v,w.value))) list=[w.value,...list];
            const key=JSON.stringify(list);
            if (key!==f.choiceKey) {
                c.replaceChildren(); f.choiceList=list; f.choiceKey=key;
                list.forEach((v,i)=>{ const opt=el('option','',String(v)); opt.dataset.vsRaw='true';opt.value=String(i); c.append(opt); });
            }
            c.value=String(list.findIndex(v=>same(v,w.value)));
        } else if (k==='bool') c.checked=w.value;
        else {
            const v=String(w.value ?? ''); if(c.value!==v) c.value=v;
            if(k==='number') {
                for(const a of ['min','max']) { const x=w.options?.[a]; if(Number.isFinite(x)) c[a]=String(x); else c.removeAttribute(a); }
            }
        }
    }
    commit(f) {
        const {n,w,k,control:c}=f;
        if (!this.alive() || this.presetBusy || inactive(n) || kind(n,w)!==k || !(n.widgets || []).includes(w) || !nodes(this.g).includes(n)) return;
        let value;
        if(k==='combo') { value=f.choiceList[Number(c.value)]; if(!scalar(value) || !(choices(w,n)||[]).some(v=>same(v,value))) { this.syncField(f,true); return; } }
        else if(k==='bool') value=c.checked;
        else if(k==='number') {
            value=c.valueAsNumber;
            if(!Number.isFinite(value) || !c.checkValidity() || (Number.isInteger(w.value) && Math.abs(value)>Number.MAX_SAFE_INTEGER)) { this.message('Invalid or unsafe numeric value.',true); this.syncField(f,true); return; }
            // INT metadata is not universal; only enforce for explicit integer controls and seeds.
            if ((String(w.type).toLowerCase()==='int' || w.options?.precision===0 || /^(seed|noise_seed)$/.test(w.name)) && !Number.isInteger(value)) { this.message('This setting requires an integer.',true); this.syncField(f,true); return; }
        } else value=c.value;
        if(same(value,w.value)) return;
        const old=w.value;
        try {
            this.g.beforeChange?.();
            w.value=value;
            syncTextElement(w,value);
            w.callback?.call(w,value,app.canvas,n,[0,0],undefined);
            if(!this.liveJob&&!this.busy&&executionViews.get(this.path)?.phase!=='queued')this.message('Changes applied to active Workflow');
        } catch(err) {
            console.error('[VicNodes Studio] widget callback failed',n.type,w.name,err);
            try { w.value=old; syncTextElement(w,old); } catch {}
            this.message(`Could not update ${w.name}; inspect the canvas.`,true);
        } finally {
            try { this.g.afterChange?.(); this.g.change?.(); app.canvas?.setDirty?.(true,true); } catch(err) { console.warn('[VicNodes Studio] graph notification',err); }
        }
        this.fields.forEach(field=>this.syncField(field,true));
    }
    stopHandoff() {
        const h=this.handoff; if(!h)return;
        clearInterval(h.timer); clearTimeout(h.focusTimer); h.observer?.disconnect();
        window.removeEventListener('blur',h.blur); window.removeEventListener('focus',h.focus);
        document.removeEventListener('change',h.fileDone,true); document.removeEventListener('cancel',h.fileDone,true);
        h.returnButton.remove();h.canvasButton?.remove();for(const e of h.promoted||[])e.classList.remove('vs-native-front');this.root.classList.remove('vs-handoff');this.root.inert=false;this.handoff=null;
    }
    resumeNative() {
        if(!this.suspended || this.closed)return;
        const scroll=this.handoff?.scroll; this.stopHandoff(); this.suspended=false;
        if(!this.alive()){this.close();return;}
        try { if(this.root.open)this.root.close();this.root.showModal();this.toastBridge??=new NativeToastBridge(this.root); this.rebuild(); if(scroll){this.left.scrollTop=scroll[0];this.right.scrollTop=scroll[1];this.layout.scrollTop=scroll[2];} const state=executionViews.get(this.path);if(state&&['running','queued'].includes(state.phase))this.applyExecution(state);else this.message('Ready · active Workflow'); }
        catch(err){this.close();notifyLibraryError(err);}
    }
    runMultiImageCommand(n,command) {
        if(!this.alive()||this.busy||this.suspended||!nodes(this.g).includes(n))return;
        const live=multiImageCommands(n).find(c=>c.key===command.key&&c.widget===command.widget&&c.label===command.label);
        if(!live||live.disabled)return;
        const w=live.widget,width=n.size?.[0]||290;
        if(!Number.isFinite(width)||width<=30)return;
        // Original v1.2.1 hit rectangles: margin 12, gap 6, height 20.
        // Use centers in node-local coordinates, independent of canvas zoom.
        const half=(width-30)/2, x=12+half/2+live.half*(half+6);
        const y=(Number.isFinite(w.y)?w.y:0)+10;
        try{
            this.g.beforeChange?.();
            w.mouse.call(w,{type:'pointerdown',button:0},[x,y],n);
        }catch(err){this.message('Image slot action failed; inspect the native node.',true);notifyLibraryError(err);}
        finally{
            this.g.afterChange?.();this.g.change?.();app.canvas?.setDirty?.(true,true);
            if(this.alive())this.rebuild();
        }
    }
    openMaskEditor(n,event){
        if(!this.alive()||this.suspended||this.busy||this.presetBusy||this.dropping||this.refreshingModels||this.memoryRequest)return;
        if(this.root.contains(document.activeElement))document.activeElement.blur();
        const target=maskTarget(n);
        if(!target){this.message(MASK_UNAVAILABLE,true);return;}
        this.openNative(n,null,event,()=>{
            const live=maskTarget(n);
            if(!live||live.w!==target.w||live.value!==target.value)throw Error(MASK_UNAVAILABLE);
            const action=nativeMaskAction(n);
            if(!action)throw Error(MASK_UNAVAILABLE);
            return action();
        });
    }
    openNative(n,w,event,command=null) {
        if(!this.alive() || this.busy || this.presetBusy || this.suspended || ((w||command)&&inactive(n)) || !nodes(this.g).includes(n)) return;
        if(w && !actionWidgets(n,adapterFor(n)).includes(w)) { this.message('This native action is no longer available. Reopen Studio if needed.',true); return; }
        if(this.root.contains(document.activeElement)) document.activeElement.blur();
        if(!this.alive() || (w && !actionWidgets(n,adapterFor(n)).includes(w))) return;
        if(!w&&!command){returnToCanvas(this);requestAnimationFrame(()=>fitNode(n));return;}
        const actionLabel=command?'openmaskeditor':normalize(actionName(w));
        const fileAction=/upload|choosefile|replace(image|video|file)|selectfile/i.test(actionLabel);
        const generic=!command&&!adapterAction(w,adapterFor(n));
        const simpleAction=generic&&!fileAction&&!/^(open|select|choose|browse|view|edit|launch)|editor|dialog|gallery|manager|picker/.test(actionLabel);
        // The native Load Image upload callback launches an OS file picker, not a canvas modal.
        // Invoke synchronously under the original click gesture without closing Studio.
        if(fileAction && adapterFor(n)?.name==='Load Image') {
            try {
                const dom=actionElement(w);
                const result=dom?dom.click():w.callback.call(w,w.value,app.canvas,n,app.canvas?.graph_mouse ?? [0,0],event);
                if(result && typeof result.then==='function')result.catch(err=>{this.message('File selection failed; use the native canvas.',true);notifyLibraryError(err);});
            } catch(err){this.message('File selection failed; use the native canvas.',true);notifyLibraryError(err);}
            return;
        }
        // Keep the same Studio instance and its DOM; suspend only the modal top layer.
        const scroll=[this.left.scrollTop,this.right.scrollTop,this.layout.scrollTop];
        const before=new Set(nativeOverlays());
        this.suspended=true;for(const v of this.root.querySelectorAll('video'))pauseVideo(v);this.toastBridge?.close();this.toastBridge=null; this.root.close();this.root.classList.add('vs-handoff');this.root.show();this.root.inert=true;
        const returnButton=button(translate('Return to Studio'),()=>this.resumeNative(),'vs-return-native');
        const canvasButton=button(translate('Use canvas'),()=>{this.root.close();for(const e of h.promoted)e.classList.remove('vs-native-front');h.canvas=true;},'vs-return-native vs-use-canvas');document.body.append(canvasButton);returnButton.hidden=true;canvasButton.hidden=true;
        applyTheme(returnButton);applyTheme(canvasButton);document.body.append(returnButton);
        const h={returnButton,canvasButton,seen:false,blurred:false,finished:false,quietAt:0,started:performance.now(),settledAt:null,scroll,promoted:new Set()};this.handoff=h;
        const check=()=>{
            if(this.handoff!==h || !this.alive())return;
            const overlays=nativeOverlays().filter(e=>!before.has(e));
            if(overlays.length){h.seen=true;h.quietAt=0;
                // Keep original geometry and callbacks. Raise only new outer overlays above the opaque Studio.
                const outer=overlays.filter(e=>!overlays.some(o=>o!==e&&o.contains(e))); 
                if(!h.canvas)for(const e of outer){if(e.tagName!=='DIALOG'||!e.matches(':modal')){e.classList.add('vs-native-front');h.promoted.add(e);}}
                returnButton.hidden=true;canvasButton.hidden=true;return;}
            // Do not automatically expose the canvas when detection fails.
            if(!h.seen&&performance.now()-h.started>900&&!h.canvas){returnButton.hidden=false;canvasButton.hidden=false;}
            // Generic commands can finish without creating an editor. Give delayed
            // overlays time to appear, but do not strand the Studio for plain actions.
            if(simpleAction&&!h.seen&&!h.blurred&&!h.canvas&&h.settledAt!=null&&performance.now()-h.settledAt>=1500)h.finished=true;
            if(!h.seen && !h.finished)return;
            if(!h.quietAt)h.quietAt=performance.now();
            if(performance.now()-h.quietAt>=180)this.resumeNative();
        };
        h.blur=()=>{h.blurred=true;};
        h.focus=()=>{if(fileAction && h.blurred){clearTimeout(h.focusTimer);h.focusTimer=setTimeout(()=>{h.finished=true;check();},300);}};
        h.fileDone=e=>{if(fileAction && e.target?.matches?.('input[type=file]')){h.finished=true;check();}};
        window.addEventListener('blur',h.blur);window.addEventListener('focus',h.focus);
        document.addEventListener('change',h.fileDone,true);document.addEventListener('cancel',h.fileDone,true);
        h.timer=setInterval(check,120);
        try {
            app.canvas?.selectNode?.(n);app.canvas?.centerOnNode?.(n);
            const dom=command?null:actionElement(w);
            const result=command?command():dom ? dom.click() : w.callback.call(w,w.value,app.canvas,n,app.canvas?.graph_mouse ?? [0,0],event);
            if(result && typeof result.then==='function') result.then(()=>{if(this.handoff===h){h.settledAt=performance.now();if(fileAction)h.finished=true;check();}}).catch(err=>{notifyLibraryError(err);if(this.handoff===h){this.resumeNative();if(command&&this.alive())this.message(MASK_UNAVAILABLE,true);}});
            else h.settledAt=performance.now();
            app.canvas?.setDirty?.(true,true);check();
        } catch(err){notifyLibraryError(err);this.resumeNative();if(command&&this.alive())this.message(MASK_UNAVAILABLE,true);}
    }
    markDrop(card){if(this.dropCard===card)return;this.dropCard?.classList.remove('vs-drop-target');this.dropCard=card;card?.classList.add('vs-drop-target');}
    async handleDrop(event){
        if(!this.alive()||this.busy||this.refreshingModels||this.memoryRequest||this.presetBusy||switching||this.dropping)return;
        const files=Array.from(event.dataTransfer?.files||[]);if(!files.length)return;
        const target=event.target.closest?.('.vs-node[data-video-loader]');
        const card=event.target.closest?.('.vs-node[data-drop-image]'),n=card&&nodes(this.g).find(n=>String(n.id)===card.dataset.nodeId);
        if(target&&target!==card){this.message('Video input is unavailable.',true);return;}
        if(!n){await chooseDroppedFiles(this,files,event.altKey);return;}
        const video=isVideoLoader(n),vic=isVicVideoLoader(n);
        if(files.length!==1||!(vic?vicVideoFile(files[0]):video?videoFile(files[0]):imageFile(files[0]))){this.message(video?'Drop one video onto this loader.':'Drop one image onto this loader.',true);return;}
        this.dropping=true;
        try{
            if(!this.alive()||!dropLoader(n))return;
            // Native Load Video uses the same upload endpoint as the original
            // frontend and the authoritative "file" combo. Other loaders can
            // use their own extension-specific drop callback first.
            if(!isNativeVideoLoader(n)&&!vic&&typeof n.onDragDrop==='function'){
                const handled=await n.onDragDrop(event);if(handled!==false){if(this.alive())this.message(video?'Video sent to native loader':'Image sent to native loader');return;}
            }
            if((!video&&!nodeIdentity(n).includes('loadimage'))||typeof api?.fetchApi!=='function')throw Error('This loader does not expose a compatible drop handler. Use its upload button.');
            const w=video?videoInputWidget(n):(n.widgets||[]).find(w=>w.name==='image'&&!linked(n,w)&&!w.disabled&&!w.options?.disabled);
            if(!usableInputWidget(n,w))throw Error(video?'Video input is unavailable.':'Image input is unavailable.');
            const prior=w.value;
            const form=new FormData();form.append(vic?'video':'image',files[0],files[0].name);if(!vic)form.append('type','input');
            const response=await api.fetchApi(vic?'/vicvideo/upload':'/upload/image',{method:'POST',body:form});if(!response.ok)throw Error('Upload failed: '+response.status);const data=await response.json();if(!this.alive()||!nodes(this.g).includes(n)||!n.widgets?.includes(w)||inactive(n)||!usableInputWidget(n,w)||w.value!==prior)return;
            if(typeof data.name!=='string'||!data.name||video&&(data.type&&data.type!=='input'||!(vic?VIC_VIDEO_EXT:VIDEO_EXT).test(data.name)))throw Error('Invalid native upload response');
            const value=(data.subfolder?data.subfolder+'/':'')+data.name;this.g.beforeChange?.();try{if(Array.isArray(w.options?.values)&&!w.options.values.includes(value))w.options.values.push(value);w.value=value;w.callback?.call(w,value,app.canvas,n,[0,0],undefined);}finally{this.g.afterChange?.();this.g.change?.();app.canvas?.setDirty?.(true,true);}this.message(video?'Input video loaded':'Input image loaded');
        }catch(error){if(this.alive())this.message(String(error.message||error),true);console.warn('[VicNodes Studio] media drop',error);}finally{this.dropping=false;if(this.alive()){this.fields.forEach(f=>this.syncField(f,true));this.refreshInputs();}}
    }
    inputTile(item,side){
        const tile=el('figure',side?'vs-side-input-tile':'vs-input-tile');
        if(item.mediaKind==='video'){
            tile.classList.add('vs-input-video-tile');
            const video=videoElement('vs-input-video','Input video');video.src=item.url;
            const error=el('p','vs-input-video-error','Input video cannot be played. Check the file or browser codec support.');error.hidden=true;error.setAttribute('role','status');
            video.addEventListener('error',()=>{if(video.hasAttribute('src'))error.hidden=false;});
            video.addEventListener('loadedmetadata',()=>{error.hidden=true;});
            tile.append(video,error);
        }else{
            const im=el('img');im.alt=item.label;im.loading='lazy';
            const note=ok=>{if(this.alive()&&im.isConnected)noteInputImageProof(this.g,item.url,ok);};
            im.addEventListener('load',()=>note(true));im.addEventListener('error',()=>note(false));im.src=item.url;tile.append(im);
        }
        tile.append(el('figcaption','',item.label));return tile;
    }
    syncInputTiles(container,items,side=false){
        const key=JSON.stringify(items);if(container.dataset.mediaKey===key)return;
        container.dataset.mediaKey=key;
        for(const v of container.querySelectorAll('video'))releaseVideo(v);
        container.replaceChildren();if(side&&items.length)container.append(el('span','vs-native-label','Input Preview'));
        for(const item of items)container.append(this.inputTile(item,side));
        if(side)container.hidden=!items.length;
    }
    refreshInputs() {
        for(const {n,b} of this.maskButtons||[])b.disabled=!maskTarget(n);
        const items=inputImages(this.g),isVideo=i=>i.inputKind==='video'||i.mediaKind==='video',imgs=items.filter(i=>!isVideo(i)),videos=items.filter(isVideo);
        for(const [id,slot] of this.inputSlots||[])this.syncInputTiles(slot,items.filter(i=>i.nodeId===id),true);
        this.syncInputTiles(this.inputGallery,imgs);this.inputSection.hidden=!imgs.length;
        this.syncInputTiles(this.inputVideoGallery,videos);this.inputVideoSection.hidden=!videos.length;
    }
    setRail(open,remember=false) {
        // Visibility is local to this view; native Settings owns the opening default.
        if(!open)for(const v of this.rail.querySelectorAll('video'))pauseVideo(v);
        this.railOpen=open;this.rail.hidden=!open;this.layout.classList.toggle('vs-with-assets',open);this.assetsButton.setAttribute('aria-expanded',String(open));this.assetsButton.classList.toggle('vs-assets-active',open);
    }
    allAssets(){return this.assets.groups.flatMap(g=>g.items);}
    disposeVideoThumbs(){
        this.videoThumbObserver?.disconnect();this.videoThumbObserver=null;
        for(const video of this.gallery?.querySelectorAll('video')||[])releaseVideo(video);
    }
    videoThumbnail(item){
        const video=videoElement('vs-video-thumb','',false);video.dataset.src=item.url;
        // Only fetch metadata / a preview frame for visible tiles. No autoplay
        // or duplicate audio streams; full controls live in Preview / Expand.
        if(window.IntersectionObserver){
            this.videoThumbObserver??=new window.IntersectionObserver(entries=>{
                if(this.closed)return;
                for(const {target,isIntersecting} of entries){
                    if(isIntersecting&&this.railOpen&&this.gallery.contains(target)){if(target.getAttribute('src')!==target.dataset.src)target.src=target.dataset.src;}
                    else releaseVideo(target);
                }
            },{root:this.rail,threshold:0.01});
            this.videoThumbObserver.observe(video);
        }
        return video;
    }
    refreshImages() {
        const imgs=outputMedia(this.g).filter(i=>!this.assets.suppressed?.has(resultKey(i))), byNode=new Map();
        for(const item of imgs){const a=byNode.get(item.nodeId)||[];a.push(item);byNode.set(item.nodeId,a);}
        const currentNodes=new Map(nodes(this.g).map(n=>[String(n.id),n]));
        // A cleared/removed output source clears its observed history. Persistent gallery removal is authoritative.
        for(const [id,old] of this.assets.snapshot) {
            const next=byNode.get(id)||[], n=currentNodes.get(id);
            const persistent=n&&adapterFor(n)?.name==='Persistent Save Image';
            if(!next.length||!n||persistent){const allowed=new Set(next.map(resultKey));for(const g of this.assets.groups)g.items=g.items.filter(i=>i.nodeId!==id || allowed.has(resultKey(i)));}
        }
        this.assets.groups=this.assets.groups.filter(g=>g.items.length);
        const known=new Set(this.allAssets().map(resultKey));let added=false;
        for(const [id,items] of byNode) {
            const fresh=items.filter(i=>!known.has(resultKey(i)));if(!fresh.length)continue;
            const observedKey=`observed:${++this.assets.seq}:${id}`;
            for(const item of fresh){const k=resultKey(item);const attributed=outputJobs.get(this.path)?.get(k);const run=attributed||(this.liveJob?.id&&!jobTimings.get(this.liveJob.id)?.baseline?.has(k)?this.liveJob.id:null);
                const groupKey=run?`${run}:${id}`:observedKey;
                let group=this.assets.groups.find(g=>g.key===groupKey);
                if(!group){group={key:groupKey,jobId:run||null,label:run?'Generation':'Observed outputs',node:title(currentNodes.get(id)||{}),time:Date.now(),items:[]};this.assets.groups.unshift(group);}
                group.items.unshift(item);known.add(k);added=true;
            }
        }
        this.assets.snapshot=byNode;
        const seen=seenOutputs.get(this.path)||new Set();for(const item of imgs)seen.add(resultKey(item));while(seen.size>2000)seen.delete(seen.values().next().value);seenOutputs.set(this.path,seen);
        for(const group of this.assets.groups){const t=jobTimings.get(group.jobId);if(t?.duration!=null)group.duration=t.duration;}

        // Bound memory and maintain most recent first, including within an output batch.
        let remaining=200;this.assets.groups=this.assets.groups.filter(g=>{g.items=g.items.slice(0,remaining);remaining-=g.items.length;return g.items.length>0;});
        if((added||!this.assetRenderKey&&this.assets.groups.length)&&this.autoRail)this.setRail(true);
        const all=this.allAssets();const hold=!liveEnabled()&&Boolean(this.liveJob);if(!hold&&(!all.some(i=>resultKey(i)===this.selected)||added&&this.followLatest))this.selected=all.length?resultKey(all[0]):'';
        const key=JSON.stringify(this.assets.groups);
        if(key!==this.assetRenderKey){this.assetRenderKey=key;this.disposeVideoThumbs();this.gallery.replaceChildren();for(const g of this.assets.groups){const box=el('section','vs-asset-group');const countVideos=g.items.filter(i=>i.mediaKind==='video').length,countImages=g.items.length-countVideos;const counts=[countImages?`${countImages} ${countImages===1?'image':'images'}`:'',countVideos?`${countVideos} ${countVideos===1?'video':'videos'}`:''].filter(Boolean).join(' · ');const label=el('div','vs-asset-label',`${g.label} · ${counts}`);box.append(label,el('p','vs-asset-source',`${g.node} · ${new Date(g.time).toLocaleTimeString()}${g.duration!=null?' · Run '+formatDuration(g.duration):''}`));const grid=el('div','vs-asset-grid');for(const item of g.items){const b=button('',()=>{this.followLatest=false;this.selected=resultKey(item);this.renderSelection()},'vs-thumb');b.dataset.key=resultKey(item);b.title=item.label;b.setAttribute('aria-label',item.label);if(item.mediaKind==='video'){b.classList.add('vs-video-tile');b.append(this.videoThumbnail(item),el('span','vs-video-badge','▶'));}else{const im=el('img');im.src=item.url;im.alt=item.label;im.loading='lazy';b.append(im);}grid.append(b);}box.append(grid);this.gallery.append(box);}}
        this.renderSelection();
    }
    renderSelection(){
        const all=this.allAssets(),idx=all.findIndex(i=>resultKey(i)===this.selected),item=all[idx];
        const live=Boolean(liveEnabled()&&this.liveURL&&this.followLatest&&this.liveJob);
        const src=live?this.liveURL:item?.url;
        showMedia(this.preview,this.video,this.videoError,src,live?'image':item?.mediaKind);this.empty.hidden=Boolean(src);
        this.imageCaption.textContent=live?'Live sampling preview · not a saved output':item?.label||'No image or video outputs reported by the active graph.';
        const downloadKind=item?.mediaKind==='video'?'video':'image';
        if(this.download.dataset.kind!==downloadKind){this.download.dataset.kind=this.viewerDownload.dataset.kind=downloadKind;this.download.textContent=this.viewerDownload.textContent=downloadKind==='video'?'Save Video':'Save Image';}
        this.counter.textContent=idx>=0?`${idx+1} / ${all.length}`:'0 / 0';this.prev.disabled=idx<=0;this.next.disabled=idx<0||idx>=all.length-1;this.viewerCounter.textContent=this.counter.textContent;this.viewerPrev.disabled=this.prev.disabled;this.viewerNext.disabled=this.next.disabled;
        this.expand.disabled=!item||live;this.download.disabled=!item||live;this.saveAll.disabled=!all.length;this.clearAll.disabled=!all.length||this.clearing;this.liveToggle.hidden=!this.liveJob||!liveEnabled();const following=!this.liveToggle.hidden&&this.followLatest;this.liveToggle.classList.toggle('vs-assets-active',following);this.liveToggle.setAttribute('aria-pressed',String(following));
        for(const b of this.gallery.querySelectorAll('.vs-thumb'))b.classList.toggle('vs-selected',b.dataset.key===this.selected&&!live);
        if(this.viewer.open){pauseVideo(this.video);if(!item)this.viewer.close();else showMedia(this.viewerImg,this.viewerVideo,this.viewerVideoError,item.url,item.mediaKind);}
    }
    stepImage(step){const all=this.allAssets(),idx=all.findIndex(i=>resultKey(i)===this.selected),next=all[idx+step];if(next){this.followLatest=false;this.selected=resultKey(next);this.renderSelection();}}
    openViewer(){const item=this.allAssets().find(i=>resultKey(i)===this.selected);if(!item||liveEnabled()&&this.liveURL&&this.followLatest&&this.liveJob)return;pauseVideo(this.video);showMedia(this.viewerImg,this.viewerVideo,this.viewerVideoError,item.url,item.mediaKind);this.viewer.showModal();}
    downloadItem(item){try{const url=new URL(item.url,location.href);if(url.origin!==location.origin)throw Error('Not a native media URL');if(url.pathname.endsWith('/vicvideo/preview'))url.pathname=url.pathname.replace(/\/vicvideo\/preview$/,'/vicvideo/download');else if(!url.pathname.endsWith('/view'))throw Error('Not a native media URL');const a=el('a');a.href=url.href;a.download=item.filename||url.searchParams.get('filename')||'image.png';document.body.append(a);a.click();a.remove();}catch{this.message('Cannot download this file from the native server.',true);}}
    downloadSelected(){const item=this.allAssets().find(i=>resultKey(i)===this.selected);if(item)this.downloadItem(item);}
    downloadAll(){const seen=new Set();for(const i of this.allAssets())if(!seen.has(i.url)){seen.add(i.url);this.downloadItem(i);}this.message('Downloads requested · allow multiple downloads if prompted');}
    async clearAssets(){
        if(this.clearing||this.presetBusy||!this.alive()||!this.allAssets().length)return;
        if(!confirm(translate('Clear this Workflow’s gallery? Saved media files and input images will not be deleted. Persistent galleries may be shared with other Workflows.')))return;
        this.clearing=true;this.clearAll.disabled=true;
        // Ordinary Save Image and other outputs are hidden only in this Studio
        // session. Persistent Save Image owns its actual gallery state.
        this.assets.clearEpoch=(this.assets.clearEpoch||0)+1;
        const raw=outputMedia(this.g),observed=[...this.allAssets(),...raw],ids=new Set(observed.map(i=>i.nodeId));
        const persistent=nodes(this.g).filter(n=>adapterFor(n)?.name==='Persistent Save Image'&&(ids.has(String(n.id))||persistentGalleryHasImages(n)));
        const persistentIds=new Set(persistent.map(n=>String(n.id)));
        this.assets.suppressed??=new Set();
        for(const item of observed)if(!persistentIds.has(item.nodeId))this.assets.suppressed.add(resultKey(item));
        let missed=0;
        try{
            // Run each original reset at most once; a failure leaves that
            // native gallery visible instead of pretending it was cleared.
            for(const n of persistent){
                const alive=()=>this.alive()&&nodes(this.g).includes(n);
                if(!alive())break;
                try{if(!await resetPersistentGallery(n,alive))missed++;}
                catch(e){console.warn('[VicNodes Studio] reset gallery failed',e);missed++;}
            }
            for(const group of this.assets.groups)group.items=group.items.filter(i=>persistentIds.has(i.nodeId));
            this.assets.groups=this.assets.groups.filter(g=>g.items.length);
            if(this.alive()){
                this.selected='';this.followLatest=true;if(this.viewer.open)this.viewer.close();this.refreshImages();
                this.message(missed?'Studio outputs cleared · some persistent galleries could not be reset':'Gallery cleared · saved files retained',missed>0);
            }
        }finally{this.clearing=false;if(this.alive())this.renderSelection();}
    }
    async refreshModels(){
        if(!this.alive()||this.suspended||this.busy||this.executionPending||this.presetBusy||this.refreshingModels||this.memoryRequest||switching)return;
        const refresh=nativeRefreshAction();
        if(!refresh){this.message('Native model refresh unavailable on this frontend.',true);return;}
        if(this.root.contains(document.activeElement))document.activeElement.blur();
        if(!this.alive())return;
        this.refreshingModels=true;this.syncRunControls();
        if(!this.liveJob&&executionViews.get(this.path)?.phase!=='queued')this.message('Refreshing models and node definitions…');
        try{
            const result=await refresh();
            if(!this.alive())return;
            if(result===false)throw Error('ComfyUI refused to refresh node definitions.');
            this.rebuild();
            if(!this.liveJob&&executionViews.get(this.path)?.phase!=='queued')this.message('Models and node definitions refreshed');
        }catch(e){
            console.warn('[VicNodes Studio] native refresh failed',e);
            if(this.alive())this.message('Model refresh failed · inspect ComfyUI.',true);
        }finally{
            this.refreshingModels=false;if(this.alive())this.syncRunControls();
        }
    }
    async requestMemory(kind){
        const spec=MEMORY_COMMANDS[kind];
        if(!spec||!this.alive()||this.suspended||switching||this.presetBusy||this.busy||this.executionPending||this.refreshingModels||this.memoryRequest||nativeRunActive())return;
        const command=nativeCommandAction(spec.id);
        if(!command){this.message('Native memory command unavailable on this frontend.',true);return;}
        this.memoryRequest=kind;this.syncRunControls();
        try{
            this.message(spec.label+' requested');
            const result=await command();
            if(result===false&&this.alive())this.message(spec.label+' was refused by ComfyUI.',true);
        }catch(e){
            console.warn('[VicNodes Studio] native memory command failed',e);
            if(this.alive())this.message(spec.label+' failed · inspect ComfyUI.',true);
        }finally{
            this.memoryRequest=null;if(this.alive())this.syncRunControls();
        }
    }
    syncRunControls(){
        const q=nativeQueueSettings();if(q&&document.activeElement!==this.batchCount)this.batchCount.value=String(batchValue(q.batchCount));
        this.runMode.disabled=!q||this.busy;this.runMode.value=q?.mode==='instant-running'?'instant-idle':q?.mode??'disabled';this.runMode.title=q?'Native ComfyUI Auto Queue mode':'Auto Queue unavailable on this frontend; manual Run remains available';
        this.runButton.disabled=this.busy||this.executionPending||this.refreshingModels||!!this.memoryRequest||!!this.presetBusy||!nodes(this.g).length;this.frontButton.disabled=this.runButton.disabled;
        const refreshAvailable=!!nativeRefreshAction();
        this.refreshModelsButton.disabled=!refreshAvailable||!!this.presetBusy||this.busy||this.executionPending||this.refreshingModels||!!this.memoryRequest;
        this.refreshModelsButton.title=this.refreshingModels?'Refreshing models and node definitions…':refreshAvailable?'Refresh models and node definitions (R)':'Native model refresh unavailable on this frontend';
        this.refreshModelsButton.classList.toggle('vs-refreshing',this.refreshingModels);this.refreshModelsButton.setAttribute('aria-busy',String(this.refreshingModels));
        const running=nativeRunActive();
        for(const [kind,b] of [['models',this.unloadModelsButton],['cache',this.freeCacheButton]]){
            const spec=MEMORY_COMMANDS[kind],available=!!nativeCommandAction(spec.id),pending=this.memoryRequest===kind;
            b.disabled=!available||!!this.presetBusy||this.busy||this.executionPending||this.refreshingModels||!!this.memoryRequest||running;
            b.title=!available?spec.label+' unavailable on this frontend':pending?spec.label+' requested…':running?spec.help+' Wait until generation finishes.':spec.help;
            b.setAttribute('aria-busy',String(pending));
        }
        this.interruptButton.disabled=!running||nativeQueue.mutating;this.syncPresets(); 
    }
    async interrupt(){
        if(nativeQueue.mutating)return;
        const q=nativeQueueSettings();if(q?.mode==='instant-running')q.mode='instant-idle';
        try{const command=app.extensionManager?.command;if(typeof command?.execute==='function'&&list(command?.commands).some(c=>c.id==='Comfy.Interrupt'))await command.execute('Comfy.Interrupt');else if(typeof api?.interrupt==='function')await api.interrupt();else throw Error('Native interrupt unavailable');this.message('Interrupt requested');}catch(e){this.message(String(e.message||e),true);}finally{nativeQueue.invalidate(true);}
    }
    bindExecution(){installExecution();const state=executionViews.get(this.path);if(state)this.applyExecution(state);}
    unbindExecution(){}
    applyExecution(state){
        if(!this.alive())return;this.renderFlow(state);
        if(state.phase==='running'){
            const changed=this.liveJob?.id!==state.id;
            if(changed){this.clearLive();this.followLatest=true;}
            this.liveJob={id:state.id,node:state.node};
            this.progressBox.hidden=false;
            if(state.fraction==null)this.progressBar.removeAttribute('value');else this.progressBar.value=state.fraction;
            this.message(state.label||'Executing Workflow…');
            if(!liveEnabled()){this.clearLive();this.lastLiveBlob=null;}else if(state.blob&&this.lastLiveBlob!==state.blob){this.lastLiveBlob=state.blob;this.showLive(state.blob);}
            this.renderSelection();
        }else if(state.phase==='queued'){
            this.progressBox.hidden=false;this.progressBar.removeAttribute('value');this.message('Queued · waiting for execution');
        }else if(state.phase==='success'||state.phase==='error'){
            // Refresh while the job ID is still available for grouping its final batch.
            if(this.liveJob?.id===state.id){this.finishExecution(state.label,state.phase==='error');}
            else{this.progressBox.hidden=true;this.message(state.label,state.phase==='error');this.refreshImages();}
            this.syncDiagnostics();
        }
        if(Number.isFinite(queueRemaining))this.footerInfo.textContent=`Native ComfyUI queue · ${queueRemaining} remaining`;
    }
    clearLive(){if(this.liveURL){URL.revokeObjectURL(this.liveURL);this.liveURL=null;}}
    showLive(blob){const old=this.liveURL;this.liveURL=URL.createObjectURL(blob);this.renderSelection();if(old)URL.revokeObjectURL(old);}
    finishExecution(label,error=false){this.refreshImages();this.liveJob=null;if(!liveEnabled()&&this.followLatest)this.selected=this.allAssets().length?resultKey(this.allAssets()[0]):'';this.clearLive();this.lastLiveBlob=null;this.progressBar.value=error?0:1;this.progressBox.hidden=error;this.message(label,error);this.renderSelection();clearTimeout(this.progressHideTimer);this.progressHideTimer=setTimeout(()=>{if(!this.liveJob&&!this.busy)this.progressBox.hidden=true;},600);}
    tick() {
        if(!this.alive()) { this.close(); return; }
        if(this.suspended)return;
        this.toastBridge?.sync();
        if((!this.sections.contains(document.activeElement)||!document.activeElement?.matches('textarea,input:not([type=checkbox]):not([type=button]),select:not(.vs-mode-select)'))&&(graphSignature(this.g)!==this.structureKey||JSON.stringify([...workflowDiagnostics(this.g,this.path).nodes.keys()].sort())!==this.diagnosticCardKey))this.rebuild();
        this.fields.forEach(f=>this.syncField(f));this.syncDiagnostics();this.syncRunControls();this.renderFlow(executionViews.get(this.path));if(!liveEnabled()){this.clearLive();this.lastLiveBlob=null;}else{const state=executionViews.get(this.path);if(state?.phase==='running'&&state.blob&&this.lastLiveBlob!==state.blob){this.lastLiveBlob=state.blob;this.showLive(state.blob);}}this.renderTabs();this.refreshImages(); this.refreshInputs();this.queuePanel?.render();
    }
    async run(number=0) {
        if(this.busy || this.executionPending || this.refreshingModels || this.memoryRequest || this.presetBusy || !this.alive() || !nodes(this.g).length) return;
        if(this.root.contains(document.activeElement)) document.activeElement.blur();
        const count=batchValue(this.batchCount.value);const q=nativeQueueSettings();fallbackBatch=count;if(q)q.batchCount=count;this.batchCount.value=String(count);this.busy=true; this.syncRunControls();if(!this.liveJob){this.progressBox.hidden=false;this.progressBar.removeAttribute('value');this.message('Submitting to native ComfyUI queue…');}const pending={path:this.path,graph:this.g};pendingSubmission=pending;const prior=executionViews.get(this.path);if(prior?.phase==='error'){executionViews.delete(this.path);this.syncDiagnostics();this.message('Submitting to native ComfyUI queue…');}
        try {
            const result=await app.queuePrompt(number,count);
            const accepted=queueJobId(result);if(accepted)rememberQueueOwner(accepted,pending.path);
            if(result!==false&&q?.mode==='instant-idle'&&this.alive())q.mode='instant-running';
            if(!this.alive()) return;
            if(result===false){this.progressBox.hidden=!this.liveJob;if(!this.liveJob)executionViews.set(this.path,{phase:'error',label:'Queue refused · inspect Workflow errors'});this.syncDiagnostics();this.message('Queue refused · inspect Workflow errors',true);}else if((executionViews.get(this.path)===prior||prior?.phase==='error'&&!executionViews.has(this.path))&&!this.liveJob){const id=result?.prompt_id??result?.promptId;if(id)jobOwners.set(String(id),this.path);const state={id:id?String(id):null,path:this.path,phase:'queued',trace:[],traceOmitted:0};executionViews.set(this.path,state);this.applyExecution(state);}
        } catch(err) { console.error('[VicNodes Studio] queue failed',err); if(this.alive()) {this.progressBox.hidden=!this.liveJob;if(!this.liveJob)executionViews.set(this.path,{phase:'error',label:'Queue failed',failure:{message:diagnosticMessage(err)}});this.syncDiagnostics();this.message('Queue failed · '+diagnosticMessage(err),true);} }
        finally { if(pendingSubmission===pending)pendingSubmission=null;this.busy=false;nativeQueue.invalidate(true); if(this.alive()) { this.syncRunControls(); this.tick(); } }
    }
}
// Workflow Library: use the existing ComfyUI workspace, never write workflow files.
const workspace = () => app.extensionManager?.workflow;
const list = value => Array.isArray(value) ? value : [];
const workflowPath = w => typeof w?.path === 'string' ? w.path : '';
const activePath = () => workflowPath(workspace()?.activeWorkflow);
const viewSessions=new Map(),executionViews=new Map(),jobOwners=new Map();
// Unlike the live preview's historical fallback, queue names must not guess
// that an unidentified external job belongs to whichever tab happens to be open.
const confirmedQueueOwners=new Map();
function rememberQueueOwner(id,path){
    if(!id||!path)return;
    confirmedQueueOwners.delete(id);confirmedQueueOwners.set(id,path);jobOwners.set(id,path);
    while(confirmedQueueOwners.size>1000)confirmedQueueOwners.delete(confirmedQueueOwners.keys().next().value);
    while(jobOwners.size>500)jobOwners.delete(jobOwners.keys().next().value);
}
function queuePathForWorkflowId(id){
    if(id==null||!String(id))return null;
    const w=workspace(),opened=[...list(w?.openWorkflows),w?.activeWorkflow].filter(Boolean);
    const matches=new Set(opened.filter(item=>[item.graph?.id,item.activeState?.id,item===w?.activeWorkflow?graph()?.id:null].some(x=>x!=null&&String(x)===String(id))).map(workflowPath).filter(Boolean));
    return matches.size===1?[...matches][0]:null;
}
function queuePath(job){return confirmedQueueOwners.get(job.id)||queuePathForWorkflowId(job.workflowId);}
function describeQueueJob(job,progress){
    const path=queuePath(job),w=list(workspace()?.openWorkflows).find(w=>workflowPath(w)===path),g=path===activePath()?graph():w?.graph;
    const name=path?String(w?.filename||path.split('/').pop()).replace(/\.json$/i,''):job.workflowName;
    const state=path?executionViews.get(path):null,matching=state?.id===job.id&&state.phase==='running'?state:null;
    const id=progress?.node??matching?.node, n=id!=null?nodes(g).find(n=>String(n.id)===String(id)):null;
    return {name,path,node:id==null?null:n?title(n):'Node #'+id,fraction:progress?.fraction??matching?.fraction??null};
}
function queuePhaseForPath(path){
    if(!nativeQueue.error){
        if(nativeQueue.snapshot.running.some(j=>queuePath(j)===path))return 'running';
        if(nativeQueue.snapshot.pending.some(j=>queuePath(j)===path))return 'queued';
        // A fresh server snapshot wins over a stale socket phase or missed
        // terminal event, without discarding the preview's execution history.
        const state=executionViews.get(path);
        if(nativeQueue.fresh&&['running','queued'].includes(state?.phase)&&!nativeQueue.snapshot.running.some(j=>j.id===state.id)&&!nativeQueue.snapshot.pending.some(j=>j.id===state.id))return undefined;
    }
    return executionViews.get(path)?.phase;
}
function reconcileQueueSnapshot(snapshot){
    queueRemaining=snapshot.count;if(current?.alive())current.footerInfo.textContent=`Native ComfyUI queue · ${snapshot.count} remaining`;
    const jobs=[...snapshot.running,...snapshot.pending],ids=new Set(jobs.map(j=>j.id));
    for(const j of jobs){const path=queuePath(j);if(path)rememberQueueOwner(j.id,path);}
    // The queue can be changed from the native canvas or another window; do
    // not strand a tab/status in Queued after all its accepted prompts vanish.
    for(const [path,state] of executionViews){
        if(state.phase!=='queued'||pendingSubmission?.path===path||current?.path===path&&current.busy)continue;
        if(state.id&&ids.has(String(state.id)))continue;
        const next=snapshot.pending.find(j=>queuePath(j)===path)||snapshot.running.find(j=>queuePath(j)===path);
        if(next){executionViews.set(path,{...state,id:next.id});continue;}
        if(!state.id&&jobs.some(j=>!queuePath(j)))continue;
        executionViews.delete(path);
        if(current?.path===path&&current.alive()&&!current.liveJob){current.progressBox.hidden=true;current.renderFlow(null);current.message('Ready · active Workflow');}
    }
    if(current?.alive()){current.renderTabs();current.syncRunControls();}
}
const nativeQueue=new NativeQueueMonitor(api,reconcileQueueSnapshot);
const jobTimings=new Map(),outputJobs=new Map(),seenOutputs=new Map();
function formatDuration(ms){const sec=Math.max(0,ms/1000);return sec<60?`${sec.toFixed(1)}s`:`${Math.floor(sec/60)}m ${(sec%60).toFixed(1)}s`;}
function rememberJob(id,path,confirmed){if(jobTimings.has(id))return;const baseline=new Set(seenOutputs.get(path)||[]);if(path===activePath())for(const i of outputMedia(graph()))baseline.add(resultKey(i));jobTimings.set(id,{start:confirmed?performance.now():null,baseline});while(jobTimings.size>500)jobTimings.delete(jobTimings.keys().next().value);}
function recordExecuted(state,d){if(!state||!d?.output)return;const id=String(d.display_node??d.node??'');if(!id)return;const g=state.path===activePath()?graph():list(workspace()?.openWorkflows).find(w=>workflowPath(w)===state.path)?.graph;const n=nodes(g).find(n=>String(n.id)===id);if(!n)return;rememberVideoResult(g,state.path,n,d.output,state.id);const timing=jobTimings.get(state.id);if(!timing)return;const map=outputJobs.get(state.path)||new Map();for(const {item,url} of mediaEntries(d.output)){if(isInputImage(n,item))continue;const k=resultKey({url,nodeId:id,filename:item.filename});if(!timing.baseline.has(k)&&!map.has(k))map.set(k,state.id);}while(map.size>2000)map.delete(map.keys().next().value);outputJobs.set(state.path,map);}

// Cached executions or custom frontends can omit the raw video field from
// nodeOutputs. Recover a missing video descriptor from the exact job history.
async function recoverVideoHistory(state){
    if(!state?.id||typeof api?.fetchApi!=='function')return;
    const path=state.path,w=list(workspace()?.openWorkflows).find(w=>workflowPath(w)===path);
    const g=path===activePath()?graph():w?.graph;if(!g)return;
    const candidates=nodes(g).filter(n=>isVideoOutputNode(n)&&!inactive(n));
    if(!candidates.length)return;
    const session=resultSession(g,path),epoch=session.clearEpoch||0;
    const missing=()=>candidates.filter(n=>nodes(g).includes(n)&&session.eventMedia?.get(String(n.id))?.job!==state.id);
    if(!missing().length)return;
    const valid=()=>executionViews.get(path)?.id===state.id&&(session.clearEpoch||0)===epoch&&(path===activePath()?graph()===g:list(workspace()?.openWorkflows).some(w=>workflowPath(w)===path&&w.graph===g));
    try{
        // History may be published just after execution_success, so retry a
        // missing job a small, bounded number of times. Never scan all history.
        for(const delay of [250,650,1200]){
            await new Promise(resolve=>setTimeout(resolve,delay));
            if(!valid()||!missing().length)return;
            const response=await api.fetchApi('/history/'+encodeURIComponent(state.id));
            if(!response.ok){if(response.status===404)continue;return;}
            const data=await response.json();if(!valid())return;
            const history=data?.[state.id];if(!history?.outputs)continue;
            for(const n of missing()){
                const output=history.outputs[String(n.id)];if(!output)continue;
                recordExecuted(state,{node:n.id,output});
            }
            if(current?.path===path&&current.alive())current.refreshImages();
            return;
        }
    }catch(error){console.debug('[VicNodes Studio] video history unavailable',error);}
}

let executionInstalled=false,activeSocketJob=null,queueRemaining=null,pendingSubmission=null;
function installExecution(){
    if(executionInstalled||!api?.addEventListener)return;executionInstalled=true;
    const on=(name,fn)=>api.addEventListener(name,e=>fn(e.detail));
    const jobId=d=>d&&typeof d==='object'?(d.prompt_id??d.jobId??d.promptId):null;
    const nodeLabel=id=>title(nodes(graph()).find(n=>String(n.id)===String(id))||{title:`Node #${id}`});
    const publish=(path,state)=>{
        const w=list(workspace()?.openWorkflows).find(w=>workflowPath(w)===path);const live=path===activePath()?graph():(w?.graph||w?.activeState);
        state=updateExecutionTrace(executionViews.get(path),state,id=>{const n=nodes(live).find(n=>String(n.id)===String(id));return n?title(n):'Node #'+id;});
        executionViews.set(path,state);if(current?.path===path&&current.alive())current.applyExecution(state);if(current?.alive()){current.renderTabs();current.syncRunControls();}};
    function owner(id,d,allowActive=false){
        if(!id)return null;id=String(id);const certain=confirmedQueueOwners.get(id);if(certain)return certain;
        const wf=d?.workflow_id??d?.workflowId;let path=null;
        if(wf!=null){path=queuePathForWorkflowId(wf);if(path)rememberQueueOwner(id,path);}
        else if(jobOwners.has(id))return jobOwners.get(id);
        else if(pendingSubmission)path=pendingSubmission.path;
        else if(allowActive){const queued=[...executionViews.entries()].filter(([,v])=>v.phase==='queued'&&(!v.id||String(v.id)===id));if(queued.length===1)path=queued[0][0];else if(!queued.length)path=activePath();}
        if(path){jobOwners.set(id,path);if(jobOwners.size>500)jobOwners.delete(jobOwners.keys().next().value);return path;}return null;
    }
    function start(id,d,confirmed=false){if(!id)return null;id=String(id);const path=owner(id,d,true);activeSocketJob=id;if(!path)return null;const old=executionViews.get(path);if(old?.id===id&&old.phase==='running')return old;rememberJob(id,path,confirmed);const state={id,path,phase:'running',node:null,fraction:null,label:'Executing Workflow…',blob:null};publish(path,state);return state;}
    function running(d,allowStart=false){const raw=jobId(d)??activeSocketJob;if(!raw)return null;const id=String(raw),path=owner(id,d,false);if(!path)return null;const state=executionViews.get(path);if(state?.id===id&&state.phase==='running')return state;if(allowStart&&jobId(d)&&state?.id!==id)return start(id,d);if(allowStart&&jobId(d)&&state?.phase==='queued')return start(id,d);return null;}
    function update(state,patch){if(state)publish(state.path,{...state,...patch});}
    function finish(d,error,label){const state=running(d);if(!state){const id=jobId(d)??activeSocketJob;if(id!=null&&String(id)===activeSocketJob){activeSocketJob=null;if(current?.alive())current.syncRunControls();}return;}const timing=jobTimings.get(state.id);if(timing?.start!=null&&!error)timing.duration=performance.now()-timing.start;update(state,{phase:error?'error':'success',fraction:error?0:1,label,blob:null,interrupted:label==='Execution interrupted',failure:error&&label!=='Execution interrupted'?{node:d?.display_node??d?.node_id??d?.node??state.node,message:diagnosticMessage(d?.exception_message??d?.exception_type??label)}:null});if(activeSocketJob===state.id)activeSocketJob=null;if(current?.alive())current.syncRunControls();if(!error)void recoverVideoHistory(state);}
    on('execution_start',d=>start(jobId(d)??(typeof d==='string'?d:null),d,true));
    on('promptQueued',d=>{const id=jobId(d);if(id){const path=queuePathForWorkflowId(d?.workflow_id??d?.workflowId)||pendingSubmission?.path;if(path)rememberQueueOwner(String(id),path);}});
    on('executing',d=>{const state=running(d,true);if(!state)return;const object=d!==null&&typeof d==='object';const id=object?(d.display_node??d.node):d;
        // Legacy clients emit the node ID directly; an object missing node is not a terminal event.
        if(id==null){if(d===null){if(state.node!=null)finish({prompt_id:state.id},false,'Execution complete');}else if(object&&Object.prototype.hasOwnProperty.call(d,'node')&&d.node===null&&jobId(d)){/* explicit success or legacy queue-idle fallback below */update(state,{label:'Finalizing Workflow…',fraction:null,terminalHint:true});}return;}
        if(typeof id!=='string'&&typeof id!=='number')return;
        update(state,{node:id,fraction:null,label:state.path===activePath()?`${nodeLabel(id)} · running`:`Node #${id} · running`,terminalHint:false});
    });
    on('progress',d=>{const state=running(d,true);if(!state||!Number.isFinite(d?.value)||!(d.max>0))return;const id=d.display_node??d.node??state.node;update(state,{node:id,fraction:Math.max(0,Math.min(.995,d.value/d.max)),label:`${state.path===activePath()?nodeLabel(id):'Sampling'} · ${d.value} / ${d.max} steps`,terminalHint:false});});
    on('progress_state',d=>{const state=running(d,true);if(!state)return;const active=Object.values(d?.nodes??{}).find(n=>n?.state==='running'&&n.max>0);if(active){const id=active.display_node_id??active.node_id??state.node;update(state,{node:id,fraction:Math.max(0,Math.min(.995,active.value/active.max)),label:`${state.path===activePath()?nodeLabel(id):'Sampling'} · ${active.value} / ${active.max} steps`,terminalHint:false});}});
    on('b_preview',d=>{const state=running(d);const blob=d instanceof Blob?d:d?.blob;if(state&&blob instanceof Blob)update(state,{blob});});
    on('b_preview_with_metadata',d=>{const state=running(d,true);if(state&&d?.blob instanceof Blob)update(state,{blob:d.blob});});
    on('executed',d=>{const id=jobId(d),latePath=id!=null?jobOwners.get(String(id)):null,late=latePath?executionViews.get(latePath):null;const state=running(d)||(late&&String(late.id)===String(id)?late:null);recordExecuted(state,d);if(state&&current?.path===state.path)queueMicrotask(()=>{if(current?.path===state.path&&current.alive())current.refreshImages();});});
    on('execution_success',d=>finish(d,false,'Execution complete'));
    on('execution_error',d=>finish(d,true,'Execution failed'));
    on('execution_interrupted',d=>finish(d,true,'Execution interrupted'));
    on('status',d=>{const q=queueCount(d);if(q==null)return;queueRemaining=q;if(current&&!current.closed)current.footerInfo.textContent=`Native ComfyUI queue · ${q} remaining`;const state=running(null);if(q===0&&state?.terminalHint)finish({prompt_id:state.id},false,'Execution complete');});
}
function entries() {
    const store = workspace();
    if (!store) return [];
    const opened = list(store.openWorkflows);
    const openPaths = new Set(opened.map(workflowPath));
    const saved = list(store.persistedWorkflows ?? store.workflows).filter(w => w.isPersisted !== false && !w.isTemporary && /\.json$/i.test(workflowPath(w)) && !/(^|\/)\.[^/]+$/.test(workflowPath(w)) && !workflowPath(w).startsWith('subgraphs/'));
    const byPath = new Map();
    for (const w of [...saved, ...opened, store.activeWorkflow]) {
        const path = workflowPath(w);
        if (!path) continue;
        const relative = path.replace(/^workflows\//,'');
        const parts = relative.split('/');
        const name = parts.pop().replace(/\.json$/i,'');
        byPath.set(path,{w,path,name,folder:parts.join('/'),open:openPaths.has(path),active:path===activePath(),saved:saved.some(s=>workflowPath(s)===path),modified:!!w.isModified});
    }
    return [...byPath.values()].sort((a,b)=>Number(b.active)-Number(a.active)||a.path.localeCompare(b.path,undefined,{numeric:true,sensitivity:'base'}));
}
let library=null, switching=false;
async function activateWorkflow(entry) {
    const store=workspace();
    if (!store) throw new Error('Native Workflow workspace is unavailable.');
    if (activePath()===entry.path) return;
    const target = store.getWorkflowByPath?.(entry.path) ?? entries().find(e=>e.path===entry.path)?.w;
    if (!target) throw new Error('Workflow is no longer available. Refresh the library.');
    // Native next/previous commands activate the actual graph, preserving open tab state.
    const opened=list(store.openWorkflows);
    const targetIndex=opened.findIndex(w=>workflowPath(w)===entry.path);
    if (targetIndex>=0) {
        const commands=list(app.extensionManager?.command?.commands);
        const next=commands.find(c=>c.id==='Workspace.NextOpenedWorkflow')?.function;
        const prev=commands.find(c=>c.id==='Workspace.PreviousOpenedWorkflow')?.function;
        let index=opened.findIndex(w=>workflowPath(w)===activePath());
        if (index<0 || (!next && !prev)) throw new Error('Switch to this open tab in the native canvas first. Your edits were not overwritten.');
        for (let i=0;i<opened.length && activePath()!==entry.path;i++) {
            const action=targetIndex>index ? next : prev;
            if(typeof action!=='function') throw new Error('Native tab navigation is unavailable. Select the tab in the canvas.');
            const old=activePath();
            await action();
            if (activePath()===old) throw new Error('Native tab navigation did not complete.');
            index=list(store.openWorkflows).findIndex(w=>workflowPath(w)===activePath());
            if(index<0) throw new Error('The native tab list changed.');
        }
    } else {
        // Load only a closed Workflow. Never fetch a saved copy over an existing tab.
        if (target.isModified) throw new Error('This Workflow has an unsaved draft. Open it in the native canvas first.');
        if (typeof target.load!=='function' || typeof app.loadGraphData!=='function') throw new Error('Native Workflow loading is unavailable on this frontend.');
        const origin=activePath(), originGraph=graph();
        const loaded=target.isLoaded ? target : (await target.load()) || target;
        if (activePath()!==origin || graph()!==originGraph || list(store.openWorkflows).some(w=>workflowPath(w)===entry.path)) throw new Error('The workspace changed while loading. Please retry.');
        const data=loaded.activeState ?? target.activeState;
        if (!data || !Array.isArray(data.nodes)) throw new Error('The file is not a supported editable Workflow.');
        const result=await app.loadGraphData(data,true,true,target,{initiator:'user'});
        if(result===false) throw new Error('ComfyUI could not load this Workflow.');
    }
    if(activePath()!==entry.path) throw new Error('ComfyUI did not activate the requested Workflow.');
}
async function switchStudioTab(path,closeTab){
    if(switching||!current||current.busy||current.refreshingModels||current.memoryRequest||current.presetBusy||current.suspended)return;
    const original=current, entry=entries().find(e=>e.path===path&&e.open);if(!entry)return;
    if(!closeTab&&entry.active)return;
    const command=list(app.extensionManager?.command?.commands).find(c=>c.id==='Workspace.CloseWorkflow')?.function;
    if(closeTab&&typeof command!=='function'){original.message('Native close command unavailable; close the tab on canvas.',true);return;}
    switching=true;original.saveView();
    // Opaque curtain prevents a canvas flash while native navigation rebuilds the graph.
    const curtain=el('div','vs-switch-curtain');applyTheme(curtain);document.body.append(curtain);
    const before=new Set(nativeOverlays());const raised=new Set();let observer=null, failure=null;
    try{
        original.close();
        if(!entry.active)await activateWorkflow(entry);
        if(closeTab){
            // Let native Save/Discard/Cancel confirmation appear above the curtain.
            const raise=()=>{for(const e of nativeOverlays().filter(e=>!before.has(e)&&e!==curtain&&!e.contains(curtain))){if(!e.closest('.vs-switch-curtain')){e.classList.add('vs-native-front');raised.add(e);}}};
            observer=setInterval(raise,80);await command();
            if(!list(workspace()?.openWorkflows).some(w=>workflowPath(w)===path)){viewSessions.delete(path);executionViews.delete(path);}
        }
    }catch(error){failure=error;notifyLibraryError(error);}
    finally{clearInterval(observer);for(const e of raised)e.classList.remove('vs-native-front');switching=false;await openStudio();curtain.remove();if(failure)current?.message(String(failure.message||failure),true);}
}
function selectCopyField(field){
    if(!field?.isConnected)return;
    try{field.focus({preventScroll:true});field.select();}catch{}
}
// Async Clipboard requires a secure context and permission. A click-triggered
// legacy copy may still work on HTTP LAN installations. Keep selection inside
// the active modal (a body-level element would be inert under showModal()).
async function copyLocalText(text,dialog,field=null,isCurrent=()=>true){
    if(!text||!dialog?.open||!dialog.isConnected||!isCurrent())return false;
    try{
        const clipboard=globalThis.navigator?.clipboard;
        if(typeof clipboard?.writeText==='function'){await clipboard.writeText(text);return true;}
    }catch{}
    if(!dialog.open||!dialog.isConnected||!isCurrent()||typeof document.execCommand!=='function')return false;
    const previous=document.activeElement;
    let target=field,temporary=false;
    if(!target||!dialog.contains(target)||target.value!==text){
        target=el('textarea','vs-copy-buffer');target.readOnly=true;target.tabIndex=-1;target.value=text;
        dialog.append(target);temporary=true;
    }
    try{
        selectCopyField(target);
        return document.activeElement===target&&document.execCommand('copy')===true;
    }catch{return false;}
    finally{
        if(temporary)target.remove();
        if(previous?.isConnected&&dialog.contains(previous)&&previous!==target){try{previous.focus({preventScroll:true});}catch{}}
    }
}
async function chooseDroppedFiles(original,files,altHeld,nativeArgs=null){
    if(files.length!==1||!imageFile(files[0]))return importDroppedFiles(original,files,altHeld,nativeArgs);
    if(original.dropDialog?.open||original.presetBusy||!original.alive())return false;
    // Resolve the native handleFile caller only after an explicit action or cancel.
    return new Promise(resolve=>{
        const d=childDialog(original.root,'vs-cover-dialog vs-drop-dialog','Import image'),header=el('div','vs-builder-head'),body=el('div','vs-cover-body');original.dropDialog=d;
        header.append(el('h2','','Import Image'),button('Cancel',()=>d.close()));body.append(el('p','vs-summary',files[0].name));
        let chosen=false;
        const pick=async studio=>{chosen=true;d.close();resolve(await importDroppedFiles(original,files,altHeld,nativeArgs,studio));};
        body.append(button('Close the Studio and load the Workflow',()=>pick(false)),button('Load Workflow in Studio',()=>pick(true),'vs-primary'),button('Copy Positive / Negative Prompt',async()=>{
            const metadata=await readPngMetadata(files[0]);if(!d.open||!original.alive())return;
            let results=[];try{results=extractPrompts(metadata);}catch(e){console.warn('[VicNodes Studio] unsupported prompt metadata',e);}if(!results.length){feedback.textContent='No traceable prompt found. Copy supports ComfyUI PNG metadata; other formats or custom conditioning paths may be unavailable.';return;}
            body.replaceChildren(el('p','vs-summary','Embedded source prompts. Select a sampler if multiple prompt pairs were found.'));
            const select=el('select','vs-input');select.setAttribute('aria-label','Prompt source');results.forEach((r,i)=>{const o=el('option','',r.label+' · '+r.source);o.value=String(i);select.append(o);});
            const pos=el('textarea','vs-input'),neg=el('textarea','vs-input');pos.readOnly=neg.readOnly=true;pos.rows=5;neg.rows=3;pos.setAttribute('aria-label','Positive prompt');neg.setAttribute('aria-label','Negative prompt');
            const manual=el('textarea','vs-input');manual.readOnly=true;manual.rows=5;manual.hidden=true;manual.setAttribute('aria-label','Combined prompts');
            const note=el('p','vs-summary');note.setAttribute('role','status');
            let copyRequest=0;
            const display=()=>{const r=results[Number(select.value)||0];pos.value=r.positive;neg.value=r.negative;manual.hidden=true;manual.value='';note.textContent='';copyRequest++;};select.addEventListener('change',display);display();
            const copy=async(text,field)=>{
                const request=++copyRequest;manual.hidden=true;manual.value='';
                if(!text){note.textContent='No prompt found for this input.';return;}
                const success=await copyLocalText(text,d,field,()=>copyRequest===request&&original.alive());
                if(!d.open||!original.alive()||copyRequest!==request)return;
                if(success){note.textContent='Prompt copied.';original.message('Prompt copied');return;}
                if(!field){manual.value=text;manual.hidden=false;field=manual;}
                selectCopyField(field);
                note.textContent='Clipboard unavailable. Select the text and press Ctrl+C.';
            };
            body.append(select,el('label','','Positive'),pos,button('Copy Positive',()=>copy(pos.value,pos)),el('label','','Negative'),neg,button('Copy Negative',()=>copy(neg.value,neg)),button('Copy Both',()=>copy([pos.value?translate('Positive')+':\n'+pos.value:'',neg.value?translate('Negative')+':\n'+neg.value:''].filter(Boolean).join('\n\n'))),manual,note);
        }));const feedback=el('p','vs-summary');body.append(feedback);d.append(header,body);d.addEventListener('close',()=>{if(original.dropDialog===d)original.dropDialog=null;if(!chosen)resolve(false);});d.showModal();
    });
}
async function importDroppedFiles(original,files,altHeld,nativeArgs=null,stayStudio=true){
    if(switching||!original.alive()||original.refreshingModels||original.memoryRequest||typeof app.handleFile!=='function'){original.message('Native file import unavailable.',true);return false;}
    switching=true;original.dropping=true;original.saveView();const curtain=el('div','vs-switch-curtain');applyTheme(curtain);if(stayStudio)document.body.append(curtain);else leaveDedicated();
    let failure=null,result;const before=new Set(nativeOverlays()),raised=new Set();const observer=setInterval(()=>{for(const e of nativeOverlays().filter(e=>!before.has(e)&&e!==curtain&&!e.contains(curtain))){if(!e.closest('.vs-switch-curtain')){e.classList.add('vs-native-front');raised.add(e);}}},80);
    try{
        if(original.root.contains(document.activeElement))document.activeElement.blur();original.close();
        if(files.length>1&&files.every(imageFile)&&typeof app.handleFileList==='function')result=await app.handleFileList(files,'file_drop');
        else for(const f of files){
            // The native importer parses metadata, creates/activates a fresh
            // Workflow and retains the original open draft. No graph cloning.
            result=await app.handleFile(f,nativeArgs?.[0]??'file_drop',{...nativeArgs?.[1],initiator:'user',altHeld:!!altHeld,newWorkflow:stayStudio?true:nativeArgs?.[1]?.newWorkflow},...(nativeArgs?.slice(2)||[]));
            if(result===false)break;
        }
    }catch(error){failure=error;result=false;notifyLibraryError(error);}
    finally{
        clearInterval(observer);for(const e of raised)e.classList.remove('vs-native-front');
        try{if(stayStudio||result===false){await openStudio();if(failure)current?.message(String(failure.message||failure),true);else if(result===false)current?.message('Native file import cancelled or refused.',true);}}
        finally{switching=false;curtain.remove();}
    }
    return result;
}
function notifyLibraryError(error) {
    console.error('[VicNodes Studio] Workflow Library',error);
    const toast=app.extensionManager?.toast;
    if (typeof toast?.error==='function') toast.error('VicNodes Studio',{description:translate(String(error.message||error))});
    else if(typeof toast?.add==='function') toast.add({severity:'error',summary:'VicNodes Studio',detail:translate(String(error.message||error)),life:6000});
    else window.alert(translate(String(error.message||error)));
}
function formatRecordSize(bytes){
    if(!Number.isFinite(bytes)||bytes<0)return 'Size unavailable';
    return bytes>0&&bytes<1000?'<0.001 MB':(bytes/1_000_000).toFixed(3)+' MB';
}
function recordSavedAt(value){
    const formatted=formatLocalDateTime(value);
    if(!formatted)return el('p','vs-summary vs-cache-saved','Last saved: Unavailable');
    const line=el('p','vs-summary vs-cache-saved'),time=el('time','',formatted);
    time.setAttribute('datetime',value);time.dataset.vsLocalTime='true';time.dataset.vsRaw='true';
    time.title=value; // exact stored UTC timestamp on hover
    line.append(el('span','','Last saved:'),' ',time);
    return line;
}
class WorkflowLibrary {
    constructor() {
        this.closed=false; this.loading=false; this.items=[];
        this.root=el('dialog','vs-dialog vs-library'); this.root.id=ID;
        this.root.setAttribute('aria-label','VicNodes Workflow Library');
        this.root.addEventListener('cancel',e=>{e.preventDefault();returnToCanvas(this);});
        this.root.addEventListener('keydown',e=>{e.stopPropagation(); if(e.key==='Escape'){e.preventDefault();returnToCanvas(this);}});
        this.root.addEventListener('keyup',e=>e.stopPropagation());
        const head=el('header','vs-header');
        const brand=el('div','vs-brand');brand.append(settingsLogo(this),el('div','vs-brand-title','VicNodes Studio'),el('span','vs-version',`v${VERSION}`));
        const actions=el('div','vs-actions'); this.status=el('div','vs-status vs-status-chip','Workflow Library');this.status.setAttribute('role','status');this.message('Workflow Library');
        this.refreshButton=button('Refresh',()=>this.refresh(true));
        const activeButton=button('Open active in Studio',()=>{this.close();openStudio();},'vs-library-open');activeButton.disabled=!graph();
        actions.append(button('Manage Builder Cache',()=>this.manageCache()),this.refreshButton,windowToolsButton(this.root,()=>null),button('Back to Workflow',()=>returnToCanvas(this),'vs-back'),activeButton);head.append(brand,this.status,actions);
        const body=el('main','vs-library-body');
        const intro=el('div','vs-lib-intro');const text=el('div');text.append(el('div','vs-kicker','WORKFLOW LIBRARY'),el('h1','','My Workflows'),el('p','','Open a saved Workflow in Studio or return to its original canvas.'));
        intro.append(text);
        const toolbar=el('div','vs-lib-toolbar'); this.search=el('input','vs-search');this.search.type='search';this.search.placeholder='Search Workflows or folders…';this.search.setAttribute('aria-label','Search Workflows');
        this.folder=el('select','vs-input');this.folder.setAttribute('aria-label','Filter folder');
        this.scope=el('select','vs-input');this.scope.setAttribute('aria-label','Filter Workflows');
        for(const [v,l] of [['all','All Workflows'],['open','Open tabs'],['saved','Saved Workflows']]){const o=el('option','',l);o.value=v;this.scope.append(o);}
        for(const input of [this.search,this.folder,this.scope])input.addEventListener(input===this.search?'input':'change',()=>this.render());
        toolbar.append(this.search,this.folder,this.scope);
        this.count=el('p','vs-summary');this.grid=el('div','vs-lib-grid');body.append(intro,toolbar,this.count,this.grid);
        const foot=el('footer','vs-footer');foot.append(el('div','vs-footer-info','Native ComfyUI workspace · No Workflow files modified by Library'),el('div','vs-footer-info','Custom covers and layouts use native user storage. Set a cover in Builder.'));
        this.root.append(head,body,foot);document.body.append(this.root);applyTheme(this.root);bindLocale(this.root);this.root.showModal();
        this.refresh(false);
    }
    close(){if(this.closed)return;this.closed=true;stopSettingsHandoff(this,false);unbindLocale(this.root);this.root.close();this.root.remove();if(library===this)library=null;}
    message(text,tone='ready'){this.status.textContent=text;this.status.title=text;this.status.dataset.tone=tone;this.status.classList.toggle('vs-error',tone==='error');}
    async refresh(force){
        if(this.closed||this.loading)return;this.loading=true;this.refreshButton.disabled=true;this.message('Loading Workflows…','running');
        try{
            const store=workspace();
            if(!store)throw new Error('This frontend does not expose the native Workflow workspace. Open the active Workflow in Studio instead.');
            // Avoid re-syncing from disk over modified tabs/drafts.
            const hasDrafts=list(store.openWorkflows).some(w=>w.isModified)||list(store.modifiedWorkflows).length>0;
            if(force && !hasDrafts && typeof store.syncWorkflows==='function') await store.syncWorkflows();
            else if(!force && typeof store.loadWorkflows==='function' && !hasDrafts) await store.loadWorkflows();
            if(this.closed)return;
            await loadBuilderStorage(force);if(this.closed)return;this.items=entries();const selected=this.folder.options.length?this.folder.value:'*';this.folder.replaceChildren();
            const all=el('option','','All folders');all.value='*';this.folder.append(all);
            for(const path of [...new Set(this.items.map(e=>e.folder))].sort((a,b)=>a.localeCompare(b))){const o=el('option','',path||'Root');o.value=path;this.folder.append(o);}
            this.folder.value=[...this.folder.options].some(o=>o.value===selected)?selected:'*';
            this.message(force?(hasDrafts?'Workspace refreshed · disk sync skipped (unsaved edits)':'Workspace refreshed'):'Workflow Library',force?'success':'ready');this.render();
        }catch(error){if(!this.closed){this.message(String(error.message||error),'error');this.grid.replaceChildren(el('p','vs-notice','Unable to load the Workflow Library. Use Refresh to retry.'));}}
        finally{this.loading=false;this.refreshButton.disabled=false;}
    }
    render(){
        if(this.closed)return;
        const q=this.search.value.trim().toLowerCase(),folder=this.folder.value,scope=this.scope.value;
        const filtered=this.items.filter(e=>(!q||`${e.name} ${e.path}`.toLowerCase().includes(q))&&(folder==='*'||e.folder===folder)&&(scope==='all'||(scope==='open'?e.open:e.saved)));
        this.count.textContent=`${filtered.length} of ${this.items.length} Workflows`;this.grid.replaceChildren();
        if(!filtered.length){this.grid.append(el('p','vs-notice',this.items.length?'No Workflows match your filters.':'No saved Workflows found. Save a Workflow in ComfyUI or open the active graph.'));return;}
        for(const entry of filtered){
            const card=el('article','vs-lib-card');if(entry.active)card.classList.add('vs-lib-active');
            const cover=el('div','vs-lib-cover');const custom=readCover(entry.path);const img=custom?{url:custom}:null;
            const placeholder=el('div','vs-lib-placeholder');placeholder.append(el('div','vs-lib-glyph','◇'),el('span','','WORKFLOW'));
            cover.append(placeholder);
            if(img){const im=el('img');im.alt='Custom Workflow cover';im.loading='lazy';im.addEventListener('error',()=>im.remove());im.src=img.url;cover.append(im);}
            const info=el('div','vs-lib-info');const badges=el('div','vs-lib-badges');
            if(entry.active)badges.append(el('span','vs-lib-tag vs-lib-live','Active'));
            else if(entry.open)badges.append(el('span','vs-lib-tag','Open tab'));
            badges.append(el('span','vs-lib-tag',entry.saved?'Saved':'Unsaved'));
            if(entry.modified)badges.append(el('span','vs-lib-tag vs-lib-draft','Modified'));
            const name=el('h2','vs-lib-name',entry.name);name.title=entry.path;
            const folder=el('p','vs-lib-path',entry.folder||'Root');folder.title=entry.path;
            const actions=el('div','vs-lib-card-actions');actions.append(button('Open Studio',()=>this.open(entry,true),'vs-primary'),button('Open Workflow',()=>this.open(entry,false)));
            info.append(badges,name,folder,actions);card.append(cover,info);this.grid.append(card);
        }
    }
    async manageCache(){await loadBuilderStorage(true);if(this.closed)return;const d=childDialog(this.root,'vs-cover-dialog vs-cache-dialog','Manage Builder Cache');const header=el('div','vs-builder-head');header.append(el('h2','','Manage Builder Cache'),button('Close',()=>d.close()));const body=el('div','vs-cover-body'),status=el('p','vs-summary','Stored in the native user directory / studio_builder. No Workflow or output files are deleted.');const items=el('div','vs-cache-list');async function refresh(){items.replaceChildren();if(!storageReady){status.textContent=storageError||'Storage unavailable.';return;}for(const r of [...records.values()].sort((a,b)=>a.path.localeCompare(b.path))){const row=el('div','vs-cache-row'),info=el('div');info.append(el('strong','',r.path),el('p','vs-summary',[r.layout?'Layout':null,r.cover?'Cover':null,r.presets?.length?r.presets.length+' Presets':null].filter(Boolean).join(' · ')||'Empty profile'),el('p','vs-summary',recordName(r.path)));const bytes=recordSizes.get(r.path),size=el('p','vs-summary',formatRecordSize(bytes));if(Number.isFinite(bytes))size.title=bytes.toLocaleString()+' bytes';const meta=el('div','vs-cache-meta');meta.append(size,recordSavedAt(r.updatedAt));info.append(meta);const remove=button('Remove',async()=>{if(!confirm(translate('Remove the saved Builder layout, cover and presets for '+r.path+'?')))return;remove.disabled=true;try{await deleteRecord(r.path);await refresh();}catch(e){status.textContent=e.message;remove.disabled=false;}});row.append(info,remove);items.append(row);}if(!records.size)items.append(el('p','vs-summary','No saved Builder profiles.'));}body.append(status,items);d.append(header,body);d.addEventListener('close',()=>{if(!this.closed)this.render();});await refresh();d.showModal();}

    async open(entry,inStudio){
        if(this.closed||switching||this.loading)return;
        switching=true;this.close();
        try{if(!inStudio)leaveDedicated();await activateWorkflow(entry);if(inStudio)await openStudio();}
        catch(error){notifyLibraryError(error);}
        finally{switching=false;if(dedicatedMode&&!current&&!library)openLibrary();}
    }
}
function openLibrary(){
    if(switching||library&&!library.closed)return;
    if(current?.busy||current?.refreshingModels||current?.memoryRequest||current?.presetBusy){current.message('Wait for the current native operation to finish.',true);return;}
    current?.close();
    try{library=new WorkflowLibrary();rememberDedicatedView(null);}catch(error){document.getElementById(ID)?.remove();notifyLibraryError(error);}
}

let current=null;
async function openStudio() {
    if(current && !current.closed) { if(current.suspended&&!current.settingsHandoff)current.resumeNative(); return; }
    library?.close();
    if(!graph()) return;
    try { await loadBuilderStorage(); if(current&&!current.closed)return; if(!graph()||library&&!library.closed)return; current=new Studio(); rememberDedicatedView(current.path); if(storageError)current.message('Builder storage unavailable: '+storageError,true); }
    catch(err) { document.getElementById(ID)?.remove(); console.error('[VicNodes Studio] open failed',err); app.extensionManager?.toast?.add?.({severity:'error',summary:'VicNodes Studio',detail:translate(String(err.message||err)),life:5000}); }
}
// Independent Studio loads the native frontend in a separate browser context.
// Only saved paths are addressable; never serialize/transfer a live graph or run on launch.
const MODE_PARAM='vicstudio', PATH_PARAM='vicworkflow';
function safeWorkflowPath(path){return typeof path==='string'&&path.length<=4096&&path.startsWith('workflows/')&&/\.json$/i.test(path)&&!path.includes('\\')&&!path.includes('\0')&&path.split('/').every(p=>p&&p!=='.'&&p!=='..');}
function readDedicatedRequest(href){try{const u=new URL(href);const mode=u.searchParams.get(MODE_PARAM);if(mode==='library')return {mode,path:null};if(mode==='workflow'){const path=u.searchParams.get(PATH_PARAM);return {mode,path:safeWorkflowPath(path)?path:null};}}catch{}return null;}
const launchRequest=readDedicatedRequest(window.location.href);
let dedicatedMode=!!launchRequest, launchDone=!launchRequest, launchTimer=null, launchBusy=false, nativeLoading=false, launchDeadline=0, lastBootGraph=null, stableSince=0, reopenNativeView=null, reopenTimer=null;
function directEntry(path){return safeWorkflowPath(path)?entries().find(e=>e.path===path&&e.saved&&!e.w.isTemporary):null;}
function dedicatedURL(path=null){const u=new URL(window.location.href);u.search='';u.hash='';u.username='';u.password='';const target=directEntry(path);u.searchParams.set(MODE_PARAM,target?'workflow':'library');if(target)u.searchParams.set(PATH_PARAM,target.path);return u.href;}
function rememberDedicatedView(path){if(!dedicatedMode)return;try{const u=new URL(window.location.href),target=directEntry(path);u.searchParams.set(MODE_PARAM,target?'workflow':'library');if(target)u.searchParams.set(PATH_PARAM,target.path);else u.searchParams.delete(PATH_PARAM);history.replaceState(history.state,'',u.href);}catch(e){console.debug('[VicNodes Studio] URL update unavailable',e);}}
function leaveDedicated(){if(!dedicatedMode)return;dedicatedMode=false;launchDone=true;reopenNativeView=null;clearTimeout(launchTimer);clearTimeout(reopenTimer);try{const u=new URL(window.location.href);u.searchParams.delete(MODE_PARAM);u.searchParams.delete(PATH_PARAM);history.replaceState(history.state,'',u.href);}catch{}}
function returnToCanvas(view){if(view?.presetBusy){view.message('Wait for the preset operation to finish.',true);return;}reopenNativeView=null;clearTimeout(reopenTimer);leaveDedicated();view?.close();}
function openDedicatedWindow(path=null){const target=directEntry(path);if(target?.modified&&!confirm(translate('This link opens a separate ComfyUI session. Save your Workflow first if you need the current unsaved changes. Open anyway?')))return;try{window.open(dedicatedURL(target?.path??null),'_blank','popup,noopener,noreferrer');}catch(e){notifyLibraryError(e);}}
function windowToolsButton(root,getPath){const b=button('Window',()=>showWindowTools(root,getPath()),'vs-window-button');b.title='Open a dedicated Studio window or copy a direct link';b.setAttribute('aria-label','Independent Studio');return b;}
function showWindowTools(root,path){const target=directEntry(path);const d=childDialog(root,'vs-cover-dialog vs-window-dialog','Independent Studio');const head=el('div','vs-builder-head');head.append(el('h2','','Independent Studio'),button('Close',()=>d.close()));const body=el('div','vs-cover-body');body.append(el('p','vs-summary','Open Studio directly in a new browser window, using the same ComfyUI server and installed nodes. A new window is a separate native frontend session; unsaved changes and live view state are not transferred. Save your Workflow first, and avoid editing the same Workflow in two windows.'));
    if(path&&!target)body.append(el('p','vs-notice','This Workflow has no saved path. Save it in ComfyUI to create a direct Workflow link. The Library link is still available.'));
    function addLink(label,p){const section=el('section','vs-window-link');const url=dedicatedURL(p);section.append(el('strong','',label));const input=el('input','vs-input');input.readOnly=true;input.value=url;input.setAttribute('aria-label',label+' URL');input.addEventListener('focus',()=>input.select());const actions=el('div','vs-window-actions');const status=el('p','vs-summary','');status.setAttribute('role','status');const open=button('Open New Window',()=>openDedicatedWindow(p),'vs-primary');const tab=el('a','vs-button','Open New Tab');tab.href=url;tab.target='_blank';tab.rel='noopener noreferrer';tab.addEventListener('click',e=>{if(directEntry(p)?.modified&&!confirm(translate('Unsaved edits are not transferred. Open a separate session anyway?')))e.preventDefault();});const copy=button('Copy Link',async()=>{const success=await copyLocalText(url,d,input);if(!d.open)return;if(success)status.textContent='Link copied.';else{selectCopyField(input);status.textContent='Select and copy the link manually (Ctrl+C).';}});actions.append(open,tab,copy);section.append(input,actions,status);body.append(section);}
    if(target)addLink('Current Workflow',target.path);addLink('Workflow Library',null);body.append(el('p','vs-summary','If pop-ups are blocked, use Open New Tab. Links refer to this server and require the same network access and native user permissions.'));d.append(head,body);d.showModal();}
function scheduleDedicatedBoot(){if(!launchRequest||launchDone||launchBusy)return;if(!launchDeadline)launchDeadline=Date.now()+30000;clearTimeout(launchTimer);launchTimer=setTimeout(()=>void bootDedicated(),350);}
function nativeModalOpen(){return [...document.querySelectorAll('dialog[open], [aria-modal="true"]')].some(e=>e.id!==ID&&!e.closest('#'+ID)&&visibleOverlay(e));}
async function bootDedicated(){if(launchDone||launchBusy||!dedicatedMode)return;if(Date.now()>launchDeadline){launchDone=true;leaveDedicated();notifyLibraryError(Error('Studio could not start automatically. Open it from the VicNodes menu after ComfyUI finishes loading.'));return;}
    const store=workspace(),g=graph();if(nativeLoading||!store||!g||!store.activeWorkflow||nativeModalOpen()){scheduleDedicatedBoot();return;}
    // Startup restores tabs asynchronously on some frontend versions. Wait for a stable live graph.
    if(g!==lastBootGraph){lastBootGraph=g;stableSince=Date.now();scheduleDedicatedBoot();return;}if(Date.now()-stableSince<500){scheduleDedicatedBoot();return;}
    launchBusy=true;launchDone=true;
    try{if(launchRequest.mode==='library'){openLibrary();return;}
        let entry=directEntry(launchRequest.path);if(!entry&&launchRequest.path&&typeof store.loadWorkflows==='function'&&!list(store.openWorkflows).some(w=>w.isModified)&&!list(store.modifiedWorkflows).length){await store.loadWorkflows();entry=directEntry(launchRequest.path);}
        if(!entry)throw Error('The requested saved Workflow is unavailable. Select a Workflow from the Library.');
        switching=true;await activateWorkflow(entry);if(activePath()!==entry.path)throw Error('The requested Workflow was not activated.');await openStudio();if(!current||current.path!==entry.path)throw Error('Studio could not open the requested Workflow.');if(workspace()?.activeWorkflow?.isModified)current.message('Restored native draft · unsaved edits preserved');
    }catch(e){switching=false;openLibrary();notifyLibraryError(e);if(library){library.message(String(e.message||e),'error');library.root.querySelector('.vs-library-body')?.prepend(el('p','vs-notice',String(e.message||e)));}}
    finally{switching=false;launchBusy=false;}
}
function restoreDedicatedAfterLoad(){if(!reopenNativeView)return;clearTimeout(reopenTimer);const deadline=Date.now()+30000;const retry=()=>{if(!reopenNativeView)return;if(Date.now()>deadline){reopenNativeView=null;return;}if(nativeLoading||switching||nativeModalOpen()){reopenTimer=setTimeout(retry,350);return;}const view=reopenNativeView;reopenNativeView=null;if(view==='library')openLibrary();else void openStudio();};reopenTimer=setTimeout(retry,350);}
function loadStyle() {
    if(document.getElementById(`${ID}-style`)) return;
    const link=el('link'); link.id=`${ID}-style`; link.rel='stylesheet'; link.href=new URL('./studio.css',import.meta.url).href; document.head.append(link);
}
app.registerExtension({
    name:'VicNodes.Studio',
    settings:[{id:LIVE_SETTING,name:'Dynamic Preview',type:'boolean',defaultValue:true,category:['VicNodes','Studio','Dynamic Preview'],tooltip:'Show native live sampling previews in Studio. Progress and final outputs remain enabled. The native Live Preview Method is unchanged.'},{id:TOOLBAR_SETTING,name:'Show Studio Button',type:'boolean',defaultValue:true,category:['VicNodes','Studio','Show Studio Button'],tooltip:'Show the Studio button in the native ComfyUI action bar. Studio remains available from the VicNodes menu.',onChange:updateToolbarVisibility},...preferenceSettings(()=>current?.renderFlow(executionViews.get(current.path)))],
    commands:[{id:'vicnodes.studio.open',label:'Open in Studio',function:openStudio},{id:'vicnodes.studio.library',label:'Workflow Library',function:openLibrary},{id:'vicnodes.studio.window',label:'Open Studio in New Window',function:()=>openDedicatedWindow(activePath())},{id:'vicnodes.studio.libraryWindow',label:'Open Library in New Window',function:()=>openDedicatedWindow()}],
    menuCommands:[{path:['VicNodes'],commands:['vicnodes.studio.open','vicnodes.studio.library','vicnodes.studio.window','vicnodes.studio.libraryWindow']}],
    actionBarButtons:[{icon:'icon-[lucide--layout-dashboard]',label:'Studio',tooltip:'Open active Workflow in VicNodes Studio',class:'vs-native-studio-toolbar',onClick:openStudio}],
    getCanvasMenuItems(){return [{content:'Open in VicNodes Studio',callback:openStudio},{content:'VicNodes Workflow Library',callback:openLibrary}];},
    beforeRegisterNodeDef(nodeType,nodeData){if(nodeData?.name)nodeDefs.set(nodeData.name,nodeData);if(nodeType?.comfyClass)nodeDefs.set(nodeType.comfyClass,nodeData);},
    setup(){loadStyle();changeTheme(preference(app,THEME_SETTING,'default'));changeLanguage(preference(app,LANGUAGE_SETTING,'en'));installThemePreview();updateToolbarVisibility();installExecution();installImportIdentity();installLayoutMetadata(); console.info(`[VicNodes Studio] v${VERSION} ready`);scheduleDedicatedBoot();},
    beforeLoadGraph(){nativeLoading=true;if(!launchBusy&&!switching){if(current&&!current.closed)reopenNativeView='studio';else if(dedicatedMode&&launchDone&&library&&!library.closed)reopenNativeView='library';}current?.close();library?.close();},
    afterLoadGraph(){nativeLoading=false;scheduleDedicatedBoot();restoreDedicatedAfterLoad();},
    onGraphLoadError(){nativeLoading=false;scheduleDedicatedBoot();restoreDedicatedAfterLoad();}
});
