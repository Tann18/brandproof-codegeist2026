import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { CAMPAIGN_GALLERY_SQL, readCampaignCard } from "../src/db/campaignGallery.js";
import { APPROVED_CURRENT_VERSION } from "../src/db/approvedAssets.js";
import { campaignApprovalStatus, filterCampaignGallery } from "../src/campaignGalleryFilters.js";
import { filterVisibleCreatives } from "../src/resolvers/studioAccess.js";

function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE creative_versions (
      id TEXT, issue_key TEXT, project_key TEXT, version_num INTEGER, title TEXT, channel TEXT,
      ad_copy TEXT, audit_json TEXT, image_data_url TEXT, created_at TEXT
    );
    CREATE TABLE approval_gates (issue_key TEXT, version_num INTEGER, brand_approved INTEGER, legal_approved INTEGER);
    INSERT INTO approval_gates VALUES ('KAN-1', 17, 1, 1), ('KAN-2', 4, 1, 1), ('KAN-3', 2, 1, 0),
      ('KAN-4', 1, 1, 1), ('OTHER-1', 1, 1, 1);
  `);
  const insert = db.prepare("INSERT INTO creative_versions VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
  const rows = [
    ["KAN-1", "KAN", 16, '{"score":40,"passed":false}', "2026-12-16"],
    ["KAN-1", "KAN", 17, '{"score":100,"passed":true}', "2026-12-15"],
    ["KAN-2", "KAN", 3, '{"score":95,"passed":true}', "2026-12-15"],
    ["KAN-3", "KAN", 1, "broken audit", "2026-12-14"],
    ["KAN-3", "KAN", 2, '{"score":0,"passed":true}', "2026-12-15"],
    ["KAN-4", "KAN", 1, '{"score":100,"passed":true}', "2026-12-13"],
    ["KAN-4", "KAN", 2, '{"score":100,"passed":true}', "2026-12-14"],
    ["OTHER-1", "OTHER", 1, '{"score":100,"passed":true}', "2026-12-16"]
  ];
  for (const [key, project, version, audit, date] of rows) {
    insert.run(key + "-v" + version, key, project, version, "Creative " + version, "instagram",
      "Saved copy", audit, "data:image/png;base64,AAAA", date);
  }
  const cards = db.prepare(CAMPAIGN_GALLERY_SQL).all("KAN", "KAN").map(readCampaignCard);
  return { db, cards };
}

test("gallery defaults to all saved versions and latest uses version number rather than upload timestamp", () => {
  const { db, cards } = fixture();
  try {
    assert.equal(filterCampaignGallery(cards, "all").length, 7);
    assert.deepEqual(filterCampaignGallery(cards, "all", "latest").map((card) => card.id),
      ["KAN-1-v17", "KAN-2-v3", "KAN-3-v2", "KAN-4-v2"]);
    assert.equal(cards.find((card) => card.id === "KAN-3-v1").score, null);
    assert.equal(cards.find((card) => card.id === "KAN-3-v2").score, 0);
    assert.equal(cards[0].hasPreview, true);
    assert.equal("imageDataUrl" in cards[0], false);
  } finally {
    db.close();
  }
});

test("historical gates do not qualify for gallery or Confluence approval and pending attachments require re-audit", () => {
  const { db, cards } = fixture();
  try {
    assert.deepEqual(filterCampaignGallery(cards, "approved").map((card) => card.id), ["KAN-1-v17"]);
    assert.deepEqual(filterCampaignGallery(cards, "pending_signoff").map((card) => card.id), ["KAN-3-v2", "KAN-4-v2"]);
    assert.deepEqual(filterCampaignGallery(cards, "needs_fix").map((card) => card.id), ["KAN-1-v16", "KAN-2-v3", "KAN-3-v1"]);
    const historical = cards.find((card) => card.id === "KAN-4-v1");
    assert.equal(historical.brandApproved, false);
    assert.equal(campaignApprovalStatus(historical), "Sign-off inactive");
    assert.equal(campaignApprovalStatus(cards.find((card) => card.id === "KAN-2-v3")), "Re-audit required");
    const published = db.prepare(`SELECT cv.id ${APPROVED_CURRENT_VERSION} AND cv.project_key = ?`).all("KAN");
    assert.deepEqual(published.map((row) => row.id), ["KAN-1-v17"]);
  } finally {
    db.close();
  }
});

test("Jira visibility applies to all versions of an issue", async () => {
  const { db, cards } = fixture();
  try {
    const visible = await filterVisibleCreatives(cards, async (keys) => {
      assert.equal(keys.filter((key) => key === "KAN-1").length, 1);
      return new Set(["KAN-1"]);
    });
    assert.deepEqual(visible.map((card) => card.id), ["KAN-1-v16", "KAN-1-v17"]);
  } finally {
    db.close();
  }
});
