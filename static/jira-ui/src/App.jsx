import React, { useEffect, useState } from "react";
import { invoke, view } from "@forge/bridge";
import PinCanvas from "./components/PinCanvas.jsx";
import AuditReport from "./components/AuditReport.jsx";
import CampaignGallery from "./components/CampaignGallery.jsx";

export default function App() {
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);
  const [moduleType, setModuleType] = useState("jira:issuePanel");
  const [bundle, setBundle] = useState(null);
  const [gallery, setGallery] = useState([]);
  const [selectedVersion, setSelectedVersion] = useState(null);

  // Upload form state
  const [title, setTitle] = useState("Campaign Banner");
  const [channel, setChannel] = useState("instagram");
  const [adCopy, setAdCopy] = useState("");
  const [imageDataUrl, setImageDataUrl] = useState(null);
  const [filename, setFilename] = useState("");
  const [uploading, setUploading] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const ctx = await view.getContext();
      const type = ctx?.extension?.type || "jira:issuePanel";
      setModuleType(type);

      if (type === "jira:projectPage") {
        const res = await invoke("getCampaignGallery", {});
        setGallery(res.creatives || []);
      } else {
        const res = await invoke("getIssueBundle", {});
        setBundle(res);
        if (res.versions?.length > 0) {
          setSelectedVersion(res.versions[0].versionNum);
        }
      }
    } catch (err) {
      setErrorMsg(err?.message || String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleSeedDemo = async () => {
    setSeeding(true);
    setErrorMsg(null);
    try {
      await invoke("seedDemoWorkspace", {});
      await loadData();
    } catch (err) {
      setErrorMsg(err?.message || String(err));
    } finally {
      setSeeding(false);
    }
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFilename(file.name);
    const reader = new FileReader();
    reader.onload = () => setImageDataUrl(reader.result);
    reader.readAsDataURL(file);
  };

  const handleUploadAudit = async (e) => {
    e.preventDefault();
    setUploading(true);
    try {
      await invoke("auditAndSaveCreative", {
        title,
        channel,
        adCopy,
        imageDataUrl,
        filename: filename || "creative.png"
      });
      setAdCopy("");
      setImageDataUrl(null);
      setFilename("");
      await loadData();
    } finally {
      setUploading(false);
    }
  };

  const handleAddPin = async (pinPayload) => {
    await invoke("addImagePin", pinPayload);
    await loadData();
  };

  const handleTogglePin = async (pinId, resolved) => {
    await invoke("togglePin", { pinId, resolved });
    await loadData();
  };

  const handleSetApproval = async (role, approved, version) => {
    await invoke("setApproval", { role, approved, version });
    await loadData();
  };

  if (loading) {
    return <div className="app-shell">Loading BrandProof Studio...</div>;
  }

  if (moduleType === "jira:projectPage") {
    return (
      <div className="app-shell">
        <div className="topbar">
          <div className="brand-title">
            BrandProof Campaign Gallery <span className="pill pill-blue">Project Hub</span>
          </div>
        </div>
        <CampaignGallery creatives={gallery} onSeedDemo={handleSeedDemo} seeding={seeding} />
      </div>
    );
  }

  const versions = bundle?.versions || [];
  const activeCreative =
    versions.find((v) => v.versionNum === selectedVersion) || versions[0] || null;
  const gate = bundle?.approvalGate || {};

  return (
    <div className="app-shell">
      <div className="topbar">
        <div className="brand-title">
          BrandProof Studio <span className="pill pill-blue">{bundle?.issueKey}</span>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {versions.map((v) => (
            <button
              key={v.id}
              type="button"
              className={`btn ${activeCreative?.versionNum === v.versionNum ? "btn-primary" : ""}`}
              onClick={() => setSelectedVersion(v.versionNum)}
            >
              v{v.versionNum}
            </button>
          ))}
          <button type="button" className="btn" onClick={handleSeedDemo} disabled={seeding}>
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
          <button type="button" className="btn btn-primary" onClick={handleSeedDemo} disabled={seeding}>
            {seeding ? "Seeding..." : "1-Click Seed Demo Workspace"}
          </button>
        </div>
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

            <div className="card">
              <h3 className="card-title">Dual Sign-Off Gate (v{activeCreative.versionNum})</h3>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
                <button
                  type="button"
                  className={`btn ${gate.brandApproved ? "btn-success" : ""}`}
                  onClick={() =>
                    handleSetApproval("brand", !gate.brandApproved, activeCreative.versionNum)
                  }
                >
                  {gate.brandApproved ? `✓ Brand Approved (${gate.brandApprovedBy})` : "Approve Brand"}
                </button>
                <button
                  type="button"
                  className={`btn ${gate.legalApproved ? "btn-success" : ""}`}
                  onClick={() =>
                    handleSetApproval("legal", !gate.legalApproved, activeCreative.versionNum)
                  }
                >
                  {gate.legalApproved ? `✓ Legal Approved (${gate.legalApprovedBy})` : "Approve Legal"}
                </button>
              </div>
              {gate.brandApproved && gate.legalApproved ? (
                <span className="pill pill-green">Final Approved — Synced to Confluence Library</span>
              ) : (
                <span className="pill pill-amber">Waiting on Brand + Legal Sign-Off</span>
              )}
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
                <input type="file" accept="image/png,image/jpeg" onChange={handleFileChange} />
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
