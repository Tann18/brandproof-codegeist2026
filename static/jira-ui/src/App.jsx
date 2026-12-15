import React, { useEffect, useRef, useState } from "react";
import { invoke, view } from "@forge/bridge";
import PinCanvas from "./components/PinCanvas.jsx";
import AuditReport from "./components/AuditReport.jsx";
import CampaignGallery from "./components/CampaignGallery.jsx";
import BrandImpactGraph from "./components/BrandImpactGraph.jsx";
import WhatIfSimulator from "./components/WhatIfSimulator.jsx";
import ApprovedAssetsGallery from "./components/ApprovedAssetsGallery.jsx";
import VersionComparison from "./components/VersionComparison.jsx";
import { getApprovalUiState } from "../../../src/engine/approvalGate.js";

export default function App() {
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);
  const [moduleType, setModuleType] = useState("jira:issuePanel");
  const [bundle, setBundle] = useState(null);
  const [gallery, setGallery] = useState([]);
  const [projectView, setProjectView] = useState("gallery");
  const [selectedVersion, setSelectedVersion] = useState(null);
  const [compareMode, setCompareMode] = useState(false);

  // Upload form state
  const [title, setTitle] = useState("Campaign Banner");
  const [channel, setChannel] = useState("instagram");
  const [adCopy, setAdCopy] = useState("");
  const [imageDataUrl, setImageDataUrl] = useState(null);
  const [clientDimensions, setClientDimensions] = useState(null);
  const [clientColors, setClientColors] = useState(null);
  const [filename, setFilename] = useState("");
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [confirmRevokeRole, setConfirmRevokeRole] = useState(null);
  const [versionMenuOpen, setVersionMenuOpen] = useState(false);
  const [confirmDeleteVer, setConfirmDeleteVer] = useState(null);
  const fileInputRef = useRef(null);
  const versionMenuRef = useRef(null);

  const loadData = async ({ silent = false, forceSelectVersion = null } = {}) => {
    if (!silent) setLoading(true);
    setErrorMsg(null);
    try {
      let type = moduleType;
      if (!silent) {
        const ctx = await view.getContext();
        if (ctx.moduleKey === "brandproof-approved-library") {
          setModuleType("approved-assets-macro");
          return;
        }
        type = ctx?.extension?.type || "jira:issuePanel";
        setModuleType(type);
      }

      if (type === "jira:projectPage") {
        const res = await invoke("getCampaignGallery", {});
        setGallery(res.creatives || []);
      } else {
        const res = await invoke("getIssueBundle", {});
        setBundle(res);
        if (forceSelectVersion !== null) {
          setSelectedVersion(forceSelectVersion);
        } else if (res.versions?.length > 0) {
          setSelectedVersion((prev) =>
            res.versions.some((v) => v.versionNum === prev) ? prev : res.versions[0].versionNum
          );
        } else {
          setSelectedVersion(null);
        }
      }
    } catch (err) {
      setErrorMsg(err?.message || String(err));
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    if (!versionMenuOpen) return;
    const handleOutside = (e) => {
      if (versionMenuRef.current && !versionMenuRef.current.contains(e.target)) {
        setVersionMenuOpen(false);
        setConfirmDeleteVer(null);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [versionMenuOpen]);

  const handleDeleteVersion = async (versionNum) => {
    setErrorMsg(null);
    try {
      await invoke("deleteVersion", { version: versionNum });
      setConfirmDeleteVer(null);
      await loadData({ silent: true });
    } catch (err) {
      setErrorMsg(err?.message || String(err));
    }
  };

  const handleSeedDemo = async (payload = {}) => {
    setSeeding(true);
    setErrorMsg(null);
    try {
      await invoke("seedDemoWorkspace", payload);
      await loadData({ silent: true });
    } catch (err) {
      setErrorMsg(err?.message || String(err));
    } finally {
      setSeeding(false);
    }
  };

  const processFile = (file) => {
    if (!file) return;
    setFilename(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      const rawUrl = reader.result;
      const img = new Image();
      img.onload = () => {
        const format = file.type.includes("png") ? "PNG" : "JPEG";
        setClientDimensions({ width: img.naturalWidth, height: img.naturalHeight, format });

        // Sample dominant colors & create compact preview (<150KB) for Forge SQL
        const maxDim = 900;
        const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        const counts = new Map();
        const stepX = Math.max(1, Math.floor(canvas.width / 24));
        const stepY = Math.max(1, Math.floor(canvas.height / 24));
        for (let y = 0; y < canvas.height; y += stepY) {
          for (let x = 0; x < canvas.width; x += stepX) {
            const idx = (y * canvas.width + x) * 4;
            if (data[idx + 3] < 128) continue;
            const r = data[idx] & 0xf8;
            const g = data[idx + 1] & 0xf8;
            const b = data[idx + 2] & 0xf8;
            const hex =
              "#" +
              [r, g, b].map((v) => v.toString(16).padStart(2, "0").toUpperCase()).join("");
            counts.set(hex, (counts.get(hex) || 0) + 1);
          }
        }
        const topColors = Array.from(counts.entries())
          .sort((a, b) => b[1] - a[1])
          .slice(0, 4)
          .map(([hex]) => hex);
        setClientColors(topColors);
        setImageDataUrl(canvas.toDataURL("image/jpeg", 0.82));
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleFileChange = (e) => {
    processFile(e.target.files?.[0]);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    processFile(e.dataTransfer.files?.[0]);
  };

  const clearSelectedFile = () => {
    setImageDataUrl(null);
    setClientDimensions(null);
    setClientColors(null);
    setFilename("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleUploadAudit = async (e) => {
    e.preventDefault();
    setUploading(true);
    setErrorMsg(null);
    try {
      const saved = await invoke("auditAndSaveCreative", {
        title,
        channel,
        adCopy,
        imageDataUrl,
        clientDimensions,
        clientColors,
        filename: filename || "creative.png"
      });
      setAdCopy("");
      setImageDataUrl(null);
      setClientDimensions(null);
      setClientColors(null);
      setFilename("");
      if (fileInputRef.current) fileInputRef.current.value = "";
      setCompareMode(false);
      await loadData({ silent: true, forceSelectVersion: saved?.versionNum ?? null });
    } catch (err) {
      setErrorMsg(err?.message || String(err));
    } finally {
      setUploading(false);
    }
  };

  const handleAddPin = async (pinPayload) => {
    setErrorMsg(null);
    try {
      await invoke("addImagePin", pinPayload);
      await loadData({ silent: true });
    } catch (err) {
      setErrorMsg(err?.message || String(err));
    }
  };

  const handleTogglePin = async (pinId, version, resolved) => {
    setErrorMsg(null);
    try {
      await invoke("togglePin", { pinId, version, resolved });
      await loadData({ silent: true });
    } catch (err) {
      setErrorMsg(err?.message || String(err));
    }
  };

  const handleSetApproval = async (role, approved, version) => {
    setErrorMsg(null);
    try {
      await invoke("setApproval", { role, approved, version });
      await loadData({ silent: true });
    } catch (err) {
      setErrorMsg(err?.message || String(err));
    }
  };

  if (loading) {
    return <div className="app-shell" role="status">Loading BrandProof…</div>;
  }

  if (moduleType === "approved-assets-macro") return <ApprovedAssetsGallery />;

  if (moduleType === "jira:projectPage") {
    return (
      <div className="app-shell">
        <div className="topbar">
          <div className="brand-title">
            BrandProof Campaign Gallery <span className="pill pill-blue">Project Hub</span>
          </div>
        </div>
        {errorMsg && <div className="error-banner" role="alert">{errorMsg}</div>}
        <div className="impact-tabs"><button className={`btn ${projectView === "gallery" ? "btn-primary" : ""}`} type="button" onClick={() => setProjectView("gallery")}>Campaign Gallery</button>
          <button className={`btn ${projectView === "impact" ? "btn-primary" : ""}`} type="button" onClick={() => setProjectView("impact")}>Brand Impact Graph</button>
          <button className={`btn ${projectView === "simulator" ? "btn-primary" : ""}`} type="button" onClick={() => setProjectView("simulator")}>What-If Simulator</button></div>
        {projectView === "gallery" ? (
          <CampaignGallery creatives={gallery} onSeedDemo={handleSeedDemo} seeding={seeding} />
        ) : projectView === "impact" ? (
          <BrandImpactGraph />
        ) : (
          <WhatIfSimulator />
        )}
      </div>
    );
  }

  const versions = bundle?.versions || [];
  const activeCreative =
    versions.find((v) => v.versionNum === selectedVersion) || versions[0] || null;
  const gate = bundle?.approvalGate || {};
  const latestCreativeVersion = versions[0]?.versionNum || 0;
  const approvalUiState = getApprovalUiState({
    selectedVersion: activeCreative?.versionNum,
    latestVersion: latestCreativeVersion,
    gateVersion: gate.version
  });

  return (
    <div className="app-shell">
      <div className="topbar">
        <div className="brand-title">
          BrandProof Studio <span className="pill pill-blue">{bundle?.issueKey}</span>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          {versions.length > 0 && (
            <div className="ver-dropdown" ref={versionMenuRef}>
              <button
                type="button"
                className="btn ver-trigger"
                onClick={() => {
                  setVersionMenuOpen((open) => !open);
                  setConfirmDeleteVer(null);
                }}
              >
                <span>
                  v{activeCreative?.versionNum} · {activeCreative?.title} ({activeCreative?.auditResult?.score ?? 0}/100)
                </span>
                <span style={{ marginLeft: 8, fontSize: 10 }}>▾</span>
              </button>
              {versionMenuOpen && (
                <div className="ver-menu">
                  {versions.map((v) => {
                    const isActive = !compareMode && activeCreative?.versionNum === v.versionNum;
                    const isConfirming = confirmDeleteVer === v.versionNum;
                    return (
                      <div key={v.id} className={`ver-item ${isActive ? "active" : ""}`}>
                        {isConfirming ? (
                          <div className="ver-confirm">
                            <span>Delete v{v.versionNum}?</span>
                            <div style={{ display: "flex", gap: 4 }}>
                              <button
                                type="button"
                                className="btn btn-danger"
                                style={{ padding: "2px 8px", fontSize: 11 }}
                                onClick={() => handleDeleteVersion(v.versionNum)}
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                className="btn"
                                style={{ padding: "2px 8px", fontSize: 11 }}
                                onClick={() => setConfirmDeleteVer(null)}
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="ver-select-btn"
                              onClick={() => {
                                setCompareMode(false);
                                setSelectedVersion(v.versionNum);
                                setVersionMenuOpen(false);
                              }}
                            >
                              v{v.versionNum} · {v.title} ({v.auditResult?.score ?? 0}/100)
                            </button>
                            <button
                              type="button"
                              className="ver-del-btn"
                              title={`Remove v${v.versionNum}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setConfirmDeleteVer(v.versionNum);
                              }}
                            >
                              ×
                            </button>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
          {versions.length >= 2 && (
            <button
              type="button"
              className={`btn ${compareMode ? "btn-primary" : ""}`}
              onClick={() => setCompareMode((prev) => !prev)}
            >
              {compareMode ? "Back to Review" : "Compare Versions"}
            </button>
          )}
          <span style={{ width: 1, height: 20, background: "#dfe1e6" }} />
          <button
            type="button"
            className="btn"
            style={{ background: "#f4f5f7" }}
              onClick={() => handleSeedDemo()}
            disabled={seeding}
          >
            {seeding ? "Seeding..." : "Load Demo Data"}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="finding fail" style={{ marginBottom: 10 }}>
          <strong>Error:</strong> {errorMsg}
        </div>
      )}

      {!activeCreative ? (
        <div className="card">
          <h3 className="card-title">No Creative Audited on {bundle?.issueKey} Yet</h3>
          <p className="muted" style={{ marginBottom: 10 }}>
            Upload a PNG/JPEG creative below, or click <strong>1-Click Seed Demo Workspace</strong> to inspect a sample campaign immediately.
          </p>
          <button type="button" className="btn btn-primary" onClick={() => handleSeedDemo()} disabled={seeding}>
            {seeding ? "Seeding..." : "1-Click Seed Demo Workspace"}
          </button>
        </div>
      ) : compareMode && versions.length >= 2 ? (
        <VersionComparison versions={versions} pins={bundle?.pins || []} />
      ) : (
        <div className="grid-main">
          <div>
            <PinCanvas
              creative={activeCreative}
              pins={bundle?.pins || []}
              onAddPin={handleAddPin}
              onTogglePin={handleTogglePin}
            />
          </div>
          <div>
            <AuditReport creative={activeCreative} brandRules={bundle?.brandRules} />

            <div className="card" style={{ background: "#f7f8fa" }}>
              <h3 className="card-title">Dual Sign-Off Gate (v{activeCreative.versionNum})</h3>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
                <button
                  type="button"
                  className={`btn ${gate.brandApproved ? "btn-success" : ""}`}
                  disabled={!approvalUiState.canApprove}
                  onClick={() => {
                    if (gate.brandApproved) {
                      setConfirmRevokeRole("brand");
                    } else {
                      setConfirmRevokeRole(null);
                      handleSetApproval("brand", true, activeCreative.versionNum);
                    }
                  }}
                >
                  {gate.brandApproved ? `✓ Brand Approved (${gate.brandApprovedBy})` : "Approve Brand"}
                </button>
                <button
                  type="button"
                  className={`btn ${gate.legalApproved ? "btn-success" : ""}`}
                  disabled={!approvalUiState.canApprove}
                  onClick={() => {
                    if (gate.legalApproved) {
                      setConfirmRevokeRole("legal");
                    } else {
                      setConfirmRevokeRole(null);
                      handleSetApproval("legal", true, activeCreative.versionNum);
                    }
                  }}
                >
                  {gate.legalApproved ? `✓ Legal Approved (${gate.legalApprovedBy})` : "Approve Legal"}
                </button>
              </div>

              {approvalUiState.canApprove && ((confirmRevokeRole === "brand" && gate.brandApproved) ||
                (confirmRevokeRole === "legal" && gate.legalApproved)) && (
                <div className="confirm-bar">
                  <span>
                    Revoke {confirmRevokeRole === "brand" ? "Brand" : "Legal"} approval?
                  </span>
                  <div style={{ display: "flex", gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => {
                        const role = confirmRevokeRole;
                        setConfirmRevokeRole(null);
                        handleSetApproval(role, false, activeCreative.versionNum);
                      }}
                    >
                      Yes, Revoke
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => setConfirmRevokeRole(null)}
                    >
                      Keep Approved
                    </button>
                  </div>
                </div>
              )}

              {!approvalUiState.canApprove && (
                <div className="finding warn" role="status">
                  {approvalUiState.message}
                </div>
              )}
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: "#42526e",
                  display: approvalUiState.canApprove ? undefined : "none"
                }}
              >
                {gate.brandApproved && gate.legalApproved
                  ? "Final Approved — Synced to Confluence Library"
                  : gate.brandApproved
                  ? "Waiting on Legal Sign-Off"
                  : gate.legalApproved
                  ? "Waiting on Brand Sign-Off"
                  : "Waiting on Brand + Legal Sign-Off"}
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="card">
        <h3 className="card-title">Upload New Creative Version &amp; Run Compliance Audit</h3>
        <form onSubmit={handleUploadAudit}>
          <div className="grid-main">
            <div>
              <div className="form-row">
                <label>Creative Title</label>
                <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
              </div>
              <div className="form-row">
                <label>Target Channel</label>
                <select className="select" value={channel} onChange={(e) => setChannel(e.target.value)}>
                  <option value="instagram">Instagram Square (1080×1080)</option>
                  <option value="linkedin">LinkedIn Feed (1200×628)</option>
                  <option value="story">Vertical Story (1080×1920)</option>
                  <option value="banner">Web Banner (1200×400)</option>
                </select>
              </div>
              <div className="form-row">
                <label>Creative Image (PNG / JPEG)</label>
                <div
                  className={`upload-zone ${dragging ? "dragging" : ""}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg"
                    onChange={handleFileChange}
                    style={{ display: "none" }}
                  />
                  {imageDataUrl ? (
                    <div className="upload-preview">
                      <img src={imageDataUrl} alt="Preview" />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: 12, overflow: "hidden", textOverflow: "ellipsis" }}>
                          {filename}
                        </div>
                        {clientDimensions && (
                          <div className="muted">
                            {clientDimensions.width}×{clientDimensions.height} {clientDimensions.format}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        className="btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          clearSelectedFile();
                        }}
                      >
                        Remove
                      </button>
                    </div>
                  ) : (
                    <div>
                      <div style={{ fontWeight: 600, color: "#0052cc" }}>
                        Click to upload or drag &amp; drop
                      </div>
                      <div className="muted">Supports PNG or JPEG (any size)</div>
                    </div>
                  )}
                </div>
              </div>
            </div>
            <div>
              <div className="form-row">
                <label>Ad Copy / Headline</label>
                <textarea
                  className="textarea"
                  placeholder="Paste ad headline & CTA copy to scan against Confluence legal rules..."
                  value={adCopy}
                  onChange={(e) => setAdCopy(e.target.value)}
                />
              </div>
              <button className="btn btn-primary" type="submit" disabled={uploading}>
                {uploading ? "Auditing..." : "Run Brand & Legal Audit"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
