import React, { useEffect, useRef, useState } from "react";
import { invoke, router } from "@forge/bridge";

const CHANNELS = {
  instagram: "Instagram",
  linkedin: "LinkedIn",
  story: "Vertical Story",
  banner: "Web Banner"
};

export function AssetPreview({ asset, resolverName = "getApprovedAssetPreview", className = "approved-preview" }) {
  const container = useRef(null);
  const [visible, setVisible] = useState(false);
  const [preview, setPreview] = useState({ loading: true, src: null });

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: "160px" });
    observer.observe(container.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    invoke(resolverName, { id: asset.id, issueKey: asset.issueKey, version: asset.versionNum })
      .then((src) => { if (active) setPreview({ loading: false, src }); })
      .catch(() => { if (active) setPreview({ loading: false, src: null }); });
    return () => { active = false; };
  }, [visible, resolverName, asset.id, asset.issueKey, asset.versionNum]);

  return (
    <div ref={container} className={className}>
      {preview.src ? (
        <img
          src={preview.src}
          alt={asset.title}
          onError={() => setPreview({ loading: false, src: null })}
        />
      ) : <span>{preview.loading ? "Loading preview…" : "Preview unavailable"}</span>}
    </div>
  );
}

function AssetCard({ asset, onLinkError }) {
  const date = new Date(asset.approvedAt);
  const issuePath = `/browse/${encodeURIComponent(asset.issueKey)}`;
  return (
    <article className="gallery-card approved-asset">
      <AssetPreview asset={asset} />
      <div className="gallery-body">
        <div className="approved-asset-labels">
          <span className="pill pill-green">Approved</span>
          <span className="muted">v{asset.versionNum}</span>
        </div>
        <h3>{asset.title}</h3>
        <dl>
          <dt>Channel</dt><dd>{CHANNELS[asset.channel] || asset.channel}</dd>
          <dt>Compliance</dt><dd>{asset.score === null ? "Unavailable" : `${asset.score}/100`}</dd>
          <dt>Brand approval</dt><dd>{asset.brandApprovedBy || "Approver unavailable"}</dd>
          <dt>Legal approval</dt><dd>{asset.legalApprovedBy || "Approver unavailable"}</dd>
          {asset.approvedAt && Number.isFinite(date.getTime()) && (
            <><dt>Approved</dt><dd><time dateTime={asset.approvedAt}>{date.toLocaleDateString()}</time></dd></>
          )}
        </dl>
        <button type="button" className="btn" onClick={() => router.open(issuePath).catch(onLinkError)}>
          Open Jira issue {asset.issueKey}
        </button>
      </div>
    </article>
  );
}

export default function ApprovedAssetsGallery() {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState({ search: "", channel: "", cursors: [null] });
  const [refresh, setRefresh] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(false);
  const [linkError, setLinkError] = useState(false);

  useEffect(() => {
    function reloadOnFocus() {
      if (document.visibilityState === "visible") setRefresh((value) => value + 1);
    }
    document.addEventListener("visibilitychange", reloadOnFocus);
    return () => document.removeEventListener("visibilitychange", reloadOnFocus);
  }, []);

  useEffect(() => {
    let active = true;
    invoke("getApprovedAssets", {
      search: query.search,
      channel: query.channel,
      cursor: query.cursors.at(-1)
    }).then((response) => {
      if (!Array.isArray(response?.assets)) throw new Error("Invalid gallery response.");
      if (active) setResult({ query, refresh, ...response });
    }).catch(() => {
      if (active) setError({ query, refresh });
    });
    return () => { active = false; };
  }, [query, refresh]);

  const current = result?.query === query && result?.refresh === refresh ? result : null;
  const failed = error?.query === query && error?.refresh === refresh;
  const loading = !current && !failed;
  const canGoBack = query.cursors.length > 1;

  function reload() {
    setLinkError(false);
    setQuery((previous) => ({ ...previous, cursors: [null] }));
    setRefresh((value) => value + 1);
  }

  return (
    <section className="app-shell approved-gallery" aria-labelledby="approved-assets-title" aria-busy={loading}>
      <header className="approved-gallery-heading">
        <h2 id="approved-assets-title">Approved assets</h2>
        <button type="button" className="btn" onClick={reload}>Refresh</button>
      </header>
      <form className="approved-gallery-filters" onSubmit={(event) => {
        event.preventDefault();
        setQuery((previous) => ({ ...previous, search: search.trim(), cursors: [null] }));
      }}>
        <label>Search assets
          <input className="input" type="search" placeholder="Title, issue, or project" maxLength={120}
            value={search} onChange={(event) => setSearch(event.target.value)} />
        </label>
        <label>Target channel
          <select className="select" value={query.channel} onChange={(event) => {
            const channel = event.target.value;
            setQuery((previous) => ({ ...previous, channel, cursors: [null] }));
          }}>
            <option value="">All channels</option>
            {Object.entries(CHANNELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <button type="submit" className="btn btn-primary">Search</button>
      </form>

      {loading && <p role="status">Loading approved assets…</p>}
      {failed && <p className="finding fail" role="alert">Could not load approved assets. Try Refresh or a narrower search.</p>}
      {linkError && <p className="finding warn" role="alert">Could not open the Jira issue.</p>}
      {current?.assets.length === 0 && (
        <p className="card" role="status">
          {query.search || query.channel
            ? "No approved assets match these filters on this page."
            : "No approved assets you can view were found on this page."}
        </p>
      )}
      {current?.assets.length > 0 && (
        <div className="gallery-grid">
          {current.assets.map((asset) => <AssetCard key={asset.id} asset={asset} onLinkError={() => setLinkError(true)} />)}
        </div>
      )}
      {current && (canGoBack || current.nextCursor) && (
        <nav className="approved-gallery-heading" aria-label="Asset pages">
          <button className="btn" type="button" disabled={!canGoBack} onClick={() => {
            setQuery((previous) => ({ ...previous, cursors: previous.cursors.slice(0, -1) }));
          }}>Previous</button>
          <span>Page {query.cursors.length}</span>
          <button className="btn" type="button" disabled={!current.nextCursor} onClick={() => {
            setQuery((previous) => ({ ...previous, cursors: [...previous.cursors, current.nextCursor] }));
          }}>Next</button>
        </nav>
      )}
    </section>
  );
}
