import React, { useState } from "react";
import { AssetPreview } from "./ApprovedAssetsGallery.jsx";
import { campaignApprovalStatus, DEFAULT_VERSION_FILTER, filterCampaignGallery } from "../../../../src/campaignGalleryFilters.js";

export default function CampaignGallery({ creatives, onSeedDemo, seeding }) {
  const [filter, setFilter] = useState("all");
  const [versionFilter, setVersionFilter] = useState(DEFAULT_VERSION_FILTER);
  const [demoIssue, setDemoIssue] = useState("");
  const [approvedDemoIssue, setApprovedDemoIssue] = useState("");

  const filtered = filterCampaignGallery(creatives, filter, versionFilter);
  const versionCount = filterCampaignGallery(creatives, "all", versionFilter).length;

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, flexWrap: "wrap", gap: 8 }}>
        <div className="gallery-version-filter" role="group" aria-label="Approval and audit filters">
          {[
            ["all", `All (${versionCount})`],
            ["needs_fix", "Needs Fix"],
            ["pending_signoff", "Awaiting Approval"],
            ["approved", "Final Approved"]
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`btn ${filter === key ? "btn-primary" : ""}`}
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="gallery-version-filter" role="group" aria-label="Creative versions">
          {[["latest", "Latest Versions"], ["all", "All Versions"]].map(([key, label]) => (
            <button key={key} type="button" className={`btn ${versionFilter === key ? "btn-primary" : ""}`}
              aria-pressed={versionFilter === key} onClick={() => setVersionFilter(key)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <form className="card" onSubmit={(event) => {
        event.preventDefault();
        onSeedDemo({ issueKey: demoIssue.trim(), approvedIssueKey: approvedDemoIssue.trim() });
      }}>
        <label>Empty demo issue <input value={demoIssue} onChange={(event) => setDemoIssue(event.target.value)} required /></label>
        {" "}
        <label>Empty issue for approved example (optional) <input value={approvedDemoIssue} onChange={(event) => setApprovedDemoIssue(event.target.value)} /></label>
        {" "}
        <button type="submit" className="btn" disabled={seeding || !demoIssue.trim()}>
          {seeding ? "Seeding..." : "Load Demo Workspace"}
        </button>
      </form>

      {filtered.length === 0 ? (
        <div className="card">
          <p style={{ margin: "0 0 8px 0" }}>No campaign creatives match this filter yet.</p>
        </div>
      ) : (
        <div className="gallery-grid">
          {filtered.map((creative) => {
            const status = campaignApprovalStatus(creative);
            const tone = creative.isLatest ? (status === "Final Approved" ? "pill-green" : "pill-amber") : "pill-neutral";
            return (
              <article key={creative.id} className="gallery-card">
                {creative.hasPreview ? (
                  <AssetPreview asset={creative} resolverName="getCampaignCreativePreview" className="gallery-preview" />
                ) : <div className="gallery-preview">Preview unavailable</div>}
                <div className="gallery-body">
                  <div className="gallery-card-labels">
                    <span className="pill pill-blue">{creative.issueKey} &middot; v{creative.versionNum}</span>
                    <span className={creative.isLatest ? "pill pill-blue" : "pill pill-neutral"}>{creative.isLatest ? "Latest saved" : "Historical"}</span>
                  </div>
                  <h3 className="gallery-creative-title">{creative.title}</h3>
                  <div className="gallery-card-labels">
                    <span className="muted">Compliance: {creative.score == null ? "Unavailable" : creative.score + "/100"}</span>
                    <span className={"pill " + tone}>{status}</span>
                  </div>
                  <div className="muted" style={{ marginBottom: 6 }}>
                    Channel: {creative.channel}
                    {creative.isLatest && !creative.needsReaudit && (
                      <> &middot; Brand {creative.brandApproved ? "signed off" : "pending"} &middot; Legal {creative.legalApproved ? "signed off" : "pending"}</>
                    )}
                  </div>
                  <div style={{ fontSize: 12, color: "#42526e" }}>{creative.adCopy}</div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
