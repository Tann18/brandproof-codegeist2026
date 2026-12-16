import test from "node:test";
import assert from "node:assert/strict";
import { buildProposedRules, simulateGuidelineChange } from "../src/impact/simulator.js";
import { DEFAULT_BRAND_RULES } from "../src/contracts/types.js";

function makeFixtures() {
  const currentRules = {
    ...DEFAULT_BRAND_RULES,
    approvedHexColors: ["#0052CC", "#FFFFFF", "#172B4D"],
    maxColorDistance: 55,
    minimumContrastRatio: 3.0,
    bannedPhrases: ["100% guaranteed"],
    requiredDisclaimers: ["terms apply"],
    sourcePageTitle: "Brand & Ad Guidelines"
  };

  const creatives = [
    {
      issueKey: "KAN-1",
      projectKey: "KAN",
      versionNum: 2,
      title: "Spring Launch",
      channel: "instagram",
      adCopy: "Save 20% on Annual Plans. Terms apply.",
      brandApproved: true,
      legalApproved: true,
      auditResult: {
        score: 100,
        passed: true,
        dimensions: { width: 1080, height: 1080, format: "PNG" },
        dominantColors: ["#0052CC", "#FFFFFF"] // contrast ~6.6:1
      }
    },
    {
      issueKey: "KAN-2",
      projectKey: "KAN",
      versionNum: 1,
      title: "Navy Banner",
      channel: "linkedin",
      adCopy: "Upgrade your team today.",
      brandApproved: false,
      legalApproved: false,
      auditResult: {
        score: 90,
        passed: true,
        dimensions: { width: 1200, height: 628, format: "PNG" },
        dominantColors: ["#0052CC", "#172B4D"] // contrast ~1.7:1
      }
    }
  ];

  const campaigns = {
    "KAN-1": "Q4 Launch",
    "KAN-2": "Enterprise Growth"
  };

  return { currentRules, creatives, campaigns };
}

test("no-op simulation reports zero rule changes and zero rework", () => {
  const { currentRules, creatives, campaigns } = makeFixtures();
  const res = simulateGuidelineChange({ currentRules, proposedOverrides: {}, creatives, campaigns });

  assert.equal(res.changes.length, 0);
  assert.equal(res.comparison.current.compliantCreatives, 2);
  assert.equal(res.comparison.proposed.compliantCreatives, 2);
  assert.equal(res.comparison.current.warningCreatives, 1);
  assert.equal(res.comparison.proposed.approvalsRequiringReview, 0);
  assert.equal(res.comparison.proposed.estimatedReworkHours, 0);
});

test("raising contrast adds a warning and approval review without failing the audit", () => {
  const { currentRules, creatives, campaigns } = makeFixtures();
  const res = simulateGuidelineChange({
    currentRules,
    proposedOverrides: { minimumContrastRatio: 8.0 },
    creatives,
    campaigns
  });

  assert.equal(res.counts.affectedCreatives, 1);
  assert.equal(res.counts.approvedRequiringReview, 1);
  assert.equal(res.items[0].status, "new-warning");
  assert.equal(res.comparison.proposed.compliantCreatives, 2);
  assert.equal(res.comparison.proposed.warningCreatives, 2);
  assert.equal(res.comparison.proposed.nonCompliantCreatives, 0);
  assert.equal(res.comparison.proposed.campaignsAtRisk, 0);
  assert.equal(res.comparison.proposed.estimatedReworkHours, 2.0);
});

test("banning a new phrase or removing an approved color catches affected creatives", () => {
  const { currentRules, creatives, campaigns } = makeFixtures();
  const res = simulateGuidelineChange({
    currentRules,
    proposedOverrides: {
      bannedPhrases: ["100% guaranteed", "save 20%"],
      approvedHexColors: ["#FFFFFF", "#172B4D"] // remove #0052CC
    },
    creatives,
    campaigns
  });

  assert.equal(res.counts.affectedCreatives, 2);
  assert.equal(res.counts.approvedRequiringReview, 1);
  const kan1 = res.items.find((i) => i.issueKey === "KAN-1");
  assert.equal(kan1.status, "newly-noncompliant");
  assert.ok(kan1.impacts.some((imp) => imp.guideline === "bannedPhrases"));
  assert.ok(kan1.impacts.some((imp) => imp.guideline === "colors"));
});

test("buildProposedRules clamps thresholds, normalizes hexes, and handles empty creatives", () => {
  const { currentRules } = makeFixtures();
  const proposed = buildProposedRules(currentRules, {
    minimumContrastRatio: 99,
    maxColorDistance: 1,
    approvedHexColors: ["not-a-hex", "#00875a", "fff"]
  });

  assert.equal(proposed.minimumContrastRatio, 21);
  assert.equal(proposed.maxColorDistance, 5);
  assert.deepEqual(proposed.approvedHexColors, ["#00875A", "#FFFFFF"]);

  const empty = simulateGuidelineChange({ currentRules, proposedOverrides: { minimumContrastRatio: 7 }, creatives: [] });
  assert.equal(empty.comparison.proposed.totalCreatives, 0);
  assert.equal(empty.comparison.proposed.estimatedReworkHours, 0);
});

test("stress test: 500 mixed/malformed creatives simulate under 200ms with exact invariants", () => {
  const { currentRules } = makeFixtures();
  const bulk = [];
  const campaigns = {};

  for (let i = 0; i < 500; i++) {
    const key = `STRESS-${i + 1}`;
    campaigns[key] = `Campaign-${i % 10}`;
    if (i % 5 === 0) {
      // Missing / malformed evidence
      bulk.push({
        issueKey: key,
        versionNum: 1,
        title: `Malformed ${i}`,
        channel: "instagram",
        adCopy: null,
        brandApproved: true,
        legalApproved: true,
        auditResult: null
      });
    } else {
      bulk.push({
        issueKey: key,
        versionNum: (i % 3) + 1,
        title: `Ad ${i}`,
        channel: i % 2 === 0 ? "instagram" : "linkedin",
        adCopy: i % 4 === 0 ? "Save 20% today. Terms apply." : "Brand story.",
        brandApproved: i % 2 === 0,
        legalApproved: i % 3 === 0,
        auditResult: {
          score: 90,
          passed: true,
          dimensions: i % 2 === 0 ? { width: 1080, height: 1080, format: "PNG" } : { width: 1200, height: 628, format: "PNG" },
          dominantColors: ["#0052CC", "#FFFFFF"]
        }
      });
    }
  }

  const start = performance.now();
  const tightened = simulateGuidelineChange({
    currentRules,
    proposedOverrides: { minimumContrastRatio: 10, bannedPhrases: ["100% guaranteed", "save 20%"] },
    creatives: bulk,
    campaigns
  });
  const elapsed = performance.now() - start;

  assert.ok(elapsed < 200, `Expected <200ms for 500 creatives, took ${elapsed.toFixed(1)}ms`);
  assert.equal(
    tightened.comparison.proposed.compliantCreatives + tightened.comparison.proposed.nonCompliantCreatives +
      tightened.comparison.proposed.insufficientEvidence,
    500
  );
  assert.ok(tightened.counts.manualReview > 0);
  assert.ok(tightened.counts.affectedCreatives > 0);

  // Relaxing thresholds should never mark creatives as worsened
  const relaxed = simulateGuidelineChange({
    currentRules,
    proposedOverrides: { minimumContrastRatio: 1, maxColorDistance: 200 },
    creatives: bulk,
    campaigns
  });
  assert.equal(relaxed.counts.affectedCreatives, 0);
});

test("missing evidence stays out of compliant totals, including with no proposed edits", () => {
  const { currentRules, creatives } = makeFixtures();
  const incomplete = { ...creatives[0], auditResult: { dominantColors: ["#FFFFFF", "invalid"] } };
  const report = simulateGuidelineChange({ currentRules, creatives: [incomplete] });
  assert.equal(report.comparison.current.compliantCreatives, 0);
  assert.equal(report.comparison.proposed.insufficientEvidence, 1);
  assert.equal(report.items[0].status, "manual-review");
  assert.deepEqual(report.items[0].unavailable.map(({ category }) => category), ["dimensions", "color", "contrast"]);
});

test("simulated dimensions warn on resize, fail on aspect change, and reject malformed overrides", () => {
  const { currentRules, creatives } = makeFixtures();
  const simulate = (instagram) => simulateGuidelineChange({
    currentRules, creatives: [creatives[0]], proposedOverrides: { channelSpecs: { instagram } }
  });
  const resized = simulate({ width: "720", height: "720" });
  assert.equal(resized.items[0].impacts[0].after.status, "warn");
  assert.equal(resized.comparison.proposed.compliantCreatives, 1);
  const stretched = simulate({ width: "1200", height: "628" });
  assert.equal(stretched.items[0].impacts[0].after.status, "fail");
  assert.equal(stretched.comparison.proposed.nonCompliantCreatives, 1);
  assert.equal(simulate({ width: "720.5", height: "720" }).changes.length, 0);
  assert.equal(simulate({ width: "", height: "720" }).changes.length, 0);
});
