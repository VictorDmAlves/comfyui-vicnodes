// Workflow Recreator review dialog — no external dependencies or HTML injection.
const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
};
const CSS = `
dialog.vic-wr-review { color: var(--fg-color,#e6e6e6); background: var(--comfy-menu-bg,#202124); border: 1px solid var(--border-color,#444); border-radius: 12px; padding: 0; width: min(1440px,95vw); height: min(88vh,960px); max-width: 95vw; max-height: 92vh; box-shadow: 0 20px 80px #0009; font: 13px/1.5 system-ui,sans-serif; box-sizing:border-box; overflow:hidden; }
/* Center against the viewport even when ComfyUI resets native dialog margins. */
dialog.vic-wr-review[open] { position:fixed !important; inset:0 !important; margin:auto !important; transform:none !important; display:flex; flex-direction:column; }
dialog.vic-wr-review::backdrop { background:#000a; }
.vic-wr-review * { box-sizing:border-box; }
.vic-wr-header,.vic-wr-footer { padding: 15px 22px; display:flex; align-items:center; justify-content:space-between; gap:16px; flex-shrink:0; }
.vic-wr-header { border-bottom:1px solid var(--border-color,#444); }
.vic-wr-header h2 { margin:0; font-size:20px; line-height:1.3; font-weight:650; }
.vic-wr-sub { margin:4px 0 0; opacity:.77; font-size:13px; }
.vic-wr-toolbar { display:flex; align-items:center; gap:12px; padding:12px 22px; border-bottom:1px solid var(--border-color,#444); flex-wrap:wrap; flex-shrink:0; }
.vic-wr-toolbar[hidden] { display:none; }
.vic-wr-summary { display:flex; gap:8px; align-items:center; flex-wrap:wrap; }
.vic-wr-pill { display:inline-flex; align-items:center; gap:6px; border-radius:6px; padding:4px 9px; font-weight:600; font-size:12px; color:var(--fg-color,#eee); background:#8882; }
.vic-wr-changed { color:#f0b454; background:#b87a1c24; }
.vic-wr-same { color:#87c9a2; background:#3b946129; }
.vic-wr-skipped { color:#f49b9b; background:#af49492e; }
.vic-wr-search { margin-left:auto; min-width:160px; flex: 0 1 250px; }
.vic-wr-review button,.vic-wr-review input,.vic-wr-review select { font:inherit; color:inherit; background:var(--comfy-input-bg,#303135); border:1px solid var(--border-color,#555); border-radius:6px; padding:7px 11px; }
.vic-wr-review button { cursor:pointer; white-space:nowrap; }
.vic-wr-review button:hover:not(:disabled) { filter:brightness(1.2); }
.vic-wr-review button:disabled { opacity:.45; cursor:default; }
.vic-wr-review .vic-wr-primary { background:#2f7355; color:white; border-color:#4a9672; font-weight:650; }
.vic-wr-review :focus-visible { outline:2px solid #84b8ff; outline-offset:2px; }
.vic-wr-body { overflow:auto; flex:1; min-height:0; }
.vic-wr-table { width:100%; min-width:740px; table-layout:fixed; border-collapse:separate; border-spacing:0; text-align:left; }
.vic-wr-table thead { position:sticky; top:0; z-index:1; }
.vic-wr-table th { background:var(--comfy-menu-bg,#28292b); padding:12px 16px; border-bottom:1px solid var(--border-color,#555); font-size:12px; font-weight:650; }
.vic-wr-table th:nth-child(1),.vic-wr-table th:nth-child(2) { width:39%; }
.vic-wr-table th:nth-child(3) { width:22%; }
.vic-wr-table td { padding:14px 16px; vertical-align:top; border-bottom:1px solid var(--border-color,#404040); }
.vic-wr-table td+td,.vic-wr-table th+th { border-left:1px solid var(--border-color,#404040); }
.vic-wr-table tbody tr:nth-child(even) { background:#8881; }
.vic-wr-node { font-size:14px; font-weight:650; line-height:1.35; overflow-wrap:anywhere; }
.vic-wr-id { font-size:11px; margin:3px 0 10px; opacity:.65; overflow-wrap:anywhere; }
.vic-wr-field { padding:4px 7px; margin:2px -7px; border-radius:4px; overflow-wrap:anywhere; }
.vic-wr-field.vic-wr-diff { background:#b87a1c17; border-left:2px solid #b87a1c; margin-left:-9px; }
.vic-wr-label { font-size:11px; color:var(--descrip-text,#aaa); font-weight:600; overflow-wrap:anywhere; }
.vic-wr-value,.vic-wr-review pre { white-space:pre-wrap; overflow-wrap:anywhere; margin:2px 0; font:12px/1.5 ui-monospace,Consolas,monospace; }
.vic-wr-review pre { max-height:260px; overflow:auto; }
.vic-wr-review details summary { cursor:pointer; color:inherit; overflow-wrap:anywhere; }
.vic-wr-review details summary::marker { color:#aaa; }
.vic-wr-muted { opacity:.6; font-size:12px; }
.vic-wr-reason { margin:8px 0 0; font-size:12px; overflow-wrap:anywhere; white-space:pre-wrap; }
.vic-wr-footer { border-top:1px solid var(--border-color,#444); }
.vic-wr-actions { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.vic-wr-notice { max-width:62ch; font-size:12px; opacity:.75; }
.vic-wr-loading { padding:42px 24px; text-align:center; opacity:.8; }
.vic-wr-review [hidden] { display:none !important; }
`;

function textValue(value, present) {
    if (!present) return "— Not set";
    if (value === "") return '"" (empty)';
    if (value === null) return "null";
    if (typeof value === "string") return value;
    return JSON.stringify(value, null, 2) ?? "—";
}

function valueCell(row, side) {
    const td = el("td");
    td.append(el("div","vic-wr-node",side === "before" ? row.title : row.afterTitle),
        el("div","vic-wr-id",`#${side === "before" ? row.id : row.nextId} · ${row.type}`));
    if (!row.fields.length) td.append(el("div","vic-wr-muted","No serialized values"));
    for (const field of row.fields) {
        const present = side === "before" ? field.hasBefore : field.hasAfter;
        const value = textValue(field[side], present);
        const container = el("div", "vic-wr-field" + (field.changed ? " vic-wr-diff" : ""));
        container.append(el("div","vic-wr-label",field.label));
        if (value.length > 160 || value.split("\n").length > 4) {
            const details = el("details");
            const preview = value.replace(/\s+/g, " ").slice(0, 120);
            details.append(el("summary","vic-wr-value",preview + (preview.length < value.length ? " …" : "") + " (expand)"),
                el("pre",null,value));
            container.append(details);
        } else {
            container.append(el("div","vic-wr-value" + (present ? "" : " vic-wr-muted"),value));
        }
        td.append(container);
    }
    return td;
}

const STATUS = {
    same: "✓ Unchanged",
    changed: "● Changed",
    skipped: "⚠ Skipped"
};

export function openReviewDialog(keepValues, downloadBackup) {
    const dialog = el("dialog","vic-wr-review");
    if (typeof dialog.showModal !== "function") throw new Error("This frontend does not support the review dialog.");
    const style = el("style"); style.textContent = CSS;
    const header = el("header","vic-wr-header");
    const heading = el("div");
    const title = el("h2",null,"Workflow Recreator");
    const subtitle = el("p","vic-wr-sub",keepValues ? "Recreate with the same values" : "Recreate without the values");
    heading.append(title, subtitle); header.append(heading);
    const toolbar = el("div","vic-wr-toolbar"); toolbar.hidden = true;
    const summary = el("div","vic-wr-summary");
    const search = el("input","vic-wr-search"); search.type = "search"; search.placeholder = "Search node or ID"; search.setAttribute("aria-label","Search nodes");
    const filter = el("select"); filter.setAttribute("aria-label","Filter by result");
    for (const [value, label] of [["all","All nodes"],["changed","Changed"],["same","Unchanged"],["skipped","Skipped"]]) {
        const option = el("option",null,label); option.value = value; filter.append(option);
    }
    toolbar.append(summary,search,filter);
    const body = el("div","vic-wr-body");
    const loading = el("div","vic-wr-loading","Preparing comparison…"); loading.setAttribute("role","status"); body.append(loading);
    const footer = el("footer","vic-wr-footer");
    const notice = el("div","vic-wr-notice","Please wait while the candidate Workflow is validated.");
    const actions = el("div","vic-wr-actions");
    const backup = el("button",null,"Download original"); backup.hidden = true;
    const cancel = el("button",null,"Cancel"); cancel.disabled = true;
    const apply = el("button","vic-wr-primary","Apply changes"); apply.disabled = true;
    for (const btn of [backup,cancel,apply]) btn.type = "button";
    actions.append(backup,cancel,apply);
    footer.append(notice,actions);
    dialog.append(style,header,toolbar,body,footer);
    dialog.setAttribute("aria-label","Workflow Recreator comparison");
    let resolveDecision, backupData, ready = false, finishing = false, closed = false, externallyClosed = false;
    const decide = approved => {
        if (!ready || finishing) return;
        finishing = true; ready = false;
        cancel.disabled = apply.disabled = true;
        notice.textContent = approved ? "Confirming changes…" : "Restoring the original Workflow…";
        resolveDecision(approved);
    };
    cancel.addEventListener("click",()=>decide(false));
    apply.addEventListener("click",()=>decide(true));
    backup.addEventListener("click",()=>{ if (backupData) downloadBackup(backupData); });
    // Escape is cancellation, never an untracked close of a provisional graph.
    dialog.addEventListener("cancel",event=>{event.preventDefault();decide(false);});
    dialog.addEventListener("keydown",event=>event.stopPropagation());
    dialog.addEventListener("close",()=>{ if (!closed) { externallyClosed = true; decide(false); } });
    // Block application-level shortcuts while the modal is active. The
    // browser's native modal makes the underlying canvas inert.
    const blockShortcut = event => {
        if ((event.ctrlKey || event.metaKey) && !["a","c","v","x"].includes(String(event.key ?? "").toLowerCase())) {
            event.preventDefault(); event.stopImmediatePropagation();
        }
    };
    window.addEventListener("keydown",blockShortcut,true);
    document.body.append(dialog);
    try { dialog.showModal(); }
    catch (error) { window.removeEventListener("keydown",blockShortcut,true); dialog.remove(); throw error; }
    return {
        progress(skipped,total) {
            loading.textContent = skipped ?
                `Validating ${total-skipped} nodes again · ${skipped} incompatible nodes excluded…` :
                `Recreating and validating ${total} nodes…`;
        },
        review({rows,count,skipped,backup: original}) {
            if (externallyClosed || !dialog.open) return Promise.resolve(false);
            backupData = original;
            const changed = rows.filter(r=>r.status==="changed").length;
            const same = rows.filter(r=>r.status==="same").length;
            summary.replaceChildren(el("span","vic-wr-pill",`${rows.length} total`),
                el("span","vic-wr-pill vic-wr-same",`${same} unchanged`),
                el("span","vic-wr-pill vic-wr-changed",`${changed} changed`),
                el("span","vic-wr-pill vic-wr-skipped",`${skipped} skipped`));
            const table = el("table","vic-wr-table"), head = el("thead"), headings = el("tr"), tbody = el("tbody");
            for (const label of ["Before · original values","After · proposed values","Result"]) headings.append(el("th",null,label));
            head.append(headings); table.append(head,tbody);
            body.replaceChildren(table);
            const entries = rows.map(row=>{
                const tr = el("tr");
                const status = el("td");
                status.append(el("span",`vic-wr-pill vic-wr-${row.status}`,STATUS[row.status]));
                if (row.status === "skipped") {
                    status.append(el("div","vic-wr-reason","Original ID and serialized values retained."),
                        el("div","vic-wr-reason",row.reason ?? "Could not recreate this node safely."));
                    if (row.changes) status.append(el("div","vic-wr-reason",`${row.changes} displayed field(s) differ; non-serialized runtime data may have changed.`));
                } else {
                    status.append(el("div","vic-wr-reason",row.changes ? `${row.changes} value field${row.changes===1?"":"s"} changed.` : "Values unchanged; new node ID."));
                }
                tr.append(valueCell(row,"before"),valueCell(row,"after"),status);
                tbody.append(tr); return {row,tr};
            });
            const empty = el("div","vic-wr-loading","No matching nodes."); empty.hidden = true; body.append(empty);
            const refreshFilter = () => {
                const query = search.value.trim().toLowerCase();
                let visible = 0;
                for (const {row,tr} of entries) {
                    tr.hidden = (filter.value !== "all" && row.status !== filter.value) ||
                        (query && !`${row.title} ${row.type} #${row.id} #${row.nextId}`.toLowerCase().includes(query));
                    if (!tr.hidden) visible++;
                }
                empty.hidden = visible !== 0;
            };
            search.addEventListener("input",refreshFilter); filter.addEventListener("change",refreshFilter);
            toolbar.hidden = false; backup.hidden = false;
            notice.textContent = count ?
                `${count} node${count===1?"":"s"} ready to apply. ${skipped ? "Skipped nodes retain their original serialized state. " : ""}Cancel restores the original Workflow.` :
                "No nodes could be recreated safely. The original Workflow is retained.";
            apply.disabled = count === 0; cancel.disabled = false;
            if (!count) cancel.textContent = "Close";
            const promise = new Promise(resolve=>{ resolveDecision=resolve; });
            ready = true;
            // Cancel is initially focused, not Apply, to avoid accidental acceptance.
            cancel.focus();
            return promise;
        },
        close() {
            closed = true;
            window.removeEventListener("keydown",blockShortcut,true);
            if (dialog.open) dialog.close();
            dialog.remove();
        }
    };
}
