import ResolverPkg from "@forge/resolver";
const Resolver = ResolverPkg.default || ResolverPkg;
import api, { route } from "@forge/api";
import { auditCreative } from "../engine/auditCreative.js";
import { getActiveBrandRules } from "../confluence/ruleParser.js";
import { withAuditRuleSource } from "../confluence/ruleSignature.js";
import { analyzeImpact, isLiveRulebook } from "../impact/analysis.js";
import { visibleIssueMetadata, createLinkedRemediationTask } from "../impact/jira.js";
import { proposedRemediations } from "../impact/remediation.js";
import { REMEDIATION_LIMIT } from "../impact/presentation.js";
import { observeRulebook, listRemediationTasks, saveRemediationTask } from "../db/impact.js";
import { findCampaignPreview, listCampaignGalleryVersions } from "../db/campaignGallery.js";
import { fetchVisibleIssueKeys } from "../macro/approvedGallery.js";
import { createStudioIssueAccess, filterVisibleCreatives, requireStudioProject } from "./studioAccess.js";
import {
  addPin,
  deleteCreativeVersion,
  getApprovalGate,
  getAuditHistory,
  getCreativeVersions,
  getLatestCreativeVersion,
  getPinsForIssue,
  listCampaignCreatives,
  resetApprovalsForNewVersion,
  setApprovalRole,
  togglePinResolved,
  insertCreativeVersion
} from "../db/queries.js";

const resolver = new Resolver();
const requireIssue = createStudioIssueAccess({
  async getIssue(issueKey) {
    const response = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}?fields=project`);
    return response.ok ? response.json() : null;
  },
  async canEditIssue(issueId) {
    const response = await api.asUser().requestJira(route`/rest/api/3/mypermissions?issueId=${issueId}&permissions=EDIT_ISSUES`);
    return response.ok && (await response.json()).permissions?.EDIT_ISSUES?.havePermission === true;
  }
});

function decodeBase64DataUrl(dataUrl) {
  if (!dataUrl || typeof dataUrl !== "string") return null;
  const match = /^data:image\/(?:png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(dataUrl);
  return match ? Buffer.from(match[1], "base64") : null;
}

function makeDemoSvgDataUrl({ bg, accent, title, subtitle, badge }) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800" viewBox="0 0 800 800">
    <rect width="800" height="800" fill="${bg}"/>
    <rect x="48" y="48" width="704" height="704" rx="28" fill="none" stroke="${accent}" stroke-width="8"/>
    <circle cx="660" cy="140" r="64" fill="${accent}"/>
    <text x="660" y="148" text-anchor="middle" font-family="Arial,sans-serif" font-size="22" font-weight="bold" fill="#FFFFFF">${badge}</text>
    <text x="90" y="340" font-family="Arial,sans-serif" font-size="54" font-weight="bold" fill="#FFFFFF">${title}</text>
    <text x="90" y="410" font-family="Arial,sans-serif" font-size="28" fill="#DEEBFF">${subtitle}</text>
    <rect x="90" y="520" width="260" height="72" rx="12" fill="${accent}"/>
    <text x="220" y="566" text-anchor="middle" font-family="Arial,sans-serif" font-size="26" font-weight="bold" fill="#FFFFFF">SHOP NOW</text>
  </svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
}

async function getCurrentActor(context) {
  try {
    const accountId = context?.accountId;
    if (!accountId) return "Team Member";
    const res = await api.asApp().requestJira(route`/rest/api/3/user?accountId=${accountId}`);
    if (res.ok) {
      const user = await res.json();
      return user.displayName || "Team Member";
    }
  } catch {
    // Fallback cleanly if user lookup fails
  }
  return "Team Member";
}

resolver.define("getIssueBundle", async ({ payload, context }) => {
  const { issueKey, projectKey } = await requireIssue({ context, payload });

  const [versions, pins, approvalGate, auditHistory, brandRules] = await Promise.all([
    getCreativeVersions(issueKey),
    getPinsForIssue(issueKey),
    getApprovalGate(issueKey),
    getAuditHistory(issueKey),
    getActiveBrandRules()
  ]);

  return {
    issueKey,
    projectKey,
    versions,
    pins,
    approvalGate,
    auditHistory,
    brandRules
  };
});

resolver.define("auditAndSaveCreative", async ({ payload, context }) => {
  const { issueKey, projectKey } = await requireIssue({ context, payload, write: true });
  const title = payload?.title || "Campaign Creative";
  const channel = payload?.channel || "instagram";
  const filename = payload?.filename || "creative.png";
  const adCopy = payload?.adCopy || "";
  const imageDataUrl = payload?.imageDataUrl || null;

  const [latest, gate] = await Promise.all([getLatestCreativeVersion(issueKey), getApprovalGate(issueKey)]);
  const nextVersion = Math.max((latest?.versionNum ?? 0) + 1, gate.version);

  const buffer = decodeBase64DataUrl(imageDataUrl);
  const rules = await getActiveBrandRules();
  const auditResult = auditCreative({
    buffer,
    adCopy,
    channel,
    rules,
    measuredDimensions: payload?.clientDimensions ?? null,
    sampledColorsOverride: payload?.clientColors ?? []
  });

  const saved = await insertCreativeVersion({
    issueKey,
    projectKey,
    versionNum: nextVersion,
    title,
    channel,
    filename,
    adCopy,
    imageDataUrl,
    auditResult: withAuditRuleSource(auditResult, rules)
  });

  if (nextVersion > 1) {
    const actor = await getCurrentActor(context);
    await resetApprovalsForNewVersion(issueKey, nextVersion, actor);
  }

  return saved;
});

resolver.define("addImagePin", async ({ payload, context }) => {
  const { issueKey } = await requireIssue({ context, payload, write: true });
  const actor = await getCurrentActor(context);
  return addPin({
    issueKey,
    version: Number(payload?.version),
    xPercent: Number(payload?.xPercent ?? 50),
    yPercent: Number(payload?.yPercent ?? 50),
    author: actor,
    comment: String(payload?.comment || "").trim()
  });
});

resolver.define("togglePin", async ({ payload, context }) => {
  const { issueKey } = await requireIssue({ context, payload, write: true });
  const actor = await getCurrentActor(context);
  return togglePinResolved(issueKey, Number(payload?.version), payload.pinId, Boolean(payload.resolved), actor);
});

resolver.define("setApproval", async ({ payload, context }) => {
  const { issueKey } = await requireIssue({ context, payload, write: true });
  const actor = await getCurrentActor(context);
  return setApprovalRole({
    issueKey,
    version: Number(payload?.version || 1),
    role: payload.role,
    approved: payload.approved === true,
    actor
  });
});

resolver.define("deleteVersion", async ({ payload, context }) => {
  const { issueKey } = await requireIssue({ context, payload, write: true });
  const actor = await getCurrentActor(context);
  return deleteCreativeVersion(issueKey, Number(payload?.version), actor);
});

resolver.define("getCampaignGallery", async ({ payload, context }) => {
  const projectKey = requireStudioProject(context, payload);
  const [creatives, brandRules] = await Promise.all([
    listCampaignGalleryVersions(projectKey),
    getActiveBrandRules()
  ]);
  const visibleCreatives = await filterVisibleCreatives(creatives, (keys) => fetchVisibleIssueKeys(
    (issueIdsOrKeys) => api.asUser().requestJira(route`/rest/api/3/issue/bulkfetch`, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ issueIdsOrKeys, fields: ["summary"] })
    }),
    keys
  ));
  return { projectKey, creatives: visibleCreatives, brandRules };
});

resolver.define("getCampaignCreativePreview", async ({ payload, context }) => {
  requireStudioProject(context, payload);
  const version = payload?.version;
  if (!Number.isSafeInteger(version) || version < 1) return null;
  const { projectKey, issueKey } = await requireIssue({ context, payload, allowProjectSelection: true });
  return findCampaignPreview(projectKey, issueKey, version);
});

async function impactDashboard(projectKey) {
  const rules = await getActiveBrandRules();
  const { snapshot, live } = await observeRulebook(rules);
  if (!live) return { live: false, message: "Live Confluence guidelines are unavailable. Impact detection is paused; fallback rules are not treated as a change." };
  const creatives = await listCampaignCreatives(projectKey);
  const metadata = await visibleIssueMetadata(creatives.map((creative) => creative.issueKey));
  const visible = creatives.filter((creative) => metadata[creative.issueKey]);
  const campaigns = Object.fromEntries(Object.entries(metadata).map(([key, value]) => [key, value.campaign]));
  const report = analyzeImpact({ previous: snapshot.previous, current: snapshot.current, creatives: visible, campaigns });
  const existing = await listRemediationTasks();
  return { live: true, changedAt: snapshot.changedAt, source: snapshot.current.sourcePageTitle, ...report, tasks: proposedRemediations(report, existing) };
}

resolver.define("getImpactDashboard", async ({ payload, context }) => {
  const projectKey = requireStudioProject(context, payload);
  return impactDashboard(projectKey);
});

resolver.define("getSimulationBaseline", async ({ payload, context }) => {
  const projectKey = requireStudioProject(context, payload);
  const [rules, creatives] = await Promise.all([
    getActiveBrandRules(),
    listCampaignCreatives(projectKey)
  ]);
  const metadata = await visibleIssueMetadata(creatives.map((creative) => creative.issueKey));
  const visible = creatives.filter((creative) => metadata[creative.issueKey]);
  const campaigns = Object.fromEntries(
    Object.entries(metadata).map(([key, value]) => [key, value.campaign])
  );
  const stripped = visible.map(({ imageDataUrl, ...rest }) => rest);
  return {
    projectKey,
    live: isLiveRulebook(rules),
    capturedAt: new Date().toISOString(),
    rules,
    creatives: stripped,
    campaigns
  };
});

resolver.define("createImpactRemediations", async ({ payload, context }) => {
  const projectKey = requireStudioProject(context, payload);
  const requested = payload?.taskIds;
  if (!Array.isArray(requested) || requested.length === 0 || requested.length > REMEDIATION_LIMIT ||
      requested.some((id) => typeof id !== "string" || !/^[a-f0-9]{64}$/.test(id))) {
    throw new Error(`Select 1 to ${REMEDIATION_LIMIT} proposed remediation tasks.`);
  }
  const report = await impactDashboard(projectKey);
  if (!report.live || report.baseline || report.signature !== payload?.signature) {
    throw new Error("The live impact report changed. Refresh Impact before creating tasks.");
  }
  const available = new Map(report.tasks.filter((task) => !task.existingTaskKey).map((task) => [task.id, task]));
  const results = [];
  for (const id of new Set(requested)) {
    const task = available.get(id);
    if (!task) {
      results.push({ id, error: "Already created or no longer eligible." });
      continue;
    }
    try {
      const created = await createLinkedRemediationTask(task);
      await saveRemediationTask(id, task.issueKey, created.taskKey);
      results.push({ id, issueKey: task.issueKey, ...created });
    } catch (error) {
      results.push({ id, issueKey: task.issueKey, error: error?.message || "Jira task creation failed." });
    }
  }
  return { results };
});

resolver.define("seedDemoWorkspace", async ({ payload, context }) => {
  const { issueKey, projectKey } = await requireIssue({ context, payload, write: true, allowProjectSelection: true });
  let approvedIssueKey = null;
  if (payload?.approvedIssueKey) {
    if (context.extension?.issue?.key) throw new Error("Select the second demo issue from the campaign gallery.");
    const approvedIssue = await requireIssue({
      context,
      payload: { issueKey: payload.approvedIssueKey },
      write: true,
      allowProjectSelection: true
    });
    approvedIssueKey = approvedIssue.issueKey;
    if (approvedIssueKey === issueKey) throw new Error("Choose two different demo issues.");
  }
  if (await getLatestCreativeVersion(issueKey) || (approvedIssueKey && await getLatestCreativeVersion(approvedIssueKey))) {
    throw new Error("Choose demo issues with no existing BrandProof creative versions.");
  }
  const rules = await getActiveBrandRules();

  // 1. Failing creative on current issue (for immediate judge inspection)
  const failingCopy = "Get 50% off today — 100% guaranteed results!";
  const failingAudit = auditCreative({
    adCopy: failingCopy,
    channel: "instagram",
    rules,
    sampledColorsOverride: ["#FF00AA", "#FFFFFF"]
  });
  failingAudit.dimensions = { width: 800, height: 600, format: "PNG" };
  failingAudit.findings = failingAudit.findings.filter((f) => f.category !== "dimensions");
  failingAudit.findings.unshift({
    status: "fail",
    category: "dimensions",
    message: "800×600 px — Instagram requires 1080×1080 px.",
    detail: "Resize canvas to 1:1 square before publishing."
  });
  failingAudit.passed = false;
  failingAudit.score = 25;

  await insertCreativeVersion({
    issueKey,
    projectKey,
    versionNum: 1,
    title: "Q4 Holiday Flash Sale — Instagram",
    channel: "instagram",
    filename: "q4-flash-sale-v1.png",
    adCopy: failingCopy,
    imageDataUrl: makeDemoSvgDataUrl({
      bg: "#172B4D",
      accent: "#FF00AA",
      title: "50% OFF FLASH SALE",
      subtitle: "100% Guaranteed Results",
      badge: "v1"
    }),
    auditResult: failingAudit
  });

  const existingPins = await getPinsForIssue(issueKey, 1);
  if (existingPins.length === 0) {
    await addPin({
      issueKey,
      version: 1,
      xPercent: 82,
      yPercent: 18,
      author: "Brand Manager",
      comment: "Badge uses off-brand #FF00AA — switch to Brand Blue #0052CC."
    });
    await addPin({
      issueKey,
      version: 1,
      xPercent: 28,
      yPercent: 72,
      author: "Legal Counsel",
      comment: "Remove '100% Guaranteed' and add '*Terms apply' below CTA."
    });
  }

  // 2. Passing & Approved creative in same project (populates Campaign Gallery + Confluence Macro)
  if (!approvedIssueKey) return { seeded: true, issueKey, approvedIssueKey };
  const passingCopy = "Save 20% on Annual Plans. Terms apply.";
  const passingAudit = auditCreative({
    adCopy: passingCopy,
    channel: "linkedin",
    rules,
    sampledColorsOverride: ["#0052CC", "#FFFFFF"]
  });
  passingAudit.dimensions = { width: 1200, height: 628, format: "PNG" };
  passingAudit.findings[0] = {
    status: "pass",
    category: "dimensions",
    message: "Dimensions 1200×628 (PNG) match linkedin spec."
  };
  passingAudit.passed = true;
  passingAudit.score = 100;

  await insertCreativeVersion({
    issueKey: approvedIssueKey,
    projectKey,
    versionNum: 1,
    title: "Spring Product Launch — LinkedIn",
    channel: "linkedin",
    filename: "spring-launch-final.png",
    adCopy: passingCopy,
    imageDataUrl: makeDemoSvgDataUrl({
      bg: "#0747A6",
      accent: "#00875A",
      title: "SHIP WITH CONFIDENCE",
      subtitle: "Save 20% Annual Plan · Terms apply",
      badge: "FINAL"
    }),
    auditResult: passingAudit
  });

  await setApprovalRole({
    issueKey: approvedIssueKey,
    version: 1,
    role: "brand",
    approved: true,
    actor: "Brand Lead"
  });
  await setApprovalRole({
    issueKey: approvedIssueKey,
    version: 1,
    role: "legal",
    approved: true,
    actor: "Legal Counsel"
  });

  return { seeded: true, issueKey, approvedIssueKey };
});

export const handler = resolver.getDefinitions();
