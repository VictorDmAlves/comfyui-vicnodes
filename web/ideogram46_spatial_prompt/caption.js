export const defaultState = () => ({version:1,global_prompt:'',background:'',style:{mode:'none'},elements:[]});
export const clamp = (v,a=0,b=1) => Math.max(a,Math.min(b,v));
export function bbox(rect) {
  const [x,y,w,h]=rect;
  if(rect.length!==4 || !rect.every(Number.isFinite) || Math.min(x,y)<0 || Math.min(w,h)<=0 || x+w>1.00000001 || y+h>1.00000001) throw Error('Region must be inside the canvas and have positive area');
  let [a,b,c,d]=[y,x,y+h,x+w].map(v=>clamp(Math.floor(v*1000+.5),0,1000));
  a=Math.min(a,999); b=Math.min(b,999);
  return [a,b,Math.max(a+1,c),Math.max(b+1,d)];
}
// Native grid coordinates -> editor geometry. No rounding until export.
export function rectFromBBox(values) {
  if(!Array.isArray(values)||values.length!==4||!values.every(v=>Number.isInteger(v)&&v>=0&&v<=1000)) throw Error('BBox: use four integers between 0 and 1000');
  const [y1,x1,y2,x2]=values;
  if(y2<=y1||x2<=x1)throw Error('BBox: maximum coordinates must exceed minimum coordinates');
  return [x1/1000,y1/1000,(x2-x1)/1000,(y2-y1)/1000];
}
function palette(value=[],limit) {
  if(!Array.isArray(value)||value.length>limit||value.some(c=>!/^#[0-9a-f]{6}$/i.test(c))) throw Error(`Use up to ${limit} #RRGGBB colors`);
  return value.map(c=>c.toUpperCase());
}
export function caption(s,external='') {
  const out={}, global=[s.global_prompt||'',external||''].map(t=>t.trim()).filter(Boolean).join('\n');
  if(global)out.high_level_description=global;
  const st=s.style||{}, mode=st.mode||'none';
  if(mode!=='none') {
    const o={aesthetics:st.aesthetics||'',lighting:st.lighting||''};
    if(mode==='photo')Object.assign(o,{photo:st.photo||'',medium:'photograph'});
    else if(mode==='art')Object.assign(o,{medium:st.medium||'illustration',art_style:st.art_style||''});
    else throw Error('Invalid style mode');
    const p=palette(st.color_palette,16); if(p.length)o.color_palette=p;
    out.style_description=o;
  }
  out.compositional_deconstruction={background:s.background||'',elements:s.elements.map((e,i)=>{
    if(!['obj','text'].includes(e.type))throw Error(`Element ${i+1}: invalid type`);
    const o={type:e.type}; if(e.rect!=null)o.bbox=bbox(e.rect);
    if(e.type==='text'){o.text=e.text||'';if(!o.text.trim())throw Error(`Element ${i+1}: literal text is empty`);}
    o.desc=e.desc||'';if(e.type==='obj'&&!o.desc.trim())throw Error(`Element ${i+1}: object description is empty`);
    const p=palette(e.color_palette,5);if(p.length)o.color_palette=p;return o;
  })};return out;
}
