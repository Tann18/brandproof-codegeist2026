import test from "node:test";
import assert from "node:assert/strict";
import { createRovoActionHandler } from "../src/rovo/index.js";
import { DEFAULT_BRAND_RULES } from "../src/contracts/types.js";

function makeFixtureDeps(overrides = {}) {
  const rules = {
    ...DEFAULT_BRAND_RULES,
    bannedPhrases: ["super cheap", "100% guaranteed"],
    requiredDisclaimers: ["terms apply"],
    sourcePageTitle: "Brand & Ad Guidelines"
  };

  const creatives = [
    {
      id: "KAN-1_v2",
      issueKey: "KAN-1",
      projectKey: "KAN",
      versionNum: 2,
      title: "Holiday Banner",
      channel: "instagram",
      filename: "holiday-v2.png",
      adCopy: "Save 20% today! Terms apply.",
      imageDataUrl: "data:image/png;base64,HUGE_BASE64_BLOB",
      auditResult: { score: 100, passed: true, findings: [] },
      brandApproved: true,
      legalApproved: true,
      createdAt: "2026-12-09T10:00:00Z"
    },
    {
      id: "KAN-2_v1",
      issueKey: "KAN-2",
      projectKey: "KAN",
      versionNum: 1,
      title: "Flash Sale",
      channel: "instagram",
      filename: "flash-v1.png",
      adCopy: "Super cheap deal!",
      imageDataUrl: "data:image/png;base64,ANOTHER_BLOB",
      auditResult: { score: 25, passed: false, findings: [{ status: "fail", category: "copy", message: "Prohibited" }] },
      brandApproved: true,
      legalApproved: false,
      createdAt: "2026-12-09T11:00:00Z"
    },
    {
      id: "SECRET-9_v1",
      issueKey: "SECRET-9",
      projectKey: "SECRET",
      versionNum: 1,
      title: "Confidential Launch",
      channel: "linkedin",
      filename: "secret.png",
      adCopy: "Terms apply.",
      imageDataUrl: "data:image/png;base64,SECRET_BLOB",
      auditResult: { score: 100, passed: true, findings: [] },
      brandApproved: true,
      legalApproved: true,
      createdAt: "2026-12-09T12:00:00Z"
    }
  ];

  const pins = [
    {
      id: "pin_1",
      issueKey: "KAN-1",
      version: 1,
      xPercent: 20,
      yPercent: 30,
      author: "Brand Lead",
      comment: "Old v1 pin",
      resolved: false,
      createdAt: "2026-12-09T09:00:00Z"
    },
    {
      id: "pin_2",
      issueKey: "KAN-1",
      version: 2,
      xPercent: 50,
      yPercent: 50,
      author: "Legal",
      comment: "Check footer size",
      resolved: false,
      createdAt: "2026-12-09T10:05:00Z"
    },
    {
      id: "pin_3",
      issueKey: "KAN-1",
      version: 2,
      xPercent: 10,
      yPercent: 10,
      author: "Brand Lead",
      comment: "Already fixed",
      resolved: true,
      createdAt: "2026-12-09T10:06:00Z"
    }
  ];

  return createRovoActionHandler({
    getActiveBrandRules: async () => rules,
    listCampaignCreatives: async (projectKey) =>
      projectKey ? creatives.filter((c) => c.projectKey === projectKey) : creatives,
    getCreativeVersions: async (issueKey) =>
      creatives.filter((c) => c.issueKey === issueKey),
    getApprovalGate: async (issueKey) => {
      const c = creatives.find((item) => item.issueKey === issueKey);
      return c
        ? {
            issueKey,
            version: c.versionNum,
            brandApproved: c.brandApproved,
            legalApproved: c.legalApproved
          }
        : { issueKey, version: 1, brandApproved: false, legalApproved: false };
    },
    getPinsForIssue: async (issueKey) => pins.filter((p) => p.issueKey === issueKey),
    getVisibleIssueKeys: async (keys) => new Set(keys.filter((k) => !k.startsWith("SECRET-"))),
    ...overrides
  });
}

test("check-creative-compliance scans adCopy against live Confluence rules", async () => {
  const handler = makeFixtureDeps();
  const res = await handler({
    actionKey: "check-creative-compliance",
    inputs: { adCopy: "Get this super cheap offer!" }
  });

  assert.equal(res.action, "check-creative-compliance");
  assert.equal(res.sourcePageTitle, "Brand & Ad Guidelines");
  assert.equal(res.adCopyScan.passed, false);
  assert.ok(res.adCopyScan.findings.some((f) => f.status === "fail" && f.message.includes("super cheap")));
});

test("check-creative-compliance inspects visible issueKey and strips base64 imageDataUrl", async () => {
  const handler = makeFixtureDeps();
  const res = await handler(
    { inputs: { issueKey: "kan-1" } },
    { moduleKey: "check-creative-compliance" }
  );

  assert.equal(res.issueAudit.found, true);
  assert.equal(res.issueAudit.issueKey, "KAN-1");
  assert.equal(res.issueAudit.approvalStatus, "Final Approved");
  assert.equal(res.issueAudit.openPinsOnLatest, 1);
  assert.equal("imageDataUrl" in res.issueAudit, false);
});

test("check-creative-compliance fails closed on inaccessible or invalid issueKey", async () => {
  const handler = makeFixtureDeps();
  const hidden = await handler({
    actionKey: "check-creative-compliance",
    inputs: { issueKey: "SECRET-9" }
  });
  assert.equal(hidden.issueAudit.found, false);
  assert.match(hidden.issueAudit.error, /not found|permission/i);

  const invalid = await handler({
    actionKey: "check-creative-compliance",
    inputs: { issueKey: "bad key!" }
  });
  assert.match(invalid.error, /Invalid Jira issueKey/);
});

test("check-creative-compliance with no inputs returns visible project-wide summary", async () => {
  const handler = makeFixtureDeps();
  const res = await handler({ actionKey: "check-creative-compliance", inputs: {} });
  assert.equal(res.summary.totalCreatives, 2); // SECRET-9 excluded
  assert.equal(res.summary.approvedCount, 1);
  assert.equal(res.summary.needsFixCount, 1);
  assert.ok(res.summary.creatives.every((c) => !("imageDataUrl" in c)));
});

test("list-approved-assets returns only visible dual-approved assets without image blobs", async () => {
  const handler = makeFixtureDeps();
  const res = await handler({ projectKey: "kan" }); // inferred actionKey + top-level input
  assert.equal(res.action, "list-approved-assets");
  assert.equal(res.projectKey, "KAN");
  assert.equal(res.approvedCount, 1);
  assert.equal(res.assets[0].issueKey, "KAN-1");
  assert.equal("imageDataUrl" in res.assets[0], false);

  const badProj = await handler({ actionKey: "list-approved-assets", inputs: { projectKey: "BAD PROJECT" } });
  assert.equal(badProj.approvedCount, 0);
  assert.match(badProj.error, /Invalid Jira projectKey/);
});

test("get-pending-pins returns unresolved pins with latest-version flag and enforces visibility", async () => {
  const handler = makeFixtureDeps();
  const res = await handler({
    context: { actionKey: "get-pending-pins" },
    inputs: { issueKey: "KAN-1" }
  });

  assert.equal(res.pendingCount, 2);
  assert.equal(res.totalPins, 3);
  assert.equal(res.pins[0].isLatestVersion, false); // v1 pin
  assert.equal(res.pins[1].isLatestVersion, true);  // v2 pin

  const missing = await handler({ actionKey: "get-pending-pins", inputs: {} });
  assert.match(missing.error, /issueKey is required/i);

  const denied = await handler({ actionKey: "get-pending-pins", inputs: { issueKey: "SECRET-9" } });
  assert.equal(denied.pendingCount, 0);
  assert.match(denied.error, /permission/i);
});
