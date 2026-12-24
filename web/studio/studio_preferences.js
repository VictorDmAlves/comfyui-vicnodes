import {translate,setLocale} from './studio_i18n.js';
export const ASSETS_SETTING='VicNodes.Studio.OpenAssetsByDefault';
export const THEME_SETTING='VicNodes.Studio.Theme';
export const LANGUAGE_SETTING='VicNodes.Studio.Language';
export const FLOW_SETTING='VicNodes.Studio.ExecutionFlow';
export const THEMES=[
    {id:'default',label:'Default',swatch:'🟩'},
    {id:'graphite',label:'Graphite',swatch:'🟦'},
    {id:'midnight',label:'Midnight',swatch:'🟪'},
    {id:'forest',label:'Forest',swatch:'🌲'},
    {id:'amber',label:'Amber',swatch:'🟨'},
    {id:'rose',label:'Rose',swatch:'🟥'}
];
export const validTheme=value=>THEMES.some(t=>t.id===value)?value:'default';
export function preference(app,id,fallback){try{return app.extensionManager?.setting?.get?.(id)??app.ui?.settings?.getSettingValue?.(id)??fallback;}catch{return fallback;}}
export function assetsDefault(app){return preference(app,ASSETS_SETTING,true)!==false;}
export function flowEnabled(app){return preference(app,FLOW_SETTING,true)!==false;}
let theme='default',watcher=null,scheduled=false,preview=null,previewRow=null;
export function applyTheme(root){if(root)root.dataset.vsTheme=theme;}
function previewContent(){
    if(!preview)return;
    preview.dataset.vsTheme=theme;
    preview.replaceChildren();
    const doc=preview.ownerDocument,part=doc.createElement('div');part.className='vs-theme-preview-panel';
    const small=doc.createElement('div');small.className='vs-theme-preview-accent';small.textContent=translate('Preview');
    const label=doc.createElement('div');label.textContent=translate(THEMES.find(t=>t.id===theme).label);
    const run=doc.createElement('div');run.className='vs-theme-preview-action';run.textContent=translate('Run');
    part.append(small,label);preview.append(part,run);preview.setAttribute('aria-label',translate('Theme preview'));
}
function findThemeRow(){
    // Native settings implementations use label/id variations. Only decorate our
    // own row, and never replace or register private frontend components.
    const doc=document;
    const id=doc.getElementById(THEME_SETTING)||doc.querySelector('[data-setting-id="'+THEME_SETTING+'"],[id$="'+THEME_SETTING+'"],[data-testid*="'+THEME_SETTING+'"]');
    let label=id?.tagName==='LABEL'?id:null;
    if(!label)label=[...doc.querySelectorAll('label,[role="dialog"] [class*="setting"]')].find(e=>e.textContent.trim()==='Studio Theme'||e.textContent.trim()==='Tema do Studio');
    if(!label&&!id)return null;
    let row=id||label;
    for(let i=0;row&&i<5;i++,row=row.parentElement){
        if(row.id==='vicnodes-studio'||row.closest('#vicnodes-studio'))return null;
        if(row.querySelector('select,[role="combobox"],button[aria-haspopup="listbox"]'))return row;
    }
    return null;
}
function mountPreview(){
    if(preview?.isConnected)return;
    // Keep Vue's original label and control in their original DOM positions.
    // A full-width flex/grid line wraps the miniature below the native selector.
    previewRow?.classList.remove('vs-theme-preview-row','vs-theme-preview-controls');previewRow=null;preview=null;
    const row=findThemeRow();if(!row)return;
    const line=document.createElement('div');line.className='vs-theme-preview-line';
    preview=document.createElement('div');preview.className='vs-theme-preview';preview.setAttribute('role','img');previewContent();
    line.append(preview);row.classList.add('vs-theme-preview-row');
    // Some frontends expose a dedicated value wrapper rather than the full
    // setting row. Stack its children explicitly without moving the combo.
    const hasLabel=[...row.querySelectorAll('label,span,div')].some(e=>['Studio Theme','Tema do Studio'].includes(e.textContent.trim()));
    if(!hasLabel)row.classList.add('vs-theme-preview-controls');
    previewRow=row;row.append(line);
}
export function installThemePreview(){
    if(watcher||!document.body)return;
    const queue=()=>{const studio=document.getElementById('vicnodes-studio');if(scheduled||(studio&&!studio.classList.contains('vs-settings-handoff'))||preview?.isConnected)return;scheduled=true;setTimeout(()=>{scheduled=false;mountPreview();},120);};
    const Observer=document.defaultView?.MutationObserver||globalThis.MutationObserver;
    if(Observer){watcher=new Observer(queue);watcher.observe(document.body,{childList:true,subtree:true});}
    queue();
}
export function changeTheme(value){theme=validTheme(value);applyTheme(document.getElementById('vicnodes-studio'));previewContent();}
export function changeLanguage(value){setLocale(value);previewContent();}
export function preferenceSettings(onFlow){
    return [
        {id:ASSETS_SETTING,name:'Open Assets by Default',type:'boolean',defaultValue:true,category:['VicNodes','Studio','Open Assets by Default'],tooltip:'Open the Assets panel each time Studio opens. Closing it affects only the current view.'},
        {id:THEME_SETTING,name:'Studio Theme',type:'combo',defaultValue:'default',category:['VicNodes','Studio','Studio Theme'],options:THEMES.map(t=>({value:t.id,text:t.swatch+' '+t.label})),tooltip:'Choose a color scheme for Studio and its Library. Workflow colors are not changed.',onChange:changeTheme},
        {id:LANGUAGE_SETTING,name:'Language',type:'combo',defaultValue:'en',category:['VicNodes','Studio','Language'],options:[{value:'en',text:'English'},{value:'pt-BR',text:'Português (Brasil)'}],tooltip:'Choose the Studio interface language. Changes apply immediately.',onChange:changeLanguage},
        {id:FLOW_SETTING,name:'Execution Flow',type:'boolean',defaultValue:true,category:['VicNodes','Studio','Execution Flow'],tooltip:'Show the reported execution sequence in the Preview header. This does not change graph execution.',onChange:()=>onFlow?.()}
    ];
}
