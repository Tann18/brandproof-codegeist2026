import React from "react";

const CATEGORY_LABELS = {
  dimensions: "Size & Ratio",
  color: "Brand Palette",
  contrast: "Contrast",
  copy: "Ad Copy",
  disclaimer: "Legal"
};

const STATUS_ICON = {
  fail: "✕",
  warn: "!",
  unavailable: "–",
  pass: "✓"
};

export default function AuditReport({ creative, brandRules }) {
  const audit = creative?.auditResult || {};
  const score = Number(audit.score ?? 0);
  const pillClass = score >= 85 ? "pill-green" : score >= 60 ? "pill-amber" : "pill-red";

  const findings = [...(audit.findings || [])].sort((a, b) => {
    const order = { fail: 0, unavailable: 1, warn: 2, pass: 3 };
    return (order[a.status] ?? 3) - (order[b.status] ?? 3);
  });

  const issueCount = findings.filter((f) => f.status !== "pass").length;

  return (
    <div className="card">
      <div className="audit-header">
        <div>
          <h3 className="card-title" style={{ margin: 0 }}>Compliance Check</h3>
          <div className="muted" style={{ marginTop: 2 }}>
            {creative.channel}
            {audit.dimensions ? ` · ${audit.dimensions.width}×${audit.dimensions.height}` : ""}
            {` · Saved rule source: ${audit.rulesSourcePageTitle || "Unknown"}`}
          </div>
          {brandRules?.sourcePageTitle && brandRules.sourcePageTitle !== audit.rulesSourcePageTitle && (
            <div className="muted">Current rule source: {brandRules.sourcePageTitle}</div>
          )}
        </div>
        <div style={{ textAlign: "right" }}>
          <span className={`pill ${pillClass}`}>{score}/100</span>
          <div className="muted" style={{ marginTop: 2 }}>
            {issueCount === 0 ? "All checks passed" : `${issueCount} issue${issueCount > 1 ? "s" : ""} found`}
          </div>
        </div>
      </div>

      {audit.dominantColors?.length > 0 && (
        <div className="swatches-row">
          <span className="muted">Detected colors:</span>
          <div className="swatches">
            {audit.dominantColors.map((hex) => (
              <span key={hex} className="swatch">
                <span className="swatch-box" style={{ background: hex }} />
                {hex}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="audit-list">
        {findings.map((f, idx) => (
          <div key={idx} className={`audit-row ${f.status}`}>
            <span className={`status-dot ${f.status}`} aria-hidden="true">
              {STATUS_ICON[f.status] || "•"}
            </span>
            <div className="audit-row-body">
              <div className="audit-row-top">
                <span className="audit-cat">{CATEGORY_LABELS[f.category] || f.category}</span>
                <span className="audit-msg">{f.status === "unavailable" ? "Unavailable — " : ""}{f.message}</span>
              </div>
              {f.detail && <div className="audit-detail">{f.detail}</div>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
