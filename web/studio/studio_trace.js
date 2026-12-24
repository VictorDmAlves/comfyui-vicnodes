// A bounded sequence of native execution notifications, not graph topology.
// Reference stability avoids any timeline rerender on repeated sampling progress.
const LIMIT=160;
export function updateExecutionTrace(previous,state,labelFor){
    const same=previous?.id===state.id&&state.id!=null&&previous?.path===state.path;
    let trace=same?previous.trace:null,omitted=same?(previous.traceOmitted||0):0;
    if(state.phase==='queued')return {...state,trace:[],traceOmitted:0};
    const id=state.phase==='error'&&!state.interrupted?(state.failure?.node??state.node):state.phase==='running'?state.node:null;
    if(id!=null&&String(id)!==String(trace?.at(-1)?.id)){
        trace=[...(trace||[]),{id:String(id),label:String(labelFor(id))}];
        if(trace.length>LIMIT){omitted+=trace.length-LIMIT;trace=trace.slice(-LIMIT);}
    }
    return {...state,trace:trace||[],traceOmitted:omitted};
}
