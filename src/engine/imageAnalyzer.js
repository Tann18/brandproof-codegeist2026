import zlib from "node:zlib";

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

export function parseImageDimensions(buffer) {
  if (!buffer || buffer.length < 24) return null;
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);

  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return {
      width: buf.readUInt32BE(16),
      height: buf.readUInt32BE(20),
      format: "PNG"
    };
  }

  // JPEG signature: FF D8
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < buf.length) {
      if (buf[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = buf[offset + 1];
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
        return {
          height: buf.readUInt16BE(offset + 5),
          width: buf.readUInt16BE(offset + 7),
          format: "JPEG"
        };
      }
      if (offset + 3 >= buf.length) break;
      const segLen = buf.readUInt16BE(offset + 2);
      if (segLen < 2) break;
      offset += 2 + segLen;
    }
  }

  return null;
}

/**
 * Samples dominant colors from an 8-bit RGB/RGBA PNG using Node built-in zlib.
 * Falls back cleanly to [] for unsupported/interlaced/JPEG formats.
 */
export function samplePngDominantColors(buffer, maxColors = 5) {
  try {
    const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
    const dims = parseImageDimensions(buf);
    if (!dims || dims.format !== "PNG") return [];

    const bitDepth = buf[24];
    const colorType = buf[25]; // 2 = RGB, 6 = RGBA
    const interlace = buf[28];
    if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6) || interlace !== 0) {
      return [];
    }

    const bpp = colorType === 6 ? 4 : 3;
    const idatChunks = [];
    let offset = 8;
    while (offset + 8 <= buf.length) {
      const length = buf.readUInt32BE(offset);
      const type = buf.toString("ascii", offset + 4, offset + 8);
      if (type === "IDAT") {
        idatChunks.push(buf.subarray(offset + 8, offset + 8 + length));
      } else if (type === "IEND") {
        break;
      }
      offset += 12 + length;
    }

    if (idatChunks.length === 0) return [];
    const raw = zlib.inflateSync(Buffer.concat(idatChunks));
    const stride = dims.width * bpp;
    const rowBytes = stride + 1;
    const stepY = Math.max(1, Math.floor(dims.height / 24));
    const stepX = Math.max(1, Math.floor(dims.width / 24));

    const counts = new Map();
    const prevRow = Buffer.alloc(stride);

    for (let y = 0; y < dims.height; y++) {
      const rowStart = y * rowBytes;
      if (rowStart + rowBytes > raw.length) break;
      const filterType = raw[rowStart];
      const curRow = Buffer.alloc(stride);

      for (let i = 0; i < stride; i++) {
        const x = raw[rowStart + 1 + i];
        const a = i >= bpp ? curRow[i - bpp] : 0;
        const b = prevRow[i];
        const c = i >= bpp ? prevRow[i - bpp] : 0;

        if (filterType === 0) curRow[i] = x;
        else if (filterType === 1) curRow[i] = (x + a) & 0xff;
        else if (filterType === 2) curRow[i] = (x + b) & 0xff;
        else if (filterType === 3) curRow[i] = (x + ((a + b) >> 1)) & 0xff;
        else if (filterType === 4) {
          const p = a + b - c;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - b);
          const pc = Math.abs(p - c);
          const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
          curRow[i] = (x + pr) & 0xff;
        }
      }

      if (y % stepY === 0) {
        for (let px = 0; px < dims.width; px += stepX) {
          const idx = px * bpp;
          if (bpp === 4 && curRow[idx + 3] < 128) continue;
          // Quantize slightly (nearest 8) to group near-identical compression pixels
          const r = curRow[idx] & 0xf8;
          const g = curRow[idx + 1] & 0xf8;
          const b = curRow[idx + 2] & 0xf8;
          const hex = rgbToHex(r, g, b);
          counts.set(hex, (counts.get(hex) || 0) + 1);
        }
      }

      curRow.copy(prevRow);
    }

    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, maxColors)
      .map(([hex]) => hex);
  } catch {
    return [];
  }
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
