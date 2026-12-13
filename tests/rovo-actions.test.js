import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { bindBrandProofTools, createRovoActionHandler } from "../src/rovo/index.js";
import { FALLBACK_SOURCE_TITLE } from "../src/confluence/ruleParser.js";
import { ruleSignature, withAuditRuleSource } from "../src/confluence/ruleSignature.js";
import { describeCreative } from "../src/rovo/evidence.js";
import { ROVO_APPROVED_LIST_SQL, ROVO_ISSUE_SQL, ROVO_LIST_SQL } from "../src/db/rovoQueries.js";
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
      auditResult: {
        score: 100, passed: true, findings: [],
        dimensions: { width: 1080, height: 1080, format: "PNG" }, dominantColors: ["#0052CC", "#FFFFFF"],
        rulesSourcePageTitle: rules.sourcePageTitle, rulesSignature: ruleSignature(rules)
      },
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
    listRovoCreatives: async (projectKey) =>
      creatives.filter((c) => !projectKey || c.projectKey === projectKey).map(withGate),
    getRovoCreative: async (issueKey) => {
      const c = creatives.find((item) => item.issueKey === issueKey);
      return c ? withGate(c) : null;
    },
    getPinsForIssue: async (issueKey) => pins.filter((p) => p.issueKey === issueKey),
    getVisibleIssueKeys: async (keys) => new Set(keys.filter((k) => !k.startsWith("SECRET-"))),
    ...overrides
  });
}

function withGate(c) {
  return { ...c, gate: { version: c.versionNum, brandApproved: c.brandApproved, legalApproved: c.legalApproved } };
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
  assert.equal(res.issueAudit.readyForPublishing, true);
  assert.equal(res.issueAudit.auditRuleSource.kind, "live");
  assert.equal(res.issueAudit.openPinsOnLatest, 1);
  assert.equal("imageDataUrl" in res.issueAudit, false);
});

test("Forge's top-level payload and Jira context select the correct action and issue", async () => {
  const handler = makeFixtureDeps();
  const pending = await handler({ context: { moduleKey: "get-pending-pins", jira: { issueKey: "KAN-1" } } });
  assert.equal(pending.pendingCount, 2);
  const bound = await handler({ actionKey: "get-pending-pins", context: { moduleKey: "get-pending-pins" } }, {}, "list-approved-assets");
  assert.equal(bound.action, "list-approved-assets");
  const unknown = await handler({ actionKey: "wrong" });
  assert.match(unknown.error, /Unknown/);
});

test("guidelines-only returns structured current rules and missing disclaimers remain explicit", async () => {
  const handler = makeFixtureDeps({ listRovoCreatives: async () => assert.fail("guidelines-only read creatives") });
  const guidelines = await handler({ guidelinesOnly: true });
  assert.equal(guidelines.guidelines.source.kind, "live");
  assert.deepEqual(guidelines.guidelines.requiredDisclaimers, ["terms apply"]);
  assert.ok(guidelines.guidelines.channelSpecs.instagram.width > 0);
  const copy = await handler({ adCopy: "Super cheap! Save 20% now" });
  assert.deepEqual(copy.adCopyScan.findings.find((f) => f.category === "copy").bannedPhrases, ["super cheap"]);
  assert.deepEqual(copy.adCopyScan.findings.find((f) => f.category === "disclaimer").missingDisclaimers, ["terms apply"]);
});

test("outdated or partial approvals cannot certify publishing or appear as fully approved", async () => {
  const latest = {
    issueKey: "KAN-1", versionNum: 2, gate: { version: 3, brandApproved: true, legalApproved: true },
    auditResult: { score: 100, passed: true, rulesSourcePageTitle: "Brand & Ad Guidelines" }
  };
  const handler = makeFixtureDeps({
    getRovoCreative: async () => latest, listRovoCreatives: async () => [latest]
  });
  const { issueAudit: stale } = await handler({ issueKey: "KAN-1" });
  assert.equal(stale.approvalStatus, "Pending Re-Audit");
  assert.equal(stale.pendingVersion, 3);
  assert.equal(stale.brandApproved, false);
  assert.equal(stale.legalApproved, false);
  assert.equal(stale.readyForPublishing, false);
  assert.match(stale.publishingBlockers[0], /attachment reset/i);
  assert.deepEqual((await handler({ actionKey: "list-approved-assets" })).assets, []);
  latest.gate = { version: 2, brandApproved: true, legalApproved: false };
  const partial = (await handler({ issueKey: "KAN-1" })).issueAudit;
  assert.equal(partial.approvalStatus, "Waiting on Legal Sign-Off");
  assert.equal(partial.readyForPublishing, false);
});

test("fallback, legacy and missing audits never report ready, including dual-approved legacy work", async () => {
  const fallback = makeFixtureDeps({ getActiveBrandRules: async () => ({
    ...DEFAULT_BRAND_RULES, sourcePageTitle: FALLBACK_SOURCE_TITLE
  }) });
  const response = await fallback({ issueKey: "KAN-1" });
  assert.equal(response.guidelines.source.kind, "fallback");
  assert.equal(response.issueAudit.auditRuleSource.kind, "live");
  assert.equal(response.issueAudit.readyForPublishing, false);
  const legacy = (await makeFixtureDeps()({ issueKey: "KAN-2" })).issueAudit;
  assert.equal(legacy.auditRuleSource.kind, "unknown");
  assert.equal(legacy.readyForPublishing, false);
  assert.equal(legacy.passed, false);
  const noCreative = await makeFixtureDeps({ getRovoCreative: async () => null })({ issueKey: "KAN-1" });
  assert.equal(noCreative.issueAudit.found, false);
  assert.match(noCreative.issueAudit.message, /No creative/);
});

test("permission failure does not reach SQL or expose operational details", async () => {
  const handler = makeFixtureDeps({
    getVisibleIssueKeys: async () => { throw new Error("private credentials error"); },
    getRovoCreative: async () => assert.fail("permission error read creative"),
    getPinsForIssue: async () => assert.fail("permission error read pins")
  });
  const response = await handler({ issueKey: "KAN-1" });
  assert.match(response.error, /could not verify access/);
  assert.doesNotMatch(JSON.stringify(response), /private credentials/);
});

test("a live copy recheck does not overwrite saved audit evidence but can block readiness", async () => {
  const latest = {
    issueKey: "KAN-1", versionNum: 2, adCopy: "This is a super cheap offer. Save $10 now!",
    gate: { version: 2, brandApproved: true, legalApproved: true },
    auditResult: { score: 100, passed: true, findings: [], rulesSourcePageTitle: "Brand & Ad Guidelines" }
  };
  const response = await makeFixtureDeps({ getRovoCreative: async () => latest })({ issueKey: "KAN-1" });
  assert.equal(response.issueAudit.score, 100);
  assert.deepEqual(response.issueAudit.findings, []);
  assert.equal(response.savedCopyRecheck.passed, false);
  assert.equal(response.issueAudit.readyForPublishing, false);
});

test("changed live image rules require a new audit even when copy and approval still pass", async () => {
  const response = await makeFixtureDeps({ getActiveBrandRules: async () => ({
    ...DEFAULT_BRAND_RULES, minimumContrastRatio: 7, sourcePageTitle: "Brand & Ad Guidelines",
    bannedPhrases: ["super cheap", "100% guaranteed"], requiredDisclaimers: ["terms apply"]
  }) })({ issueKey: "KAN-1" });
  assert.equal(response.savedCopyRecheck.passed, true);
  assert.equal(response.issueAudit.fullyApproved, true);
  assert.equal(response.issueAudit.readyForPublishing, false);
  assert.ok(response.issueAudit.publishingBlockers.some((blocker) => /guidelines have changed/.test(blocker)));
});

test("Rovo SQL uses the latest version and reads approval state without image payloads", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE creative_versions (
      issue_key TEXT, project_key TEXT, version_num INT, title TEXT, channel TEXT,
      filename TEXT, ad_copy TEXT, audit_json TEXT, created_at TEXT, image_data_url TEXT
    );
    CREATE TABLE approval_gates (issue_key TEXT, version_num INT, brand_approved INT, legal_approved INT);
    INSERT INTO creative_versions VALUES
      ('KAN-1', 'KAN', 1, 'Old', 'instagram', NULL, '', '{}', '2026-12-10', 'previous-image'),
      ('KAN-1', 'KAN', 2, 'New', 'instagram', NULL, '', '{}', '2026-12-09', 'current-image'),
      ('OTHER-1', 'OTHER', 1, 'Other', 'story', NULL, '', '{}', '2026-12-09', 'other-image');
    INSERT INTO approval_gates VALUES ('KAN-1', 3, 0, 0);
  `);
  const issue = db.prepare(ROVO_ISSUE_SQL).get("KAN-1");
  assert.equal(issue.version_num, 2);
  assert.equal(issue.gate_version, 3);
  assert.equal(issue.image_data_url, undefined);
  assert.deepEqual(db.prepare(ROVO_LIST_SQL).all("KAN", "KAN").map((row) => row.version_num), [2]);
  assert.equal(db.prepare(ROVO_LIST_SQL).all(null, null).length, 2);
});

test("the MCP approved query filters stale and incomplete gates before its 50-row limit", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE creative_versions (issue_key TEXT, project_key TEXT, version_num INT, title TEXT,
      channel TEXT, filename TEXT, ad_copy TEXT, audit_json TEXT, created_at TEXT);
    CREATE TABLE approval_gates (issue_key TEXT, version_num INT, brand_approved INT, legal_approved INT);
    INSERT INTO creative_versions VALUES
      ('KAN-1', 'KAN', 1, 'Approved', 'story', NULL, '', '{}', '2026-01-01'),
      ('KAN-2', 'KAN', 1, 'Superseded', 'story', NULL, '', '{}', '2026-01-01'),
      ('KAN-2', 'KAN', 2, 'New', 'story', NULL, '', '{}', '2026-01-02'),
      ('KAN-3', 'KAN', 1, 'Pending attachment', 'story', NULL, '', '{}', '2026-01-02');
    INSERT INTO approval_gates VALUES ('KAN-1', 1, 1, 1), ('KAN-2', 1, 1, 1), ('KAN-3', 2, 0, 0);
  `);
  const insert = db.prepare("INSERT INTO creative_versions VALUES (?, 'KAN', 1, 'Recent', 'story', NULL, '', '{}', '2026-02-01')");
  for (let number = 4; number < 60; number++) insert.run(`KAN-${number}`);
  assert.equal(db.prepare(ROVO_LIST_SQL).all("KAN", "KAN").some((row) => row.issue_key === "KAN-1"), false);
  assert.deepEqual(db.prepare(ROVO_APPROVED_LIST_SQL).all("KAN", "KAN").map((row) => row.issue_key), ["KAN-1"]);
});

test("mixed audit severities keep dimension warnings out of publishing blockers", () => {
  const rules = { ...DEFAULT_BRAND_RULES, sourcePageTitle: "Brand & Ad Guidelines" };
  const warn = { status: "warn", category: "dimensions", message: "Resolution differs" };
  const fail = { status: "fail", category: "color", message: "Off-brand color" };
  const creative = {
    issueKey: "KAN-1", versionNum: 1,
    gate: { version: 1, brandApproved: true, legalApproved: true },
    auditResult: withAuditRuleSource({ score: 65, passed: false, findings: [warn, fail] }, rules)
  };
  const explain = () => describeCreative(creative, { kind: "live" }, ruleSignature(rules));
  assert.deepEqual(explain().failedChecks, [fail]);
  assert.deepEqual(explain().warningChecks, [warn]);
  assert.deepEqual(explain().publishingBlockers, ["Failed audit check (color): Off-brand color"]);
  assert.equal(explain().readyForPublishing, false);
  creative.auditResult = withAuditRuleSource({
    score: 90, passed: true, findings: [warn],
    dimensions: { width: 900, height: 900, format: "PNG" }, dominantColors: ["#0052CC", "#FFFFFF"]
  }, rules);
  assert.deepEqual(explain().publishingBlockers, []);
  assert.equal(explain().readyForPublishing, true);
  delete creative.auditResult.dominantColors;
  assert.equal(explain().readyForPublishing, false);
  assert.equal(explain().passed, false);
  assert.match(explain().publishingBlockers[0], /incomplete image measurements/);
  creative.auditResult.findings.push({ status: "unavailable", category: "contrast", message: "No contrast evidence." });
  assert.match(explain().publishingBlockers[0], /Unavailable audit check/);
  assert.equal(explain().unavailableChecks.length, 1);
});

test("new audit provenance survives storage in the audit JSON and distinguishes live from fallback", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec("CREATE TABLE creative_versions (issue_key TEXT, audit_json TEXT)");
  const insert = db.prepare("INSERT INTO creative_versions VALUES (?, ?)");
  const read = db.prepare("SELECT audit_json FROM creative_versions WHERE issue_key = ?");
  for (const [key, title, kind] of [
    ["KAN-1", "Brand & Ad Guidelines", "live"], ["KAN-2", FALLBACK_SOURCE_TITLE, "fallback"]
  ]) {
    const rules = { ...DEFAULT_BRAND_RULES, sourcePageTitle: title };
    const audit = { score: 100, passed: true, findings: [] };
    insert.run(key, JSON.stringify(withAuditRuleSource(audit, rules)));
    const stored = JSON.parse(read.get(key).audit_json);
    const creative = { issueKey: key, versionNum: 1, auditResult: stored };
    assert.equal(stored.rulesSignature, ruleSignature(rules));
    assert.deepEqual(describeCreative(creative).auditRuleSource, { kind, title });
    assert.equal(audit.rulesSourcePageTitle, undefined);
  }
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

test("the MCP tool entry points accept direct arguments and keep their declared routing", async () => {
  const tools = bindBrandProofTools(makeFixtureDeps());
  const approval = await tools.listApprovedAssets({ projectKey: "KAN", actionKey: "get-pending-pins" });
  assert.equal(approval.action, "list-approved-assets");
  assert.equal(approval.approvedCount, 1);
  const pins = await tools.getPendingPins({ issueKey: "KAN-1", context: { moduleKey: "list-approved-assets" } });
  assert.equal(pins.action, "get-pending-pins");
  assert.equal(pins.pendingCount, 2);
  const audit = await tools.checkCreativeCompliance({ issueKey: "KAN-1", adCopy: "Save 20% today" });
  assert.equal(audit.issueAudit.versionNum, 2);
  assert.equal(audit.adCopyScan.passed, false);
});

test("guidelines-only never looks up the ambient Jira issue or returns a creative summary", async () => {
  const tools = bindBrandProofTools(makeFixtureDeps({
    getVisibleIssueKeys: async () => assert.fail("guidelines-only checked issue permissions"),
    getRovoCreative: async () => assert.fail("guidelines-only read issue storage"),
    listRovoCreatives: async () => assert.fail("guidelines-only read campaign storage")
  }));
  const result = await tools.checkCreativeCompliance({
    guidelinesOnly: true,
    context: { jira: { issueKey: "KAN-1" } }
  });
  assert.equal(result.guidelines.source.kind, "live");
  assert.equal("issueAudit" in result, false);
  assert.equal("summary" in result, false);
});

test("malformed MCP tool arguments fail predictably before any lookup", async () => {
  const tools = bindBrandProofTools(makeFixtureDeps({
    getVisibleIssueKeys: async () => assert.fail("invalid call checked permissions"),
    getActiveBrandRules: async () => assert.fail("invalid call read guidelines"),
    listRovoCreatives: async () => assert.fail("invalid call read campaign data")
  }));
  for (const input of [
    { guidelinesOnly: "true" }, { adCopy: { text: "Save 20%" } },
    { guidelinesOnly: true, issueKey: "KAN-1" }, { guidelinesOnly: true, adCopy: "Save 20%" },
    { adCopy: "x".repeat(5001) }, { inputs: [] }
  ]) {
    assert.equal((await tools.checkCreativeCompliance(input)).errorCode, "INVALID_INPUT");
  }
  assert.equal((await tools.listApprovedAssets({ projectKey: 123 })).errorCode, "INVALID_INPUT");
  assert.equal((await tools.getPendingPins({})).errorCode, "INVALID_INPUT");
});

test("MCP cannot disclose issue details using spoofed context or an unavailable Jira session", async () => {
  const tools = bindBrandProofTools(makeFixtureDeps({
    getRovoCreative: async () => assert.fail("restricted issue read reached SQL"),
    getPinsForIssue: async () => assert.fail("restricted pins read reached SQL")
  }));
  const hidden = await tools.checkCreativeCompliance({
    issueKey: "SECRET-9", context: { accountId: "forged-owner", jira: { issueKey: "KAN-1" } }
  });
  assert.equal(hidden.issueAudit.errorCode, "ISSUE_UNAVAILABLE");
  assert.equal("guidelines" in hidden, false);
  const pins = await tools.getPendingPins({ issueKey: "SECRET-9" });
  assert.equal(pins.errorCode, "ISSUE_UNAVAILABLE");
  assert.deepEqual(pins.pins, []);
  const disconnected = bindBrandProofTools(makeFixtureDeps({
    getVisibleIssueKeys: async () => { throw new Error("authorization detail"); }
  }));
  const result = await disconnected.checkCreativeCompliance({ issueKey: "KAN-1" });
  assert.equal(result.errorCode, "ACTION_UNAVAILABLE");
  assert.doesNotMatch(JSON.stringify(result), /authorization detail/);
});
