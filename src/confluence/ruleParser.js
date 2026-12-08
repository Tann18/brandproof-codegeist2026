import { DEFAULT_BRAND_RULES } from "../contracts/types.js";

/**
 * Track B (Ishita): Replace/extend this with live Confluence REST API parsing
 * of the team's Brand & Legal Guidelines page.
 */
export async function getActiveBrandRules() {
  return DEFAULT_BRAND_RULES;
}
