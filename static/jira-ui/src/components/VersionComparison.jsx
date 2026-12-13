import React, { useEffect, useState } from "react";

export default function VersionComparison({ versions, pins }) {
  const sorted = [...versions].sort((a, b) => a.versionNum - b.versionNum);
  const [leftNum, setLeftNum] = useState(sorted[0]?.versionNum || 1);
  const [rightNum, setRightNum] = useState(sorted[sorted.length - 1]?.versionNum || 2);
  const [mode, setMode] = useState("side-by-side");
  const [sliderPos, setSliderPos] = useState(50);

  useEffect(() => {
    if (sorted.length >= 2) {
      setLeftNum(sorted[sorted.length - 2].versionNum);
      setRightNum(sorted[sorted.length - 1].versionNum);
    }
  }, [versions.length]);

  const left = sorted.find((v) => v.versionNum === leftNum) || sorted[0];
  const right = sorted.find((v) => v.versionNum === rightNum) || sorted[sorted.length - 1];

  if (!left || !right) return null;

  const leftScore = Number(left.auditResult?.score ?? 0);
  const rightScore = Number(right.auditResult?.score ?? 0);
  const delta = rightScore - leftScore;

  const leftPins = pins.filter((p) => p.version === left.versionNum);
  const rightPins = pins.filter((p) => p.version === right.versionNum);

  const leftFailed = new Set(
    (left.auditResult?.findings || [])
      .filter((f) => f.status !== "pass")
      .map((f) => f.category)
  );
  const rightFailed = new Set(
    (right.auditResult?.findings || [])
      .filter((f) => f.status !== "pass")
      .map((f) => f.category)
  );
  const rightPassed = new Set((right.auditResult?.findings || [])
    .filter((finding) => finding.status === "pass")
    .map((finding) => finding.category));
  const fixedCategories = [...leftFailed].filter((cat) => rightPassed.has(cat) && !rightFailed.has(cat));

  return (
    <div className="card">
      <div className="compare-header">
        <div>
          <h3 className="card-title" style={{ margin: 0 }}>Version Comparison</h3>
          <div className="muted" style={{ marginTop: 2 }}>
            v{left.versionNum} ({leftScore}/100) → v{right.versionNum} ({rightScore}/100)
            {" · "}
            <strong style={{ color: delta >= 0 ? "#006644" : "#bf2600" }}>
              {delta >= 0 ? `+${delta}` : delta} pts
            </strong>
            {fixedCategories.length > 0 && ` · Fixed: ${fixedCategories.join(", ")}`}
          </div>
        </div>

        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          <select
            className="select"
            style={{ width: "auto" }}
            value={leftNum}
            onChange={(e) => setLeftNum(Number(e.target.value))}
          >
            {sorted.map((v) => (
              <option key={v.id} value={v.versionNum}>
                Left: v{v.versionNum}
              </option>
            ))}
          </select>
          <select
            className="select"
            style={{ width: "auto" }}
            value={rightNum}
            onChange={(e) => setRightNum(Number(e.target.value))}
          >
            {sorted.map((v) => (
              <option key={v.id} value={v.versionNum}>
                Right: v{v.versionNum}
              </option>
            ))}
          </select>
          <button
            type="button"
            className={`btn ${mode === "side-by-side" ? "btn-primary" : ""}`}
            onClick={() => setMode("side-by-side")}
          >
            Side-by-Side
          </button>
          <button
            type="button"
            className={`btn ${mode === "slider" ? "btn-primary" : ""}`}
            onClick={() => setMode("slider")}
          >
            Swipe Slider
          </button>
        </div>
      </div>

      {mode === "side-by-side" ? (
        <div className="compare-grid">
          <div className="compare-pane">
            <div className="compare-pane-bar">
              <span><strong>v{left.versionNum}</strong> · {left.channel}</span>
              <span className={`pill ${leftScore >= 85 ? "pill-green" : leftScore >= 60 ? "pill-amber" : "pill-red"}`}>
                {leftScore}/100
              </span>
            </div>
            {left.imageDataUrl && <img src={left.imageDataUrl} alt={`v${left.versionNum}`} />}
            <div className="muted" style={{ marginTop: 6 }}>
              Pins: {leftPins.length} ({leftPins.filter((p) => !p.resolved).length} open)
              {left.adCopy ? ` · "${left.adCopy}"` : ""}
            </div>
          </div>

          <div className="compare-pane">
            <div className="compare-pane-bar">
              <span><strong>v{right.versionNum}</strong> · {right.channel}</span>
              <span className={`pill ${rightScore >= 85 ? "pill-green" : rightScore >= 60 ? "pill-amber" : "pill-red"}`}>
                {rightScore}/100
              </span>
            </div>
            {right.imageDataUrl && <img src={right.imageDataUrl} alt={`v${right.versionNum}`} />}
            <div className="muted" style={{ marginTop: 6 }}>
              Pins: {rightPins.length} ({rightPins.filter((p) => !p.resolved).length} open)
              {right.adCopy ? ` · "${right.adCopy}"` : ""}
            </div>
          </div>
        </div>
      ) : (
        <div>
          <div className="swipe-box">
            {right.imageDataUrl && (
              <img className="swipe-img" src={right.imageDataUrl} alt={`v${right.versionNum}`} />
            )}
            {left.imageDataUrl && (
              <div
                className="swipe-layer"
                style={{ clipPath: `inset(0 ${100 - sliderPos}% 0 0)` }}
              >
                <img className="swipe-img" src={left.imageDataUrl} alt={`v${left.versionNum}`} />
              </div>
            )}
            <div className="swipe-divider" style={{ left: `${sliderPos}%` }} />
            <span className="swipe-label swipe-label-left">v{left.versionNum} ({leftScore}/100)</span>
            <span className="swipe-label swipe-label-right">v{right.versionNum} ({rightScore}/100)</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 8 }}>
            <span className="muted">v{left.versionNum}</span>
            <input
              type="range"
              min="0"
              max="100"
              value={sliderPos}
              onChange={(e) => setSliderPos(Number(e.target.value))}
              style={{ flex: 1 }}
            />
            <span className="muted">v{right.versionNum}</span>
          </div>
        </div>
      )}
    </div>
  );
}
