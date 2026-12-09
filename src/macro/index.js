import ResolverPkg from "@forge/resolver";
import api, { route } from "@forge/api";
import { findApprovedAssetPreview, listApprovedAssetRows } from "../db/approvedAssets.js";
import { createApprovedGallery, fetchVisibleIssueKeys } from "./approvedGallery.js";

const Resolver = ResolverPkg.default || ResolverPkg;
const macroResolver = new Resolver();
const gallery = createApprovedGallery({
  listRows: listApprovedAssetRows,
  findPreview: findApprovedAssetPreview,
  getVisibleIssueKeys: (keys) => fetchVisibleIssueKeys(
    (issueIdsOrKeys) => api.asUser().requestJira(route`/rest/api/3/issue/bulkfetch`, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ issueIdsOrKeys, fields: ["summary"] })
    }),
    keys
  )
});

macroResolver.define("getApprovedAssets", ({ payload }) => gallery.list(payload));
macroResolver.define("getApprovedAssetPreview", ({ payload }) => gallery.preview(payload));

export const handler = macroResolver.getDefinitions();
