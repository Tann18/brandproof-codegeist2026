import { FALLBACK_SOURCE_TITLE, RULEBOOK_TITLE } from "../confluence/ruleParser.js";
import { isApprovalVersionCurrent } from "../engine/approvalGate.js";
import { validImageColors, validImageDimensions } from "../engine/auditCreative.js";

export function describeRuleSource(title) {
  const kind = title === RULEBOOK_TITLE ? "live" : title === FALLBACK_SOURCE_TITLE ? "fallback" : "unknown";
  return { kind, title: kind === "unknown" ? null : title };
}

export function describeGuidelines(rules) {
  return {
    source: describeRuleSource(rules.sourcePageTitle),
    approvedHexColors: rules.approvedHexColors || [],
    channelSpecs: rules.channelSpecs || {},
    minimumContrastRatio: rules.minimumContrastRatio ?? 3,
    bannedPhrases: rules.bannedPhrases || [],
    requiredDisclaimers: rules.requiredDisclaimers || [],
    disclaimerTrigger: "The audit checks required disclaimers when it detects a promotional claim."
  };
}

export function describeCreative(creative, currentSource = { kind: "unknown" }, currentSignature = null) {
  const { issueKey, projectKey, versionNum, title, channel, filename, createdAt, auditResult, gate } = creative;
  const gateVersion = gate?.version ?? null;
  const current = isApprovalVersionCurrent({ requestedVersion: versionNum, latestCreativeVersion: versionNum, gateVersion });
  const brandApproved = current && Boolean(gate.brandApproved);
  const legalApproved = current && Boolean(gate.legalApproved);
  const requiresReaudit = gateVersion !== null && !current;
  const approvalStatus = requiresReaudit ? "Pending Re-Audit"
    : brandApproved && legalApproved ? "Final Approved"
    : brandApproved ? "Waiting on Legal Sign-Off"
    : legalApproved ? "Waiting on Brand Sign-Off"
    : "Waiting on Brand + Legal Sign-Off";
  const hasAudit = Number.isFinite(auditResult?.score) && typeof auditResult?.passed === "boolean";
  const findings = Array.isArray(auditResult?.findings) ? auditResult.findings : [];
  const failedChecks = findings.filter((finding) => finding?.status === "fail");
  const warningChecks = findings.filter((finding) => finding?.status === "warn");
  const unavailableChecks = findings.filter((finding) => finding?.status === "unavailable");
  const auditRuleSource = describeRuleSource(auditResult?.rulesSourcePageTitle);
  const blockers = [];
  if (requiresReaudit) {
    blockers.push(gateVersion > versionNum
      ? `The approvals are waiting for v${gateVersion}, consistent with an attachment reset. Audit the updated creative before requesting approvals.`
      : "The latest creative and the approval gate have different versions. Run a fresh audit before relying on approvals.");
  } else if (!brandApproved || !legalApproved) {
    blockers.push(approvalStatus);
  }
  if (!hasAudit) blockers.push("No valid saved audit result is available.");
  else if (failedChecks.length > 0) {
    for (const check of failedChecks) blockers.push(`Failed audit check (${check.category}): ${check.message}`);
  } else if (!auditResult.passed && unavailableChecks.length === 0) {
    blockers.push("The saved audit is marked failed. Details of its failed checks are unavailable.");
  }
  if (unavailableChecks.length > 0) {
    for (const check of unavailableChecks) blockers.push(`Unavailable audit check (${check.category}): ${check.message}`);
  } else if (hasAudit && auditResult.passed &&
      (!validImageDimensions(auditResult.dimensions) || validImageColors(auditResult.dominantColors).length < 2)) {
    blockers.push("The saved audit has incomplete image measurements. Run a fresh audit before publishing.");
  }
  if (auditRuleSource.kind === "fallback" || currentSource.kind === "fallback") {
    blockers.push("Live Confluence guidelines have not been verified for this publishing decision.");
  }
  if (auditRuleSource.kind === "unknown") blockers.push("The saved audit did not record its rule source. Run a fresh audit to verify it.");
  if (currentSource.kind === "live" && auditRuleSource.kind === "live" &&
      auditResult?.rulesSignature !== currentSignature) {
    blockers.push(auditResult?.rulesSignature
      ? "The live guidelines have changed since the saved audit. Run a fresh audit."
      : "The saved audit did not record the rules it used. Run a fresh audit to verify them.");
  }

  return {
    issueKey, projectKey, versionNum, title, channel, filename, createdAt,
    auditAvailable: hasAudit,
    score: hasAudit ? auditResult.score : null,
    passed: hasAudit ? (auditResult.passed && unavailableChecks.length === 0 &&
      validImageDimensions(auditResult.dimensions) && validImageColors(auditResult.dominantColors).length >= 2) : null,
    dimensions: auditResult?.dimensions || null,
    dominantColors: auditResult?.dominantColors || [],
    findings,
    failedChecks,
    warningChecks,
    unavailableChecks,
    auditRuleSource,
    gateVersion,
    brandApproved,
    legalApproved,
    approvalStatus,
    fullyApproved: brandApproved && legalApproved,
    requiresReaudit,
    pendingVersion: requiresReaudit && gateVersion > versionNum ? gateVersion : null,
    readyForPublishing: blockers.length === 0 && currentSource.kind === "live",
    publishingBlockers: blockers
  };
}
