import { normalizeHex } from "../engine/colorMath.js";
import { compareChangedFindings, creativeImpactStatus, evaluateSavedCreative } from "./evidence.js";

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
      if (spec && [spec.width, spec.height].every((value) => Number.isSafeInteger(Number(value)) && Number(value) > 0)) {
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

function diffGuidelines(previous, current) {
  if (!previous || !current) return [];
  const changes = [];
  const add = (key, label, before, after) => {
    if (JSON.stringify(before) !== JSON.stringify(after)) changes.push({ key, label, before, after });
  };
  const sorted = (values) => [...(values || [])].sort();
  add("colors", "Approved brand colors", sorted(previous.approvedHexColors), sorted(current.approvedHexColors));
  add("maxColorDistance", "Brand color tolerance", previous.maxColorDistance ?? 55, current.maxColorDistance ?? 55);
  add("bannedPhrases", "Banned legal phrases", sorted(previous.bannedPhrases), sorted(current.bannedPhrases));
  add("disclaimers", "Required disclaimers", sorted(previous.requiredDisclaimers), sorted(current.requiredDisclaimers));
  add("contrast", "Minimum contrast", previous.minimumContrastRatio ?? 3, current.minimumContrastRatio ?? 3);
  for (const channel of new Set([...Object.keys(previous.channelSpecs || {}), ...Object.keys(current.channelSpecs || {})])) {
    add(`dimensions:${channel}`, `${channel} dimensions`, previous.channelSpecs?.[channel] ?? null, current.channelSpecs?.[channel] ?? null);
  }
  return changes;
}

function summarizePortfolio(evaluated, side, campaigns) {
  const summary = { totalCreatives: evaluated.length, compliantCreatives: 0, nonCompliantCreatives: 0,
    warningCreatives: 0, insufficientEvidence: 0, campaignsAtRisk: 0 };
  const atRiskCampaigns = new Set();
  for (const { creative, [side]: findings } of evaluated) {
    const unavailable = findings.some(({ status }) => status === "unavailable");
    const failed = findings.some(({ status }) => status === "fail");
    if (unavailable) summary.insufficientEvidence += 1;
    if (failed) summary.nonCompliantCreatives += 1;
    if (!unavailable && !failed) summary.compliantCreatives += 1;
    if (findings.some(({ status }) => status === "warn")) summary.warningCreatives += 1;
    if ((unavailable || failed) && campaigns?.[creative.issueKey]) atRiskCampaigns.add(campaigns[creative.issueKey]);
  }
  summary.campaignsAtRisk = atRiskCampaigns.size;
  return summary;
}

/**
 * Simulates a proposed set of guideline changes against saved creatives without
 * mutating Confluence, Forge SQL, or Jira approvals. Runs in both Node and Browser.
 */
export function simulateGuidelineChange({ currentRules, proposedOverrides = {}, creatives = [], campaigns = {} }) {
  const proposedRules = buildProposedRules(currentRules, proposedOverrides);
  const changes = diffGuidelines(currentRules, proposedRules);

  const evaluated = creatives.map((creative) => ({
    creative,
    before: evaluateSavedCreative(creative, currentRules),
    after: changes.length ? evaluateSavedCreative(creative, proposedRules) : null
  })).map((entry) => ({ ...entry, after: entry.after || entry.before }));
  const items = evaluated.map(({ creative, before, after }) => {
    const campaign = campaigns?.[creative.issueKey] || null;
    const impacts = compareChangedFindings(changes, creative.channel, before, after);
    const manual = after.some((entry) => entry.status === "unavailable");
    const worsened = impacts.some((entry) => entry.worsened);
    const status = creativeImpactStatus({
      manual, affected: worsened,
      priorFailure: before.some((finding) => finding.status === "fail"),
      newFailure: impacts.some((entry) => entry.worsened && entry.after.status === "fail")
    });
    return {
      issueKey: creative.issueKey,
      projectKey: creative.projectKey || creative.issueKey.split("-")[0],
      versionNum: creative.versionNum,
      title: creative.title,
      channel: creative.channel,
      score: creative.auditResult?.score ?? null,
      campaign,
      brandApproved: creative.brandApproved,
      legalApproved: creative.legalApproved,
      status,
      affected: worsened,
      requiresReview: worsened && creative.brandApproved && creative.legalApproved,
      unavailable: after.filter((entry) => entry.status === "unavailable"),
      impacts: impacts.filter((entry) => entry.worsened || entry.manual)
    };
  });

  const counts = {
    affectedCreatives: items.filter((item) => item.affected).length,
    affectedCampaigns: new Set(items.filter((item) => item.affected && item.campaign).map((item) => item.campaign)).size,
    approvedRequiringReview: items.filter((item) => item.requiresReview).length,
    unaffectedCreatives: items.filter((item) => item.status === "unaffected").length,
    manualReview: items.filter((item) => item.status === "manual-review").length,
    alreadyNonCompliant: items.filter((item) => item.status === "already-noncompliant").length
  };

  const currentSummary = summarizePortfolio(evaluated, "before", campaigns);
  const proposedSummary = summarizePortfolio(evaluated, "after", campaigns);
  const estimatedReworkHours = Number(
    (counts.affectedCreatives * 1.5 + counts.approvedRequiringReview * 0.5).toFixed(1)
  );

  return {
    proposedRules,
    changes,
    counts,
    items,
    comparison: {
      current: {
        ...currentSummary,
        approvalsRequiringReview: 0,
        estimatedReworkHours: 0
      },
      proposed: {
        ...proposedSummary,
        approvalsRequiringReview: counts.approvedRequiringReview,
        estimatedReworkHours
      }
    }
  };
}
