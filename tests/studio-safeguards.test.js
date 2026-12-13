import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { sql } from "@forge/sql";
import { createStudioIssueAccess, filterVisibleCreatives } from "../src/resolvers/studioAccess.js";
import {
  addPin, deleteCreativeVersion, getApprovalGate, getCreativeVersions, insertCreativeVersion,
  resetApprovalsForNewVersion, setApprovalRole, togglePinResolved
} from "../src/db/queries.js";

test("Studio checks permissions and binds requests to the issue and project in the resolver context", async () => {
  const project = { key: "KAN" };
  const context = { accountId: "viewer", extension: { issue: { key: "KAN-1" }, project } };
  const lookedUp = [];
  const requireIssue = createStudioIssueAccess({
    getIssue: async (key) => {
      lookedUp.push(key);
      return key === "KAN-1" ? { key, id: "10001", fields: { project } } : null;
    },
    canEditIssue: async () => false
  });
  await assert.rejects(requireIssue({ context, payload: { issueKey: "KAN-2" } }), /Select a valid Jira issue/);
  assert.deepEqual(lookedUp, []);
  assert.deepEqual(await requireIssue({ context }), { issueKey: "KAN-1", projectKey: "KAN" });
  await assert.rejects(requireIssue({ context, write: true }), /permission to edit/);
  await assert.rejects(requireIssue({
    context: { accountId: "viewer", extension: { project: { key: "OTHER" } } },
    payload: { issueKey: "KAN-1" },
    allowProjectSelection: true
  }), /unavailable/);
  assert.deepEqual(await filterVisibleCreatives([{ issueKey: "KAN-1" }, { issueKey: "KAN-2" }],
    async () => new Set(["KAN-1"])), [{ issueKey: "KAN-1" }]);
});

test("creative writes preserve versions, independent approvals and pending attachment resets", async (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE creative_versions (
      id TEXT PRIMARY KEY, issue_key TEXT, project_key TEXT, version_num INT, title TEXT,
      channel TEXT, attachment_id TEXT, filename TEXT, ad_copy TEXT, image_data_url TEXT,
      audit_json TEXT, created_at TEXT
    );
    CREATE TABLE approval_gates (
      issue_key TEXT PRIMARY KEY, version_num INT, brand_approved INT, brand_approved_by TEXT,
      legal_approved INT, legal_approved_by TEXT, updated_at TEXT
    );
    CREATE TABLE audit_history (id TEXT PRIMARY KEY, issue_key TEXT, actor TEXT, action TEXT, details TEXT, created_at TEXT);
    CREATE TABLE image_pins (id TEXT PRIMARY KEY, issue_key TEXT, version_num INT, resolved INT,
      x_percent REAL, y_percent REAL, author TEXT, comment TEXT, created_at TEXT);
    INSERT INTO image_pins (id, issue_key, version_num, resolved) VALUES ('other-pin', 'KAN-2', 1, 0);
  `);
  t.mock.method(sql, "executeDDL", async () => {});
  t.mock.method(sql, "prepare", (query) => ({
    bindParams: (...params) => ({
      execute: async () => {
        const statement = db.prepare(query.replace("ON DUPLICATE KEY UPDATE issue_key = issue_key", "ON CONFLICT(issue_key) DO NOTHING"));
        if (!statement.columns().length) {
          try {
            return { rows: { affectedRows: Number(statement.run(...params).changes) } };
          } catch (error) {
            if (error.errcode === 1555) throw Object.assign(error, { context: { debug: { errno: 1062 } } });
            throw error;
          }
        }
        return { rows: statement.all(...params) };
      }
    })
  }));

  const issueKey = "KAN-1";
  const save = (versionNum, title) => insertCreativeVersion({
    issueKey, projectKey: "KAN", versionNum, title, channel: "instagram", auditResult: { score: 90 }
  });
  const approvals = (version) => Promise.all([
    setApprovalRole({ issueKey, version, role: "brand", approved: true, actor: "Brand" }),
    setApprovalRole({ issueKey, version, role: "legal", approved: true, actor: "Legal" })
  ]);
  const attempts = await Promise.allSettled([save(1, "Original"), save(1, "Duplicate")]);
  assert.equal(attempts.filter((attempt) => attempt.status === "fulfilled").length, 1);
  assert.match(attempts.find((attempt) => attempt.status === "rejected").reason.message, /already exists/);
  assert.equal((await getCreativeVersions(issueKey))[0].title, "Original");
  await save(2, "Revision");
  await resetApprovalsForNewVersion(issueKey, 2);
  await approvals(2);
  let gate = await getApprovalGate(issueKey);
  assert.deepEqual([gate.brandApprovedBy, gate.legalApprovedBy], ["Brand", "Legal"]);

  await resetApprovalsForNewVersion(issueKey, 3);
  await deleteCreativeVersion(issueKey, 1);
  gate = await getApprovalGate(issueKey);
  assert.deepEqual([gate.version, gate.brandApproved, gate.legalApproved], [3, false, false]);
  await assert.rejects(setApprovalRole({ issueKey, version: 2, role: "brand", approved: true, actor: "Brand" }), /latest audited/);
  await save(3, "Replacement");
  await approvals(3);
  gate = await getApprovalGate(issueKey);
  assert.deepEqual([gate.version, gate.brandApprovedBy, gate.legalApprovedBy], [3, "Brand", "Legal"]);
  await assert.rejects(togglePinResolved(issueKey, 3, "other-pin", true), /could not be changed/);
  assert.equal(db.prepare("SELECT resolved FROM image_pins WHERE id = 'other-pin'").get().resolved, 0);
  const draftPin = { issueKey, xPercent: 12, yPercent: 30, author: "Brand", comment: "Check headline" };
  await assert.rejects(addPin({ ...draftPin, version: 99 }), /creative version is unavailable/);
  const historical = await addPin({ ...draftPin, version: 2 });
  await assert.rejects(togglePinResolved(issueKey, 3, historical.id, true), /could not be changed/);
  await togglePinResolved(issueKey, 2, historical.id, true);
  assert.equal(db.prepare("SELECT resolved FROM image_pins WHERE id = ?").get(historical.id).resolved, 1);
});
