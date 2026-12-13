import { createHash } from "node:crypto";

// Compare the effective audit rules without storing the Confluence page body.
export function ruleSignature(rules) {
  const channels = Object.entries(rules.channelSpecs || {}).map(([name, spec]) => [name, spec.width, spec.height]);
  channels.sort(([a], [b]) => a.localeCompare(b));
  const effectiveRules = [
    [...(rules.approvedHexColors || [])].sort(),
    channels,
    [...(rules.bannedPhrases || [])].sort(),
    [...(rules.requiredDisclaimers || [])].sort(),
    rules.minimumContrastRatio ?? 3,
    rules.maxColorDistance ?? 55
  ];
  return createHash("sha256").update(JSON.stringify(effectiveRules)).digest("hex");
}

export function withAuditRuleSource(auditResult, rules) {
  return {
    ...auditResult,
    rulesSourcePageTitle: rules.sourcePageTitle,
    rulesSignature: ruleSignature(rules)
  };
}
