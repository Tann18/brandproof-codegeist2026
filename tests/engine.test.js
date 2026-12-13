import test from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import {
  colorDistance,
  contrastRatio,
  parseImageDimensions,
  samplePngDominantColors
} from "../src/engine/imageAnalyzer.js";
import { scanAdCopy } from "../src/engine/copyScanner.js";
import { auditCreative } from "../src/engine/auditCreative.js";
import { DEFAULT_BRAND_RULES } from "../src/contracts/types.js";

/** Helper: builds a minimal valid 8-bit RGB PNG buffer of solid color */
function makeSolidPng(width, height, [r, g, b]) {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const typeBuf = Buffer.from(type, "ascii");
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(data.length, 0);
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
  };

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const rowSize = 1 + width * 3;
  const raw = Buffer.alloc(rowSize * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * rowSize;
    raw[rowStart] = 0; // no filter
    for (let x = 0; x < width; x++) {
      const idx = rowStart + 1 + x * 3;
      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
    }
  }
  const idat = zlib.deflateSync(raw);
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([sig, chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", Buffer.alloc(0))]);
}

test("parseImageDimensions reads PNG dimensions accurately", () => {
  const png = makeSolidPng(1080, 1080, [0, 82, 204]);
  const dims = parseImageDimensions(png);
  assert.deepEqual(dims, { width: 1080, height: 1080, format: "PNG" });
});

test("samplePngDominantColors extracts quantized brand color", () => {
  const png = makeSolidPng(64, 64, [0, 82, 204]); // #0052CC -> quantized nearest 8: #0050C8
  const colors = samplePngDominantColors(png, 3);
  assert.equal(colors.length, 1);
  assert.ok(colorDistance(colors[0], "#0052CC") < 10);
});

test("contrastRatio computes WCAG contrast correctly", () => {
  assert.equal(contrastRatio("#FFFFFF", "#000000"), 21);
  assert.ok(contrastRatio("#0052CC", "#FFFFFF") > 6);
});

test("scanAdCopy catches banned claims and missing promotional disclaimers", () => {
  const bad = scanAdCopy("Get 50% off today — 100% guaranteed results!", DEFAULT_BRAND_RULES);
  assert.ok(bad.some((f) => f.status === "fail" && f.category === "copy"));
  assert.ok(bad.some((f) => f.status === "fail" && f.category === "disclaimer"));

  const good = scanAdCopy("Save 20% on your annual plan. Terms apply.", DEFAULT_BRAND_RULES);
  assert.equal(good.some((f) => f.status === "fail"), false);
});

test("scanAdCopy normalizes newlines, multiple spaces, and curly apostrophes", () => {
  const rules = {
    ...DEFAULT_BRAND_RULES,
    bannedPhrases: ["super cheap", "don't miss out"],
    requiredDisclaimers: ["terms apply"]
  };
  const multiline = scanAdCopy("Get this super\n  cheap deal — don’t miss out!", rules);
  assert.ok(multiline.some((f) => f.status === "fail" && f.category === "copy" && f.message.includes("super cheap")));
  assert.ok(multiline.some((f) => f.status === "fail" && f.category === "copy" && f.message.includes("don't miss out")));

  const validMultiline = scanAdCopy("Save 10% today.\nTerms   apply.", rules);
  assert.equal(validMultiline.some((f) => f.status === "fail"), false);
});

test("auditCreative passes compliant Instagram PNG and fails off-brand creative", () => {
  const compliantPng = makeSolidPng(1080, 1080, [0, 82, 204]);
  const passReport = auditCreative({
    buffer: compliantPng,
    sampledColorsOverride: ["#0052CC", "#FFFFFF"],
    adCopy: "Launch faster with BrandProof. Terms apply.",
    channel: "instagram",
    rules: DEFAULT_BRAND_RULES
  });
  assert.equal(passReport.passed, true);
  assert.equal(passReport.score, 100);

  const offBrandPng = makeSolidPng(800, 600, [255, 0, 255]);
  const failReport = auditCreative({
    buffer: offBrandPng,
    adCopy: "Free forever! 100% guaranteed!",
    channel: "instagram",
    rules: DEFAULT_BRAND_RULES
  });
  assert.equal(failReport.passed, false);
  assert.ok(failReport.score < 50);
});

test("creative audits block missing or malformed browser measurements and label unavailable checks", () => {
  const buffer = makeSolidPng(1080, 1080, [0, 82, 204]);
  const colors = ["#0052CC", "#FFFFFF"];
  const dimensions = { width: 1080, height: 1080, format: "PNG" };
  for (const [report, categories] of [
    [auditCreative({ measuredDimensions: dimensions, sampledColorsOverride: colors }), ["dimensions", "color", "contrast"]],
    [auditCreative({ buffer, measuredDimensions: { ...dimensions, width: -1 }, sampledColorsOverride: colors }), ["dimensions"]],
    [auditCreative({ buffer, measuredDimensions: dimensions, sampledColorsOverride: ["invalid"] }), ["color", "contrast"]],
    [auditCreative({ buffer, measuredDimensions: dimensions, sampledColorsOverride: [colors[0]] }), ["contrast"]]
  ]) {
    assert.equal(report.passed, false);
    assert.deepEqual(report.findings.filter(({ status }) => status === "unavailable").map(({ category }) => category), categories);
  }
});
