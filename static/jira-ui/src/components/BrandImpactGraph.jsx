import React, { useEffect, useState } from "react";
import { invoke, router } from "@forge/bridge";
import { describeGuidelineChange, formatSnapshotDate, REMEDIATION_LIMIT, selectRemediationTask, visibleImpactItems } from "../../../../src/impact/presentation.js";

const STATUS = {
  "newly-noncompliant": { label: "Newly non-compliant", color: "#bf2600" },
  "already-noncompliant": { label: "Already non-compliant", color: "#bf2600" },
  "new-warning": { label: "New warning", color: "#bf2600" },
  "manual-review": { label: "Manual review", color: "#b76e00" },
  unaffected: { label: "Unaffected", color: "#006644" }
};
const UNITS = { colors: "color", bannedPhrases: "phrase", disclaimers: "disclaimer" };

function ChangeCard({ change }) {
  const detail = describeGuidelineChange(change);
  const unit = UNITS[change.key] || "value";
  const countLabel = (count, verb) => `${count} ${unit}${count === 1 ? "" : "s"} ${verb}`;
  return <article className="impact-change">
    <h4>{change.label}</h4>
    {detail.kind === "list" ? <>
      <p className="impact-change-summary">{[detail.added.length && countLabel(detail.added.length, "added"), detail.removed.length && countLabel(detail.removed.length, "removed")].filter(Boolean).join(" · ")}</p>
      <div className="impact-change-groups">
        {!!detail.added.length && <div className="impact-change-group added"><strong>Added</strong><ul>{detail.added.map((value) => <li key={value}><span aria-hidden="true">+</span> {value}</li>)}</ul></div>}
        {!!detail.removed.length && <div className="impact-change-group removed"><strong>Removed</strong><ul>{detail.removed.map((value) => <li key={value}><span aria-hidden="true">−</span> {value}</li>)}</ul></div>}
      </div>
      {!!detail.unchanged.length && <details className="impact-unchanged"><summary>Unchanged ({detail.unchanged.length})</summary><ul>{detail.unchanged.map((value) => <li key={value}>{value}</li>)}</ul></details>}
    </> : <div className="impact-value-flow"><span>{detail.before}</span><span aria-hidden="true">→</span><strong>{detail.after}</strong></div>}
  </article>;
}

function buildGraph(changes, items) {
  const relevant = changes.filter((change) => items.some((item) => item.dependencies?.some((entry) => entry.guideline === change.key)));
  const campaignNames = [...new Set(items.map((item) => item.campaign).filter(Boolean))];
  const rows = Math.max(1, relevant.length, items.length, campaignNames.length);
  const y = (index, count) => 58 + (rows - count) * 34 + index * 68;
  const rules = relevant.map((change, index) => ({ type: "rule", id: change.key, label: change.label, x: 50, y: y(index, relevant.length), data: change }));
  const creatives = items.map((item, index) => ({ type: "creative", id: item.issueKey, label: `${item.issueKey} · v${item.versionNum}`, x: 370, y: y(index, items.length), data: item }));
  const campaigns = campaignNames.map((name, index) => ({ type: "campaign", id: name, label: name, x: 690, y: y(index, campaignNames.length), data: name }));
  const edges = [];
  for (const creative of creatives) {
    for (const impact of creative.data.dependencies || []) {
      const rule = rules.find((node) => node.id === impact.guideline);
      if (rule) edges.push({ from: rule, to: creative, color: impact.manual ? "#b76e00" : impact.worsened ? "#bf2600" : "#b3bac5" });
    }
    const campaign = campaigns.find((node) => node.id === creative.data.campaign);
    if (campaign) edges.push({ from: creative, to: campaign, color: creative.data.status === "manual-review" ? "#b76e00" : creative.data.affected ? "#bf2600" : "#b3bac5" });
  }
  return { nodes: [...rules, ...creatives, ...campaigns], edges, height: 92 + rows * 68 };
}

export default function BrandImpactGraph() {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [campaignFilter, setCampaignFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [selected, setSelected] = useState(null);
  const [previewTasks, setPreviewTasks] = useState(false);
  const [selectedTasks, setSelectedTasks] = useState([]);
  const [creating, setCreating] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [created, setCreated] = useState(null);

  const refresh = async ({ keepCreated = false } = {}) => {
    setLoading(true); setError(""); setReport(null); setSelected(null); setPreviewTasks(false);
    setCampaignFilter("all"); setStatusFilter("all");
    if (!keepCreated) setCreated(null);
    try {
      const next = await invoke("getImpactDashboard", {});
      setReport(next);
      setSelectedTasks([]);
    } catch (failure) { setError(failure?.message || "Could not load the impact report."); }
    finally { setLoading(false); }
  };
  useEffect(() => { refresh(); }, []);

  const actionable = (report?.counts?.affectedCreatives || 0) + (report?.counts?.manualReview || 0) > 0;
  const campaigns = [...new Set((report?.items || []).map((item) => item.campaign).filter(Boolean))].sort();
  const items = visibleImpactItems(report, campaignFilter, statusFilter);
  const graph = buildGraph(report?.changes || [], items);
  const selectedNode = graph.nodes.find((node) => node.type === selected?.type && node.id === selected?.id);
  const eligibleTasks = (report?.tasks || []).filter((task) => !task.existingTaskKey);
  const existingTasks = (report?.tasks || []).filter((task) => task.existingTaskKey);

  const createTasks = async () => {
    if (!selectedTasks.length || !previewTasks) return;
    setCreating(true); setError("");
    try {
      const result = await invoke("createImpactRemediations", { signature: report.signature, taskIds: selectedTasks });
      await refresh({ keepCreated: true });
      setCreated({ signature: report.signature, results: result.results || [] });
    } catch (failure) { setError(failure?.message || "Could not create remediation tasks."); }
    finally { setCreating(false); }
  };

  const resetBaseline = async () => {
    setResetting(true); setError(""); setSelected(null); setPreviewTasks(false);
    setSelectedTasks([]); setCreated(null);
    try {
      const next = await invoke("resetImpactBaseline", {});
      setReport(next);
    } catch (failure) { setError(failure?.message || "Could not update the rulebook baseline."); }
    finally { setResetting(false); }
  };

  return <section className="impact-dashboard">
    <header className="impact-heading"><div><h2>Brand Impact Graph</h2><p>See how a live guideline change affects saved creatives and campaigns.</p></div>
      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
        {!loading && report?.live && !report?.baseline && !!report?.changes?.length && (
          <button className="btn" type="button" onClick={resetBaseline} disabled={loading || creating || resetting}>
            {resetting ? "Updating…" : "Set as New Baseline"}
          </button>
        )}
        <button className="btn btn-primary" type="button" onClick={() => refresh()} disabled={loading || creating || resetting}>{loading ? "Checking…" : "Refresh Impact"}</button>
      </div></header>
    {error && <div className="error-banner" role="alert">{error}</div>}
    {loading && <div className="card" role="status">Checking the live rulebook and saved audits…</div>}
    {!loading && report && !report.live && <div className="card finding warn" role="status">{report.message}</div>}
    {!loading && report?.live && <>
      <p className="muted">Rulebook: {report.source} | Snapshot recorded: {formatSnapshotDate(report.changedAt)} | {report.creativesChecked} creatives checked.</p>
      <p className="muted">Campaigns use Jira campaign labels or parent issues. Team ownership is unavailable.</p>
      {report.baseline && <div className="card" role="status">Live rulebook baseline saved. Publish a guideline change, then select Refresh Impact to compare it.</div>}
      {!report.baseline && !report.changes.length && <div className="card" role="status">No guideline changes since the last detected update.</div>}
      <div className="impact-metrics">
        {[["Affected creatives", report.counts.affectedCreatives], ["Affected campaigns", report.counts.affectedCampaigns], ["Approved requiring review", report.counts.approvedRequiringReview], ["Unaffected", report.counts.unaffectedCreatives], ["Manual review", report.counts.manualReview]].map(([label, count]) =>
          <div className="impact-metric" key={label}><strong>{count}</strong><span>{label}</span></div>)}
      </div>
      {!!report.changes.length && <>
        <section className="card impact-section"><div className="impact-section-heading"><h3>Changed guidelines</h3><p>What changed in the published rulebook</p></div>
          <div className="impact-changes">{report.changes.map((change) => <ChangeCard key={change.key} change={change} />)}</div></section>
        {actionable ? <section className="impact-section" aria-label="Impact dependencies">
          <div className="impact-section-heading"><h3>Impact map</h3><p>Click a node to inspect its current evidence.</p></div>
          <div className="impact-controls"><label>Campaign <select value={campaignFilter} onChange={(event) => setCampaignFilter(event.target.value)}><option value="all">All campaigns</option>{campaigns.map((name) => <option key={name}>{name}</option>)}</select></label>
            <label>Impact <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="all">All statuses</option>{Object.entries(STATUS).map(([key, value]) => <option value={key} key={key}>{value.label}</option>)}</select></label></div>
          <div className="impact-legend"><span><i className="impact-dot affected" />Affected</span><span><i className="impact-dot unaffected" />Unaffected</span><span><i className="impact-dot manual" />Manual review</span><span><i className="impact-dot guideline" />Guideline</span><span><i className="impact-dot campaign" />Campaign</span></div>
          {items.length ? <div className="card impact-graph-wrap"><svg viewBox={`0 0 960 ${graph.height}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label="Guidelines, creatives and campaigns dependency graph">
            <text x="50" y="30" className="impact-column-label">GUIDELINES</text><text x="370" y="30" className="impact-column-label">CREATIVES</text><text x="690" y="30" className="impact-column-label">CAMPAIGNS</text>
            {graph.edges.map((edge, index) => <line key={index} x1={edge.from.x + 220} y1={edge.from.y + 22} x2={edge.to.x} y2={edge.to.y + 22} stroke={edge.color} strokeWidth="2" />)}
            {graph.nodes.map((node) => <g key={`${node.type}:${node.id}`} role="button" tabIndex="0" aria-label={`Inspect ${node.label}`} onClick={() => setSelected({ type: node.type, id: node.id })} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelected({ type: node.type, id: node.id }); } }} style={{ cursor: "pointer" }}>
              <rect x={node.x} y={node.y} width="220" height="44" rx="8" fill={node.type === "creative" ? STATUS[node.data.status].color : node.type === "campaign" ? "#5243aa" : "#0052cc"} />
              <text x={node.x + 12} y={node.y + 28} fill="white" fontSize="14" fontWeight="600">{node.label.slice(0, 25)}</text><title>{node.label}</title></g>)}
          </svg></div> : <div className="card impact-empty">No creatives match these filters.</div>}
          {selectedNode && <div className="card impact-detail"><h3>{selectedNode.label}</h3>{selectedNode.type === "creative" ? <><p>{STATUS[selectedNode.data.status].label} · {selectedNode.data.score == null ? "Score unavailable" : `${selectedNode.data.score}/100`} · {selectedNode.data.brandApproved && selectedNode.data.legalApproved ? "Previously dual approved" : "Approval incomplete"}</p>
            {selectedNode.data.impacts.map((impact) => <p key={impact.guideline}><strong>{impact.label}:</strong> {impact.before.reason} → {impact.after.reason}{!!impact.newViolations?.length && <> Newly flagged: {impact.newViolations.join(", ")}.</>}</p>)}
            <button className="btn" type="button" onClick={() => router.open(`/browse/${encodeURIComponent(selectedNode.data.issueKey)}`).catch(() => setError("Could not open the Jira issue."))}>Open Jira issue</button></> : selectedNode.type === "rule" ? <p>This changed guideline is connected to the visible creatives shown above. Its old and new values are in the summary.</p> : <p>Campaign identified by a Jira label or parent issue.</p>}</div>}
        </section> : <div className="card impact-empty" role="status"><strong>No creatives require action for this change.</strong><p>The guideline update is shown above. Saved creative evidence found no new violation or manual-review need.</p></div>}
        <section className="card impact-section"><div className="impact-section-heading"><h3>Remediation</h3><p>Create linked Jira tasks only for current, eligible impacts.</p></div>
          <button className="btn" type="button" onClick={() => setPreviewTasks(!previewTasks)} disabled={creating || !eligibleTasks.length}>{previewTasks ? "Hide task preview" : "Create Remediation Tasks"}</button>
          {!eligibleTasks.length && <p className="muted">No current creative needs a new remediation task.</p>}
          {previewTasks && !!eligibleTasks.length && <><p>Select up to {REMEDIATION_LIMIT} tasks per request. {selectedTasks.length} selected.</p>{eligibleTasks.map((task) => <label className="impact-task" key={task.id}><input type="checkbox" checked={selectedTasks.includes(task.id)} disabled={creating || (selectedTasks.length >= REMEDIATION_LIMIT && !selectedTasks.includes(task.id))} onChange={(event) => setSelectedTasks((before) => selectRemediationTask(before, task.id, event.target.checked))} /> <strong>{task.issueKey} · {task.guideline}</strong> — {task.reason} {task.correction}</label>)}
            <button className="btn btn-primary" type="button" disabled={creating || !selectedTasks.length} onClick={createTasks}>{creating ? "Creating…" : `Confirm creation of ${selectedTasks.length} task(s)`}</button></>}
          {!!existingTasks.length && <div className="impact-existing"><h4>Tasks already created for this guideline change</h4>{existingTasks.map((task) => <button key={task.id} className="btn" type="button" onClick={() => router.open(`/browse/${encodeURIComponent(task.existingTaskKey)}`).catch(() => setError("Could not open the Jira task."))}>{task.existingTaskKey}</button>)}</div>}
          {created?.signature === report.signature && !!created.results.length && <div className="impact-created" role="status"><h4>Result of this request</h4>{created.results.map((task) => <p key={task.id}>{task.taskKey ? <button className="btn" type="button" onClick={() => router.open(`/browse/${encodeURIComponent(task.taskKey)}`).catch(() => setError("Could not open the Jira task."))}>{task.taskKey}</button> : task.error} {task.warning}</p>)}</div>}
        </section>
      </>}
    </>}
  </section>;
}
