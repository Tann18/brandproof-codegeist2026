import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { APPROVED_CURRENT_VERSION } from "../src/db/approvedAssets.js";
import { LATEST_CAMPAIGN_CREATIVES_SQL, readCampaignCreative } from "../src/db/queries.js";
import { filterVisibleCreatives } from "../src/resolvers/studioAccess.js";
import { analyzeImpact } from "../src/impact/analysis.js";
import { simulateGuidelineChange } from "../src/impact/simulator.js";
import { DEFAULT_BRAND_RULES } from "../src/contracts/types.js";

function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE creative_versions (
      id TEXT, issue_key TEXT, project_key TEXT, version_num INTEGER, title TEXT, channel TEXT,
      filename TEXT, ad_copy TEXT, audit_json TEXT, image_data_url TEXT, created_at TEXT
    );
    CREATE TABLE approval_gates (
      issue_key TEXT PRIMARY KEY, version_num INTEGER, brand_approved INTEGER, legal_approved INTEGER,
      brand_approved_by TEXT, legal_approved_by TEXT
    );
    INSERT INTO approval_gates VALUES
      ('KAN-1', 2, 1, 1, 'Brand', 'Legal'),
      ('KAN-2', 3, 1, 1, 'Brand', 'Legal'),
      ('KAN-3', 1, 1, 1, 'Brand', 'Legal'),
      ('OTHER-1', 1, 1, 1, 'Brand', 'Legal');
  `);
  const insert = db.prepare("INSERT INTO creative_versions VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
  const audit = JSON.stringify({
    passed: true, score: 100, dimensions: { width: 1080, height: 1080, format: "PNG" },
    dominantColors: ["#0052CC", "#FFFFFF"]
  });
  const versions = [
    ["KAN-1", "KAN", 1, "50% off. Terms apply.", "2026-12-17"],
    ["KAN-1", "KAN", 2, "Fresh launch.", "2026-12-16"],
    ["KAN-2", "KAN", 1, "50% off. Terms apply.", "2026-12-15"],
    ["KAN-2", "KAN", 3, "50% off. Terms apply.", "2026-12-16"],
    ["KAN-3", "KAN", 1, "50% off. Terms apply.", "2026-12-15"],
    ["KAN-3", "KAN", 2, "New collection.", "2026-12-16"],
    ["OTHER-1", "OTHER", 1, "50% off. Terms apply.", "2026-12-16"]
  ];
  for (const [key, project, version, copy, date] of versions) {
    insert.run(key + "-v" + version, key, project, version, key + " creative", "instagram",
      "creative.png", copy, audit, null, date);
  }
  const creatives = db.prepare(LATEST_CAMPAIGN_CREATIVES_SQL).all("KAN", "KAN").map(readCampaignCreative);
  return { db, creatives };
}

test("Campaign Gallery includes separate visible issues and only the highest version per issue", async (t) => {
  const { creatives } = fixture(t);
  assert.deepEqual(creatives.map(({ id }) => id), ["KAN-1-v2", "KAN-2-v3", "KAN-3-v2"]);
  const visible = await filterVisibleCreatives(creatives, async () => new Set(["KAN-1", "KAN-2"]));
  assert.deepEqual(visible.map(({ id }) => id), ["KAN-1-v2", "KAN-2-v3"]);
});

test("Graph and Simulator count distinct ads and ignore matching copy on historical versions", (t) => {
  const { creatives } = fixture(t);
  const previous = { ...DEFAULT_BRAND_RULES, bannedPhrases: [], sourcePageTitle: "Brand & Ad Guidelines" };
  const current = { ...previous, bannedPhrases: ["50% off"] };
  const campaigns = { "KAN-1": "launch", "KAN-2": "sale", "KAN-3": "collection" };
  const graph = analyzeImpact({ previous, current, creatives, campaigns });
  const simulator = simulateGuidelineChange({ currentRules: previous, proposedOverrides: current, creatives, campaigns });

  assert.equal(graph.creativesChecked, 3);
  assert.equal(simulator.comparison.proposed.totalCreatives, 3);
  for (const report of [graph, simulator]) {
    assert.deepEqual(report.items.map(({ issueKey, versionNum }) => [issueKey, versionNum]),
      [["KAN-1", 2], ["KAN-2", 3], ["KAN-3", 2]]);
    assert.deepEqual(report.items.filter(({ affected }) => affected).map(({ issueKey }) => issueKey), ["KAN-2"]);
    assert.equal(report.counts.affectedCreatives, 1);
    assert.equal(report.counts.affectedCampaigns, 1);
    assert.equal(report.counts.approvedRequiringReview, 1);
  }
});

test("Confluence lists only latest versions with both approvals and excludes a superseded gate", (t) => {
  const { db, creatives } = fixture(t);
  const published = db.prepare(`
    SELECT cv.id ${APPROVED_CURRENT_VERSION} AND cv.project_key = ? ORDER BY cv.issue_key
  `).all("KAN");
  assert.deepEqual(published.map(({ id }) => id), ["KAN-1-v2", "KAN-2-v3"]);
  assert.equal(creatives.find(({ issueKey }) => issueKey === "KAN-3").brandApproved, false);
  db.exec("UPDATE approval_gates SET legal_approved = 0 WHERE issue_key = 'KAN-2'");
  const afterRevocation = db.prepare(`
    SELECT cv.id ${APPROVED_CURRENT_VERSION} AND cv.project_key = ?
  `).all("KAN");
  assert.deepEqual(afterRevocation.map(({ id }) => id), ["KAN-1-v2"]);
});
