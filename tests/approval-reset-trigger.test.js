import test from "node:test";
import assert from "node:assert/strict";
import { createIssueUpdatedHandler, getAttachmentChange, isCreativeAuditAfterIssueUpdate } from "../src/triggers/onIssueUpdated.js";

function attachmentEvent(overrides = {}) {
  return {
    selfGenerated: false,
    issue: {
      key: "KAN-1",
      fields: { updated: "2026-12-09T07:00:00.000Z" }
    },
    changelog: {
      id: "891234",
      items: [{ field: "Attachment", fieldId: "attachment", from: null, to: "creative.png" }]
    },
    ...overrides
  };
}

function makeHandler({ latest = { versionNum: 4, createdAt: "2026-12-09T06:00:00.000Z" }, alreadyHandled = false } = {}) {
  const calls = { reset: [], handled: [], latest: [], dedupe: [] };
  const handler = createIssueUpdatedHandler({
    getLatestCreativeVersion: async (issueKey) => {
      calls.latest.push(issueKey);
      return latest;
    },
    hasProcessedAttachmentEvent: async (issueKey, eventId) => {
      calls.dedupe.push([issueKey, eventId]);
      return alreadyHandled;
    },
    resetApprovalsForNewVersion: async (...args) => {
      calls.reset.push(args);
      return true;
    },
    recordAttachmentChangeHandled: async (args) => calls.handled.push(args)
  });
  return { handler, calls };
}

test("ignores missing issue keys, missing changelogs, and unrelated issue updates", async () => {
  const { handler, calls } = makeHandler();
  assert.equal((await handler({ issue: { key: "KAN-1" } })).handled, false);
  assert.equal((await handler(attachmentEvent({ issue: { key: " " } }))).handled, false);
  assert.equal(
    (await handler(attachmentEvent({ changelog: { id: "1", items: [{ field: "summary", from: "a", to: "b" }] } }))).handled,
    false
  );
  assert.deepEqual(calls.latest, []);
  assert.deepEqual(calls.reset, []);
});

test("ignores self-generated issue updates", async () => {
  const { handler, calls } = makeHandler();
  assert.equal((await handler(attachmentEvent({ selfGenerated: true }))).handled, false);
  assert.deepEqual(calls.latest, []);
  assert.deepEqual(calls.reset, []);
});

test("an attachment addition resets approvals to the next actual creative version", async () => {
  const { handler, calls } = makeHandler({ latest: { versionNum: 4, createdAt: "2026-12-09T06:00:00.000Z" } });
  const result = await handler(attachmentEvent());

  assert.deepEqual(result, { handled: true, reset: true, pendingVersion: 5 });
  assert.equal(calls.reset.length, 1);
  assert.deepEqual(calls.reset[0].slice(0, 3), ["KAN-1", 5, "Jira Attachment Trigger"]);
  assert.match(calls.reset[0][3], /Jira attachment event 891234/);
});

test("attachment removals and multiple attachment items cause one reset per issue update", async () => {
  const { handler, calls } = makeHandler();
  const event = attachmentEvent({
    changelog: {
      id: "891235",
      items: [
        { field: "summary", from: "old", to: "new" },
        { field: "description", fieldId: "description", from: "old", to: "new" },
        { field: "Other", fieldId: "Attachment", from: "file-a", to: null },
        { field: "Attachment", from: "file-b", to: null }
      ]
    }
  });

  await handler(event);
  assert.equal(calls.reset.length, 1);
  assert.equal(calls.reset[0][1], 5);
});

test("a creative audited after the Jira attachment change already covers that event", async () => {
  const { handler, calls } = makeHandler({
    latest: { versionNum: 5, createdAt: "2026-12-09T08:00:00.000Z" }
  });
  const result = await handler(attachmentEvent());

  assert.equal(result.reason, "creative-audited-after-attachment");
  assert.deepEqual(calls.reset, []);
  assert.equal(calls.handled.length, 1);
  assert.equal(calls.handled[0].eventId, "891234");
});

test("duplicate changelog IDs do not reset approvals twice", async () => {
  const { handler, calls } = makeHandler({ alreadyHandled: true });
  const result = await handler(attachmentEvent());

  assert.equal(result.reason, "duplicate-event");
  assert.deepEqual(calls.latest, []);
  assert.deepEqual(calls.reset, []);
});

test("handles attachment changes without a changelog ID using the state-based version", async () => {
  const { handler, calls } = makeHandler();
  const result = await handler(attachmentEvent({ changelog: { items: [{ field: "attachment" }] } }));

  assert.equal(result.pendingVersion, 5);
  assert.equal(calls.reset.length, 1);
  assert.equal(calls.reset[0][3], undefined);
  assert.deepEqual(calls.handled, []);
});

test("audit timestamp comparison is conservative when timestamps are absent or invalid", () => {
  assert.equal(isCreativeAuditAfterIssueUpdate({ createdAt: "bad" }, "bad"), false);
  assert.equal(isCreativeAuditAfterIssueUpdate({ createdAt: "2026-12-09T08:00:00Z" }, null), false);
  assert.equal(
    isCreativeAuditAfterIssueUpdate(
      { createdAt: "2026-12-09T08:00:00Z" },
      "2026-12-09T07:00:00Z"
    ),
    true
  );
});

test("attachment changelog fields are normalized", () => {
  assert.deepEqual(
    getAttachmentChange(
      attachmentEvent({
        changelog: { id: 9, items: [{ field: " ATTACHMENT ", from: null, to: "x.png" }] }
      })
    ),
    { issueKey: "KAN-1", eventId: "9", issueUpdatedAt: "2026-12-09T07:00:00.000Z" }
  );
});
