import test from "node:test";
import assert from "node:assert/strict";
import { advanceRulebookSnapshot, analyzeImpact, baselineRulebookSnapshot, changedGuidelines, isLiveRulebook } from "../src/impact/analysis.js";
import { FALLBACK_SOURCE_TITLE } from "../src/confluence/ruleParser.js";
import { describeGuidelineChange, formatSnapshotDate, REMEDIATION_LIMIT, selectRemediationTask, visibleImpactItems } from "../src/impact/presentation.js";
import { simulateGuidelineChange } from "../src/impact/simulator.js";
import { proposedRemediations } from "../src/impact/remediation.js";
import { createRovoActionHandler } from "../src/rovo/index.js";

const original = {
  approvedHexColors: ["#0052CC", "#FFFFFF"], maxColorDistance: 55,
  channelSpecs: { instagram: { width: 1080, height: 1080 }, linkedin: { width: 1200, height: 628 } },
  bannedPhrases: ["miracle cure"], requiredDisclaimers: ["Terms apply"],
  minimumContrastRatio: 1, sourcePageTitle: "Brand & Ad Guidelines"
};
const creative = (overrides = {}) => ({
  issueKey: "KAN-1", versionNum: 3, title: "Holiday", channel: "instagram",
  adCopy: "Save 20% today. Terms apply.", brandApproved: true, legalApproved: true,
  auditResult: { score: 100, passed: true, dimensions: { width: 1080, height: 1080, format: "PNG" },
    dominantColors: ["#0052CC", "#FFFFFF"], findings: [] }, ...overrides
});

test("live baseline does not invent impact counts; fallback is not live", () => {
  assert.equal(isLiveRulebook(original), true);
  assert.equal(isLiveRulebook({ ...original, sourcePageTitle: "DEFAULT FALLBACK — not verified against live company guidelines" }), false);
  const report = analyzeImpact({ previous: null, current: original, creatives: [creative()] });
  assert.equal(report.baseline, true);
  assert.equal(report.items.length, 0);
  assert.equal(report.counts.unaffectedCreatives, 0);
});

test("detects each supported guideline field and ignores reordered lists", () => {
  const next = { ...original, approvedHexColors: ["#FFFFFF", "#172B4D"],
    channelSpecs: { ...original.channelSpecs, instagram: { width: 1200, height: 1200 } },
    bannedPhrases: ["miracle cure", "save 20%"], requiredDisclaimers: ["New terms apply"], minimumContrastRatio: 4.5 };
  assert.deepEqual(changedGuidelines(original, next).map((change) => change.key).sort(),
    ["colors", "dimensions:instagram", "bannedPhrases", "disclaimers", "contrast"].sort());
  assert.equal(changedGuidelines(original, { ...original, approvedHexColors: [...original.approvedHexColors].reverse() }).length, 0);
});

test("flags new color, phrase and disclaimer failures with approved review status", () => {
  const next = { ...original, approvedHexColors: ["#FFFFFF"], bannedPhrases: ["save 20%"], requiredDisclaimers: ["New terms apply"] };
  const report = analyzeImpact({ previous: original, current: next, creatives: [creative()], campaigns: { "KAN-1": "campaign-holiday" } });
  assert.equal(report.counts.affectedCreatives, 1);
  assert.equal(report.counts.affectedCampaigns, 1);
  assert.equal(report.counts.approvedRequiringReview, 1);
  assert.equal(report.items[0].status, "newly-noncompliant");
  assert.deepEqual(report.items[0].impacts.map((item) => item.guideline).sort(), ["colors", "bannedPhrases", "disclaimers"].sort());
});

test("contrast and dimensions changes distinguish affected and unaffected channels", () => {
  const previous = { ...original, approvedHexColors: [...original.approvedHexColors, "#000000"] };
  const next = { ...previous, minimumContrastRatio: 10,
    channelSpecs: { ...original.channelSpecs, instagram: { width: 1200, height: 628 } } };
  const unaffected = creative({ issueKey: "KAN-2", channel: "linkedin", auditResult: {
    score: 100, passed: true, findings: [], dimensions: { width: 1200, height: 628, format: "PNG" }, dominantColors: ["#000000", "#FFFFFF"]
  } });
  const report = analyzeImpact({ previous, current: next, creatives: [creative(), unaffected] });
  assert.equal(report.items[0].status, "newly-noncompliant");
  assert.equal(report.items[1].status, "unaffected");
  assert.equal(report.items[1].dependencies.some((entry) => entry.guideline === "contrast"), true);
});

test("missing image evidence requires manual review and does not fabricate violations", () => {
  const next = { ...original, approvedHexColors: ["#FFFFFF"] };
  const missing = creative({ auditResult: { score: 90, findings: [] } });
  const report = analyzeImpact({ previous: original, current: next, creatives: [missing] });
  assert.equal(report.items[0].status, "manual-review");
  assert.equal(report.items[0].affected, false);
  assert.equal(report.counts.manualReview, 1);
});

test("a creative already failing the previous rules is classified separately", () => {
  const next = { ...original, bannedPhrases: ["save 20%"] };
  const oldFailure = creative({ auditResult: { score: 100, findings: [], dimensions: { width: 1080, height: 1080, format: "PNG" }, dominantColors: ["#111111", "#FFFFFF"] } });
  const report = analyzeImpact({ previous: original, current: next, creatives: [oldFailure] });
  assert.equal(report.items[0].status, "already-noncompliant");
  assert.equal(report.items[0].affected, true);
});

test("remediation proposal excludes a previously created task", () => {
  const next = { ...original, approvedHexColors: ["#FFFFFF"] };
  const report = analyzeImpact({ previous: original, current: next, creatives: [creative()] });
  const first = proposedRemediations(report);
  assert.equal(first.length, 1);
  assert.equal(first[0].existingTaskKey, null);
  const repeated = proposedRemediations(report, new Map([[first[0].id, { taskKey: "KAN-42" }]]));
  assert.equal(repeated[0].existingTaskKey, "KAN-42");
});

test("Rovo impact action uses stored live snapshots and Jira-visible creatives", async () => {
  const next = { ...original, approvedHexColors: ["#FFFFFF"] };
  const handler = createRovoActionHandler({
    getActiveBrandRules: async () => next,
    readRulebookSnapshot: async () => ({ previous: original, current: next, changedAt: "2026-12-15T00:00:00Z" }),
    listCampaignCreatives: async () => [creative(), creative({ issueKey: "SECRET-1" })],
    visibleIssueMetadata: async () => ({ "KAN-1": { campaign: "campaign-holiday" } })
  });
  const response = await handler({ inputs: { projectKey: "KAN" } }, {}, "get-brand-impact");
  assert.equal(response.action, "get-brand-impact");
  assert.equal(response.counts.affectedCreatives, 1);
  assert.deepEqual(response.items.map((item) => item.issueKey), ["KAN-1"]);
  assert.equal(response.items[0].requiresReview, true);
});

test("Rovo impact action refuses a stale stored report", async () => {
  const handler = createRovoActionHandler({
    getActiveBrandRules: async () => ({ ...original, minimumContrastRatio: 4 }),
    readRulebookSnapshot: async () => ({ previous: null, current: original }),
    listCampaignCreatives: async () => { throw new Error("must not read creatives"); }
  });
  const response = await handler({ inputs: {} }, {}, "get-brand-impact");
  assert.equal(response.stale, true);
});

test("add, remove and repeat refresh keep one consistent current impact report", () => {
  const added = { ...original, bannedPhrases: [...original.bannedPhrases, "50% off"] };
  const saved = creative({ adCopy: "50% off", brandApproved: false, legalApproved: false });
  const baseline = advanceRulebookSnapshot(null, original, "baseline").snapshot;
  const addedSnapshot = advanceRulebookSnapshot(baseline, added, "added").snapshot;
  const addedReport = analyzeImpact({ previous: addedSnapshot.previous, current: addedSnapshot.current, creatives: [saved], campaigns: { "KAN-1": "campaign-christmas" } });
  assert.equal(addedReport.counts.affectedCreatives, 1);
  assert.equal(addedReport.counts.affectedCampaigns, 1);
  assert.equal(visibleImpactItems(addedReport).length, 1);

  const removedSnapshot = advanceRulebookSnapshot(addedSnapshot, original, "removed").snapshot;
  const removedReport = analyzeImpact({ previous: removedSnapshot.previous, current: removedSnapshot.current, creatives: [saved], campaigns: { "KAN-1": "campaign-christmas" } });
  assert.equal(removedReport.changes[0].key, "bannedPhrases");
  assert.deepEqual(describeGuidelineChange(removedReport.changes[0]).removed, ["50% off"]);
  assert.equal(removedReport.counts.affectedCreatives, 0);
  assert.equal(visibleImpactItems(removedReport).length, 0);
  assert.equal(proposedRemediations(removedReport).length, 0);

  const repeat = advanceRulebookSnapshot(removedSnapshot, original, "repeat");
  assert.equal(repeat.changed, false);
  assert.equal(repeat.snapshot.changedAt, "removed");
  assert.deepEqual(analyzeImpact({ previous: repeat.snapshot.previous, current: repeat.snapshot.current, creatives: [saved] }).changes,
    removedReport.changes);
  const fallback = advanceRulebookSnapshot(repeat.snapshot, { ...original, sourcePageTitle: "DEFAULT FALLBACK — not verified against live company guidelines" }, "fallback");
  assert.equal(fallback.changed, false);
  assert.equal(fallback.snapshot.changedAt, "removed");
});

test("rulebook change descriptions separate additions, removals and unchanged values", () => {
  assert.deepEqual(describeGuidelineChange({ before: ["A", "B"], after: ["B", "C"] }),
    { kind: "list", added: ["C"], removed: ["A"], unchanged: ["B"] });
  assert.deepEqual(describeGuidelineChange({ before: 1, after: 2 }), { kind: "value", before: "1:1", after: "2:1" });
  assert.deepEqual(describeGuidelineChange({ before: { width: 1080, height: 1080 }, after: { width: 1200, height: 628 } }),
    { kind: "value", before: "1080 × 1080 px", after: "1200 × 628 px" });
});

test("Graph and Simulator flag a new phrase and disclaimer even on already failing copy", () => {
  const previous = { ...original, bannedPhrases: ["free forever"], requiredDisclaimers: ["Terms apply"] };
  const current = { ...previous, bannedPhrases: ["FREE FOREVER", "50% off"],
    requiredDisclaimers: ["Terms apply", "Ends Sunday"] };
  const creatives = [creative({ adCopy: "Free forever, plus 50% off today" })];
  const graph = analyzeImpact({ previous, current, creatives });
  const sim = simulateGuidelineChange({ currentRules: previous, proposedOverrides: current, creatives });
  for (const report of [graph, sim]) {
    assert.equal(report.items[0].status, "already-noncompliant");
    assert.equal(report.counts.affectedCreatives, 1);
    assert.equal(report.counts.approvedRequiringReview, 1);
    assert.deepEqual(report.items[0].impacts.map(({ newViolations }) => newViolations), [["50% off"], ["Ends Sunday"]]);
  }
  assert.equal(graph.creativesChecked, 1);
  assert.equal(analyzeImpact({ previous: null, current, creatives }).creativesChecked, 0);
  assert.equal(proposedRemediations(graph).length, 2);
});

test("remediation selection stops at 20 and allows another selection after deselecting", () => {
  let selected = [];
  for (let i = 0; i <= REMEDIATION_LIMIT; i++) selected = selectRemediationTask(selected, i, true);
  assert.equal(selected.length, 20);
  assert.equal(selected.includes(20), false);
  assert.equal(selectRemediationTask(selected, 19, true).length, 20);
  selected = selectRemediationTask(selectRemediationTask(selected, 0, false), 20, true);
  assert.equal(selected.includes(20), true);
  assert.equal(selected.includes(0), false);
});

test("snapshot dates are displayed only when available", () => {
  assert.equal(formatSnapshotDate(null), "Unavailable");
  assert.equal(formatSnapshotDate("not a date"), "Unavailable");
  const timestamp = "2026-12-16T12:00:00Z";
  assert.equal(formatSnapshotDate(timestamp), new Date(timestamp).toLocaleString());
});

test("baselineRulebookSnapshot promotes the current live rulebook to the new baseline", () => {
  const updated = { ...original, minimumContrastRatio: 3 };
  assert.equal(baselineRulebookSnapshot({ ...original, sourcePageTitle: FALLBACK_SOURCE_TITLE }), null);
  const reset = baselineRulebookSnapshot(updated, "2026-12-17T00:00:00Z");
  assert.deepEqual(reset, { previous: null, current: updated, changedAt: "2026-12-17T00:00:00Z" });
  const report = analyzeImpact({ previous: reset.previous, current: reset.current, creatives: [creative()] });
  assert.equal(report.baseline, true);
  assert.equal(report.changes.length, 0);
});
