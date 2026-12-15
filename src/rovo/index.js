import api, { route } from "@forge/api";
import { getPinsForIssue } from "../db/queries.js";
import { getRovoCreative, listRovoCreatives, ROVO_LIST_LIMIT } from "../db/rovoQueries.js";
import { scanAdCopy } from "../engine/copyScanner.js";
import { getActiveBrandRules } from "../confluence/ruleParser.js";
import { ruleSignature } from "../confluence/ruleSignature.js";
import { fetchVisibleIssueKeys } from "../macro/approvedGallery.js";
import { describeCreative, describeGuidelines } from "./evidence.js";
import { readRulebookSnapshot } from "../db/impact.js";
import { listCampaignCreatives } from "../db/queries.js";
import { analyzeImpact } from "../impact/analysis.js";
import { visibleIssueMetadata } from "../impact/jira.js";

const ISSUE_KEY_RE = /^[A-Z][A-Z0-9_]*-\d{1,20}$/i;
const PROJECT_KEY_RE = /^[A-Z][A-Z0-9_]{0,31}$/i;

function normalizeKey(value) {
  return typeof value === "string" ? value.trim().toUpperCase() : "";
}

function readActionInputs(payload) {
  const value = payload?.inputs === undefined ? payload ?? {} : payload.inputs;
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}

function invalidInput(action, error, details) {
  return { action, errorCode: "INVALID_INPUT", error, ...details };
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
  const getImpactSnapshot = deps.readRulebookSnapshot || readRulebookSnapshot;
  const listImpactCreatives = deps.listCampaignCreatives || listCampaignCreatives;
  const getImpactMetadata = deps.visibleIssueMetadata || visibleIssueMetadata;

  async function handleAction(payload = {}, context = {}, boundAction = null) {
    const actionKey = boundAction || resolveActionKey(payload, context);
    const inputs = readActionInputs(payload);
    if (!inputs) return invalidInput(actionKey, "Supply tool arguments as a JSON object.");
    const issueInput = inputs.issueKey ?? payload?.context?.jira?.issueKey;

    if (actionKey === "get-brand-impact") {
      const projectKey = inputs.projectKey == null ? null : normalizeKey(inputs.projectKey);
      if (projectKey !== null && !PROJECT_KEY_RE.test(projectKey)) return invalidInput(actionKey, "Invalid Jira projectKey format.");
      const [snapshot, liveRules] = await Promise.all([getImpactSnapshot(), getRules()]);
      if (!snapshot) return { action: actionKey, baseline: false, message: "Open Brand Impact Graph to establish the first live rulebook baseline." };
      if (ruleSignature(liveRules) !== ruleSignature(snapshot.current) || liveRules.sourcePageTitle !== "Brand & Ad Guidelines") {
        return { action: actionKey, stale: true, message: "Current live rules are unavailable or newer than the stored impact report. Refresh Impact in the Campaign Gallery." };
      }
      const all = await listImpactCreatives(projectKey);
      const metadata = await getImpactMetadata(all.map((creative) => creative.issueKey));
      const visible = all.filter((creative) => metadata[creative.issueKey]);
      const campaigns = Object.fromEntries(Object.entries(metadata).map(([key, value]) => [key, value.campaign]));
      const report = analyzeImpact({ previous: snapshot.previous, current: snapshot.current, creatives: visible, campaigns });
      return { action: actionKey, source: "LIVE — Brand & Ad Guidelines", changedAt: snapshot.changedAt, ...report };
    }

    if (actionKey === "list-approved-assets") {
      const rawProject = inputs.projectKey == null ? null : normalizeKey(inputs.projectKey);
      if (rawProject !== null && !PROJECT_KEY_RE.test(rawProject)) {
        return invalidInput(actionKey, "Invalid Jira projectKey format.", {
          approvedCount: 0,
          assets: []
        });
      }

      const all = await listCreatives(rawProject, true);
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
        return invalidInput(actionKey, "A valid Jira issueKey is required (e.g., KAN-1).", {
          pendingCount: 0,
          pins: []
        });
      }

      const visible = await getVisibleIssues([issueKey]);
      if (!visible.has(issueKey)) {
        return {
          action: "get-pending-pins",
          issueKey,
          errorCode: "ISSUE_UNAVAILABLE",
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
      return { errorCode: "UNKNOWN_ACTION", error: "Unknown BrandProof action." };
    }
    if (inputs.guidelinesOnly != null && typeof inputs.guidelinesOnly !== "boolean") {
      return invalidInput(actionKey, "guidelinesOnly must be a boolean.");
    }
    if (inputs.adCopy != null && typeof inputs.adCopy !== "string") {
      return invalidInput(actionKey, "adCopy must be text.");
    }
    const guidelinesOnly = inputs.guidelinesOnly === true;
    const adCopy = typeof inputs.adCopy === "string" ? inputs.adCopy.trim() : "";
    if (guidelinesOnly && (inputs.issueKey != null || adCopy)) {
      return invalidInput(actionKey, "Use guidelinesOnly without issueKey or adCopy.");
    }
    // A guidelines-only call never inherits an ambient Jira issue from Rovo.
    const auditIssueInput = guidelinesOnly ? null : issueInput;
    const issueKey = normalizeKey(auditIssueInput);

    if (auditIssueInput != null && !ISSUE_KEY_RE.test(issueKey)) {
      return invalidInput(actionKey, "Invalid Jira issueKey format (expected e.g. KAN-1).");
    }
    if (adCopy.length > 5000) {
      return invalidInput(actionKey, "Use ad copy of 5,000 characters or fewer.");
    }
    if (issueKey && !(await getVisibleIssues([issueKey])).has(issueKey)) {
      return {
        action: actionKey,
        issueAudit: {
          issueKey, found: false,
          errorCode: "ISSUE_UNAVAILABLE",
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
          errorCode: "NO_AUDIT",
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

    if (!adCopy && !guidelinesOnly) {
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
        errorCode: "ACTION_UNAVAILABLE",
        error: "BrandProof could not verify access or read the requested data. Check your Jira access or Atlassian connection, then try again."
      };
    }
  };
}

export const handleRovoAction = createRovoActionHandler();

export function bindBrandProofTools(handler) {
  return {
    checkCreativeCompliance: (payload, context) => handler(payload, context, "check-creative-compliance"),
    listApprovedAssets: (payload, context) => handler(payload, context, "list-approved-assets"),
    getPendingPins: (payload, context) => handler(payload, context, "get-pending-pins"),
    getBrandImpact: (payload, context) => handler(payload, context, "get-brand-impact")
  };
}

export const { checkCreativeCompliance, listApprovedAssets, getPendingPins, getBrandImpact } = bindBrandProofTools(handleRovoAction);
