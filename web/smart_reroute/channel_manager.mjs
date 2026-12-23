// Channel Manager: native modal, viewport-centred, with live edits via the node API.
let activeDialog, activeNode;
export function closeChannelManager(node) {
    if (activeNode === node && activeDialog) {
        const dialog = activeDialog;
        activeDialog = activeNode = null;
        if (dialog.open) dialog.close();
        dialog.remove();
    }
}
const CSS = `
dialog.vic-sr-manager {
    --sr-panel:#20262e; --sr-input:#161c24; --sr-border:#414b57;
    --sr-text:#e1e7ef; --sr-muted:#a5afbd; --sr-accent:#259d86;
    color-scheme:dark; color:var(--sr-text); background:var(--sr-panel);
    border:1px solid #4b5663; border-radius:14px; padding:0;
    font:13px/1.45 system-ui, sans-serif; box-shadow:0 20px 70px #0009;
    box-sizing:border-box; text-align:left;
}
dialog.vic-sr-manager[open] {display:flex!important;flex-direction:column;overflow:hidden!important;}
dialog.vic-sr-manager::backdrop {background:rgba(8,12,18,.66);}
.vic-sr-manager *, .vic-sr-manager *::before, .vic-sr-manager *::after {box-sizing:border-box;}
.vic-sr-manager .sr-header {display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:22px 22px 15px;flex:none;}
.vic-sr-manager .sr-title {font-size:19px;font-weight:700;line-height:1.2;margin:0;color:var(--sr-text);}
.vic-sr-manager .sr-subtitle {color:var(--sr-muted);margin:5px 0 0;font-size:13px;}
.vic-sr-manager .sr-version {flex:none;padding:4px 8px;border:1px solid #346a60;border-radius:5px;background:#183d38;color:#8de1ca;font-size:11px;font-weight:600;}
.vic-sr-manager .sr-body {padding:0 22px 18px;overflow:auto;overscroll-behavior:contain;min-height:0;flex:1 1 auto;scrollbar-width:thin;}
.vic-sr-manager .sr-section {margin-top:17px;}
.vic-sr-manager .sr-section:first-child {margin-top:0;}
.vic-sr-manager .sr-section-title {font-size:12px;font-weight:650;letter-spacing:.025em;color:var(--sr-muted);margin:0 0 9px;}
.vic-sr-manager .sr-grid {display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px;}
.vic-sr-manager .sr-field {display:flex;flex-direction:column;gap:5px;min-width:0;}
.vic-sr-manager label {color:var(--sr-text);font-size:12px;font-weight:550;margin:0;}
.vic-sr-manager select,.vic-sr-manager input[type=text] {width:100%;min-width:0;height:35px;padding:6px 9px;color:var(--sr-text);background:var(--sr-input);border:1px solid var(--sr-border);border-radius:7px;font:inherit;margin:0;}
.vic-sr-manager select {appearance:auto;}
.vic-sr-manager input[type=text]::placeholder {color:#8591a1;}
.vic-sr-manager .sr-color-row,.vic-sr-manager .sr-tools,.vic-sr-manager .sr-check,.vic-sr-manager .sr-actions {display:flex;align-items:center;gap:8px;flex-wrap:wrap;}
.vic-sr-manager .sr-color-row {margin-top:13px;}
.vic-sr-manager .sr-color-row label {min-width:74px;}
.vic-sr-manager input[type=color] {width:35px;height:31px;padding:3px;background:var(--sr-input);border:1px solid var(--sr-border);border-radius:6px;cursor:pointer;margin:0;}
.vic-sr-manager .sr-hint {font-size:11px;color:var(--sr-muted);margin:0;line-height:1.4;}
.vic-sr-manager .sr-check {margin-top:13px;flex-wrap:nowrap;cursor:pointer;}
.vic-sr-manager input[type=checkbox] {width:15px;height:15px;flex:none;accent-color:#35c2a2;margin:0;}
.vic-sr-manager .sr-divider {border:0;border-top:1px solid #37414d;margin:17px 0;}
.vic-sr-manager .sr-list-header {display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:9px;}
.vic-sr-manager .sr-list-header .sr-section-title {margin:0;}
.vic-sr-manager .sr-count {color:var(--sr-muted);font-weight:400;margin-left:5px;}
.vic-sr-manager .sr-list {display:flex;flex-direction:column;gap:6px;}
.vic-sr-manager .sr-channel {display:grid;grid-template-columns:minmax(84px,112px) minmax(0,1fr) auto;align-items:center;gap:8px;padding:8px;background:#191f27;border:1px solid #333e4a;border-radius:8px;}
.vic-sr-manager .sr-type {display:flex;align-items:center;gap:7px;min-width:0;font-size:11px;color:var(--sr-muted);}
.vic-sr-manager .sr-type-name {overflow-wrap:anywhere;min-width:0;}
.vic-sr-manager .sr-dot {width:8px;height:8px;border-radius:50%;flex:none;}
.vic-sr-manager .sr-actions {gap:4px;flex-wrap:nowrap;}
.vic-sr-manager button {display:inline-flex;align-items:center;justify-content:center;gap:5px;min-width:0;min-height:31px;padding:6px 10px;margin:0;background:#2b3440;border:1px solid #475260;border-radius:7px;color:var(--sr-text);font:600 12px/1.3 system-ui,sans-serif;cursor:pointer;white-space:nowrap;box-shadow:none;}
.vic-sr-manager button:hover:not(:disabled) {background:#374453;border-color:#687786;}
.vic-sr-manager button:active:not(:disabled) {background:#222b35;}
.vic-sr-manager button:disabled {opacity:.36;cursor:default;}
.vic-sr-manager button.sr-icon {padding:0;width:30px;height:32px;min-height:32px;}
.vic-sr-manager button.sr-remove:hover:not(:disabled) {color:#f2a0a0;border-color:#986064;background:#472e35;}
.vic-sr-manager button.sr-primary {background:#219782;border-color:#31a58e;color:#fff;min-width:78px;height:36px;}
.vic-sr-manager button.sr-primary:hover {background:#28ad94;}
.vic-sr-manager button:focus-visible,.vic-sr-manager select:focus-visible,.vic-sr-manager input:focus-visible {outline:2px solid #65c9b6;outline-offset:2px;}
.vic-sr-manager .sr-footer {padding:14px 22px 18px;border-top:1px solid #37414d;display:flex;align-items:center;justify-content:space-between;gap:10px;flex:none;}
.vic-sr-manager .sr-footer .sr-hint {max-width:330px;}
.vic-sr-manager .sr-tools {margin-top:11px;}
@media(max-width:520px) {
    .vic-sr-manager .sr-header {padding:16px 14px 12px;}
    .vic-sr-manager .sr-body {padding:0 14px 14px;}
    .vic-sr-manager .sr-footer {padding:12px 14px;}
    .vic-sr-manager .sr-channel {grid-template-columns:minmax(0,1fr) auto;gap:6px;}
    .vic-sr-manager .sr-type {grid-column:1/-1;}
    .vic-sr-manager .sr-grid {gap:8px;}
}
@media(max-width:340px) {
    .vic-sr-manager .sr-grid {grid-template-columns:1fr;}
    .vic-sr-manager .sr-channel {grid-template-columns:minmax(0,1fr);}
    .vic-sr-manager .sr-actions {justify-content:flex-end;}
}
`;
const ICONS = {
    up:'M6 10l6-6 6 6M12 4v16', down:'M6 14l6 6 6-6M12 20V4',
    reset:'M3 12a9 9 0 1 1 3 6.7M3 4v8h8',
    remove:'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7M14 10v7'
};
const FALLBACK_TYPES = {MODEL:'#a795cf',CLIP:'#dec087',VAE:'#d16d7d',IMAGE:'#86aac6',LATENT:'#bc95b4',MASK:'#9cbe87',CONDITIONING:'#d58d76'};
function typeColor(type) {
    const colors = globalThis.LGraphCanvas?.link_type_colors ?? globalThis.LiteGraph?.LGraphCanvas?.link_type_colors;
    const color = colors?.[type] ?? FALLBACK_TYPES[type] ?? '#858f9e';
    return typeof color === 'string' ? color : '#858f9e';
}
export function openChannelManager(node, edit, version = '1.0.2') {
    console.info(`[VicNodes.SmartReroute] Channel Manager v${version} opened`);
    if (activeDialog?.open) activeDialog.close();
    const dialog = document.createElement('dialog');
    dialog.className = 'vic-sr-manager';
    dialog.setAttribute('aria-label','Smart Reroute Channel Manager');
    activeDialog = dialog; activeNode = node;
    // Explicit viewport geometry avoids global dialog resets in the host frontend.
    // A native modal is in the top layer, independent of canvas pan and zoom.
    for (const [key,value] of Object.entries({position:'fixed',inset:'auto',top:'50%',left:'50%',margin:'0',transform:'translate(-50%, -50%)',width:'min(620px, calc(100vw - 24px))','max-width':'calc(100vw - 24px)','min-width':'0',height:'auto','min-height':'0','max-height':'calc(100vh - 24px)','box-sizing':'border-box'})) {
        dialog.style.setProperty(key,value,'important');
    }
    if (globalThis.CSS?.supports?.('height','100dvh')) dialog.style.setProperty('max-height','calc(100dvh - 24px)','important');
    const el = (tag, text, parent = dialog, cls = '') => {
        const e = document.createElement(tag); if(cls)e.className=cls; if(text != null)e.textContent=text; parent.append(e); return e;
    };
    const btn = (parent,text,fn,cls='') => {const e=el('button',text,parent,cls);e.type='button';e.onclick=fn;return e;};
    const iconBtn = (parent,icon,label,fn,disabled=false,cls='') => {
        const e=btn(parent,null,fn,`sr-icon ${cls}`);e.disabled=disabled;e.title=label;e.setAttribute('aria-label',label);
        const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
        for(const [k,v] of Object.entries({viewBox:'0 0 24 24',width:'15',height:'15',fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))svg.setAttribute(k,v);
        const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',ICONS[icon]);svg.append(path);e.append(svg);return e;
    };
    el('style',CSS,dialog);
    const header=el('div',null,dialog,'sr-header');
    const titles=el('div',null,header);el('h2','Smart Reroute',titles,'sr-title');el('p','Channel Manager',titles,'sr-subtitle');
    el('span',`v${version}`,header,'sr-version');
    const body=el('div',null,dialog,'sr-body');
    const footer=el('div',null,dialog,'sr-footer');
    el('p','Changes apply immediately. Routing and channel types remain independent.',footer,'sr-hint');
    const close=btn(footer,'Close',()=>dialog.close(),'sr-primary');
    close.autofocus=true;
    const action=fn=>{edit(node,fn);render();};
    function selectField(parent,label,options,value,change) {
        const field=el('label',label,parent,'sr-field');const select=el('select',null,field);select.setAttribute('aria-label',label);
        for(const mode of options){const opt=el('option',mode,select);opt.value=mode;}
        select.value=value;select.onchange=()=>action(()=>change(select.value));return select;
    }
    function render(){
        const scroll=body.scrollTop;
        const controls = [...body.querySelectorAll('button,input,select')];
        const focusIndex = controls.indexOf(document.activeElement);
        body.replaceChildren();
        const general=el('section',null,body,'sr-section');el('h3','Appearance',general,'sr-section-title');
        const grid=el('div',null,general,'sr-grid');
        selectField(grid,'Display',['Compact','Labeled','Minimal'],node.properties.vic_display,v=>node.vicSetDisplay(v));
        selectField(grid,'Orientation',['Horizontal','Vertical'],node.properties.vic_orientation || 'Horizontal',v=>node.vicSetOrientation(v));
        if(node.vicIsVertical())el('p','Vertical orientation hides labels on the canvas.',general,'sr-hint').style.marginTop='6px';
        const color=el('div',null,general,'sr-color-row');const colorLabel=el('label','Node color',color);colorLabel.htmlFor='vic-sr-body-color';
        const picker=el('input',null,color);picker.id=colorLabel.htmlFor;picker.type='color';picker.value=node.vicGetBodyColor();picker.onchange=()=>action(()=>node.vicSetBodyColor(picker.value));
        btn(color,'Reset to theme',()=>action(()=>node.vicSetBodyColor(null)));el('span',node.bgcolor?'Custom':'Theme default',color,'sr-hint');
        const auto=el('label',null,general,'sr-check');const check=el('input',null,auto);check.type='checkbox';check.checked=!!node.properties.vic_auto_add;auto.append(' Auto Add Channel');check.onchange=()=>action(()=>node.vicSetAutoAdd(check.checked));
        const autoHint=el('p','Append a spare channel automatically when the last one is used.',general,'sr-hint');autoHint.style.marginLeft='23px';
        el('hr',null,body,'sr-divider');
        const section=el('section',null,body,'sr-section');const heading=el('div',null,section,'sr-list-header');
        const ht=el('h3','Channels',heading,'sr-section-title');el('span',`(${node.inputs.length})`,ht,'sr-count');
        const add=el('div',null,heading,'sr-actions');btn(add,'+ Add channel',()=>action(()=>node.vicAddChannels(1)));btn(add,'+ Add 2',()=>action(()=>node.vicAddChannels(2)));
        const list=el('div',null,section,'sr-list');
        for(let i=0;i<node.inputs.length;i++){
            const r=el('div',null,list,'sr-channel');
            const type=node.inputs[i].type;const info=el('div',null,r,'sr-type');const dot=el('span',null,info,'sr-dot');dot.style.backgroundColor=typeColor(type);dot.setAttribute('aria-hidden','true');
            el('span',`${i+1}. ${type==='*'?'Any':type}`,info,'sr-type-name');
            const input=el('input',null,r);input.type='text';input.maxLength=64;input.placeholder='Automatic label';input.value=node.vicChannelLabel(i);input.setAttribute('aria-label',`Channel ${i+1} label`);
            // Do not rebuild on blur: the pending click must reach its button.
            input.onchange=()=>edit(node,()=>node.vicSetChannelLabel(i,input.value));input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();input.blur();}};
            const actions=el('div',null,r,'sr-actions');
            iconBtn(actions,'up','Move channel up',()=>action(()=>{if(!node.vicMoveChannel(i,i-1))alert('Channel could not be moved safely.');}),!node.vicCanMoveChannel(i,i-1));
            iconBtn(actions,'down','Move channel down',()=>action(()=>{if(!node.vicMoveChannel(i,i+1))alert('Channel could not be moved safely.');}),!node.vicCanMoveChannel(i,i+1));
            iconBtn(actions,'reset','Restore inferred type label',()=>action(()=>node.vicSetChannelLabel(i,'')));
            const removable=node.vicCanRemoveChannel(i);
            const remove=iconBtn(actions,'remove','Remove this empty channel',()=>action(()=>node.vicRemoveChannel(i)),!removable,'sr-remove');
            if(!removable)remove.title='Only empty channels can be removed; at least one must remain.';
        }
        const bottom=el('div',null,section,'sr-tools');btn(bottom,'Remove empty trailing channels',()=>action(()=>node.vicRemoveEmptyTail()));btn(bottom,'Reset size',()=>action(()=>node.vicResetSize()));
        if (focusIndex >= 0) {
            const next = [...body.querySelectorAll('button,input,select')][focusIndex];
            (next && !next.disabled ? next : close).focus({preventScroll:true});
        }
        body.scrollTop=scroll;
    }
    dialog.addEventListener('close',()=>{if(activeDialog===dialog)activeDialog=activeNode=null;dialog.remove();});
    document.body.append(dialog);
    try {render();dialog.showModal();} catch(error) {if(activeDialog===dialog)activeDialog=activeNode=null;dialog.remove();throw error;}
}
