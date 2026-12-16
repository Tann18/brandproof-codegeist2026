import { contrastRatio, evaluatePaletteCompliance, normalizeHex } from "./colorMath.js";
import { scanAdCopy } from "./copyScanner.js";

export function validImageDimensions(dimensions) {
  return Number.isSafeInteger(dimensions?.width) && dimensions.width > 0 &&
    Number.isSafeInteger(dimensions?.height) && dimensions.height > 0 &&
    ["PNG", "JPEG"].includes(dimensions.format);
}

export function validImageColors(colors) {
  if (!Array.isArray(colors) || colors.length === 0 || colors.length > 5) return [];
  const normalized = colors.map(normalizeHex);
  return normalized.every(Boolean) ? [...new Set(normalized)] : [];
}

export function evaluateEvidence({ dimensions: dims, dominantColors, adCopy, channel, rules }) {
  const findings = [];
  const targetSpec = rules.channelSpecs?.[channel.toLowerCase()] || null;

  // 1. Dimension & Aspect Ratio check
  if (dims && targetSpec) {
    if (dims.width === targetSpec.width && dims.height === targetSpec.height) {
      findings.push({
        status: "pass",
        category: "dimensions",
        message: `Dimensions ${dims.width}×${dims.height} (${dims.format}) match ${channel} spec.`
      });
    } else {
      const targetRatio = targetSpec.width / targetSpec.height;
      const actualRatio = dims.width / dims.height;
      const ratioDiff = Math.abs(targetRatio - actualRatio);
      findings.push({
        status: ratioDiff < 0.08 ? "warn" : "fail",
        category: "dimensions",
        message: `Image is ${dims.width}×${dims.height}; ${channel} spec requires ${targetSpec.width}×${targetSpec.height}.`,
        detail: ratioDiff < 0.08 ? "Aspect ratio matches, but resolution differs." : "Incorrect aspect ratio for target channel."
      });
    }
  } else {
    findings.push({
      status: "unavailable",
      category: "dimensions",
      message: dims ? "No image dimensions are defined for this channel." : "Image dimensions are unavailable. Select a valid PNG or JPEG and run a new audit."
    });
  }

  // 2. Dominant Brand Color & Contrast check

  if (dominantColors.length > 0) {
    const { offBrandColors } = evaluatePaletteCompliance(
      dominantColors,
      rules.approvedHexColors,
      rules.maxColorDistance ?? 55
    );

    if (offBrandColors.length === 0) {
      findings.push({
        status: "pass",
        category: "color",
        message: `All sampled colors (${dominantColors.join(", ")}) match approved brand palette.`
      });
    } else {
      const first = offBrandColors[0];
      findings.push({
        status: "fail",
        category: "color",
        message: `Off-brand color ${first.sampled} detected (nearest brand color: ${first.nearestApproved}, distance ${first.distance}).`,
        detail: `${offBrandColors.length} sampled color(s) exceed brand palette tolerance.`
      });
    }

    if (dominantColors.length >= 2) {
      const ratio = contrastRatio(dominantColors[0], dominantColors[1]);
      const minimumContrastRatio = rules.minimumContrastRatio ?? 3.0;
      if (ratio < minimumContrastRatio) {
        findings.push({
          status: "warn",
          category: "contrast",
          message: `Low contrast (${ratio}:1) between primary colors ${dominantColors[0]} and ${dominantColors[1]}; the rulebook requires ${minimumContrastRatio}:1.`,
          detail: "Increase the contrast between the primary colors to meet the configured minimum."
        });
      } else {
        findings.push({
          status: "pass",
          category: "contrast",
          message: `Color contrast ratio ${ratio}:1 meets the ${minimumContrastRatio}:1 rulebook threshold.`
        });
      }
    }
  } else findings.push({ status: "unavailable", category: "color", message: "No valid image colors are available to check the brand palette." });
  if (dominantColors.length < 2) {
    findings.push({ status: "unavailable", category: "contrast", message: "Contrast requires at least two distinct measured colors." });
  }

  // 3. Ad Copy & Legal Disclaimer check
  if (typeof adCopy === "string") {
    findings.push(...scanAdCopy(adCopy, rules));
  } else {
    findings.push({ status: "unavailable", category: "copy", message: "Saved ad copy is unavailable." });
  }

  return findings;
}
