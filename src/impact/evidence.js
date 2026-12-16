import { evaluateEvidence, validImageColors, validImageDimensions } from "../engine/evaluateEvidence.js";
import { normalizeForMatch } from "../engine/copyScanner.js";

export function evaluateSavedCreative(creative, rules) {
  const audit = creative.auditResult || {};
  return evaluateEvidence({
    dimensions: validImageDimensions(audit.dimensions) ? audit.dimensions : null,
    dominantColors: validImageColors(audit.dominantColors),
    adCopy: creative.adCopy,
    channel: creative.channel || "",
    rules
  });
}

const severity = { pass: 0, warn: 1, fail: 2 };

export function compareChangedFindings(changes, channel, previous, current) {
  const applicable = changes.filter(({ key }) => !key.startsWith("dimensions:") || key.slice(11) === channel?.toLowerCase());
  return applicable.map(({ key, label }) => {
    const category = key.startsWith("dimensions:") ? "dimensions"
      : key === "colors" || key === "maxColorDistance" ? "color"
      : key === "bannedPhrases" ? "copy"
      : key === "disclaimers" ? "disclaimer" : key;
    const check = (findings) => {
      const finding = findings.find((entry) => entry.category === category)
        || (category === "disclaimer" && findings.find((entry) => entry.category === "copy" && entry.status === "unavailable"));
      return {
        status: finding?.status || "pass",
        reason: finding?.message || "No promotional disclaimer is required for the saved copy.",
        violations: finding?.bannedPhrases || finding?.missingDisclaimers || []
      };
    };
    const before = check(previous);
    const after = check(current);
    const priorViolations = new Set(before.violations.map(normalizeForMatch));
    const newViolations = after.violations.filter((value) => !priorViolations.has(normalizeForMatch(value)));
    const manual = before.status === "unavailable" || after.status === "unavailable";
    const worsened = !manual && (severity[after.status] > severity[before.status] || newViolations.length > 0);
    return { guideline: key, label, before, after, manual, worsened, newViolations };
  });
}

export function creativeImpactStatus({ manual, affected, priorFailure, newFailure }) {
  if (manual) return "manual-review";
  if (priorFailure) return "already-noncompliant";
  if (newFailure) return "newly-noncompliant";
  return affected ? "new-warning" : "unaffected";
}
