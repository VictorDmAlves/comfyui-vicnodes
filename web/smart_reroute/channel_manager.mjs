// A standalone editor; all graph mutations are performed through the node API.
let activeDialog;
export function openChannelManager(node, edit) {
    activeDialog?.close();
    const dialog = document.createElement('dialog');
    activeDialog = dialog;
    dialog.style.cssText = 'width:min(580px,92vw);max-height:85vh;overflow:auto;padding:20px;border:1px solid var(--border-color,#555);border-radius:10px;background:var(--comfy-menu-bg,#22262c);color:var(--fg-color,#eee);font:14px system-ui;box-shadow:0 16px 60px #0009;';
    const el = (tag, text, parent = dialog) => {const e = document.createElement(tag); if(text != null)e.textContent=text; parent.append(e);return e;};
    const btn = (parent, text, fn) => {const e=el('button',text,parent);e.type='button';e.style.cssText='padding:6px 10px;border:1px solid var(--border-color,#555);border-radius:5px;background:var(--comfy-input-bg,#333840);color:inherit;cursor:pointer;';e.onclick=fn;return e;};
    const row = parent => {const e=el('div',null,parent);e.style.cssText='display:flex;align-items:center;gap:8px;margin:8px 0;flex-wrap:wrap;';return e;};
    const header=row(dialog);const title=el('h2','Smart Reroute',header);title.style.cssText='margin:0;flex:1;font-size:18px;';btn(header,'Close',()=>dialog.close());
    const help=el('p','Changes apply immediately. Labels and colors are visual only; channel types and routing stay independent.');help.style.cssText='opacity:.75;margin:8px 0 16px;line-height:1.45';
    const body=el('div');
    const action=fn=>{edit(node,fn);render();};
    function render(){
        body.replaceChildren();
        const display=row(body);el('span','Display',display);const select=el('select',null,display);for(const mode of ['Compact','Labeled','Minimal']){const opt=el('option',mode,select);opt.value=mode;}select.value=node.properties.vic_display;select.onchange=()=>action(()=>node.vicSetDisplay(select.value));
        const orientation=row(body);el('span','Orientation',orientation);const orient=el('select',null,orientation);for(const mode of ['Horizontal','Vertical']){const opt=el('option',mode,orient);opt.value=mode;}orient.value=node.properties.vic_orientation || 'Horizontal';orient.onchange=()=>action(()=>node.vicSetOrientation(orient.value));if(node.vicIsVertical())el('span','Vertical: labels hidden on canvas',orientation).style.opacity='.7';
        const color=row(body);el('span','Node color',color);const picker=el('input',null,color);picker.type='color';picker.value=node.vicGetBodyColor();picker.onchange=()=>action(()=>node.vicSetBodyColor(picker.value));btn(color,'Reset to theme',()=>action(()=>node.vicSetBodyColor(null)));el('span',node.bgcolor ? 'Custom' : 'Theme default',color).style.opacity='.7';
        const auto=row(body);const autoLabel=el('label',null,auto);const check=el('input',null,autoLabel);check.type='checkbox';check.checked=!!node.properties.vic_auto_add;autoLabel.append(' Automatically append a channel when the last one is used');check.onchange=()=>action(()=>node.vicSetAutoAdd(check.checked));
        const heading=row(body);const ht=el('strong','Channels',heading);ht.style.flex='1';btn(heading,'+ Add channel',()=>action(()=>node.vicAddChannels(1)));btn(heading,'+ Add 2',()=>action(()=>node.vicAddChannels(2)));
        const list=el('div',null,body);list.style.cssText='max-height:42vh;overflow:auto;';
        for(let i=0;i<node.inputs.length;i++){
            const r=row(list);r.style.cssText+='border-top:1px solid var(--border-color,#444);padding:7px 0;';
            const info=el('span',`${i+1}. ${node.inputs[i].type === '*' ? 'Any' : node.inputs[i].type}`,r);info.style.cssText='min-width:95px;max-width:140px;overflow-wrap:anywhere;font-size:12px;';
            const input=el('input',null,r);input.type='text';input.maxLength=64;input.placeholder='Automatic label';input.value=node.vicChannelLabel(i);input.style.cssText='flex:1;min-width:90px;padding:6px;background:var(--comfy-input-bg,#333840);color:inherit;border:1px solid var(--border-color,#555);border-radius:4px;';
            // Do not rebuild the dialog on blur: a pending click must still reach its button.
            input.onchange=()=>edit(node,()=>node.vicSetChannelLabel(i,input.value));input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();input.blur();}};
            const up=btn(r,'↑',()=>action(()=>{if(!node.vicMoveChannel(i,i-1)) alert('Channel could not be moved safely.');}));up.disabled=!node.vicCanMoveChannel(i,i-1);up.title='Move channel up';
            const down=btn(r,'↓',()=>action(()=>{if(!node.vicMoveChannel(i,i+1)) alert('Channel could not be moved safely.');}));down.disabled=!node.vicCanMoveChannel(i,i+1);down.title='Move channel down';
            const reset=btn(r,'Reset label',()=>action(()=>node.vicSetChannelLabel(i,'')));reset.title='Restore inferred type label';
            const remove=btn(r,'Remove',()=>action(()=>node.vicRemoveChannel(i)));remove.disabled=!node.vicCanRemoveChannel(i);remove.style.opacity=remove.disabled?'.4':'1';remove.title=remove.disabled?'Only empty channels can be removed; at least one must remain.':'Remove this empty channel';
        }
        const bottom=row(body);btn(bottom,'Remove empty trailing channels',()=>action(()=>node.vicRemoveEmptyTail()));btn(bottom,'Reset size',()=>action(()=>node.vicResetSize()));
    }
    dialog.addEventListener('close',()=>{if(activeDialog===dialog)activeDialog=null;dialog.remove();});
    document.body.append(dialog);render();dialog.showModal();
}
