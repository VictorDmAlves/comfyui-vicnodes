// Read frontend-visible graph values without executing upstream nodes.
export const widget=(node,name)=>node.widgets?.find(w=>String(w.name).toLowerCase()===name.toLowerCase());
const kind=n=>String(n.comfyClass||n.type||n.constructor?.comfyClass||'');
export function linked(node,name,graph=node.graph){
  const input=node.inputs?.find(i=>String(i.name).toLowerCase()===name.toLowerCase());
  if(input?.link==null)return null;
  const id=input.link;
  const l=graph?.getLink?.(id)||graph?.links?.get?.(id)||graph?.links?.[id]||graph?._links?.get?.(id);
  if(!l)return null;
  const origin=graph?.getNodeById?.(l.origin_id);
  return origin?{origin,slot:l.origin_slot,id}:null;
}
const positive=v=>v!==null&&v!==''&&v!==undefined&&Number.isFinite(Number(v))&&Number(v)>0;
export function pickerSize(read){
  const m=String(read('resolution')??'').match(/^(\d+)\s*[x×]\s*(\d+)/i);
  if(!m)return undefined;
  let w=+m[1],h=+m[2];if(!w||!h)return undefined;
  const o=read('orientation');if((o==='Portrait'&&w>h)||(o==='Landscape'&&h>w))[w,h]=[h,w];
  const ratio=w/h,wo=Number(read('width_override')||0),ho=Number(read('height_override')||0),lock=read('lock_aspect_ratio')!==false;
  if(wo>0&&ho>0){w=wo;h=ho;}else if(wo>0){w=wo;if(lock)h=w/ratio;}else if(ho>0){h=ho;if(lock)w=h*ratio;}
  const mp=Number(read('megapixels_target')||0);if(mp>0){const scale=Math.sqrt(mp*1e6/(w*h));w*=scale;h*=scale;}
  return [w,h].map(v=>Math.max(16,Math.floor(v/16+.5)*16));
}
function rerouteInput(node,slot){
  const inputs=node.inputs||[],out=node.outputs?.[slot];
  if(/reroute/i.test(kind(node))){
    const id=out?.name;const matched=id&&inputs.find(i=>i.name===id&&i.link!=null);
    return matched|| (inputs[slot]?.link!=null?inputs[slot]:inputs.length===1?inputs[0]:null);
  }
  if(node.mode===4){const matches=inputs.filter(i=>i.link!=null&&i.type===out?.type);return matches.length===1?matches[0]:null;}
  return null;
}
export function resolve(node,name,graph=node.graph,seen=new Set()){
  const key=`${node.id}:${name}`;if(seen.has(key)||seen.size>40)return undefined;seen=new Set(seen);seen.add(key);
  const l=linked(node,name,graph);if(!l)return widget(node,name)?.value;
  const {origin,slot}=l,out=origin.outputs?.[slot];
  const reroute=rerouteInput(origin,slot);if(reroute)return resolve(origin,reroute.name,graph,seen);
  const output=String(out?.name||out?.label||name).toLowerCase();
  if(/latent.?size.?picker/i.test(kind(origin))&&(output==='width'||output==='height')){
    const size=pickerSize(n=>resolve(origin,n,graph,seen));return size?.[output==='width'?0:1];
  }
  for(const n of [out?.name,out?.label,name,'value'].filter(Boolean)){
    if(widget(origin,n)||origin.inputs?.some(i=>String(i.name).toLowerCase()===String(n).toLowerCase())){
      const v=resolve(origin,n,graph,seen);if(v!==undefined)return v;
    }
  }
  return undefined;
}
export function dimensions(node,graph=node.graph){
  return ['width','height'].map((name,i)=>{
    const v=resolve(node,name,graph);if(positive(v))return Math.round(Number(v));
    const l=linked(node,name,graph);const cached=l&&node._vspSizeLink?.[i]===l.id?node._vspSize?.[i]:null;
    return positive(cached)?cached:positive(widget(node,name)?.value)?Number(widget(node,name).value):1024;
  });
}
export function previewBounds(width,height,top,w,h){
  const aw=Math.max(0,width-24),ah=Math.max(0,height-top-25);
  const scale=Math.min(aw/w,ah/h),pw=w*scale,ph=h*scale;
  return {x:(width-pw)/2,y:top+(ah-ph)/2,pw,ph};
}
function descriptor(value){
  if(typeof value==='object'&&value?.filename)return {filename:value.filename,subfolder:value.subfolder||'',type:value.type||'input'};
  if(typeof value!=='string'||!value.trim()||value==='None')return null;
  let path=value.trim().replace(/\\/g,'/'),type='input';const annotated=path.match(/\s*\[(input|output|temp)\]$/i);
  if(annotated){type=annotated[1].toLowerCase();path=path.slice(0,annotated.index);}
  const slash=path.lastIndexOf('/');return {filename:path.slice(slash+1),subfolder:slash<0?'':path.slice(0,slash),type};
}
export function referenceSource(node,graph=node.graph){
  let l=linked(node,'reference_image',graph);const seen=new Set();
  while(l){const {origin,slot}=l;if(seen.has(origin.id))return null;seen.add(origin.id);
    const reroute=rerouteInput(origin,slot);if(reroute){l=linked(origin,reroute.name,graph);continue;}
    // Use the selected file first, not stale node thumbnails from a prior run.
    if(/^(LoadImage|LoadImageMask)$/i.test(kind(origin))){const d=descriptor(widget(origin,'image')?.value);if(d)return {descriptor:d};}
    const numbered=String(origin.outputs?.[slot]?.name||origin.outputs?.[slot]?.label||'').match(/^image[ _-]?(\d+)$/i);
    if(/load.*multi.*image|multi.*image.*load/i.test(kind(origin))&&numbered){const d=descriptor(widget(origin,`image_${numbered[1]}`)?.value);if(d)return {descriptor:d};return null;}
    const img=origin.imgs?.[origin.imageIndex??0]||origin.imgs?.[0];
    if(img?.src)return {url:img.src};
    // Custom image loaders may expose an actual image/file widget before execution.
    if(/load.*image|image.*load/i.test(kind(origin))){for(const n of ['image','filename','file']){const d=descriptor(widget(origin,n)?.value);if(d&&/\.(png|jpe?g|webp|bmp|gif|tiff?|avif)$/i.test(d.filename))return {descriptor:d};}}
    return null;
  }
  return null;
}
