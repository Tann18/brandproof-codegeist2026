import { ruleSignature } from "../confluence/ruleSignature.js";
import { FALLBACK_SOURCE_TITLE } from "../confluence/ruleParser.js";
import { compareChangedFindings, creativeImpactStatus, evaluateSavedCreative } from "./evidence.js";

export function isLiveRulebook(rules) {
  return Boolean(rules?.sourcePageTitle && rules.sourcePageTitle !== FALLBACK_SOURCE_TITLE);
}

export function advanceRulebookSnapshot(existing, rules, changedAt = new Date().toISOString()) {
  if (!isLiveRulebook(rules) || existing && ruleSignature(existing.current) === ruleSignature(rules)) {
    return { snapshot: existing, changed: false };
  }
  return { snapshot: { previous: existing?.current || null, current: rules, changedAt }, changed: true };
}

export function baselineRulebookSnapshot(rules, changedAt = new Date().toISOString()) {
  if (!isLiveRulebook(rules)) return null;
  return { previous: null, current: rules, changedAt };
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

export function analyzeImpact({ previous, current, creatives, campaigns = {} }) {
  const changes = changedGuidelines(previous, current);
  const items = (previous ? creatives : []).map((creative) => {
    const campaign = campaigns[creative.issueKey] || null;
    const before = evaluateSavedCreative(creative, previous);
    const after = evaluateSavedCreative(creative, current);
    const impacts = compareChangedFindings(changes, creative.channel, before, after);
    const manual = impacts.some((entry) => entry.manual);
    const worsened = impacts.some((entry) => entry.worsened);
    const status = creativeImpactStatus({
      manual, affected: worsened,
      priorFailure: before.some((finding) => finding.status === "fail"),
      newFailure: impacts.some((entry) => entry.worsened && entry.after.status === "fail")
    });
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
    creativesChecked: previous ? items.length : 0,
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
