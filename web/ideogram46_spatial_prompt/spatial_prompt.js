import {app} from '../../../scripts/app.js';
import {api} from '../../../scripts/api.js';
import {defaultState} from './caption.js';
import {paintOrder} from './composition_io.js';
import {openEditor} from './spatial_editor.js';
const ID='VicIdeogram46SpatialPrompt';
const css=new URL('./spatial_editor.css',import.meta.url).href;
if(!document.querySelector('link[data-vic-spatial-prompt]')){const link=document.createElement('link');link.rel='stylesheet';link.href=css;link.dataset.vicSpatialPrompt='1';document.head.append(link);}
import {widget,linked as graphLinked,resolve as graphResolve,dimensions,previewBounds,referenceSource} from './graph_sync.js';
const linked=(node,name)=>graphLinked(node,name,node.graph||app.graph);
const resolve=(node,name)=>graphResolve(node,name,node.graph||app.graph);
const dims=node=>dimensions(node,node.graph||app.graph);
function stateOf(node){
  const raw=widget(node,'editor_state')?.value||'{}';
  if(node._vspStateRaw===raw&&node._vspSafeState)return node._vspSafeState;
  let state;
  try{
    const s=JSON.parse(raw);
    const safe=s&&s.version===1&&Array.isArray(s.elements)&&
      s.elements.every(e=>e&&typeof e==='object'&&!Array.isArray(e)&&
        ['obj','text'].includes(e.type)&&
        (e.rect==null||(Array.isArray(e.rect)&&e.rect.length===4&&
          e.rect.every(Number.isFinite)))&&
        (e.name==null||typeof e.name==='string')&&
        (e.text==null||typeof e.text==='string')&&
        (e.color_palette==null||Array.isArray(e.color_palette)))&&
      (s.style==null||(typeof s.style==='object'&&!Array.isArray(s.style)&&
        (s.style.color_palette==null||Array.isArray(s.style.color_palette))))&&
      (s.global_prompt==null||typeof s.global_prompt==='string')&&
      (s.background==null||typeof s.background==='string');
    state=safe?s:defaultState();
    node._vspInvalidState=!safe;
  }catch{
    state=defaultState();node._vspInvalidState=true;
  }
  node._vspStateRaw=raw;node._vspSafeState=state;
  return state;
}
function refUrl(node){const l=linked(node,'reference_image');if(!l)return '';const source=referenceSource(node,node.graph||app.graph);if(source?.url)return source.url;if(source?.descriptor)return api.apiURL('/view?'+new URLSearchParams(source.descriptor));return node._vspRefLink===l.id?node._vspReference||'':'';}
function external(node){if(!linked(node,'global_prompt'))return '';const v=resolve(node,'global_prompt');return typeof v==='string'?v:node._vspExternal||'';}
function dirty(node){node.setDirtyCanvas?.(true,true);app.graph?.setDirtyCanvas?.(true,true);}
const nodePreviewLabel=(node,s,w,h)=>node._vspInvalidState?'Invalid editor state · open editor to repair':`${s.elements.length} elements · ${w} × ${h}`;
const active=new Set();
let poll=null;
function watch(node){active.add(node);if(poll!==null)return;poll=setInterval(()=>{for(const n of active){if(!n.graph)continue;const key=dims(n).join('x');if(key!==n._vspDimKey){n._vspDimKey=key;dirty(n);}}},250);}
function unwatch(node){active.delete(node);if(!active.size&&poll!==null){clearInterval(poll);poll=null;}}
app.registerExtension({name:'VicNodes.Ideogram46SpatialPrompt',async beforeRegisterNodeDef(nodeType,nodeData){if(nodeData.name!==ID)return;const p=nodeType.prototype;
  function setup(node){const w=widget(node,'editor_state');if(!w||node._vspSetup)return;node._vspSetup=true;watch(node);
    // Keep this normal serialized widget in the workflow and API prompt, but hide its visual row.
    w.type='hidden';w.computeSize=()=>[0,-4];w.draw=()=>{};w.hidden=true;w.options??={};w.options.serialize=true;
    node.addWidget('button','Open Spatial Editor',null,()=>{if(document.querySelector('.vic-spatial-backdrop'))return;node._vspClose=openEditor({state:stateOf(node),dimensions:()=>dims(node),external:()=>external(node),reference:()=>refUrl(node),onApply:s=>{w.value=JSON.stringify(s);w.callback?.(w.value,app.canvas,node);dirty(node);}});const close=node._vspClose;node._vspClose=()=>{close();node._vspClose=null;}; // editor closes itself; release guard on next open when modal is absent
    },{serialize:false});
    // A closed editor releases its guard even when closed through its own controls.
    const button=node.widgets.find(w=>w.name==='Open Spatial Editor');const cb=button.callback;button.callback=(...a)=>{if(!document.querySelector('.vic-spatial-backdrop'))node._vspClose=null;return cb?.(...a);};
    node.setSize?.([Math.max(node.size?.[0]||0,300),Math.max(node.size?.[1]||0,235)]);
  }
  const created=p.onNodeCreated;p.onNodeCreated=function(...a){const r=created?.apply(this,a);setup(this);return r;};
  const configured=p.onConfigure;p.onConfigure=function(...a){const r=configured?.apply(this,a);setup(this);return r;};
  const executed=p.onExecuted;p.onExecuted=function(message){const r=executed?.apply(this,arguments);if(Array.isArray(message?.spatial_size)){this._vspSize=message.spatial_size;this._vspSizeLink=['width','height'].map(n=>linked(this,n)?.id);}this._vspExternal=message?.spatial_external?.[0]||'';const ref=message?.spatial_reference?.[0];this._vspRefLink=linked(this,'reference_image')?.id;this._vspReference=ref?api.apiURL('/view?'+new URLSearchParams({filename:ref.filename,subfolder:ref.subfolder||'',type:ref.type})):'';dirty(this);return r;};
  const foreground=p.onDrawForeground;p.onDrawForeground=function(ctx){foreground?.apply(this,arguments);if(this.flags?.collapsed)return;const s=stateOf(this),[w,h]=dims(this);const button=widget(this,'Open Spatial Editor');const visibleTop=Number.isFinite(button?.last_y)?button.last_y+30:Math.max(105,(this.inputs?.length||0)*20+30);const {x,y,pw,ph}=previewBounds(this.size[0],this.size[1],visibleTop,w,h);if(pw<=0||ph<=0)return;ctx.save();ctx.fillStyle='#15181d';ctx.fillRect(x,y,pw,ph);ctx.strokeStyle='#65676a';ctx.strokeRect(x,y,pw,ph);ctx.beginPath();ctx.rect(x,y,pw,ph);ctx.clip();paintOrder(s.elements).forEach(([e,i])=>{if(!e.rect)return;const [a,b,c,d]=e.rect;const color=/^#[0-9a-f]{6}$/i.test(e.ui_color||'')?e.ui_color:'#69a4df';ctx.fillStyle=color+'25';ctx.strokeStyle=color;ctx.fillRect(x+a*pw,y+b*ph,c*pw,d*ph);ctx.strokeRect(x+a*pw,y+b*ph,c*pw,d*ph);ctx.fillStyle=color;ctx.font=`${Math.max(9,Math.min(15,pw*.045))}px sans-serif`;ctx.fillText(String(i+1),x+a*pw+2,y+b*ph+10);});ctx.restore();ctx.save();ctx.fillStyle='#aaa';ctx.font='10px sans-serif';ctx.fillText(nodePreviewLabel(this,s,w,h),10,this.size[1]-7);ctx.restore();};
  const resize=p.onResize;p.onResize=function(size){const r=resize?.apply(this,arguments);size[0]=Math.max(260,size[0]);size[1]=Math.max(235,size[1]);return r;};
  const connection=p.onConnectionsChange;p.onConnectionsChange=function(...a){const r=connection?.apply(this,a);dirty(this);return r;};
  const removed=p.onRemoved;p.onRemoved=function(...a){unwatch(this);this._vspClose?.();return removed?.apply(this,a);};
}});
