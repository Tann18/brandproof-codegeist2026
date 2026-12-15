import { ruleSignature } from "../confluence/ruleSignature.js";
import { FALLBACK_SOURCE_TITLE } from "../confluence/ruleParser.js";
import { validImageColors, validImageDimensions } from "../engine/auditCreative.js";
import { contrastRatio, evaluatePaletteCompliance } from "../engine/imageAnalyzer.js";
import { scanAdCopy } from "../engine/copyScanner.js";

export function isLiveRulebook(rules) {
  return Boolean(rules?.sourcePageTitle && rules.sourcePageTitle !== FALLBACK_SOURCE_TITLE);
}

export function advanceRulebookSnapshot(existing, rules, changedAt = new Date().toISOString()) {
  if (!isLiveRulebook(rules) || existing && ruleSignature(existing.current) === ruleSignature(rules)) {
    return { snapshot: existing, changed: false };
  }
  return { snapshot: { previous: existing?.current || null, current: rules, changedAt }, changed: true };
}

export function changedGuidelines(previous, current) {
  if (!previous || !current) return [];
  const changes = [];
  const add = (key, label, before, after) => {
    if (JSON.stringify(before) !== JSON.stringify(after)) changes.push({ key, label, before, after });
  };
  const sorted = (values) => [...(values || [])].sort();
  add("colors", "Approved brand colors", sorted(previous.approvedHexColors), sorted(current.approvedHexColors));
  add("bannedPhrases", "Banned legal phrases", sorted(previous.bannedPhrases), sorted(current.bannedPhrases));
  add("disclaimers", "Required disclaimers", sorted(previous.requiredDisclaimers), sorted(current.requiredDisclaimers));
  add("contrast", "Minimum contrast", previous.minimumContrastRatio, current.minimumContrastRatio);
  for (const channel of new Set([...Object.keys(previous.channelSpecs || {}), ...Object.keys(current.channelSpecs || {})])) {
    add(`dimensions:${channel}`, `${channel} dimensions`, previous.channelSpecs?.[channel] ?? null, current.channelSpecs?.[channel] ?? null);
  }
  return changes;
}

function check(creative, rules, key) {
  const audit = creative.auditResult || {};
  if (key === "colors") {
    const colors = validImageColors(audit.dominantColors);
    if (!colors.length) return { status: "unavailable", reason: "Saved color samples are unavailable." };
    const offBrand = evaluatePaletteCompliance(colors, rules.approvedHexColors, rules.maxColorDistance ?? 55).offBrandColors;
    return offBrand.length ? { status: "fail", reason: `${offBrand.length} sampled color(s) exceed the approved palette; first: ${offBrand[0].sampled}.` } : { status: "pass", reason: "Saved colors match the approved palette." };
  }
  if (key === "contrast") {
    const colors = validImageColors(audit.dominantColors);
    if (colors.length < 2) return { status: "unavailable", reason: "Two saved color samples are required for contrast." };
    const ratio = contrastRatio(colors[0], colors[1]);
    return { status: ratio < rules.minimumContrastRatio ? "warn" : "pass", reason: `Saved color contrast is ${ratio}:1; required minimum is ${rules.minimumContrastRatio}:1.` };
  }
  if (key.startsWith("dimensions:")) {
    const channel = key.slice(11);
    if (creative.channel !== channel) return { status: "irrelevant", reason: "Different target channel." };
    const dimensions = audit.dimensions;
    const spec = rules.channelSpecs?.[channel];
    if (!validImageDimensions(dimensions) || !spec) return { status: "unavailable", reason: "Saved image dimensions or channel specification are unavailable." };
    const exact = dimensions.width === spec.width && dimensions.height === spec.height;
    const near = Math.abs(dimensions.width / dimensions.height - spec.width / spec.height) < 0.08;
    return { status: exact ? "pass" : near ? "warn" : "fail", reason: `Saved image is ${dimensions.width}×${dimensions.height}; ${channel} requires ${spec.width}×${spec.height}.` };
  }
  if (key === "bannedPhrases" || key === "disclaimers") {
    if (typeof creative.adCopy !== "string") return { status: "unavailable", reason: "Saved ad copy is unavailable." };
    const category = key === "bannedPhrases" ? "copy" : "disclaimer";
    const finding = scanAdCopy(creative.adCopy, rules).find((item) => item.category === category);
    return { status: finding?.status || "pass", reason: finding?.message || "No promotional disclaimer is required for the saved copy." };
  }
  return { status: "unavailable", reason: "Unsupported guideline change." };
}

export function analyzeImpact({ previous, current, creatives, campaigns = {} }) {
  const changes = changedGuidelines(previous, current);
  const items = (previous ? creatives : []).map((creative) => {
    const campaign = campaigns[creative.issueKey] || null;
    const impacts = changes.map((change) => {
      const before = check(creative, previous, change.key);
      const after = check(creative, current, change.key);
      const manual = before.status === "unavailable" || after.status === "unavailable";
      const worsened = !manual && before.status !== "irrelevant" &&
        ((before.status === "pass" && ["warn", "fail"].includes(after.status)) ||
          (before.status === "warn" && after.status === "fail"));
      return { guideline: change.key, label: change.label, before, after, manual, worsened };
    }).filter((entry) => entry.before.status !== "irrelevant");
    const manual = impacts.some((entry) => entry.manual);
    const worsened = impacts.some((entry) => entry.worsened);
    const priorFailures = ["colors", "contrast", "bannedPhrases", "disclaimers", `dimensions:${creative.channel}`]
      .some((key) => check(creative, previous, key).status === "fail");
    const status = manual ? "manual-review" : priorFailures ? "already-noncompliant" : worsened ? "newly-noncompliant" : "unaffected";
    return {
      issueKey: creative.issueKey, projectKey: creative.projectKey || creative.issueKey.split("-")[0], versionNum: creative.versionNum, title: creative.title,
      channel: creative.channel, score: creative.auditResult?.score ?? null,
      campaign, brandApproved: creative.brandApproved, legalApproved: creative.legalApproved,
      status, affected: worsened, requiresReview: worsened && creative.brandApproved && creative.legalApproved,
      dependencies: impacts,
      impacts: impacts.filter((entry) => entry.worsened || entry.manual)
    };
  });
  return {
    baseline: !previous, signature: current ? ruleSignature(current) : null, changes,
    items,
    counts: {
      affectedCreatives: items.filter((item) => item.affected).length,
      affectedCampaigns: new Set(items.filter((item) => item.affected && item.campaign).map((item) => item.campaign)).size,
      approvedRequiringReview: items.filter((item) => item.requiresReview).length,
      unaffectedCreatives: items.filter((item) => item.status === "unaffected").length,
      manualReview: items.filter((item) => item.status === "manual-review").length,
      alreadyNonCompliant: items.filter((item) => item.status === "already-noncompliant").length
    }
  };
}
