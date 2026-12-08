import React from "react";

export default function AuditReport({ creative, brandRules }) {
  const audit = creative?.auditResult || {};
  const score = Number(audit.score ?? 0);
  const pillClass = score >= 85 ? "pill-green" : score >= 60 ? "pill-amber" : "pill-red";

  return (
    <div className="card">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <h3 className="card-title" style={{ margin: 0 }}>Automated Brand &amp; Legal Audit</h3>
        <span className={`pill ${pillClass}`}>{score}/100</span>
      </div>

      <div className="muted" style={{ marginBottom: 8 }}>
        Rulebook: <strong>{brandRules?.sourcePageTitle || "Brand Guidelines"}</strong> · Channel:{" "}
        <strong>{creative.channel}</strong>
        {audit.dimensions ? ` · ${audit.dimensions.width}×${audit.dimensions.height} ${audit.dimensions.format}` : ""}
      </div>

      {audit.dominantColors?.length > 0 && (
        <div>
          <div className="muted">Sampled Creative Colors:</div>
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

      <div>
        {(audit.findings || []).map((f, idx) => (
          <div key={idx} className={`finding ${f.status}`}>
            <strong>[{f.category.toUpperCase()}]</strong> {f.message}
            {f.detail && <div className="muted" style={{ marginTop: 2 }}>{f.detail}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}
