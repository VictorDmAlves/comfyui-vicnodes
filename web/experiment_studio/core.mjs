/** Pure experiment planning helpers. No ComfyUI or DOM dependencies. */
const MAX_RUNS = 96;
export const MAX_AXES = 12;
export const SEED_AXIS_KEY = '__seed__';
const SKIP_KEYS = new Set(['images', 'image', 'filename_prefix']);
const SEED_PATTERN = /(?:^|_)(?:seed|noise_seed)(?:$|_)/i;

export function getSeedTargets(apiPrompt) {
  const out = [];
  for (const [nodeId, node] of Object.entries(apiPrompt || {})) {
    for (const [inputName, value] of Object.entries(node.inputs || {})) {
      if (SEED_PATTERN.test(inputName) && typeof value === 'number') {
        out.push({nodeId, inputName, original: value});
      }
    }
  }
  return out;
}

export function getCandidates(apiPrompt, captureId) {
  const items = [];
  for (const [nodeId, node] of Object.entries(apiPrompt || {})) {
    if (String(nodeId) === String(captureId)) continue;
    for (const [inputName, value] of Object.entries(node.inputs || {})) {
      if (SKIP_KEYS.has(inputName) || SEED_PATTERN.test(inputName)
        || /^(?:text|prompt|positive|negative|system_prompt)$/i.test(inputName)) continue;
      // Connected widgets are represented by arrays in the API prompt. They are not direct inputs.
      if (typeof value !== 'number' && (typeof value !== 'string' || value.length > 256)) continue;
      const title = node._meta?.title || node.class_type || `Node ${nodeId}`;
      items.push({key: `${nodeId}::${inputName}`, nodeId, inputName, value,
        kind: typeof value === 'number' ? 'number' : 'text',
        label: `${title} [#${nodeId}] / ${inputName}`, classType: node.class_type});
    }
  }
  // Treat all *direct* seed widgets as one logical parameter. This is consistent
  // with the original fixed-seed behavior and prevents silently divergent seeds.
  const seeds = getSeedTargets(apiPrompt);
  if (seeds.length) items.push({key: SEED_AXIS_KEY, nodeId: null, inputName: 'seed',
    value: seeds[0].original, kind: 'number', label: 'Seed / all direct seed widgets', virtual: true});
  return items.sort((a, b) => a.label.localeCompare(b.label));
}

function numeric(input, name) {
  const n = Number(input);
  if (String(input).trim() === '' || !Number.isFinite(n)) throw new Error(`${name}: enter a valid number.`);
  return n;
}

function requireValidSeed(value) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error('Seeds must be non-negative safe integers (up to 9007199254740991).');
  }
  return value;
}

export function valuesForAxis(axis, candidate) {
  if (!candidate) throw new Error('Select a valid parameter for each axis.');
  const isSeed = candidate.key === SEED_AXIS_KEY;
  const values = axis.mode === 'range'
    ? (() => {
        if (candidate.kind !== 'number') throw new Error(`${candidate.inputName} cannot use numeric range.`);
        const start = numeric(axis.start, 'Start');
        const step = numeric(axis.step, 'Step');
        const count = Number(axis.count);
        if (!Number.isInteger(count) || count < 1 || count > MAX_RUNS) throw new Error('Count must be 1–96.');
        return Array.from({length: count}, (_, i) => isSeed ? start + step * i : Number((start + step * i).toPrecision(12)));
      })()
    : String(axis.values || '').split(/[\n,]/).map(x => x.trim()).filter(Boolean).map(x => {
        if (candidate.kind === 'text') return x;
        return numeric(x, candidate.inputName);
      });
  if (!values.length) throw new Error(`No values for ${candidate.inputName}.`);
  if (values.length > MAX_RUNS) throw new Error('Maximum 96 values per axis.');
  if (isSeed) values.forEach(requireValidSeed);
  if (candidate.kind === 'number' && /^(?:steps|start_at_step|end_at_step|width|height|batch_size|samples|frame_count)$/i.test(candidate.inputName)) {
    if (values.some(v => !Number.isInteger(v))) throw new Error(`${candidate.inputName} requires whole numbers.`);
  }
  return values;
}

/** A linked LoRA choice can turn off a native LoRA loader without an invalid filename. */
export function canDisableLora(apiPrompt, candidate) {
  if (candidate?.inputName !== 'lora_name') return false;
  const node = apiPrompt?.[candidate.nodeId];
  if (!node || !/^(LoraLoader|LoraLoaderModelOnly|LoraLoaderBypass|LoraLoaderBypassModelOnly)$/.test(node.class_type)) return false;
  return typeof node.inputs?.strength_model === 'number'
    && (node.inputs.strength_clip === undefined || typeof node.inputs.strength_clip === 'number');
}

/** A string key works for text and numeric parent values, without serializing arbitrary objects. */
export function parentValueKey(value) { return String(value); }

/** Repeated axes address the same widget. Merge their alternatives rather than overwriting it. */
export function prepareAxes(apiPrompt, captureId, axes) {
  const candidates = getCandidates(apiPrompt, captureId);
  if (!Array.isArray(axes) || axes.length === 0 || axes.length > MAX_AXES) throw new Error(`Use 1–${MAX_AXES} axes.`);
  const prepared = [];
  const byKey = new Map();
  for (const axis of axes) {
    const candidate = candidates.find(c => c.key === axis.key);
    if (!candidate) throw new Error(`Missing parameter: ${axis.key}`);
    const values = valuesForAxis(axis, candidate);
    let group = byKey.get(candidate.key);
    if (!group) {
      group = {candidate, values: []};
      byKey.set(candidate.key, group);
      prepared.push(group);
    }
    for (const value of values) {
      if (!group.values.includes(value)) group.values.push(value);
    }
  }
  return prepared;
}

/** Independent axes retain cross/pair semantics. Linked axes form a directed
 * forest (a parent must precede its child in the UI), and are resolved in
 * depth-first dependency order without activating Keep original branches.
 *
 * Selections retain their *explicit* state. An original value that happened
 * to equal a configured child value MUST NOT activate grandchildren unless
 * Set value(s) explicitly selected it. */
function indexAxisGraph(axes, allCandidates) {
  const indexed=axes.map((axis,i)=>({...axis,id:axis.id||`legacy-${i}`}));
  const byId=new Map();
  const roots=[];
  const children=[];
  for(let i=0;i<indexed.length;i++) {
    const axis=indexed[i];
    if(byId.has(axis.id)) throw new Error(`Axis ${i+1}: duplicate axis identifier.`);
    const candidate=allCandidates.find(c=>c.key===axis.key);
    if(!candidate) throw new Error(`Missing parameter: ${axis.key}`);
    if(axis.linkedTo) {
      const parentIndex=indexed.findIndex(a=>a.id===axis.linkedTo);
      if(parentIndex<0 || parentIndex>=i) throw new Error(`Axis ${i+1}: choose an earlier parent axis (circular dependencies are not allowed).`);
      const parent=indexed[parentIndex];
      if(parent.key===axis.key) throw new Error(`Axis ${i+1}: a nested axis must use a different parameter from its parent.`);
      // Nested descendants must not overwrite a parameter already assigned by
      // their ancestor. Independent, repeated axes still merge as before.
      let ancestor=parent;
      const visited=new Set([axis.id]);
      while(ancestor) {
        if(visited.has(ancestor.id)) throw new Error(`Axis ${i+1}: circular relationship.`);
        visited.add(ancestor.id);
        if(ancestor.key===axis.key) throw new Error(`Axis ${i+1}: parameter is already controlled by an ancestor.`);
        ancestor=ancestor.linkedTo ? indexed.find(a=>a.id===ancestor.linkedTo) : null;
      }
      children.push({axis,candidate});
    } else roots.push(axis);
    byId.set(axis.id,axis);
  }
  return {indexed,byId,roots,children};
}

function choicePathKey(parent, selection) {
  // Backwards compatibility: rules from v0.3 through v1.2.2 use the parent's
  // raw value as the lookup key for one-level nesting.
  if(!parent.linkedTo) return parentValueKey(selection.value);
  // A nested parent can have the same value on separate ancestor branches.
  // Key by full branch path, so each route gets its own dependent rule.
  return `@path:${JSON.stringify(selection.path.map(step=>[step.id,parentValueKey(step.value)]))}`;
}

/** Generate the fully-resolved plan. The private selections are used by the
 * frontend to offer valid, path-scoped child choices; only public settings
 * change the submitted ComfyUI prompt. */
export function buildPlan(apiPrompt,captureId,axes,mode,seedText,maxRuns=MAX_RUNS) {
  if(!Array.isArray(axes)||!axes.length||axes.length>MAX_AXES) throw new Error(`Use 1–${MAX_AXES} axes.`);
  if(mode!=='cross' && mode!=='pair') throw new Error('Unsupported combination mode.');
  const fixedSeed=requireValidSeed(numeric(seedText,'Default seed'));
  const allCandidates=getCandidates(apiPrompt,captureId);
  const {roots,children}=indexAxisGraph(axes,allCandidates);
  if(!roots.length) throw new Error('At least one independent axis is required.');
  const prepared=prepareAxes(apiPrompt,captureId,roots);
  const assignedKeys=new Set(prepared.map(p=>p.candidate.key));
  for(const child of children) {
    if(assignedKeys.has(child.candidate.key)) {
      throw new Error(`Linked parameter ${child.candidate.inputName} is already controlled by another axis.`);
    }
    assignedKeys.add(child.candidate.key);
  }
  const count=mode==='cross'?prepared.reduce((n,p)=>n*p.values.length,1):Math.max(...prepared.map(p=>p.values.length));
  if(count>maxRuns) throw new Error(`This experiment would generate ${count} runs. Maximum is ${maxRuns}. Reduce the axes.`);
  if(mode==='pair' && prepared.some(p=>p.values.length!==count && p.values.length!==1)) {
    throw new Error('Pair by position requires the same number of values per parameter (or one constant value).');
  }
  // Existing independent axes that target the same field keep their merged
  // value list. All their ids are marked active for dependency resolution.
  const rootsByKey=new Map();
  for(const root of roots) {
    if(!rootsByKey.has(root.key)) rootsByKey.set(root.key,[]);
    rootsByKey.get(root.key).push(root.id);
  }
  const plan=[];
  for(let n=0;n<count;n++) {
    let subIndex=n;
    const rootValues=new Map();
    for(let j=prepared.length-1;j>=0;j--) {
      const group=prepared[j];
      const idx=mode==='cross' ? subIndex%group.values.length : (group.values.length===1?0:n);
      if(mode==='cross') subIndex=Math.floor(subIndex/group.values.length);
      rootValues.set(group.candidate.key,group.values[idx]);
    }
    let seed=fixedSeed;
    const settings=[];
    const selections=Object.create(null);
    for(const group of prepared) {
      const value=rootValues.get(group.candidate.key);
      if(group.candidate.key===SEED_AXIS_KEY) seed=requireValidSeed(value);
      else settings.push({nodeId:group.candidate.nodeId,inputName:group.candidate.inputName,value,label:group.candidate.label});
      for(const id of rootsByKey.get(group.candidate.key)||[]) {
        selections[id]={explicit:true,value,path:[{id,value}]};
      }
    }
    let branches=[{seed,settings,selections}];
    for(const {axis,candidate} of children) {
      const parent=axes.find(a=>(a.id||'')===axis.linkedTo);
      // Legacy workflows can omit axis ids before snapshotWorkflow normalizes
      // them, so refer to the indexed graph as a fallback.
      const lookupParent=parent || roots.find(a=>a.id===axis.linkedTo) || children.find(x=>x.axis.id===axis.linkedTo)?.axis;
      if(!lookupParent) throw new Error(`Axis ${axis.id}: parent axis not found.`);
      branches=branches.flatMap(branch=>{
        const selected=branch.selections[axis.linkedTo];
        if(!selected?.explicit) {
          return [{...branch,selections:{...branch.selections,[axis.id]:{explicit:false}}}];
        }
        const ruleKey=choicePathKey(lookupParent,selected);
        // Use only own keys: raw parent labels such as '__proto__' must not
        // inherit or modify Object.prototype. This also supports old JSON rules.
        const rules=axis.linkedValues;
        const rule=rules && Object.hasOwn(rules,ruleKey) ? rules[ruleKey] : null;
        if(!rule||rule.mode==='keep') {
          return [{...branch,selections:{...branch.selections,[axis.id]:{explicit:false}}}];
        }
        let extras;
        if(rule.mode==='disable') {
          if(!canDisableLora(apiPrompt,candidate)) throw new Error(`Cannot disable LoRA for ${candidate.label}. Use a native LoRA Loader.`);
          extras=[{nodeId:candidate.nodeId,inputName:candidate.inputName,value:'OFF',special:'disable_lora',label:candidate.label}];
        } else if(rule.mode==='value') {
          extras=valuesForAxis({mode:'list',values:rule.values},candidate).map(value=>({nodeId:candidate.nodeId,inputName:candidate.inputName,value,label:candidate.label}));
        } else throw new Error(`Unsupported linked axis rule: ${rule.mode}`);
        return extras.map(setting=>({
          seed:candidate.key===SEED_AXIS_KEY ? requireValidSeed(setting.value) : branch.seed,
          settings:candidate.key===SEED_AXIS_KEY ? branch.settings : [...branch.settings,setting],
          selections:{...branch.selections,[axis.id]:{
            explicit:true,value:setting.value,path:[...selected.path,{id:axis.id,value:setting.value}],
          }},
        }));
      });
      if(plan.length+branches.length>maxRuns) {
        throw new Error(`This experiment exceeds ${maxRuns} runs after nested-axis expansion. Reduce the dependent values.`);
      }
    }
    for(const branch of branches) {
      if(plan.length>=maxRuns) throw new Error(`This experiment exceeds ${maxRuns} runs. Reduce the axes.`);
      const run={number:plan.length+1,seed:branch.seed,settings:branch.settings};
      // The UI needs branch selections for path-aware choices, but they should
      // not inflate exported results or persistent storage.
      Object.defineProperty(run,'axisSelections',{value:branch.selections,enumerable:false});
      plan.push(run);
    }
  }
  return {plan,seeds:getSeedTargets(apiPrompt),total:plan.length,uniqueAxes:prepared.length+children.length};
}

/** Visible parent choices for the editor. For nested parents, enumerate only
 * their ancestor chain and exclude values that were merely kept original.
 * Returned keys uniquely identify the route for a descendant rule. */
export function linkedParentChoices(apiPrompt,captureId,axes,parentId,mode='cross',seedText='0') {
  const byId=new Map(axes.map((axis,i)=>[axis.id||`legacy-${i}`,axis]));
  const chain=[];
  const used=new Set();
  let cursor=byId.get(parentId);
  while(cursor) {
    const id=cursor.id||`legacy-${axes.indexOf(cursor)}`;
    if(used.has(id)) throw new Error('Circular axis relationships are not allowed.');
    used.add(id);chain.unshift(cursor);
    cursor=cursor.linkedTo?byId.get(cursor.linkedTo):null;
    if(chain[0].linkedTo && !cursor) throw new Error('Parent relationship is missing.');
  }
  if(!chain.length) return [];
  // Include duplicate independent axes sharing the chain root's parameter,
  // preserving the old merged root-choice behavior.
  const root=chain[0];
  const selectedIds=new Set(chain.map(a=>a.id));
  const subset=axes.filter(a=>selectedIds.has(a.id) || (!a.linkedTo && a.key===root.key));
  const prepared=buildPlan(apiPrompt,captureId,subset,mode,seedText);
  const parent=chain[chain.length-1];
  const result=[];
  const seen=new Set();
  for(const run of prepared.plan) {
    const selection=run.axisSelections?.[parentId];
    if(!selection?.explicit) continue;
    const key=choicePathKey(parent,selection);
    if(seen.has(key)) continue;
    seen.add(key);
    const label=selection.path.map(step=>{
      const axis=byId.get(step.id);
      return `Axis ${axes.indexOf(axis)+1} (${axis?.key?.split('::').at(-1)||'seed'}: ${step.value})`;
    }).join(' → ');
    result.push({key,value:selection.value,label,path:selection.path});
  }
  return result;
}

/** Browser-side seed draw. Keep the seed inside JavaScript's exact integer range. */
export function randomSafeSeed() {
  const words = new Uint32Array(2);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(words);
  } else {
    // LAN HTTP frontends may have no Web Crypto; this is a generation seed,
    // not a security token, so Math.random is an acceptable fallback.
    words[0] = Math.floor(Math.random() * 0x100000000);
    words[1] = Math.floor(Math.random() * 0x100000000);
  }
  return (words[0] & 0x1fffff) * 0x100000000 + words[1];
}

/** Expand a completed plan *once*, when Start is pressed. Preview mode never
 * draws a random seed; the actual values are frozen in ctx.plan before queuing
 * and survive Pause/Resume and export as part of each run. */
export function planWithSeedStrategy(basePlan, {
  seedMode = 'fixed', randomSamples = 1, preview = false,
  hasSeedAxis = false, seedTargets = 1, randomSeed = randomSafeSeed,
  maxRuns = MAX_RUNS,
} = {}) {
  if (!Array.isArray(basePlan)) throw new Error('Invalid experiment plan.');
  if (seedMode !== 'fixed' && seedMode !== 'random') throw new Error('Invalid seed mode.');
  if (seedMode === 'fixed') return basePlan;
  if (hasSeedAxis) {
    throw new Error('Random seed mode cannot be combined with a Seed axis. Remove the Seed axis, or select Fixed / Seed axis.');
  }
  if (seedTargets < 1) {
    throw new Error('Random seed mode needs at least one directly editable seed widget (unlinked numeric seed input).');
  }
  const samples = Number(randomSamples);
  if (!Number.isInteger(samples) || samples < 1 || samples > maxRuns) {
    throw new Error(`Random samples must be a whole number from 1 to ${maxRuns}.`);
  }
  if (basePlan.length * samples > maxRuns) {
    throw new Error(`This experiment would generate ${basePlan.length * samples} runs. Maximum is ${maxRuns}. Reduce the samples or axes.`);
  }
  const used = new Set();
  const plan = [];
  for (const config of basePlan) {
    for (let sample = 1; sample <= samples; sample++) {
      let seed = null;
      if (!preview) {
        let attempts = 0;
        do {
          seed = requireValidSeed(randomSeed());
          if (++attempts > 1000) throw new Error('Could not draw unique random seeds.');
        } while (used.has(seed));
        used.add(seed);
      }
      plan.push({...config, number:plan.length + 1, seed, seedMode:'random', sample});
    }
  }
  return plan;
}

export function makeRunPrompt(snapshot, run, seedTargets, captureId, prefix) {
  const cloned = JSON.parse(JSON.stringify(snapshot));
  // Frontend callbacks for presets are not run by the API queue. Apply their
  // captured dependent fields, then allow explicit axes to override them.
  for (const derived of run.dependentSettings || []) {
    const inputs=cloned[derived.nodeId]?.inputs;
    if (inputs && Object.hasOwn(inputs,derived.inputName) &&
        (typeof inputs[derived.inputName] === 'number' || typeof inputs[derived.inputName] === 'string' || typeof inputs[derived.inputName] === 'boolean')) {
      inputs[derived.inputName]=derived.value;
    }
  }
  for (const setting of run.settings) {
    if (setting.special === 'disable_lora') {
      const node = cloned[setting.nodeId];
      if (!node?.inputs || !canDisableLora(cloned,setting)) throw new Error(`Cannot disable LoRA: ${setting.label}`);
      node.inputs.strength_model = 0;
      if (typeof node.inputs.strength_clip === 'number') node.inputs.strength_clip = 0;
      continue;
    }
    if (!cloned[setting.nodeId]?.inputs || !Object.hasOwn(cloned[setting.nodeId].inputs, setting.inputName)) {
      throw new Error(`Missing runtime field: ${setting.label}`);
    }
    cloned[setting.nodeId].inputs[setting.inputName] = setting.value;
  }
  // A preset callback must never change a fixed/random/manual seed sweep.
  for (const {nodeId, inputName} of seedTargets) {
    if (cloned[nodeId]?.inputs && typeof cloned[nodeId].inputs[inputName] === 'number') {
      cloned[nodeId].inputs[inputName] = run.seed;
    }
  }
  if (!cloned[captureId]?.inputs) throw new Error('The Experiment Studio capture node is missing from the workflow API.');
  cloned[captureId].inputs.filename_prefix = `${prefix}/run_${String(run.number).padStart(3, '0')}`;
  return cloned;
}

export function formatRun(run) {
  const all=[...(run.settings || []),...(run.dependentSettings || [])];
  return all.length ? all.map(s => `${s.inputName}=${s.special === 'disable_lora' ? 'OFF' : s.value}`).join(' · ') : `seed=${run.seed}`;
}

export function getSelectedImage(entry, requestedIndex = 0) {
  if (!entry?.images?.length) return {image: null, index: 0, count: 0};
  const count = entry.images.length;
  const index = Math.min(count - 1, Math.max(0, Number.isInteger(requestedIndex) ? requestedIndex : 0));
  return {image: entry.images[index], index, count};
}
