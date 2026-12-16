import { DEFAULT_BRAND_RULES } from "../contracts/types.js";
import { parseImageDimensions, samplePngDominantColors } from "./imageAnalyzer.js";
import { evaluateEvidence, validImageColors, validImageDimensions } from "./evaluateEvidence.js";

export { validImageColors, validImageDimensions };

/**
 * Runs full deterministic Brand & Legal compliance audit on a creative.
 */
export function auditCreative({
  buffer = null,
  adCopy = "",
  channel = "instagram",
  rules = DEFAULT_BRAND_RULES,
  measuredDimensions,
  sampledColorsOverride = null
}) {
  const imageHeader = buffer ? parseImageDimensions(buffer) : null;
  const dimensions = measuredDimensions === undefined ? imageHeader : measuredDimensions;
  const dims = validImageDimensions(imageHeader) && validImageDimensions(dimensions) ? dimensions : null;
  const dominantColors = validImageDimensions(imageHeader) || measuredDimensions === undefined
    ? validImageColors(sampledColorsOverride ?? (imageHeader ? samplePngDominantColors(buffer, 4) : []))
    : [];
  const findings = evaluateEvidence({ dimensions: dims, dominantColors, adCopy: adCopy ?? "", channel, rules });

  // Score calculation
  let score = 100;
  for (const f of findings) {
    if (f.status === "fail") score -= 25;
    else if (f.status === "warn" || f.status === "unavailable") score -= 10;
  }
  score = Math.max(0, Math.min(100, score));

  const passed = !findings.some((f) => f.status === "fail" || f.status === "unavailable");

  return {
    passed,
    score,
    dimensions: dims,
    dominantColors,
    findings
  };
}
