import { app } from "../../../scripts/app.js";
import { NODE_TYPE, isSmart, concrete, pairedInput, occupied, component, acceptsSource, acceptsSink, reachesUpstream, refreshTypes, compatible, componentsCompatible, linkCompatible, inputLink, outputLinks, linkCreatesCycle } from "./routing.mjs?v=1.0.2";

import { openChannelManager, closeChannelManager } from "./channel_manager.mjs?v=1.0.2";

const EXTENSION = "VicNodes.SmartReroute";
const VERSION = "1.0.2";
const FALLBACK_COLOR = "#13171d";
const LEGACY_BODY_DEFAULTS = new Set(["#000000", "#1b2027"]);
const LEGACY_HEADER_DEFAULTS = new Set(["#000000", "#272d35", "#1b2027"]);
function hexColor(value) {
    if (typeof value !== "string") return null;
    if (/^#[0-9a-f]{6}$/i.test(value)) return value.toLowerCase();
    if (/^#[0-9a-f]{3}$/i.test(value)) return "#" + [...value.slice(1)].map(c => c+c).join("").toLowerCase();
    return null;
}
// Expose the wildcard pair to the Vue search index, not to the backend.
function searchMetadata() {
    return { name: NODE_TYPE, display_name: "Smart Reroute", category: "VicNodes/Workflow",
        input: { required: { "Channel 1": ["*", {}] }, optional: {} },
        output: ["*"], output_name: ["Channel 1"], output_is_list: [false], output_node: false,
        python_module: "custom_nodes.frontend_only", search_aliases: ["Reroute", "Smart Reroute"],
        description: "Independent virtual pass-through channels for cleaner Workflows." };
}
const dimension = v => typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0;
const sizePair = v => Array.isArray(v) ? [dimension(v[0]), dimension(v[1])] : [0,0];
const overlayWarnings = new WeakSet();
const pending = new WeakSet();
const checking = new WeakSet();
const graphNodes = graph => graph?._nodes ?? graph?.nodes ?? [];
function refresh(graph) {
    const nodes = Array.from(graphNodes(graph)).filter(isSmart);
    refreshTypes(nodes);
    for (const node of nodes) {
        try { node.vicRefreshLabels(); } catch (error) { console.warn(`[${EXTENSION}] Layout refresh failed`, error); }
    }
    graph.setDirtyCanvas?.(true, true);
}
function schedule(graph) {
    if (!graph || pending.has(graph)) return;
    pending.add(graph);
    queueMicrotask(() => {
        pending.delete(graph);
        try { refresh(graph); } catch (error) { console.warn(`[${EXTENSION}] Graph refresh failed`, error); }
    });
}
function edit(node, fn) {
    const graph = node.graph;
    graph?.beforeChange?.();
    try { fn(); }
    finally {
        graph?.afterChange?.();
        graph?.change?.();
        node.setDirtyCanvas?.(true, true);
        schedule(graph);
    }
}

app.registerExtension({
    name: EXTENSION,
    beforeRegisterVueAppNodeDefs(defs) {
        if (!Array.isArray(defs) || !globalThis.LiteGraph?.registered_node_types?.[NODE_TYPE]) return;
        const index = defs.findIndex(def => def.name === NODE_TYPE);
        const metadata = searchMetadata();
        // Replace only the synthetic entry; never register a backend execution class.
        if (index >= 0) defs[index] = {...defs[index], ...metadata};
        else defs.push(metadata);
    },
    registerCustomNodes() {
        const LG = globalThis.LiteGraph;
        const Base = globalThis.LGraphNode ?? LG?.LGraphNode;
        if (!LG || !Base) {
            console.error(`[${EXTENSION}] LiteGraph legacy API unavailable.`);
            return;
        }
        if (LG.registered_node_types?.[NODE_TYPE]) {
            console.warn(`[${EXTENSION}] v${VERSION}: ${NODE_TYPE} already registered; check for a duplicate Smart Reroute installation.`);
            return;
        }
        const valid = (a, b) => compatible(a, b, LG.isValidConnection?.bind(LG));
        class SmartReroute extends Base {
            static title = "Smart Reroute";
            static category = "VicNodes/Workflow";
            static title_mode = LG.NO_TITLE;
            static desc = "Independent virtual pass-through channels for cleaner Workflows.";
            constructor() {
                super("Smart Reroute");
                this.isVirtualNode = true;
                this.isVicSmartReroute = true;
                this.comfyClass = NODE_TYPE;
                this.serialize_widgets = false;
                this.resizable = true;
                this.properties = this.properties ?? {};
                this.properties.vic_display = "Compact";
                this.properties.vic_reroute_version = VERSION;
                this.properties.vic_auto_add = false;
                this.properties.vic_orientation = "Horizontal";
                // Same as the native Reroute: leave the color unset so canvas rendering
                // uses the active palette, including changes made after node creation.
                this.shape = LG.ROUND_SHAPE;
                this.vicAddChannels(1);
            }
            // Legacy frontend reads the instance; newer frontend reads the constructor.
            get title_mode() { return LG.NO_TITLE; }
            set title_mode(_value) {}
            // Public per-channel contract for Execution Flow, with no dependency on that extension.
            getVicRerouteInputSlot(outputSlot) { return pairedInput(this, outputSlot); }
            // Read-only visual contract for the optional Execution Flow overlay.
            getVicRerouteDisplayLabel(outputSlot) {
                const slot = pairedInput(this, outputSlot);
                return slot !== null && !this.vicIsVertical() && this.properties.vic_display === "Labeled" ? this.vicEffectiveLabel(slot) : "";
            }
            // The classic canvas calls this after the body, before drawing native slot labels.
            // Optional rendering-only bridge; no state is stored on the node.
            onDrawForeground(ctx, canvas) {
                if (this.vicIsVertical() && this._vicAppliedSize && (this.size[0] !== this._vicAppliedSize[0] || this.size[1] !== this._vicAppliedSize[1])) {
                    this.vicRememberSize(); this.vicPlaceSockets();
                    this.setDirtyCanvas?.(true,true);
                }
                if (typeof canvas?.vicDrawSmartRerouteFlow === "function") {
                    ctx.save();
                    try { canvas.vicDrawSmartRerouteFlow(this, ctx); }
                    catch (error) { if (!overlayWarnings.has(canvas)) { overlayWarnings.add(canvas); console.warn(`[${EXTENSION}] Execution Flow overlay failed`, error); } }
                    finally { ctx.restore(); }
                }
            }
            vicIsVertical() { return this.properties?.vic_orientation === "Vertical"; }
            vicSetOrientation(value) {
                const next = value === "Vertical" ? "Vertical" : "Horizontal";
                if (next === this.properties.vic_orientation) return;
                this.vicRememberSize();
                const sizes = {...this.properties.vic_orientation_sizes};
                sizes[this.properties.vic_orientation || "Horizontal"] = [dimension(this.properties.vic_manual_width), dimension(this.properties.vic_extra_height)];
                const [w,h] = sizePair(sizes[next]);
                this.properties.vic_orientation_sizes = sizes;
                this.properties.vic_orientation = next;
                this.properties.vic_manual_width = w;
                this.properties.vic_extra_height = h;
                this._vicAppliedSize = null;
                this.vicRefreshLabels();
            }
            vicPlaceSockets() {
                const vertical = this.vicIsVertical(), count = this.inputs?.length ?? 0;
                const step = LG.NODE_SLOT_HEIGHT || 20;
                for (let i=0; i<count; i++) {
                    const input=this.inputs[i], output=this.outputs[i];
                    if (!input || !output) continue;
                    if (vertical) {
                        const x = this.size[0]/2 + (i-(count-1)/2)*step;
                        const inset = step/2;
                        input.pos = [x,inset]; output.pos = [x,this.size[1]-inset];
                        input.dir = LG.UP ?? 1; output.dir = LG.DOWN ?? 2;
                    } else {
                        delete input.pos; delete output.pos; delete input.dir; delete output.dir;
                    }
                }
            }
            computeSize(out) {
                const size = out ?? [0, 0];
                const count = Math.max(this.inputs?.length ?? 0, this.outputs?.length ?? 0, 1);
                const labeled = !this.vicIsVertical() && this.properties?.vic_display === "Labeled";
                const maxLen = labeled ? Math.max(0, ...(this.inputs ?? []).map((_,i) => this.vicEffectiveLabel(i).length)) : 0;
                size[0] = labeled ? Math.max(116, maxLen * 8 + 44) : this.properties?.vic_display === "Minimal" ? 55 : 75;
                size[1] = count * (LG.NODE_SLOT_HEIGHT || 20) + 6;
                if (this.vicIsVertical()) {
                    const length = this.properties?.vic_display === "Minimal" ? 55 : 75;
                    size[0] = count * (LG.NODE_SLOT_HEIGHT || 20) + 6;
                    size[1] = length;
                }
                return size;
            }
            vicRememberSize() {
                // Some canvas versions resize by assigning size directly rather than invoking onResize.
                if (this._vicLayoutBusy || !this._vicAppliedSize || !this.size) return;
                const [w, h] = this.size;
                if (w === this._vicAppliedSize[0] && h === this._vicAppliedSize[1]) return;
                if (!Number.isFinite(w) || !Number.isFinite(h)) return;
                if (w !== this._vicAppliedSize[0]) this.properties.vic_manual_width = Math.max(this.computeSize()[0], w);
                if (h !== this._vicAppliedSize[1]) this.properties.vic_extra_height = Math.max(0, h - this._vicAppliedMinimum[1]);
                this._vicAppliedSize = [w, h];
            }
            onResize() { this.vicRememberSize(); if (this.inputs && this.outputs) this.vicPlaceSockets(); }
            vicLayout() {
                this.vicRememberSize();
                const minimum = this.computeSize();
                const size = [Math.max(minimum[0], dimension(this.properties.vic_manual_width)), minimum[1] + (dimension(this.properties.vic_extra_height))];
                const busy = this._vicLayoutBusy;
                this._vicLayoutBusy = true;
                try {
                    if (this.size?.[0] !== size[0] || this.size?.[1] !== size[1]) this.setSize(size);
                    this._vicAppliedSize = Array.from(this.size);
                    this._vicAppliedMinimum = Array.from(minimum);
                    this.vicPlaceSockets();
                } finally { this._vicLayoutBusy = busy; }
                this.setDirtyCanvas?.(true, true);
            }
            vicAddChannels(count) {
                this.vicRememberSize();
                this._vicLayoutBusy = true;
                try {
                for (let n = 0; n < count; n++) {
                    const index = this.inputs.length;
                    let serial = index + 1;
                    const names = new Set(this.inputs.map(s => s.name));
                    while (names.has(`Channel ${serial}`)) serial++;
                    const name = `Channel ${serial}`;
                    this.addInput(name, "*", {label: " "});
                    this.addOutput(name, "*", {label: " "});
                }
                this.vicLayout();
                } finally { this._vicLayoutBusy = false; }
            }
            vicChannelLabel(i) { return String(this.properties.vic_labels?.[i] ?? ""); }
            vicEffectiveLabel(i) {
                const type = this.inputs?.[i]?.type;
                return this.vicChannelLabel(i) || (concrete(type) ? String(type) : `Channel ${i + 1}`);
            }
            vicSetChannelLabel(i, label) {
                if (pairedInput(this,i) === null) return;
                const labels = {...this.properties.vic_labels};
                const text = String(label ?? "").trim().slice(0,64);
                if (text) labels[i] = text; else delete labels[i];
                this.properties.vic_labels = labels;
                this.vicRefreshLabels();
            }
            vicSetDisplay(mode) {
                this.vicRememberSize();
                this.properties.vic_display = ["Compact","Labeled","Minimal"].includes(mode) ? mode : "Compact";
                this.vicRefreshLabels();
            }
            vicSetBodyColor(value) {
                if (/^#[0-9a-f]{6}$/i.test(value ?? "")) this.properties.vic_body_color = value;
                else delete this.properties.vic_body_color;
                if (this.properties.vic_body_color) this.bgcolor = this.properties.vic_body_color;
                else {
                    // Clear both overrides, matching the native "No color" option.
                    this.bgcolor = undefined;
                    this.color = undefined;
                }
                this.setDirtyCanvas?.(true,true);
            }
            vicGetBodyColor() {
                return hexColor(this.bgcolor) || hexColor(LG.NODE_DEFAULT_BGCOLOR) || FALLBACK_COLOR;
            }
            vicResetSize() {
                this.vicRememberSize();
                delete this.properties.vic_manual_width;
                delete this.properties.vic_extra_height;
                this._vicAppliedSize = null;
                this.vicLayout();
            }
            vicSetAutoAdd(value) {
                this.properties.vic_auto_add = !!value;
                this.vicEnsureSpare();
            }
            vicEnsureSpare() {
                if (this.properties.vic_auto_add && !this._vicLayoutBusy && occupied(this,this.inputs.length-1)) this.vicAddChannels(1);
            }
            vicCanMoveChannel(i,j) {
                if (!this.graph || this.graph.configuring || app.configuringGraph || i===j || pairedInput(this,i)===null || pairedInput(this,j)===null || Math.abs(i-j)!==1) return false;
                const floating=this.graph.floatingLinks;
                const links=typeof floating?.values === "function" ? floating.values() : Object.values(floating ?? {});
                for (const l of links) if (l.target_id===this.id || l.origin_id===this.id) return false;
                return true;
            }
            // Keep link identities and move the paired slots through a spare valid index.
            // The spare prevents a transient duplicate target in indexed link stores.
            vicMoveChannel(i,j) {
                if (!this.vicCanMoveChannel(i,j)) return false;
                const graph=this.graph, inputs=this.inputs, outputs=this.outputs;
                const count=inputs.length, spare=count;
                const linkSets = k => {
                    const incoming=inputLink(this,k), outgoing=outputLinks(this,k);
                    if (inputs[k].link != null && (!incoming || incoming.id!==inputs[k].link)) throw Error("Invalid input link mirror");
                    if ((outputs[k].links ?? []).some(id=>!outgoing.some(l=>l.id===id))) throw Error("Invalid output link mirror");
                    if (incoming && (incoming.target_id!==this.id || incoming.target_slot!==k)) throw Error("Invalid input endpoint");
                    if (outgoing.some(l=>l.origin_id!==this.id || l.origin_slot!==k)) throw Error("Invalid output endpoint");
                    return [...(incoming ? [[incoming,"target_slot"]] : []), ...outgoing.map(l=>[l,"origin_slot"])];
                };
                let a,b;
                try { a=linkSets(i); b=linkSets(j); } catch(e) { console.warn(`[${EXTENSION}]`,e); return false; }
                this.vicRememberSize();
                const savedLabels={...this.properties.vic_labels}, savedSize=Array.from(this.size);
                const originalInputs=[...inputs], originalOutputs=[...outputs];
                const undo=[];
                
                this._vicLayoutBusy=true;
                try {
                    this.vicAddChannels(1); this._vicLayoutBusy=true;
                    // Swap slot objects only after the endpoint indexes have moved.
                    const set=(l,key,value)=>{const old=l[key]; undo.push(()=>{l[key]=old;}); l[key]=value; if(l[key]!==value) throw Error("Link endpoint is not writable");};
                    for(const [l,key] of a) set(l,key,spare);
                    for(const [l,key] of b) set(l,key,i);
                    for(const [l,key] of a) set(l,key,j);
                    this.inputs[i]=originalInputs[j]; this.inputs[j]=originalInputs[i];
                    this.outputs[i]=originalOutputs[j]; this.outputs[j]=originalOutputs[i];
                    if (this.inputs[i]!==originalInputs[j] || this.inputs[j]!==originalInputs[i] || this.outputs[i]!==originalOutputs[j] || this.outputs[j]!==originalOutputs[i]) throw Error("Slot array is not writable");
                    if (a.some(([l,k])=>l[k]!==j) || b.some(([l,k])=>l[k]!==i)) throw Error("Endpoint verification failed");
                    const labels={...savedLabels}; delete labels[i]; delete labels[j];
                    if (savedLabels[i]!=null) labels[j]=savedLabels[i];
                    if (savedLabels[j]!=null) labels[i]=savedLabels[j];
                    this.properties.vic_labels=labels;
                    this.removeOutput(spare); this.removeInput(spare);
                    if (this.inputs.length !== count || this.outputs.length !== count) throw Error("Temporary slot cleanup failed");
                    this._vicLayoutBusy=true;
                    // At this point all endpoints and mirrors are committed. Never roll
                    // back a valid move merely because a notification listener throws.
                    try { graph.connectionChange?.(this); this.vicRefreshLabels(); }
                    catch (error) { console.warn(`[${EXTENSION}] Channel moved; refresh notification failed`,error); }
                    return true;
                } catch(e) {
                    // Reverse writes in order so the temporary index is free when needed.
                    for(const revert of undo.reverse()) try { revert(); } catch(err) { console.error(`[${EXTENSION}] Rollback failed`,err); }
                    for(let k=0;k<count;k++){this.inputs[k]=originalInputs[k];this.outputs[k]=originalOutputs[k];}
                    this.properties.vic_labels=savedLabels;
                    try {
                        if (this.outputs.length > count && !outputLinks(this,spare).length) this.removeOutput(spare);
                        if (this.inputs.length > count && !inputLink(this,spare)) this.removeInput(spare);
                        if (this.inputs.length !== count || this.outputs.length !== count || a.some(([l,k])=>l[k]!==i) || b.some(([l,k])=>l[k]!==j)) throw Error("Rollback integrity check failed");
                    } catch (error) { console.error(`[${EXTENSION}] Rollback requires inspection`,error); }
                    this.setSize(savedSize); this.vicRefreshLabels();
                    console.warn(`[${EXTENSION}] Channel move cancelled`,e);
                    return false;
                } finally { this._vicLayoutBusy=false; }
            }
            vicCanRemoveChannel(i) {
                if (this.inputs.length <= 1 || pairedInput(this,i) === null || occupied(this,i)) return false;
                // Do not remove slots with detached native reroute links, or shift those slots.
                const floating = this.graph?.floatingLinks;
                const links = typeof floating?.values === "function" ? floating.values() : Object.values(floating ?? {});
                for (const l of links) if ((l.target_id === this.id && l.target_slot >= i) || (l.origin_id === this.id && l.origin_slot >= i)) return false;
                // Only use native removal for empty middle slots; legacy mocks and real frontend
                // implement slot-index adjustment. Connected pairs themselves are never removed.
                return true;
            }
            vicRemoveChannel(i) {
                if (!this.vicCanRemoveChannel(i)) return false;
                this.vicRememberSize();
                this._vicLayoutBusy = true;
                try {
                    this.removeOutput(i);
                    this.removeInput(i);
                    const labels = {};
                    for (const [key,value] of Object.entries(this.properties.vic_labels ?? {})) {
                        const j = Number(key);
                        if (j !== i) labels[j > i ? j-1 : j] = value;
                    }
                    this.properties.vic_labels = labels;
                    this.vicRefreshLabels();
                } finally { this._vicLayoutBusy = false; }
                return true;
            }
            vicRemoveEmptyTail() {
                while (this.vicCanRemoveChannel(this.inputs.length-1)) this.vicRemoveChannel(this.inputs.length-1);
            }
            vicRefreshLabels() {
                const labeled = !this.vicIsVertical() && this.properties?.vic_display === "Labeled";
                for (let i = 0; i < this.inputs.length; i++) {
                    const input = this.inputs[i], output = this.outputs[i];
                    if (!output) continue;
                    const label = labeled ? this.vicEffectiveLabel(i) : " ";
                    if (input.label !== label) input.label = label;
                    if (output.label !== " ") output.label = " ";
                }
                this.vicLayout();
            }
            onConnectInput(index, type, output, origin, originSlot) {
                if (pairedInput(this, index) === null) return false;
                if (isSmart(origin) && reachesUpstream(origin, originSlot, this, index)) return false;
                const current = component(this, index);
                if (isSmart(origin)) return componentsCompatible(current, component(origin, originSlot), valid);
                return acceptsSource(current, output?.type ?? type, valid);
            }
            onConnectOutput(index, type, input, target, targetSlot) {
                if (pairedInput(this, index) === null) return false;
                if (typeof target !== "object") target = this.graph?.getNodeById?.(target);
                if (isSmart(target) && reachesUpstream(this, index, target, targetSlot)) return false;
                const current = component(this, index);
                if (isSmart(target)) return componentsCompatible(current, component(target, targetSlot), valid);
                return acceptsSink(current, input?.type ?? type, valid);
            }
            onConnectionsChange(_kind, index, connected, link) {
                const graph = this.graph;
                if (!graph) return;
                // Enforce immediately, even on frontend paths that skip pre-connect callbacks.
                if (!app.configuringGraph && graph.configuring !== true && !checking.has(graph)) {
                    checking.add(graph);
                    try {
                        if (connected && link && pairedInput(this, index) !== null && (!linkCompatible(this, index, link, valid) || linkCreatesCycle(graph, link))) {
                            const target = graph.getNodeById?.(link.target_id);
                            if (target && inputLink(target, link.target_slot)?.id === link.id) {
                                target.disconnectInput?.(link.target_slot);
                                console.warn(`[${EXTENSION}] Rejected incompatible channel connection.`);
                            }
                        }
                        // Type validation is immediate; layout refresh is batched.
                    } finally { checking.delete(graph); }
                }
                if (connected && !app.configuringGraph && graph.configuring !== true && this.properties.vic_auto_add) {
                    queueMicrotask(() => { if (this.graph === graph && !app.configuringGraph && graph.configuring !== true && this.properties.vic_auto_add && occupied(this,this.inputs.length-1)) edit(this, () => this.vicEnsureSpare()); });
                }
                schedule(graph);
            }
            onRemoved() { closeChannelManager(this); }
            onAdded(graph) { schedule(graph ?? this.graph); }
            onConfigure() {
                this._vicAppliedSize = null;
                this.properties.vic_manual_width = dimension(this.properties.vic_manual_width);
                this.properties.vic_extra_height = dimension(this.properties.vic_extra_height);
                const sizes = this.properties.vic_orientation_sizes;
                this.properties.vic_orientation_sizes = {Horizontal:sizePair(sizes?.Horizontal), Vertical:sizePair(sizes?.Vertical)};
                const labels = {};
                for (const [key,value] of Object.entries(this.properties.vic_labels ?? {})) {
                    if (/^(0|[1-9][0-9]*)$/.test(key) && Number(key) < this.inputs.length && typeof value === "string") labels[key] = value.trim().slice(0,64);
                }
                this.properties.vic_labels = labels;
                const savedVersion = this.properties.vic_reroute_version;
                this.properties.vic_reroute_version = VERSION;
                delete this.properties.vic_bundle;
                this.properties.vic_orientation = this.properties.vic_orientation === "Vertical" ? "Vertical" : "Horizontal";
                this.resizable = true;
                this.isVirtualNode = true;
                this.isVicSmartReroute = true;
                this.properties.vic_display = ["Labeled","Minimal"].includes(this.properties.vic_display) ? this.properties.vic_display : "Compact";
                this.properties.vic_auto_add = !!this.properties.vic_auto_add;
                // Older releases wrote an explicit default. New releases inherit the palette.
                // Preserve explicit Channel Manager colors, even when equal to an old default.
                if (this.properties.vic_body_color) this.vicSetBodyColor(this.properties.vic_body_color);
                else if (!savedVersion || ["0.1.0", "0.1.1", "0.2.0", "0.3.0"].includes(savedVersion)) {
                    if (LEGACY_BODY_DEFAULTS.has(hexColor(this.bgcolor))) this.bgcolor = undefined;
                    if (LEGACY_HEADER_DEFAULTS.has(hexColor(this.color))) this.color = undefined;
                }
                if (this.flags) this.flags.collapsed = false;
                // Defer until all nodes and links are restored.
                schedule(this.graph);
                this.vicLayout();
            }
            onAfterGraphConfigured() {
                for (let i=0; i<this.inputs.length; i++) {
                    const link = inputLink(this,i);
                    if (link && linkCreatesCycle(this.graph,link)) { console.warn(`[${EXTENSION}] Saved Workflow contains a circular channel; links preserved.`); break; }
                }
                schedule(this.graph);
            }
            onSerialize(data) {
                this.vicRememberSize();
                // Native palette changes (including No color) should not resurrect a stale
                // Channel Manager override on the next reload.
                if (this.properties.vic_body_color && hexColor(this.bgcolor) !== hexColor(this.properties.vic_body_color)) {
                    delete this.properties.vic_body_color;
                    if (data?.properties) delete data.properties.vic_body_color;
                }
                if (data) { data.properties = {...data.properties, ...this.properties}; delete data.properties.vic_bundle; }
            }
            // Collapsing a multi-channel node would merge its visible connection positions.
            collapse() { return; }
            getExtraMenuOptions(_canvas, options) {
                options.push(null,
                    {content: "Channel Manager...", callback: () => openChannelManager(this,edit,VERSION)},
                    {content: "Add Channel", callback: () => edit(this, () => this.vicAddChannels(1))},
                    {content: "Add 2 Channels", callback: () => edit(this, () => this.vicAddChannels(2))},
                    {content: "Remove Empty Trailing Channels", disabled: !this.vicCanRemoveChannel(this.inputs.length-1), callback: () => edit(this, () => this.vicRemoveEmptyTail())},
                    {content: `Orientation: ${this.vicIsVertical() ? "Horizontal" : "Vertical"}`, callback: () => edit(this, () => this.vicSetOrientation(this.vicIsVertical() ? "Horizontal" : "Vertical"))},
                    {content: "Reset Size", callback: () => edit(this, () => this.vicResetSize())},
                    ...["Compact","Labeled","Minimal"].filter(mode => mode !== this.properties.vic_display).map(mode => ({content: `Display: ${mode}`, callback: () => edit(this, () => this.vicSetDisplay(mode))})),
                    {content: this.properties.vic_auto_add ? "Auto Add Channel: On" : "Auto Add Channel: Off", callback: () => edit(this, () => this.vicSetAutoAdd(!this.properties.vic_auto_add))}
                );
            }
        }
        LG.registerNodeType(NODE_TYPE, SmartReroute);
        SmartReroute.category = "VicNodes/Workflow";
        console.info(`[${EXTENSION}] v${VERSION} loaded`);
    },
    loadedGraphNode(node) { if (isSmart(node)) schedule(node.graph); },
});
