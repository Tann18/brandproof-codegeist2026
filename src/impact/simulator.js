import { contrastRatio, evaluatePaletteCompliance, normalizeHex } from "../engine/colorMath.js";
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

function validColors(colors) {
  return Array.isArray(colors) ? colors.map(normalizeHex).filter(Boolean) : [];
}

function validDimensions(dims) {
  return Boolean(
    dims &&
      Number.isInteger(dims.width) &&
      dims.width > 0 &&
      Number.isInteger(dims.height) &&
      dims.height > 0
  );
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

function checkRule(creative, rules, key) {
  const audit = creative.auditResult || {};
  if (key === "colors" || key === "maxColorDistance") {
    const colors = validColors(audit.dominantColors);
    if (!colors.length) return { status: "unavailable", reason: "Saved color samples are unavailable." };
    const offBrand = evaluatePaletteCompliance(colors, rules.approvedHexColors, rules.maxColorDistance ?? 55).offBrandColors;
    return offBrand.length
      ? { status: "fail", reason: `${offBrand.length} sampled color(s) exceed palette tolerance; first: ${offBrand[0].sampled}.` }
      : { status: "pass", reason: "Saved colors match the approved palette." };
  }
  if (key === "contrast") {
    const colors = validColors(audit.dominantColors);
    if (colors.length < 2) return { status: "unavailable", reason: "Two saved color samples are required for contrast." };
    const ratio = contrastRatio(colors[0], colors[1]);
    return {
      status: ratio < (rules.minimumContrastRatio ?? 3) ? "warn" : "pass",
      reason: `Saved color contrast is ${ratio}:1; simulated minimum is ${rules.minimumContrastRatio ?? 3}:1.`
    };
  }
  if (key.startsWith("dimensions:")) {
    const channel = key.slice(11);
    if (creative.channel !== channel) return { status: "irrelevant", reason: "Different target channel." };
    const dimensions = audit.dimensions;
    const spec = rules.channelSpecs?.[channel];
    if (!validDimensions(dimensions) || !spec) {
      return { status: "unavailable", reason: "Saved image dimensions or channel specification are unavailable." };
    }
    const exact = dimensions.width === spec.width && dimensions.height === spec.height;
    const near = Math.abs(dimensions.width / dimensions.height - spec.width / spec.height) < 0.08;
    return {
      status: exact ? "pass" : near ? "warn" : "fail",
      reason: `Saved image is ${dimensions.width}×${dimensions.height}; ${channel} requires ${spec.width}×${spec.height}.`
    };
  }
  if (key === "bannedPhrases" || key === "disclaimers") {
    if (typeof creative.adCopy !== "string") return { status: "unavailable", reason: "Saved ad copy is unavailable." };
    const category = key === "bannedPhrases" ? "copy" : "disclaimer";
    const finding = scanAdCopy(creative.adCopy, rules).find((item) => item.category === category);
    return { status: finding?.status || "pass", reason: finding?.message || "No promotional disclaimer is required for the saved copy." };
  }
  return { status: "unavailable", reason: "Unsupported guideline change." };
}

function isCreativeCompliant(creative, rules) {
  const audit = creative.auditResult || {};
  const colors = validColors(audit.dominantColors);
  if (colors.length > 0) {
    const offBrand = evaluatePaletteCompliance(colors, rules.approvedHexColors, rules.maxColorDistance ?? 55).offBrandColors;
    if (offBrand.length > 0) return false;
    if (colors.length >= 2 && contrastRatio(colors[0], colors[1]) < (rules.minimumContrastRatio ?? 3.0)) {
      return false;
    }
  }
  const spec = rules.channelSpecs?.[creative.channel];
  if (validDimensions(audit.dimensions) && spec) {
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
 * mutating Confluence, Forge SQL, or Jira approvals. Runs in both Node and Browser.
 */
export function simulateGuidelineChange({ currentRules, proposedOverrides = {}, creatives = [], campaigns = {} }) {
  const proposedRules = buildProposedRules(currentRules, proposedOverrides);
  const changes = diffGuidelines(currentRules, proposedRules);

  const items = creatives.map((creative) => {
    const campaign = campaigns?.[creative.issueKey] || null;
    const impacts = changes
      .map((change) => {
        const before = checkRule(creative, currentRules, change.key);
        const after = checkRule(creative, proposedRules, change.key);
        const manual = before.status === "unavailable" || after.status === "unavailable";
        const worsened =
          !manual &&
          before.status !== "irrelevant" &&
          ((before.status === "pass" && ["warn", "fail"].includes(after.status)) ||
            (before.status === "warn" && after.status === "fail"));
        return { guideline: change.key, label: change.label, before, after, manual, worsened };
      })
      .filter((entry) => entry.before.status !== "irrelevant");

    const manual = impacts.some((entry) => entry.manual);
    const worsened = impacts.some((entry) => entry.worsened);
    const priorFailures = ["colors", "contrast", "bannedPhrases", "disclaimers", `dimensions:${creative.channel}`]
      .some((key) => checkRule(creative, currentRules, key).status === "fail");
    const status = manual ? "manual-review" : priorFailures ? "already-noncompliant" : worsened ? "newly-noncompliant" : "unaffected";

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

  const currentSummary = summarizePortfolio(creatives, currentRules, campaigns);
  const proposedSummary = summarizePortfolio(creatives, proposedRules, campaigns);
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
