import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { APPROVED_ASSET_BATCH_SIZE, APPROVED_ASSET_LIST_SQL, APPROVED_ASSET_PREVIEW_SQL } from "../src/db/approvedAssets.js";
import { createApprovedGallery, fetchVisibleIssueKeys } from "../src/macro/approvedGallery.js";

const PREVIEW = "data:image/png;base64,iVBORw0KGgo=";

function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE creative_versions (
      id TEXT PRIMARY KEY, issue_key TEXT, project_key TEXT, version_num INT,
      title TEXT, channel TEXT, audit_json TEXT, image_data_url TEXT
    );
    CREATE TABLE approval_gates (
      issue_key TEXT PRIMARY KEY, version_num INT, brand_approved INT, legal_approved INT,
      brand_approved_by TEXT, legal_approved_by TEXT, updated_at TEXT
    );`);
  const creative = db.prepare("INSERT INTO creative_versions VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
  const approval = db.prepare("REPLACE INTO approval_gates VALUES (?, ?, ?, ?, ?, ?, ?)");
  const list = db.prepare(APPROVED_ASSET_LIST_SQL);
  const preview = db.prepare(APPROVED_ASSET_PREVIEW_SQL);
  const hidden = new Set();
  const visibleCalls = [];
  const gallery = createApprovedGallery({
    listRows: ({ search, channel, cursor }) => list.all(
      channel, channel, search, search, cursor?.updatedAt ?? null,
      cursor?.updatedAt ?? null, cursor?.updatedAt ?? null, cursor?.id ?? null
    ),
    findPreview: (key, id) => preview.get(id, key)?.image_data_url,
    getVisibleIssueKeys: (keys) => {
      visibleCalls.push(keys);
      return new Set(keys.filter((key) => !hidden.has(key)));
    }
  });
  return {
    db, gallery, hidden, visibleCalls,
    creative(key, version, { title = key, channel = "instagram", audit = '{"score":65}', image = PREVIEW } = {}) {
      creative.run(`${key}_v${version}`, key, key.split("-")[0], version, title, channel, audit, image);
    },
    approval(key, version, brand = 1, legal = 1) {
      approval.run(key, version, brand, legal, brand ? "Brand Lead" : null,
        legal ? "Legal Lead" : null, "2026-12-09T12:00:00.000Z");
    }
  };
}

test("the Forge SQL list query uses a fixed numeric LIMIT", () => {
  assert.match(APPROVED_ASSET_LIST_SQL, new RegExp(`LIMIT ${APPROVED_ASSET_BATCH_SIZE}$`));
});

test("both approvals publish the latest creative and revoking one removes it", async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  f.creative("KAN-1", 1, { title: "Winter Campaign" });
  f.approval("KAN-1", 1, 1, 0);
  assert.deepEqual(await f.gallery.list(), { assets: [], nextCursor: null });
  f.approval("KAN-1", 1);
  assert.deepEqual((await f.gallery.list()).assets, [{
    id: "KAN-1_v1", issueKey: "KAN-1", projectKey: "KAN", title: "Winter Campaign", channel: "instagram",
    versionNum: 1, score: 65, brandApprovedBy: "Brand Lead", legalApprovedBy: "Legal Lead",
    approvedAt: "2026-12-09T12:00:00.000Z"
  }]);
  assert.equal(await f.gallery.preview({ issueKey: "KAN-1", id: "KAN-1_v1" }), PREVIEW);
  f.approval("KAN-1", 1, 0, 1);
  assert.deepEqual((await f.gallery.list()).assets, []);
  assert.equal(await f.gallery.preview({ issueKey: "KAN-1", id: "KAN-1_v1" }), null);
});

test("pending attachment versions and superseded audits never appear, including through preview", async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  f.creative("KAN-1", 1);
  f.approval("KAN-1", 1);
  f.approval("KAN-1", 2, 0, 0);
  assert.deepEqual((await f.gallery.list()).assets, []);
  assert.equal(await f.gallery.preview({ issueKey: "KAN-1", id: "KAN-1_v1" }), null);
  f.creative("KAN-1", 2);
  f.approval("KAN-1", 1); // Stale gate even when both old approvals remain set.
  assert.deepEqual((await f.gallery.list()).assets, []);
  f.approval("KAN-1", 2);
  assert.deepEqual((await f.gallery.list()).assets.map((asset) => asset.versionNum), [2]);
  assert.equal(await f.gallery.preview({ issueKey: "KAN-1", id: "KAN-1_v1" }), null);
});

test("search and channel filters combine and malformed stored scores remain unavailable", async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  f.creative("KAN-1", 1, { title: "Winter Sale", audit: "broken" });
  f.creative("KAN-2", 1, { title: "Winter Story", channel: "story" });
  f.approval("KAN-1", 1);
  f.approval("KAN-2", 1);
  const { assets } = await f.gallery.list({ search: " WINTER ", channel: " Instagram " });
  assert.deepEqual(assets.map(({ issueKey, score }) => [issueKey, score]), [["KAN-1", null]]);
  assert.equal((await f.gallery.list({ search: "kan" })).assets.length, 2);
  assert.deepEqual((await f.gallery.list({ search: "%" })).assets, []);
  assert.deepEqual((await f.gallery.list({ search: "' OR 1=1" })).assets, []);
});

test("pagination and previews disclose only issues the viewer can read", async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  for (let i = 10; i < 80; i++) {
    const key = `KAN-${i}`;
    f.creative(key, 1);
    f.approval(key, 1);
    if (i >= 30) f.hidden.add(key);
  }
  const first = await f.gallery.list();
  const second = await f.gallery.list({ cursor: first.nextCursor });
  const keys = [...first.assets, ...second.assets].map(({ issueKey }) => issueKey);
  assert.equal(keys.length, 20);
  assert.equal(new Set(keys).size, 20);
  assert.equal(first.nextCursor.id, first.assets.at(-1).id);
  assert.equal(second.nextCursor, null);
  assert.equal(f.visibleCalls.length > 2, true);
  assert.equal(await f.gallery.preview({ issueKey: "KAN-50", id: "KAN-50_v1" }), null);
  assert.equal(await f.gallery.preview({ issueKey: "KAN-10", id: "KAN-11_v1" }), null);
  await assert.rejects(f.gallery.list({ cursor: { id: "KAN-10_v1" } }), /Invalid gallery page/);
});

test("preview accepts internal image data only and Jira API errors fail closed", async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  f.creative("KAN-1", 1, { image: "https://example.com/image.png" });
  f.approval("KAN-1", 1);
  assert.equal(await f.gallery.preview({ issueKey: "KAN-1", id: "KAN-1_v1" }), null);
  assert.equal(await f.gallery.preview({ issueKey: "../KAN-1", id: "KAN-1_v1" }), null);
  assert.deepEqual(await fetchVisibleIssueKeys(async () => ({
    ok: true, json: async () => ({ issues: [{ key: "KAN-1" }, { key: "OTHER-1" }], issueErrors: [{}] })
  }), ["KAN-1", "KAN-2"]), new Set(["KAN-1"]));
  assert.deepEqual(await fetchVisibleIssueKeys(async () => ({ ok: false, status: 403 }), ["KAN-1"]), new Set());
  await assert.rejects(fetchVisibleIssueKeys(async () => ({ ok: false, status: 503 }), ["KAN-1"]), /503/);
  await assert.rejects(fetchVisibleIssueKeys(async () => ({ ok: true, json: async () => ({}) }), ["KAN-1"]), /invalid/);
});
