import React, { useState } from "react";

export default function PinCanvas({ creative, pins, onAddPin, onTogglePin }) {
  const [draftCoord, setDraftCoord] = useState(null);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleImageClick = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const xPercent = ((e.clientX - rect.left) / rect.width) * 100;
    const yPercent = ((e.clientY - rect.top) / rect.height) * 100;
    setDraftCoord({
      xPercent: Math.max(2, Math.min(98, Number(xPercent.toFixed(1)))),
      yPercent: Math.max(2, Math.min(98, Number(yPercent.toFixed(1))))
    });
  };

  const handleSavePin = async (e) => {
    e.preventDefault();
    if (!draftCoord || !comment.trim()) return;
    setSubmitting(true);
    try {
      await onAddPin({
        version: creative.versionNum,
        xPercent: draftCoord.xPercent,
        yPercent: draftCoord.yPercent,
        comment: comment.trim()
      });
      setDraftCoord(null);
      setComment("");
    } finally {
      setSubmitting(false);
    }
  };

  const visiblePins = pins.filter((p) => p.version === creative.versionNum);

  return (
    <div className="card">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <h3 className="card-title" style={{ margin: 0 }}>
          Visual Proofing Canvas (v{creative.versionNum})
        </h3>
        <span className="muted">Click anywhere on image to drop a pin</span>
      </div>

      {creative.imageDataUrl ? (
        <div className="canvas-wrap" onClick={handleImageClick}>
          <img src={creative.imageDataUrl} alt={creative.title} />
          {visiblePins.map((pin, idx) => (
            <button
              key={pin.id}
              type="button"
              className={`pin-dot ${pin.resolved ? "resolved" : ""}`}
              style={{ left: `${pin.xPercent}%`, top: `${pin.yPercent}%` }}
              title={`${pin.author}: ${pin.comment}`}
              onClick={(ev) => {
                ev.stopPropagation();
                onTogglePin(pin.id, pin.version, !pin.resolved);
              }}
            >
              {idx + 1}
            </button>
          ))}
          {draftCoord && (
            <div
              className="pin-dot"
              style={{
                left: `${draftCoord.xPercent}%`,
                top: `${draftCoord.yPercent}%`,
                background: "#0052cc"
              }}
            >
              +
            </div>
          )}
        </div>
      ) : (
        <div className="muted" style={{ padding: 20, background: "#f4f5f7", borderRadius: 6 }}>
          No image preview stored for this version.
        </div>
      )}

      {draftCoord && (
        <form onSubmit={handleSavePin} style={{ marginTop: 10, display: "flex", gap: 6 }}>
          <input
            className="input"
            placeholder={`Feedback at (${draftCoord.xPercent}%, ${draftCoord.yPercent}%)...`}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            autoFocus
          />
          <button className="btn btn-primary" type="submit" disabled={submitting}>
            {submitting ? "Saving..." : "Add Pin"}
          </button>
          <button
            className="btn"
            type="button"
            onClick={() => {
              setDraftCoord(null);
              setComment("");
            }}
          >
            Cancel
          </button>
        </form>
      )}

      <div className="pin-list">
        {visiblePins.length === 0 && (
          <div className="muted">No pins on v{creative.versionNum} yet.</div>
        )}
        {visiblePins.map((pin, idx) => (
          <div key={pin.id} className={`pin-item ${pin.resolved ? "resolved" : ""}`}>
            <div>
              <strong>#{idx + 1} {pin.author}:</strong> {pin.comment}
            </div>
            <button
              className="btn"
              type="button"
              onClick={() => onTogglePin(pin.id, pin.version, !pin.resolved)}
            >
              {pin.resolved ? "Reopen" : "Resolve"}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
