import ResolverPkg from "@forge/resolver";
const Resolver = ResolverPkg.default || ResolverPkg;
import { listCampaignCreatives } from "../db/queries.js";

const macroResolver = new Resolver();

/**
 * Track B (Ishita): Confluence Macro resolver returning only Brand & Legal approved assets.
 */
macroResolver.define("getApprovedAssets", async () => {
  const all = await listCampaignCreatives(null);
  return all.filter((item) => item.brandApproved && item.legalApproved);
});

export const handler = macroResolver.getDefinitions();
