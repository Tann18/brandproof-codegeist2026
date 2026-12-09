import api, { route } from "@forge/api";
import {
  getApprovalGate,
  getCreativeVersions,
  getPinsForIssue,
  listCampaignCreatives
} from "../db/queries.js";
import { scanAdCopy } from "../engine/copyScanner.js";
import { getActiveBrandRules } from "../confluence/ruleParser.js";
import { fetchVisibleIssueKeys } from "../macro/approvedGallery.js";

const ISSUE_KEY_RE = /^[A-Z][A-Z0-9_]*-\d{1,20}$/i;
const PROJECT_KEY_RE = /^[A-Z][A-Z0-9_]{0,31}$/i;

function normalizeKey(value) {
  return typeof value === "string" ? value.trim().toUpperCase() : "";
}

function summarizeApprovalStatus(gate, latestVersionNum) {
  if (!gate || Number(gate.version) !== Number(latestVersionNum)) {
    return "Pending Re-Audit";
  }
  if (gate.brandApproved && gate.legalApproved) return "Final Approved";
  if (gate.brandApproved) return "Waiting on Legal Sign-Off";
  if (gate.legalApproved) return "Waiting on Brand Sign-Off";
  return "Waiting on Brand + Legal Sign-Off";
}

function stripHeavyFields(creative, gate = null) {
  const brandApproved = gate ? Boolean(gate.brandApproved) : Boolean(creative.brandApproved);
  const legalApproved = gate ? Boolean(gate.legalApproved) : Boolean(creative.legalApproved);
  const approvalStatus = gate
    ? summarizeApprovalStatus(gate, creative.versionNum)
    : brandApproved && legalApproved
    ? "Final Approved"
    : brandApproved
    ? "Waiting on Legal Sign-Off"
    : legalApproved
    ? "Waiting on Brand Sign-Off"
    : "Waiting on Brand + Legal Sign-Off";

  return {
    issueKey: creative.issueKey,
    projectKey: creative.projectKey,
    versionNum: Number(creative.versionNum),
    title: creative.title,
    channel: creative.channel,
    filename: creative.filename || null,
    adCopy: creative.adCopy || "",
    score: creative.auditResult?.score ?? null,
    passed: Boolean(creative.auditResult?.passed),
    dimensions: creative.auditResult?.dimensions || null,
    dominantColors: creative.auditResult?.dominantColors || [],
    findings: creative.auditResult?.findings || [],
    brandApproved,
    legalApproved,
    approvalStatus,
    createdAt: creative.createdAt
  };
}

function resolveActionKey(payload, context) {
  const explicit =
    payload?.actionKey ||
    payload?.context?.actionKey ||
    payload?.moduleKey ||
    context?.moduleKey ||
    context?.actionKey ||
    "";
  if (explicit) return String(explicit).trim();

  const inputs = payload?.inputs || payload || {};
  if (inputs.projectKey !== undefined && !inputs.issueKey && !inputs.adCopy) {
    return "list-approved-assets";
  }
  return "check-creative-compliance";
}

async function defaultVisibleIssues(issueKeys) {
  if (!issueKeys || issueKeys.length === 0) return new Set();
  return fetchVisibleIssueKeys(
    (issueIdsOrKeys) =>
      api.asUser().requestJira(route`/rest/api/3/issue/bulkfetch`, {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({ issueIdsOrKeys, fields: ["summary"] })
      }),
    issueKeys
  );
}

export function createRovoActionHandler(deps = {}) {
  const getRules = deps.getActiveBrandRules || getActiveBrandRules;
  const listCreatives = deps.listCampaignCreatives || listCampaignCreatives;
  const getVersions = deps.getCreativeVersions || getCreativeVersions;
  const getGate = deps.getApprovalGate || getApprovalGate;
  const getPins = deps.getPinsForIssue || getPinsForIssue;
  const getVisibleIssues = deps.getVisibleIssueKeys || defaultVisibleIssues;

  return async function handleRovoAction(payload = {}, context = {}) {
    const actionKey = resolveActionKey(payload, context);
    const inputs = payload?.inputs && typeof payload.inputs === "object" ? payload.inputs : payload || {};

    if (actionKey === "list-approved-assets") {
      const rawProject = inputs.projectKey ? normalizeKey(inputs.projectKey) : null;
      if (rawProject && !PROJECT_KEY_RE.test(rawProject)) {
        return {
          action: "list-approved-assets",
          error: "Invalid Jira projectKey format.",
          approvedCount: 0,
          assets: []
        };
      }

      const all = await listCreatives(rawProject);
      const candidates = all.filter((c) => c.brandApproved && c.legalApproved);
      const keys = [...new Set(candidates.map((c) => c.issueKey).filter((k) => ISSUE_KEY_RE.test(k)))];
      const visible = keys.length > 0 ? await getVisibleIssues(keys) : new Set();

      const assets = candidates
        .filter((c) => visible.has(c.issueKey))
        .map((c) => stripHeavyFields(c));

      return {
        action: "list-approved-assets",
        projectKey: rawProject,
        approvedCount: assets.length,
        assets
      };
    }

    if (actionKey === "get-pending-pins") {
      const issueKey = normalizeKey(inputs.issueKey);
      if (!issueKey || !ISSUE_KEY_RE.test(issueKey)) {
        return {
          action: "get-pending-pins",
          error: "A valid Jira issueKey is required (e.g., KAN-1).",
          pendingCount: 0,
          pins: []
        };
      }

      const visible = await getVisibleIssues([issueKey]);
      if (!visible.has(issueKey)) {
        return {
          action: "get-pending-pins",
          issueKey,
          error: `Issue ${issueKey} was not found or you do not have permission to view it.`,
          pendingCount: 0,
          pins: []
        };
      }

      const [pins, versions] = await Promise.all([getPins(issueKey), getVersions(issueKey)]);
      const latestVersion = versions[0]?.versionNum ?? null;
      const pending = pins
        .filter((p) => !p.resolved)
        .map((p) => ({
          id: p.id,
          version: p.version,
          isLatestVersion: latestVersion !== null && Number(p.version) === Number(latestVersion),
          xPercent: p.xPercent,
          yPercent: p.yPercent,
          author: p.author,
          comment: p.comment,
          createdAt: p.createdAt
        }));

      return {
        action: "get-pending-pins",
        issueKey,
        latestVersion,
        totalPins: pins.length,
        pendingCount: pending.length,
        pins: pending
      };
    }

    // Default / "check-creative-compliance"
    const rules = await getRules();
    const issueKey = inputs.issueKey ? normalizeKey(inputs.issueKey) : "";
    const adCopy = typeof inputs.adCopy === "string" ? inputs.adCopy.trim() : "";

    if (issueKey && !ISSUE_KEY_RE.test(issueKey)) {
      return {
        action: "check-creative-compliance",
        error: "Invalid Jira issueKey format (expected e.g. KAN-1)."
      };
    }

    const response = {
      action: "check-creative-compliance",
      sourcePageTitle: rules.sourcePageTitle
    };

    if (adCopy) {
      const copyFindings = scanAdCopy(adCopy, rules);
      response.adCopyScan = {
        adCopy,
        passed: !copyFindings.some((f) => f.status === "fail"),
        findings: copyFindings,
        bannedPhrasesChecked: rules.bannedPhrases || [],
        requiredDisclaimersChecked: rules.requiredDisclaimers || []
      };
    }

    if (issueKey) {
      const visible = await getVisibleIssues([issueKey]);
      if (!visible.has(issueKey)) {
        response.issueAudit = {
          issueKey,
          found: false,
          error: `Issue ${issueKey} was not found or you do not have permission to view it.`
        };
        return response;
      }

      const [versions, gate, pins] = await Promise.all([
        getVersions(issueKey),
        getGate(issueKey),
        getPins(issueKey)
      ]);

      if (versions.length === 0) {
        response.issueAudit = {
          issueKey,
          found: false,
          message: `No creative has been audited on ${issueKey} yet.`
        };
      } else {
        const latest = versions[0];
        const openPins = pins.filter((p) => !p.resolved && Number(p.version) === Number(latest.versionNum));
        response.issueAudit = {
          found: true,
          ...stripHeavyFields(latest, gate),
          openPinsOnLatest: openPins.length
        };
      }
      return response;
    }

    if (!adCopy) {
      const all = await listCreatives(null);
      const keys = [...new Set(all.map((c) => c.issueKey).filter((k) => ISSUE_KEY_RE.test(k)))];
      const visible = keys.length > 0 ? await getVisibleIssues(keys) : new Set();
      const visibleCreatives = all.filter((c) => visible.has(c.issueKey)).map((c) => stripHeavyFields(c));

      response.summary = {
        totalCreatives: visibleCreatives.length,
        approvedCount: visibleCreatives.filter((c) => c.brandApproved && c.legalApproved).length,
        needsFixCount: visibleCreatives.filter((c) => !c.passed).length,
        creatives: visibleCreatives
      };
    }

    return response;
  };
}

export const handleRovoAction = createRovoActionHandler();
