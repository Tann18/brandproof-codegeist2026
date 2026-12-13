/**
 * Shared contracts between Track A (Core Engine, Forge SQL, Jira UI)
 * and Track B (Confluence Rule Parser, Macro, Trigger, Rovo & MCP).
 *
 * @typedef {Object} BrandRules
 * @property {string[]} approvedHexColors - Approved brand hex palette (e.g. ["#0052CC", "#0747A6", "#FFFFFF"])
 * @property {number} maxColorDistance - Max Euclidean RGB distance allowed before flagging off-brand color
 * @property {number} minimumContrastRatio - Minimum supported contrast ratio checked by the audit engine
 * @property {Record<string, { width: number, height: number }>} channelSpecs - Target pixel dimensions per channel
 * @property {string[]} bannedPhrases - Case-insensitive phrases prohibited in ad copy
 * @property {string[]} requiredDisclaimers - Disclaimers required when promotional claims appear
 * @property {string|null} sourcePageTitle - Confluence page title where rules were parsed from
 *
 * @typedef {Object} AuditFinding
 * @property {"pass"|"warn"|"fail"|"unavailable"} status
 * @property {"dimensions"|"color"|"contrast"|"copy"|"disclaimer"} category
 * @property {string} message
 * @property {string=} detail
 *
 * @typedef {Object} CreativeAuditResult
 * @property {boolean} passed
 * @property {number} score - 0..100 compliance score
 * @property {{ width: number, height: number, format: string }|null} dimensions
 * @property {string[]} dominantColors - Sampled hex colors from creative
 * @property {AuditFinding[]} findings
 *
 * @typedef {Object} ImagePin
 * @property {string} id
 * @property {string} issueKey
 * @property {number} version
 * @property {number} xPercent - 0..100
 * @property {number} yPercent - 0..100
 * @property {string} author
 * @property {string} comment
 * @property {boolean} resolved
 * @property {string} createdAt
 *
 * @typedef {Object} ApprovalGate
 * @property {string} issueKey
 * @property {number} version
 * @property {boolean} brandApproved
 * @property {string|null} brandApprovedBy
 * @property {boolean} legalApproved
 * @property {string|null} legalApprovedBy
 * @property {string} updatedAt
 */

export const DEFAULT_BRAND_RULES = {
  approvedHexColors: ["#0052CC", "#0747A6", "#FFFFFF", "#172B4D", "#00875A", "#FFAB00"],
  maxColorDistance: 55,
  minimumContrastRatio: 3.0,
  channelSpecs: {
    instagram: { width: 1080, height: 1080 },
    linkedin: { width: 1200, height: 628 },
    story: { width: 1080, height: 1920 },
    banner: { width: 1200, height: 400 }
  },
  bannedPhrases: [
    "100% guaranteed",
    "free forever",
    "risk free",
    "miracle cure",
    "number one in the world"
  ],
  requiredDisclaimers: [
    "terms apply"
  ],
  sourcePageTitle: "Q4 Brand & Legal Guidelines"
};
