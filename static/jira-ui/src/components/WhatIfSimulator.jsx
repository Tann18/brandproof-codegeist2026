import React, { useEffect, useMemo, useState } from "react";
import { invoke, router } from "@forge/bridge";
import { simulateGuidelineChange } from "../../../../src/impact/simulator.js";
import { formatSnapshotDate } from "../../../../src/impact/presentation.js";
import { normalizeHex } from "../../../../src/engine/colorMath.js";

const STATUS_BADGE = {
  "newly-noncompliant": { label: "Newly non-compliant", cls: "pill-red" },
  "already-noncompliant": { label: "Already non-compliant", cls: "pill-red" },
  "new-warning": { label: "New warning", cls: "pill-amber" },
  "manual-review": { label: "Manual review", cls: "pill-amber" },
  unaffected: { label: "Unaffected", cls: "pill-green" }
};

export default function WhatIfSimulator() {
  const [baseline, setBaseline] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [contrast, setContrast] = useState(3);
  const [maxDistance, setMaxDistance] = useState(55);
  const [colors, setColors] = useState([]);
  const [bannedPhrases, setBannedPhrases] = useState([]);
  const [disclaimers, setDisclaimers] = useState([]);
  const [dimensions, setDimensions] = useState({});

  const [newHex, setNewHex] = useState("");
  const [hexError, setHexError] = useState("");
  const [newPhrase, setNewPhrase] = useState("");
  const [newDisclaimer, setNewDisclaimer] = useState("");

  const applyRuleDefaults = (rules) => {
    setContrast(rules?.minimumContrastRatio ?? 3);
    setMaxDistance(rules?.maxColorDistance ?? 55);
    setColors([...(rules?.approvedHexColors || [])]);
    setBannedPhrases([...(rules?.bannedPhrases || [])]);
    setDisclaimers([...(rules?.requiredDisclaimers || [])]);
    setDimensions(Object.fromEntries(Object.entries(rules?.channelSpecs || {}).map(([channel, spec]) => [channel, { ...spec }])));
    setNewHex("");
    setHexError("");
    setNewPhrase("");
    setNewDisclaimer("");
  };

  const loadBaseline = async () => {
    setLoading(true);
    setError("");
    try {
      const data = await invoke("getSimulationBaseline", {});
      setBaseline(data);
      applyRuleDefaults(data.rules);
    } catch (err) {
      setError(err?.message || "Could not load simulation baseline.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBaseline();
  }, []);

  const simulation = useMemo(() => {
    if (!baseline?.rules) return null;
    return simulateGuidelineChange({
      currentRules: baseline.rules,
      proposedOverrides: {
        minimumContrastRatio: contrast,
        maxColorDistance: maxDistance,
        approvedHexColors: colors,
        bannedPhrases,
        requiredDisclaimers: disclaimers,
        channelSpecs: dimensions
      },
      creatives: baseline.creatives || [],
      campaigns: baseline.campaigns || {}
    });
  }, [baseline, contrast, maxDistance, colors, bannedPhrases, disclaimers, dimensions]);

  const toggleItem = (list, setList, value) => {
    setList((prev) =>
      prev.includes(value) ? prev.filter((item) => item !== value) : [...prev, value]
    );
  };

  const handleAddHex = (e) => {
    e.preventDefault();
    const norm = normalizeHex(newHex);
    if (!norm) {
      setHexError("Enter a valid 3- or 6-digit hex (e.g. #00875A).");
      return;
    }
    setHexError("");
    if (!colors.includes(norm)) setColors((prev) => [...prev, norm]);
    setNewHex("");
  };

  const handleAddPhrase = (e) => {
    e.preventDefault();
    const clean = newPhrase.trim();
    if (!clean) return;
    if (!bannedPhrases.some((p) => p.toLowerCase() === clean.toLowerCase())) {
      setBannedPhrases((prev) => [...prev, clean]);
    }
    setNewPhrase("");
  };

  const handleAddDisclaimer = (e) => {
    e.preventDefault();
    const clean = newDisclaimer.trim();
    if (!clean) return;
    if (!disclaimers.some((d) => d.toLowerCase() === clean.toLowerCase())) {
      setDisclaimers((prev) => [...prev, clean]);
    }
    setNewDisclaimer("");
  };

  if (loading) {
    return <div className="card" role="status">Loading live portfolio and Confluence rulebook…</div>;
  }

  if (error) {
    return <div className="error-banner" role="alert">{error} <button type="button" className="btn" onClick={loadBaseline}>Retry</button></div>;
  }

  const cur = simulation?.comparison?.current;
  const prop = simulation?.comparison?.proposed;
  const changes = simulation?.changes || [];
  const items = simulation?.items || [];

  return (
    <section className="sim-shell">
      <header className="impact-heading">
        <div>
          <h2>What-If Guideline Simulator</h2>
          <p className="muted" style={{ margin: 0 }}>
            Preview how proposed rule changes affect {baseline?.creatives?.length || 0} saved creative(s) before publishing to Confluence.
          </p>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn"
            onClick={() => applyRuleDefaults(baseline.rules)}
          >
            Reset to Baseline
          </button>
          <button type="button" className="btn btn-primary" onClick={loadBaseline}>
            Reload Portfolio
          </button>
        </div>
      </header>

      {!baseline?.live && (
        <div className="finding warn" style={{ marginBottom: 10 }}>
          Live Confluence rulebook unavailable — simulating against fallback defaults.
        </div>
      )}

      <div className="muted">Rulebook: {baseline.rules.sourcePageTitle || (baseline.live ? "Live Confluence" : "Fallback guidelines")} | Baseline captured: {formatSnapshotDate(baseline.capturedAt)} | {cur?.totalCreatives || 0} creatives checked.<br />Campaigns use Jira campaign labels or parent issues. Team ownership is unavailable.</div>
      <div className="sim-grid">
        <div className="card">
          <h3 className="card-title">Proposed Guideline Controls</h3>
          <details className="sim-control">
            <summary>Channel dimensions (px)</summary>
            {!Object.keys(dimensions).length && <p className="muted">The baseline has no channel dimensions.</p>}
            {Object.entries(dimensions).map(([channel, spec]) => <fieldset key={channel}>
              <legend>{channel}</legend>
              {["width", "height"].map((field) => <label key={field}>{field === "width" ? "Width" : "Height"}
                <input type="number" min="1" step="1" value={spec[field]} onChange={(event) => {
                  const value = event.target.value;
                  setDimensions((previous) => ({ ...previous, [channel]: { ...previous[channel], [field]: value } }));
                }} />
              </label>)}
              {![spec.width, spec.height].every((value) => Number.isSafeInteger(Number(value)) && Number(value) > 0) && <p className="finding warn">Enter two positive whole numbers. Baseline dimensions apply until both values are valid.</p>}
            </fieldset>)}
          </details>

          <div className="sim-control">
            <div className="sim-control-head">
              <label htmlFor="sim-contrast">Minimum Contrast Ratio</label>
              <strong>{contrast}:1</strong>
            </div>
            <input
              id="sim-contrast"
              type="range"
              min="1"
              max="21"
              step="0.5"
              value={contrast}
              onChange={(e) => setContrast(Number(e.target.value))}
            />
            <div className="muted">Live rulebook: {baseline.rules.minimumContrastRatio ?? 3}:1</div>
          </div>

          <div className="sim-control">
            <div className="sim-control-head">
              <label htmlFor="sim-distance">Brand Color Tolerance (RGB Distance)</label>
              <strong>{maxDistance}</strong>
            </div>
            <input
              id="sim-distance"
              type="range"
              min="10"
              max="150"
              step="5"
              value={maxDistance}
              onChange={(e) => setMaxDistance(Number(e.target.value))}
            />
            <div className="muted">Lower = stricter exact-hex matching (Live: {baseline.rules.maxColorDistance ?? 55})</div>
          </div>

          <div className="sim-control">
            <label>Approved Brand Colors (click to remove)</label>
            <div className="swatches" style={{ marginBottom: 6 }}>
              {colors.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  className="swatch sim-chip"
                  onClick={() => colors.length > 1 && toggleItem(colors, setColors, hex)}
                  title={colors.length > 1 ? `Remove ${hex}` : "At least 1 color required"}
                >
                  <span className="swatch-box" style={{ background: hex }} />
                  {hex} ×
                </button>
              ))}
            </div>
            <form onSubmit={handleAddHex} style={{ display: "flex", gap: 6 }}>
              <input
                className="input"
                placeholder="Add #HEX (e.g. #00875A)"
                value={newHex}
                onChange={(e) => {
                  setNewHex(e.target.value);
                  if (hexError) setHexError("");
                }}
              />
              <button className="btn" type="submit">Add</button>
            </form>
            {hexError && <div className="muted" style={{ color: "#bf2600", marginTop: 4 }}>{hexError}</div>}
          </div>

          <div className="sim-control">
            <label>Banned Legal Phrases (click to remove)</label>
            <div className="swatches" style={{ marginBottom: 6 }}>
              {bannedPhrases.map((phrase) => (
                <button
                  key={phrase}
                  type="button"
                  className="swatch sim-chip"
                  onClick={() => toggleItem(bannedPhrases, setBannedPhrases, phrase)}
                >
                  {phrase} ×
                </button>
              ))}
            </div>
            <form onSubmit={handleAddPhrase} style={{ display: "flex", gap: 6 }}>
              <input
                className="input"
                placeholder="Test banning a phrase (e.g. save 20%)"
                value={newPhrase}
                onChange={(e) => setNewPhrase(e.target.value)}
              />
              <button className="btn" type="submit">Add</button>
            </form>
          </div>

          <div className="sim-control" style={{ marginBottom: 0 }}>
            <label>Required Legal Disclaimers</label>
            <div className="swatches" style={{ marginBottom: 6 }}>
              {disclaimers.map((item) => (
                <button
                  key={item}
                  type="button"
                  className="swatch sim-chip"
                  onClick={() => toggleItem(disclaimers, setDisclaimers, item)}
                >
                  {item} ×
                </button>
              ))}
            </div>
            <form onSubmit={handleAddDisclaimer} style={{ display: "flex", gap: 6 }}>
              <input
                className="input"
                placeholder="Require disclaimer (e.g. offer valid)"
                value={newDisclaimer}
                onChange={(e) => setNewDisclaimer(e.target.value)}
              />
              <button className="btn" type="submit">Add</button>
            </form>
          </div>
        </div>

        <div>
          <div className="card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <h3 className="card-title" style={{ margin: 0 }}>Before vs. After Portfolio Impact</h3>
              <span className="pill pill-blue">{changes.length} rule change(s)</span>
            </div>

            {cur && prop && (
              <table className="sim-table">
                <thead>
                  <tr>
                    <th>Metric</th>
                    <th>Recalculated baseline</th>
                    <th>Proposed rules</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Compliant creatives</td>
                    <td>{cur.compliantCreatives}</td>
                    <td>
                      <strong style={{ color: prop.compliantCreatives < cur.compliantCreatives ? "#bf2600" : "#006644" }}>
                        {prop.compliantCreatives}
                      </strong>
                    </td>
                  </tr>
                  <tr>
                    <td>Non-compliant creatives</td>
                    <td>{cur.nonCompliantCreatives}</td>
                    <td>
                      <strong style={{ color: prop.nonCompliantCreatives > cur.nonCompliantCreatives ? "#bf2600" : "#006644" }}>
                        {prop.nonCompliantCreatives}
                      </strong>
                    </td>
                  </tr>
                  <tr><td>Creatives with warnings</td><td>{cur.warningCreatives}</td><td>{prop.warningCreatives}</td></tr>
                  <tr><td>Insufficient evidence</td><td>{cur.insufficientEvidence}</td><td>{prop.insufficientEvidence}</td></tr>
                  <tr>
                    <td>Approved requiring review</td>
                    <td>0</td>
                    <td>
                      <strong style={{ color: prop.approvalsRequiringReview > 0 ? "#974f0c" : "#172b4d" }}>
                        {prop.approvalsRequiringReview}
                      </strong>
                    </td>
                  </tr>
                  <tr>
                    <td>Campaigns at risk</td>
                    <td>{cur.campaignsAtRisk}</td>
                    <td>
                      <strong style={{ color: prop.campaignsAtRisk > cur.campaignsAtRisk ? "#bf2600" : "#172b4d" }}>
                        {prop.campaignsAtRisk}
                      </strong>
                    </td>
                  </tr>
                  <tr>
                    <td>Illustrative rework estimate</td>
                    <td>0 hrs</td>
                    <td><strong>{prop.estimatedReworkHours} hrs</strong></td>
                  </tr>
                </tbody>
              </table>
            )}
            <div className="muted" style={{ marginTop: 6 }}>
              Both columns recalculate saved evidence. Warnings and insufficient evidence can overlap with known failures. Rework estimate: 1.5 hours per affected creative plus 0.5 hours per dual approval flagged for review.
              <br />Simulation only — Confluence guidelines and Jira approvals are unchanged.
            </div>
          </div>

          <div className="card">
            <h3 className="card-title">Creative-by-Creative Preview ({items.length})</h3>
            {items.length === 0 ? (
              <div className="muted">No creatives in this project yet. Seed demo data or upload a creative to simulate.</div>
            ) : (
              <div className="sim-items">
                {items.map((item) => {
                  const badge = STATUS_BADGE[item.status] || STATUS_BADGE.unaffected;
                  return (
                    <div key={item.issueKey} className="sim-item">
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                        <strong>{item.issueKey} · {item.title} (v{item.versionNum})</strong>
                        <span className={`pill ${badge.cls}`}>{badge.label}</span>
                      </div>
                      {item.impacts.length > 0 ? (
                        <div style={{ marginTop: 4, fontSize: 12 }}>
                          {item.impacts.map((imp) => (
                            <div key={imp.guideline} className="muted">
                              <strong>{imp.label}:</strong> {imp.before.reason} {"\u2192"} {imp.after.reason}{!!imp.newViolations?.length && <> Newly flagged: {imp.newViolations.join(", ")}.</>}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="muted" style={{ marginTop: 3 }}>
                          No newly flagged finding under proposed rules.
                        </div>
                      )}
                      {item.unavailable.length > 0 && <p className="muted">Insufficient evidence: {item.unavailable.map((finding) => finding.message).join(" ")}</p>}
                      {item.requiresReview && <p className="muted">Dual approval would need review.</p>}
                      <div style={{ marginTop: 6 }}>
                        <button
                          type="button"
                          className="btn"
                          style={{ padding: "3px 8px", fontSize: 11 }}
                          onClick={() => router.open(`/browse/${encodeURIComponent(item.issueKey)}`).catch(() => {})}
                        >
                          Open {item.issueKey}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
