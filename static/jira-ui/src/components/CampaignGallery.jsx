import React, { useState } from "react";

export default function CampaignGallery({ creatives, onSeedDemo, seeding }) {
  const [filter, setFilter] = useState("all");

  const filtered = creatives.filter((c) => {
    const approved = c.brandApproved && c.legalApproved;
    if (filter === "approved") return approved;
    if (filter === "needs_fix") return !c.auditResult?.passed;
    if (filter === "pending_signoff") return c.auditResult?.passed && !approved;
    return true;
  });

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, flexWrap: "wrap", gap: 8 }}>
        <div style={{ display: "flex", gap: 6 }}>
          {[
            ["all", `All (${creatives.length})`],
            ["needs_fix", "Needs Fix"],
            ["pending_signoff", "Awaiting Approval"],
            ["approved", "Final Approved"]
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`btn ${filter === key ? "btn-primary" : ""}`}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>
        <button type="button" className="btn" onClick={onSeedDemo} disabled={seeding}>
          {seeding ? "Seeding..." : "Load Demo Workspace"}
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="card">
          <p style={{ margin: "0 0 8px 0" }}>No campaign creatives match this filter yet.</p>
          <button type="button" className="btn btn-primary" onClick={onSeedDemo} disabled={seeding}>
            {seeding ? "Seeding..." : "1-Click Seed Demo Workspace"}
          </button>
        </div>
      ) : (
        <div className="gallery-grid">
          {filtered.map((c) => {
            const approved = c.brandApproved && c.legalApproved;
            const score = Number(c.auditResult?.score ?? 0);
            return (
              <div key={c.id} className="gallery-card">
                {c.imageDataUrl && <img className="gallery-thumb" src={c.imageDataUrl} alt={c.title} />}
                <div className="gallery-body">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                    <span className="pill pill-blue">{c.issueKey} · v{c.versionNum}</span>
                    <span className={`pill ${approved ? "pill-green" : score >= 85 ? "pill-amber" : "pill-red"}`}>
                      {approved ? "Approved" : `${score}/100`}
                    </span>
                  </div>
                  <div style={{ fontWeight: 700, marginBottom: 3 }}>{c.title}</div>
                  <div className="muted" style={{ marginBottom: 6 }}>
                    Channel: {c.channel} · Brand {c.brandApproved ? "✓" : "○"} · Legal {c.legalApproved ? "✓" : "○"}
                  </div>
                  <div style={{ fontSize: 12, color: "#42526e" }}>{c.adCopy}</div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
