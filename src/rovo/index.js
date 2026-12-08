import { listCampaignCreatives, getPinsForIssue } from "../db/queries.js";
import { scanAdCopy } from "../engine/copyScanner.js";
import { getActiveBrandRules } from "../confluence/ruleParser.js";

/**
 * Track B (Ishita): Rovo Agent & MCP Action handler.
 */
export async function handleRovoAction(payload) {
  const actionKey = payload?.actionKey || payload?.context?.actionKey || "";
  const inputs = payload?.inputs || payload || {};
  const rules = await getActiveBrandRules();

  if (actionKey === "list-approved-assets") {
    const all = await listCampaignCreatives(inputs.projectKey || null);
    const approved = all.filter((c) => c.brandApproved && c.legalApproved);
    return { approvedCount: approved.length, assets: approved };
  }

  if (actionKey === "get-pending-pins" && inputs.issueKey) {
    const pins = await getPinsForIssue(inputs.issueKey);
    const pending = pins.filter((p) => !p.resolved);
    return { issueKey: inputs.issueKey, pendingCount: pending.length, pins: pending };
  }

  if (inputs.adCopy) {
    const findings = scanAdCopy(inputs.adCopy, rules);
    return { findings, sourcePageTitle: rules.sourcePageTitle };
  }

  const creatives = await listCampaignCreatives(inputs.projectKey || null);
  return { totalCreatives: creatives.length, creatives };
}
