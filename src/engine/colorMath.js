export function normalizeHex(hex) {
  if (!hex || typeof hex !== "string") return null;
  const clean = hex.trim().replace(/^#/, "").toUpperCase();
  if (/^[0-9A-F]{3}$/.test(clean)) {
    return `#${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`;
  }
  if (/^[0-9A-F]{6}$/.test(clean)) {
    return `#${clean}`;
  }
  return null;
}

export function hexToRgb(hex) {
  const norm = normalizeHex(hex);
  if (!norm) return null;
  return {
    r: parseInt(norm.slice(1, 3), 16),
    g: parseInt(norm.slice(3, 5), 16),
    b: parseInt(norm.slice(5, 7), 16)
  };
}

export function rgbToHex(r, g, b) {
  const clamp = (n) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    "#" +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, "0").toUpperCase())
      .join("")
  );
}

/**
 * Perceptually weighted RGB distance ("redmean" approximation).
 * Returns 0 for identical colors; ~765 max for black vs white.
 */
export function colorDistance(hexA, hexB) {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  if (!a || !b) return Infinity;
  const rMean = (a.r + b.r) / 2;
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  return Math.sqrt(
    (2 + rMean / 256) * dr * dr +
      4 * dg * dg +
      (2 + (255 - rMean) / 256) * db * db
  );
}

function relativeLuminance({ r, g, b }) {
  const toLinear = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function contrastRatio(hexA, hexB) {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  if (!a || !b) return 1;
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  const bright = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return Number(((bright + 0.05) / (dark + 0.05)).toFixed(2));
}

export function evaluatePaletteCompliance(sampledColors, approvedHexColors, maxDistance = 55) {
  if (!sampledColors || sampledColors.length === 0) {
    return { offBrandColors: [], nearestMatches: [] };
  }

  const normalizedApproved = (approvedHexColors || [])
    .map(normalizeHex)
    .filter(Boolean);

  const offBrandColors = [];
  const nearestMatches = [];

  for (const hex of sampledColors) {
    let bestHex = null;
    let bestDist = Infinity;
    for (const approved of normalizedApproved) {
      const d = colorDistance(hex, approved);
      if (d < bestDist) {
        bestDist = d;
        bestHex = approved;
      }
    }
    nearestMatches.push({ sampled: hex, nearestApproved: bestHex, distance: Math.round(bestDist) });
    if (bestDist > maxDistance) {
      offBrandColors.push({ sampled: hex, nearestApproved: bestHex, distance: Math.round(bestDist) });
    }
  }

  return { offBrandColors, nearestMatches };
}
