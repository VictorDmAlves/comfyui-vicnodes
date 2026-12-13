import {caption, defaultState, rectFromBBox} from './caption.js';
export const COLORS=['#6CA8EB','#E6B65E','#79C9A7','#BA94E8','#F18A94','#68CAD5','#D5D87D'];
// Array indices are JSON order. Paint in reverse so the top of the list
// is visually in front; hit test in list order. Neither implies model depth.
export function paintOrder(elements) { return elements.map((e,i)=>[e,i]).reverse(); }
export function hitOrder(elements,p) { return elements.flatMap((e,i)=>e.rect&&p[0]>=e.rect[0]&&p[0]<=e.rect[0]+e.rect[2]&&p[1]>=e.rect[1]&&p[1]<=e.rect[1]+e.rect[3]?[i]:[]); }
function object(v,path,allowed) {
  if(!v||typeof v!=='object'||Array.isArray(v))throw Error(`${path}: expected an object`);
  for(const key of Object.keys(v))if(!allowed.includes(key))throw Error(`${path}: unsupported field ${key}`);
  return v;
}
function str(v,path) {if(typeof v!=='string')throw Error(`${path}: expected a string`);return v;}
function colors(v,path,max) {
  if(!Array.isArray(v)||v.length>max||v.some(c=>typeof c!=='string'||!/^#[0-9a-f]{6}$/i.test(c)))throw Error(`${path}: use up to ${max} #RRGGBB colors`);
  return v.map(c=>c.toUpperCase());
}
const has=(o,k)=>Object.hasOwn(o,k);
export function importCaption(raw) {
  const c=JSON.parse(raw.replace(/^\uFEFF/,''));
  if(c?.instruction_caption)throw Error('Reference Editing captions are not supported by this node. Import a TXT2IMG caption.');
  object(c,'Caption',['high_level_description','style_description','compositional_deconstruction']);
  const s=defaultState();
  if(has(c,'high_level_description'))s.global_prompt=str(c.high_level_description,'Global prompt');
  if(has(c,'style_description')){
    const st=object(c.style_description,'Style',['aesthetics','lighting','photo','medium','art_style','color_palette']);
    const photo=has(st,'photo');
    if(photo&&has(st,'art_style'))throw Error('Style: photo and art_style cannot be combined');
    const medium=str(st.medium,'Style medium');
    if(photo&&medium!=='photograph')throw Error('Style: photographic medium must be photograph');
    if(!photo&&!medium.trim())throw Error('Style: medium must not be empty');
    s.style={mode:photo?'photo':'art',aesthetics:str(st.aesthetics,'Aesthetics'),lighting:str(st.lighting,'Lighting')};
    if(photo)s.style.photo=str(st.photo,'Photo');else Object.assign(s.style,{medium,art_style:str(st.art_style,'Art style')});
    if(has(st,'color_palette'))s.style.color_palette=colors(st.color_palette,'Global palette',16);
  }
  const comp=object(c.compositional_deconstruction,'Composition',['background','elements']);
  s.background=str(comp.background,'Background');
  if(!Array.isArray(comp.elements))throw Error('Composition: elements must be an array');
  s.elements=comp.elements.map((v,i)=>{
    const p=`Element ${i+1}`,e=object(v,p,['type','bbox','text','desc','color_palette']);
    if(!['obj','text'].includes(e.type))throw Error(`${p}: unsupported type`);
    if(e.type==='obj'&&has(e,'text'))throw Error(`${p}: object cannot have literal text`);
    const out={name:`${e.type==='text'?'Text':'Object'} ${i+1}`,type:e.type,rect:has(e,'bbox')?rectFromBBox(e.bbox):null,desc:str(e.desc,`${p} description`),text:e.type==='text'?str(e.text,`${p} literal text`):'',color_palette:has(e,'color_palette')?colors(e.color_palette,p,5):[],ui_color:COLORS[i%COLORS.length]};
    return out;
  });
  caption(s); // Validate completely before returning; no mutation of current state.
  return s;
}
// Standalone composition excludes external linked text to avoid duplicating it
// when imported into the same workflow. Copy JSON still includes external text.
export function exportCaption(s) {return JSON.stringify(caption(s),null,2)+'\n';}
