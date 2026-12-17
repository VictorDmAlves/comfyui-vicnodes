// Read-only presentation for the two native ComfyUI note nodes.
import { Marked } from './vendor/marked/marked.esm.js';

const markdown = new Marked({gfm:true,breaks:false,async:false});
export function noteKind(n){
    const ids=[n?.type,n?.comfyClass,n?.constructor?.comfyClass].map(s=>String(s??'').toLowerCase());
    return ids.includes('markdownnote')?'markdown':ids.includes('note')?'plain':null;
}
export function noteText(n){
    const ws=Array.isArray(n?.widgets)?n.widgets:[];
    const w=ws.find(w=>w?.name==='text')??ws.find(w=>typeof w?.value==='string');
    if(typeof w?.value==='string')return w.value;
    if(typeof w?.element?.value==='string')return w.element.value;
    if(typeof w?.inputEl?.value==='string')return w.inputEl.value;
    if(typeof n?.widgets_values?.[0]==='string')return n.widgets_values[0];
    return typeof n?.properties?.text==='string'?n.properties.text:'';
}

const tags=new Set('P H1 H2 H3 H4 H5 H6 UL OL LI STRONG B EM I DEL S U SUB SUP SMALL CODE PRE BLOCKQUOTE HR BR A TABLE THEAD TBODY TFOOT TR TH TD'.split(' '));
const discard=new Set('SCRIPT STYLE IFRAME OBJECT EMBED SVG MATH TEMPLATE NOSCRIPT FORM INPUT BUTTON SELECT TEXTAREA LINK META BASE VIDEO AUDIO SOURCE'.split(' '));
function safeLink(raw){
    if(!raw)return null;
    try{
        // No javascript/data URLs, local files, server-side routes or implicit requests.
        const url=new URL(raw.trim());
        return ['https:','http:','mailto:'].includes(url.protocol)?url.href:null;
    }catch{return null;}
}
function appendLink(parent,url,text){
    const a=document.createElement('a');
    if(url){a.href=url;a.target='_blank';a.rel='noopener noreferrer';a.referrerPolicy='no-referrer';}
    if(text!=null)a.textContent=text;
    parent.append(a);
    return a;
}
function copySafe(src,dest){
    if(src.nodeType===3){dest.append(document.createTextNode(src.textContent??''));return;}
    if(src.nodeType!==1)return;
    const name=src.tagName.toUpperCase();
    if(discard.has(name))return;
    if(name==='IMG'){
        // Never fetch external images merely by opening a Workflow. Offer the URL as a link.
        const label=src.getAttribute('alt')||'Open image',url=safeLink(src.getAttribute('src'));
        if(url)appendLink(dest,url,label);else dest.append(document.createTextNode(label));
        return;
    }
    let target=dest;
    if(tags.has(name)){
        if(name==='A'){
            const url=safeLink(src.getAttribute('href'));
            if(url)target=appendLink(dest,url);
        }else{
            target=document.createElement(name.toLowerCase());
            if(name==='OL'&&/^-?\d{1,8}$/.test(src.getAttribute('start')??''))target.setAttribute('start',src.getAttribute('start'));
            dest.append(target);
        }
    }
    // Never move parsed HTML into the live DOM; copy only the allowlisted structure.
    for(const child of src.childNodes)copySafe(child,target);
}
export function renderNote(n){
    const type=noteKind(n),box=document.createElement('div');
    box.className='vs-note-content '+(type==='markdown'?'vs-note-markdown':'vs-note-plain');
    const source=noteText(n);
    if(!source.trim()){box.textContent='Empty note';box.classList.add('vs-note-empty');return box;}
    if(type!=='markdown'){box.textContent=source;return box;}
    try{
        // A template is inert: its content never executes or loads resources.
        const template=document.createElement('template');
        template.innerHTML=markdown.parse(source);
        for(const node of template.content.childNodes)copySafe(node,box);
    }catch(e){
        box.className='vs-note-content vs-note-plain';box.textContent=source;
        console.warn('[VicNodes Studio] Markdown note fallback:',e);
    }
    return box;
}
