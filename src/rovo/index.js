import api, { route } from "@forge/api";
import { getPinsForIssue } from "../db/queries.js";
import { getRovoCreative, listRovoCreatives, ROVO_LIST_LIMIT } from "../db/rovoQueries.js";
import { scanAdCopy } from "../engine/copyScanner.js";
import { getActiveBrandRules } from "../confluence/ruleParser.js";
import { ruleSignature } from "../confluence/ruleSignature.js";
import { fetchVisibleIssueKeys } from "../macro/approvedGallery.js";
import { describeCreative, describeGuidelines } from "./evidence.js";

const ISSUE_KEY_RE = /^[A-Z][A-Z0-9_]*-\d{1,20}$/i;
const PROJECT_KEY_RE = /^[A-Z][A-Z0-9_]{0,31}$/i;

function normalizeKey(value) {
  return typeof value === "string" ? value.trim().toUpperCase() : "";
}

function stripHeavyFields(creative, source, signature) {
  return {
    ...describeCreative(creative, source, signature),
    adCopy: creative.adCopy || ""
  };
}

function resolveActionKey(payload, context) {
  const explicit =
    payload?.actionKey ||
    payload?.context?.moduleKey ||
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
  const listCreatives = deps.listRovoCreatives || listRovoCreatives;
  const getCreative = deps.getRovoCreative || getRovoCreative;
  const getPins = deps.getPinsForIssue || getPinsForIssue;
  const getVisibleIssues = deps.getVisibleIssueKeys || defaultVisibleIssues;

  async function handleAction(payload = {}, context = {}, boundAction = null) {
    const actionKey = boundAction || resolveActionKey(payload, context);
    const inputs = payload?.inputs && typeof payload.inputs === "object" ? payload.inputs : payload || {};
    const issueInput = inputs.issueKey ?? payload?.context?.jira?.issueKey;

    if (actionKey === "list-approved-assets") {
      const rawProject = inputs.projectKey == null ? null : normalizeKey(inputs.projectKey);
      if (rawProject !== null && !PROJECT_KEY_RE.test(rawProject)) {
        return {
          action: "list-approved-assets",
          error: "Invalid Jira projectKey format.",
          approvedCount: 0,
          assets: []
        };
      }

      const all = await listCreatives(rawProject);
      const candidates = all.map((c) => stripHeavyFields(c)).filter((c) => c.fullyApproved);
      const keys = [...new Set(candidates.map((c) => c.issueKey).filter((k) => ISSUE_KEY_RE.test(k)))];
      const visible = keys.length > 0 ? await getVisibleIssues(keys) : new Set();

      const assets = candidates.filter((c) => visible.has(c.issueKey));

      return {
        action: "list-approved-assets",
        projectKey: rawProject,
        candidateLimit: ROVO_LIST_LIMIT,
        approvedCount: assets.length,
        assets
      };
    }

    if (actionKey === "get-pending-pins") {
      const issueKey = normalizeKey(issueInput);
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

      const [pins, latest] = await Promise.all([getPins(issueKey), getCreative(issueKey)]);
      const latestVersion = latest?.versionNum ?? null;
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

    if (actionKey !== "check-creative-compliance") {
      return { error: "Unknown BrandProof action." };
    }
    const issueKey = normalizeKey(issueInput);
    const adCopy = typeof inputs.adCopy === "string" ? inputs.adCopy.trim() : "";

    if (issueInput != null && !ISSUE_KEY_RE.test(issueKey)) {
      return {
        action: "check-creative-compliance",
        error: "Invalid Jira issueKey format (expected e.g. KAN-1)."
      };
    }
    if (adCopy.length > 5000) {
      return { action: actionKey, error: "Use ad copy of 5,000 characters or fewer." };
    }
    if (issueKey && !(await getVisibleIssues([issueKey])).has(issueKey)) {
      return {
        action: actionKey,
        issueAudit: {
          issueKey, found: false,
          error: `Issue ${issueKey} was not found or you do not have permission to view it.`
        }
      };
    }

    const rules = await getRules();
    const guidelines = describeGuidelines(rules);
    const signature = ruleSignature(rules);
    const response = {
      action: "check-creative-compliance",
      sourcePageTitle: rules.sourcePageTitle,
      guidelines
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
      const latest = await getCreative(issueKey);
      if (!latest) {
        response.issueAudit = {
          issueKey,
          found: false,
          message: `No creative has been audited on ${issueKey} yet.`
        };
      } else {
        const pins = await getPins(issueKey);
        const openPins = pins.filter((p) => !p.resolved && Number(p.version) === Number(latest.versionNum));
        response.issueAudit = {
          found: true,
          ...stripHeavyFields(latest, guidelines.source, signature),
          openPinsOnLatest: openPins.length
        };
        if (latest.adCopy?.trim()) {
          const findings = scanAdCopy(latest.adCopy, rules);
          response.savedCopyRecheck = { findings, passed: !findings.some((finding) => finding.status === "fail") };
          if (!response.savedCopyRecheck.passed) {
            response.issueAudit.readyForPublishing = false;
            response.issueAudit.publishingBlockers.push("Saved copy fails a check against the current guidelines. Correct it and re-audit.");
          }
        }
      }
      return response;
    }

    if (!adCopy && inputs.guidelinesOnly !== true) {
      const all = await listCreatives(null);
      const keys = [...new Set(all.map((c) => c.issueKey).filter((k) => ISSUE_KEY_RE.test(k)))];
      const visible = keys.length > 0 ? await getVisibleIssues(keys) : new Set();
      const visibleCreatives = all.filter((c) => visible.has(c.issueKey)).map((c) => stripHeavyFields(c, guidelines.source, signature));

      response.summary = {
        totalCreatives: visibleCreatives.length,
        approvedCount: visibleCreatives.filter((c) => c.fullyApproved).length,
        needsFixCount: visibleCreatives.filter((c) => c.passed === false).length,
        candidateLimit: ROVO_LIST_LIMIT,
        creatives: visibleCreatives
      };
    }

    return response;
  }
  return async (payload, context, boundAction) => {
    try {
      return await handleAction(payload, context, boundAction);
    } catch {
      return {
        action: boundAction || resolveActionKey(payload, context),
        error: "BrandProof could not verify access or read the requested data. Try again from Jira while signed in."
      };
    }
  };
}

export const handleRovoAction = createRovoActionHandler();
export const checkCreativeCompliance = (payload, context) => handleRovoAction(payload, context, "check-creative-compliance");
export const listApprovedAssets = (payload, context) => handleRovoAction(payload, context, "list-approved-assets");
export const getPendingPins = (payload, context) => handleRovoAction(payload, context, "get-pending-pins");
