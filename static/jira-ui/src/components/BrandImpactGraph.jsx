import React, { useEffect, useMemo, useState } from "react";
import { invoke, router } from "@forge/bridge";

const COLORS = { "newly-noncompliant": "#de350b", "already-noncompliant": "#bf2600", "manual-review": "#ff991f", unaffected: "#00875a" };
const LABELS = { "newly-noncompliant": "Newly non-compliant", "already-noncompliant": "Already non-compliant", "manual-review": "Manual review", unaffected: "Unaffected" };
const formatValue = (value) => value == null ? "None" : typeof value === "object" ? JSON.stringify(value) : String(value);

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
  const [created, setCreated] = useState([]);

  const refresh = async () => {
    setLoading(true); setError("");
    try {
      const next = await invoke("getImpactDashboard", {});
      setReport(next);
      setPreviewTasks(false);
      setSelectedTasks((next.tasks || []).filter((task) => !task.existingTaskKey).map((task) => task.id));
    } catch (failure) { setError(failure?.message || "Could not load the impact report."); }
    finally { setLoading(false); }
  };
  useEffect(() => { refresh(); }, []);

  const campaigns = [...new Set((report?.items || []).map((item) => item.campaign).filter(Boolean))].sort();
  const items = (report?.items || []).filter((item) =>
    (campaignFilter === "all" || item.campaign === campaignFilter) &&
    (statusFilter === "all" || item.status === statusFilter));
  const graph = useMemo(() => {
    const ruleNodes = (report?.changes || []).map((change, i) => ({ id: change.key, label: change.label, x: 100, y: 55 + i * 70, type: "rule", data: change }));
    const creativeNodes = items.map((item, i) => ({ id: item.issueKey, label: `${item.issueKey} · v${item.versionNum}`, x: 390, y: 55 + i * 70, type: "creative", data: item }));
    const campaignNames = [...new Set(items.map((item) => item.campaign).filter(Boolean))];
    const campaignNodes = campaignNames.map((name, i) => ({ id: name, label: name, x: 675, y: 55 + i * 70, type: "campaign", data: name }));
    const edges = [];
    for (const creative of creativeNodes) {
      for (const impact of creative.data.dependencies) {
        const rule = ruleNodes.find((node) => node.id === impact.guideline);
        if (rule) edges.push({ from: rule, to: creative, affected: impact.worsened });
      }
      const campaign = campaignNodes.find((node) => node.id === creative.data.campaign);
      if (campaign) edges.push({ from: creative, to: campaign, affected: creative.data.affected });
    }
    return { nodes: [...ruleNodes, ...creativeNodes, ...campaignNodes], edges, height: Math.max(180, 110 + Math.max(ruleNodes.length, creativeNodes.length, campaignNodes.length) * 70) };
  }, [report, items]);

  const createTasks = async () => {
    if (!selectedTasks.length || !previewTasks) return;
    setCreating(true); setError("");
    try {
      const result = await invoke("createImpactRemediations", { signature: report.signature, taskIds: selectedTasks });
      setCreated(result.results || []);
      await refresh();
    } catch (failure) { setError(failure?.message || "Could not create remediation tasks."); }
    finally { setCreating(false); }
  };

  return <section className="impact-dashboard">
    <div className="impact-heading"><div><h2>Brand Impact Graph</h2><p>Trace live guideline changes to saved creatives and campaign labels or parents.</p></div>
      <button className="btn btn-primary" type="button" onClick={refresh} disabled={loading}>{loading ? "Checking…" : "Refresh Impact"}</button></div>
    {error && <div className="error-banner" role="alert">{error}</div>}
    {loading && <div className="card" role="status">Checking the live rulebook and saved audits…</div>}
    {!loading && report && !report.live && <div className="card finding warn" role="status">{report.message}</div>}
    {!loading && report?.live && <>
      {report.baseline && <div className="card" role="status">Live rulebook baseline saved. Change the Confluence page, then select Refresh Impact to compare it.</div>}
      {!report.baseline && !report.changes.length && <div className="card" role="status">No guideline changes since the last detected update.</div>}
      <div className="impact-metrics">
        {[["Affected creatives", report.counts.affectedCreatives], ["Affected campaigns", report.counts.affectedCampaigns], ["Approved requiring review", report.counts.approvedRequiringReview], ["Unaffected", report.counts.unaffectedCreatives], ["Manual review", report.counts.manualReview]].map(([label, count]) =>
          <div className="impact-metric" key={label}><strong>{count}</strong><span>{label}</span></div>)}
      </div>
      {!!report.changes.length && <>
        <div className="card"><h3>Changed guidelines</h3><div className="impact-changes">{report.changes.map((change) => <div key={change.key} className="impact-change"><strong>{change.label}</strong><span>Previous: {formatValue(change.before)}</span><span>Updated: {formatValue(change.after)}</span></div>)}</div></div>
        <div className="impact-controls"><label>Campaign <select value={campaignFilter} onChange={(event) => setCampaignFilter(event.target.value)}><option value="all">All campaigns</option>{campaigns.map((name) => <option key={name}>{name}</option>)}</select></label>
          <label>Impact <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="all">All statuses</option>{Object.entries(LABELS).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select></label></div>
        <div className="card impact-graph-wrap"><svg viewBox={`0 0 820 ${graph.height}`} role="img" aria-label="Guidelines, creatives and campaigns dependency graph">
          {graph.edges.map((edge, i) => <line key={i} x1={edge.from.x + 110} y1={edge.from.y + 16} x2={edge.to.x - 10} y2={edge.to.y + 16} stroke={edge.affected ? "#de350b" : "#b3bac5"} strokeWidth="2" />)}
          {graph.nodes.map((node) => <g key={`${node.type}:${node.id}`} role="button" tabIndex="0" onClick={() => setSelected(node)} onKeyDown={(event) => { if (event.key === "Enter") setSelected(node); }} style={{ cursor: "pointer" }}>
            <rect x={node.x - 10} y={node.y} width="220" height="34" rx="8" fill={node.type === "creative" ? COLORS[node.data.status] : node.type === "campaign" ? "#5243aa" : "#0052cc"} />
            <text x={node.x} y={node.y + 22} fill="white" fontSize="12">{node.label.slice(0, 27)}</text><title>{node.label}</title></g>)}
        </svg></div>
        {selected && <div className="card impact-detail"><h3>{selected.label}</h3>{selected.type === "creative" ? <><p>{LABELS[selected.data.status]} · {selected.data.score ?? "Score unavailable"}/100 · {selected.data.brandApproved && selected.data.legalApproved ? "Previously dual approved" : "Approval incomplete"}</p>
          {selected.data.impacts.map((impact) => <p key={impact.guideline}><strong>{impact.label}:</strong> {impact.before.reason} → {impact.after.reason}</p>)}
          <button className="btn" type="button" onClick={() => router.open(`/browse/${encodeURIComponent(selected.data.issueKey)}`).catch(() => setError("Could not open the Jira issue."))}>Open Jira issue</button></> : selected.type === "rule" ? <p>Previous: {formatValue(selected.data.before)}<br />Updated: {formatValue(selected.data.after)}</p> : <p>Campaign label or parent issue.</p>}</div>}
        <div className="card"><h3>Remediation</h3><button className="btn" type="button" onClick={() => setPreviewTasks(!previewTasks)} disabled={!report.tasks?.some((task) => !task.existingTaskKey)}>Create Remediation Tasks</button>
          {previewTasks && <><p>Review proposed tasks before creating them in Jira.</p>{report.tasks.filter((task) => !task.existingTaskKey).map((task) => <label className="impact-task" key={task.id}><input type="checkbox" checked={selectedTasks.includes(task.id)} onChange={(event) => setSelectedTasks((before) => event.target.checked ? [...before, task.id] : before.filter((id) => id !== task.id))} /> <strong>{task.issueKey} · {task.guideline}</strong> — {task.reason} {task.correction}</label>)}
            <button className="btn btn-primary" type="button" disabled={creating || !selectedTasks.length} onClick={createTasks}>{creating ? "Creating…" : `Confirm creation of ${selectedTasks.length} task(s)`}</button></>}
          {!!created.length && <div role="status">{created.map((task) => <p key={task.id}>{task.taskKey ? <button className="btn" type="button" onClick={() => router.open(`/browse/${encodeURIComponent(task.taskKey)}`)}>{task.taskKey}</button> : task.error} {task.warning}</p>)}</div>}
        </div>
      </>}
    </>}
  </section>;
}
