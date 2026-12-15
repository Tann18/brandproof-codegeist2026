import { analyzeImpact } from "./analysis.js";
import { validImageColors, validImageDimensions } from "../engine/auditCreative.js";
import { contrastRatio, evaluatePaletteCompliance, normalizeHex } from "../engine/imageAnalyzer.js";
import { scanAdCopy } from "../engine/copyScanner.js";

function clamp(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function normalizeList(items, fallback = []) {
  if (!Array.isArray(items)) return [...fallback];
  return [...new Set(items.map((v) => String(v || "").trim()).filter(Boolean))];
}

function normalizeHexList(items, fallback = []) {
  if (!Array.isArray(items)) return [...fallback];
  return [...new Set(items.map(normalizeHex).filter(Boolean))];
}

/**
 * Builds a candidate BrandRules object from the live rulebook plus user-simulated overrides.
 */
export function buildProposedRules(currentRules, overrides = {}) {
  const baseContrast = currentRules?.minimumContrastRatio ?? 3.0;
  const baseDistance = currentRules?.maxColorDistance ?? 55;

  const channelSpecs = Object.fromEntries(
    Object.entries(currentRules?.channelSpecs || {}).map(([k, v]) => [k, { ...v }])
  );
  if (overrides.channelSpecs && typeof overrides.channelSpecs === "object") {
    for (const [channel, spec] of Object.entries(overrides.channelSpecs)) {
      if (spec && Number(spec.width) > 0 && Number(spec.height) > 0) {
        channelSpecs[channel] = { width: Number(spec.width), height: Number(spec.height) };
      }
    }
  }

  return {
    ...currentRules,
    approvedHexColors: normalizeHexList(overrides.approvedHexColors, currentRules?.approvedHexColors || []),
    maxColorDistance: clamp(overrides.maxColorDistance, 5, 200, baseDistance),
    minimumContrastRatio: clamp(overrides.minimumContrastRatio, 1, 21, baseContrast),
    bannedPhrases: normalizeList(overrides.bannedPhrases, currentRules?.bannedPhrases || []),
    requiredDisclaimers: normalizeList(overrides.requiredDisclaimers, currentRules?.requiredDisclaimers || []),
    channelSpecs
  };
}

function isCreativeCompliant(creative, rules) {
  const audit = creative.auditResult || {};
  const colors = validImageColors(audit.dominantColors);
  if (colors.length > 0) {
    const offBrand = evaluatePaletteCompliance(colors, rules.approvedHexColors, rules.maxColorDistance ?? 55).offBrandColors;
    if (offBrand.length > 0) return false;
    if (colors.length >= 2 && contrastRatio(colors[0], colors[1]) < (rules.minimumContrastRatio ?? 3.0)) {
      return false;
    }
  }
  const spec = rules.channelSpecs?.[creative.channel];
  if (validImageDimensions(audit.dimensions) && spec) {
    if (audit.dimensions.width !== spec.width || audit.dimensions.height !== spec.height) {
      return false;
    }
  }
  if (typeof creative.adCopy === "string") {
    const copyFindings = scanAdCopy(creative.adCopy, rules);
    if (copyFindings.some((f) => f.status === "fail")) return false;
  }
  return true;
}

function summarizePortfolio(creatives, rules, campaigns) {
  let compliant = 0;
  let nonCompliant = 0;
  const atRiskCampaigns = new Set();

  for (const creative of creatives) {
    if (isCreativeCompliant(creative, rules)) {
      compliant += 1;
    } else {
      nonCompliant += 1;
      const camp = campaigns?.[creative.issueKey];
      if (camp) atRiskCampaigns.add(camp);
    }
  }

  return {
    totalCreatives: creatives.length,
    compliantCreatives: compliant,
    nonCompliantCreatives: nonCompliant,
    campaignsAtRisk: atRiskCampaigns.size
  };
}

/**
 * Simulates a proposed set of guideline changes against saved creatives without
 * mutating Confluence, Forge SQL, or Jira approvals.
 */
export function simulateGuidelineChange({ currentRules, proposedOverrides = {}, creatives = [], campaigns = {} }) {
  const proposedRules = buildProposedRules(currentRules, proposedOverrides);
  const impact = analyzeImpact({
    previous: currentRules,
    current: proposedRules,
    creatives,
    campaigns
  });

  const currentSummary = summarizePortfolio(creatives, currentRules, campaigns);
  const proposedSummary = summarizePortfolio(creatives, proposedRules, campaigns);
  const estimatedReworkHours = Number(
    (impact.counts.affectedCreatives * 1.5 + impact.counts.approvedRequiringReview * 0.5).toFixed(1)
  );

  return {
    proposedRules,
    changes: impact.changes,
    counts: impact.counts,
    items: impact.items,
    comparison: {
      current: {
        ...currentSummary,
        approvalsRequiringReview: 0,
        estimatedReworkHours: 0
      },
      proposed: {
        ...proposedSummary,
        approvalsRequiringReview: impact.counts.approvedRequiringReview,
        estimatedReworkHours
      }
    }
  };
}
