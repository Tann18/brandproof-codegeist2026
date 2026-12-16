import { DEFAULT_BRAND_RULES } from "../contracts/types.js";

const PROMO_CLAIM_PATTERNS = [
  /\bfree\b/i,
  /\bguarantee[d]?\b/i,
  /\b\d+%\s*off\b/i,
  /\bsave\s+\$?\d+/i,
  /\blimited\s+time\b/i
];

export function normalizeForMatch(value) {
  return String(value || "")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/**
 * Deterministically scans ad copy against Confluence Brand & Legal rules.
 */
export function scanAdCopy(adCopy, rules = DEFAULT_BRAND_RULES) {
  const text = (adCopy || "").trim();
  const findings = [];

  if (!text) {
    findings.push({
      status: "warn",
      category: "copy",
      message: "No ad copy provided for compliance scan.",
      detail: "Add headline or body copy to verify legal disclaimers."
    });
    return findings;
  }

  const normalizedText = normalizeForMatch(text);
  const bannedFound = (rules.bannedPhrases || []).filter((phrase) => {
    const normPhrase = normalizeForMatch(phrase);
    return normPhrase && normalizedText.includes(normPhrase);
  });

  if (bannedFound.length > 0) {
    findings.push({
      status: "fail",
      category: "copy",
      message: `Prohibited claim detected: ${bannedFound.map((p) => `"${p}"`).join(", ")}`,
      bannedPhrases: bannedFound,
      detail: `Blocked by ${rules.sourcePageTitle || "Brand Guidelines"}.`
    });
  } else {
    findings.push({
      status: "pass",
      category: "copy",
      message: "No prohibited claims found in ad copy."
    });
  }

  const hasPromoClaim = PROMO_CLAIM_PATTERNS.some((re) => re.test(text));
  if (hasPromoClaim && (rules.requiredDisclaimers || []).length > 0) {
    const missing = rules.requiredDisclaimers.filter((req) => {
      const normReq = normalizeForMatch(req);
      return normReq && !normalizedText.includes(normReq);
    });
    if (missing.length > 0) {
      findings.push({
        status: "fail",
        category: "disclaimer",
        message: `Promotional claim requires disclaimer: ${missing.map((d) => `"${d}"`).join(", ")}`,
        missingDisclaimers: missing,
        detail: "Add required legal disclaimer text to the ad copy."
      });
    } else {
      findings.push({
        status: "pass",
        category: "disclaimer",
        message: "Required promotional legal disclaimer is present."
      });
    }
  }

  return findings;
}
