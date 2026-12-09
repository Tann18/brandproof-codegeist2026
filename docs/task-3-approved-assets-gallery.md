# Task 3 · Confluence Approved Assets Gallery

## Implementation

Insert the **BrandProof Approved Assets** macro in a Confluence page. It uses the same Custom UI build and styling as Jira, with a read-only gallery for the macro. Each card shows an image preview, title, channel, score, version, Brand and Legal approvers, approval date, and a direct Jira link. Search covers titles and Jira issue or project keys. The channel filter and page controls work with search.

The resolver reads existing creative and approval records from Forge SQL. A creative qualifies only when it is the newest audited version on the issue and both approvals belong to that exact version. Each page is checked against the viewer's Jira issue permissions. Preview requests independently repeat the permission and version checks and fetch a single image. The gallery reads current state when it opens, when the browser tab becomes visible again, and on **Refresh**. It uses no copy of the creative or approval data in Confluence.

The linked installation declares Jira as required and Confluence as optional. Forge uses the existing Jira installation for both products. No database schema, scopes, or dependencies were added.

## Isolated deployment and validation

- Environment `ishita-dev` on `one-atlas-ouiz.atlassian.net`. Jira retained installation ID `afa8407e-bb62-4748-bce3-272b6747f148`. Forge reported one up-to-date installation covering Jira and Confluence after the relink. The rulebook setting stayed `3309579`.
- Version `2.4.0` rendered the macro, but the live SQL list query returned error 1210 because Forge rejected the parameterized `LIMIT`. Version `2.5.0` uses a fixed numeric limit of 50 while binding the search, filter, and cursor values. An explicit null cursor starts the first page without depending on SQL collation.
- The final automated suite passed 38 tests, including the Task 1 and Task 2 regressions, eligibility and preview permission tests, pagination, filters, and the fixed SQL limit. Project lint and the production build passed. Forge validation reported the existing Rovo manifest warning.
- On `DESIGN-1`, the tester confirmed the v9 card showed the image, title, channel, score, version, both approvers, and a working Jira link. Issue search and channel filtering worked. Adding a native Jira attachment disabled approvals and removed v9 on refresh. A fresh audit created v10 using the live **Brand & Ad Guidelines**. Brand approval alone left the gallery empty for the issue, and dual approval restored only v10.
- Forge SQL logged the bound-limit failure before the fix. A log query starting immediately after the `2.5.0` deployment returned no entries. The browser results are the evidence of live behavior.

## Shared integration plan

The initial read-only preflight found Task 2 running in Forge `development`, with separate Jira and Confluence installations on `brandproof-dev.atlassian.net`. The subsequent diagnostic and rollout checks are recorded below and in the [shared rollout preflight](task-3-shared-rollout-preflight.md).

1. Obtain explicit approval for the shared Confluence uninstall, deployment, and reconnect. Agree on an installation window with Tanmay. Record both installation IDs, verify `BRANDPROOF_RULEBOOK_PAGE_ID=917506`, and record representative Jira versions and approvals as the baseline.
2. Inventory pages that embed BrandProof and check whether the standalone Confluence installation has app-owned data that needs to be retained. The old macro's code only reads SQL, but this is not a live inventory. The Forge CLI cannot inspect hosted SQL rows directly. If any app-owned data is identified, obtain a verified export or a recovery plan with Atlassian before uninstalling. Existing Confluence content, including the MFS rulebook, is separate from that app storage. Check that affected pages and macros render after reconnecting.
3. Build and validate the approved commit before the maintenance window. Remove only the standalone Confluence installation from shared `development`, then deploy the linked manifest to that environment and reconnect Confluence to the existing Jira installation. Never uninstall Jira. Verify Forge reports the original Jira installation ID with both products and confirm the rulebook setting stayed `917506`. The Confluence macro may be unavailable during the change.
4. Test on an agreed shared issue and Confluence test page. Verify the live MFS rulebook, existing creative versions and approvals, preview and Jira links, filters, attachment invalidation, v-next dual approval, and version comparison. Check Forge logs and record the observed results.
5. Treat the compatibility change as a migration. The old Confluence installation's app storage does not automatically move to the linked installation. Atlassian also limits reverting to the old compatibility model while installations exist. If the gallery needs to be rolled back after migration, prepare a compatible corrective build that retains the linked installation and existing Jira data. Do not assume that redeploying the old manifest restores the old installation.

## Shared rollout results

On 9 December 2026, Forge deployed commit `55e0228d9e624218e1eeaa78aeac3b0cdeeeb517` to shared `development` as version `3.6.0`. The final preflight found no newer GitHub branch or Forge deployment from Tanmay. The migration removed only the standalone Confluence installation and then connected Confluence as optional under the existing required Jira installation `9c3ad377-fb5e-4f4c-ad1f-6d1c7a2278b6`. Forge lists both products under that ID as up to date. The scope set was unchanged and `BRANDPROOF_RULEBOOK_PAGE_ID` stayed `917506`.

Before removal, the standalone Confluence SQL diagnostic found `creative_versions`, `approval_gates`, `image_pins`, and `audit_history` absent and found no other base tables. No SQL export was needed. The authenticated Confluence scan covered 10 published pages, no blog posts, and no failures. It identified the existing rulebook and one macro page, the disposable **BrandProof SQL Diagnostic** page `1146881`. Ishita explicitly accepted the remaining risk and chose to skip the Confluence page export. The rollout did not edit Confluence pages or touch the Jira installation itself.

The tester confirmed that the existing MFS rulebook and macro page remained intact. Existing Jira creative versions, audit results, approval functionality, and Compare Versions worked after the relink. A fresh audit used **Brand & Ad Guidelines** without fallback. The shared macro displayed approved creatives with image previews and working Jira links. A native Jira attachment disabled approvals and removed the outdated card. A fresh audit and dual approval returned only the new version. No browser errors were reported.

The final 38-test regression suite passed, including Tasks 1 and 2. Project lint, Forge validation, and the production UI build passed. Forge validation reported the existing `app.rovo` warning. The post-deployment Forge log query returned no entries, so the live browser smoke test provides the evidence for the shared workflow.

Platform references include [Forge SQL partitioning](https://developer.atlassian.com/platform/forge/storage-reference/sql/), [multiple-app migration and rollback constraints](https://developer.atlassian.com/platform/forge/migrating-a-forge-app-to-support-multiple-atlassian-apps/), and [the hosted storage lifecycle](https://developer.atlassian.com/platform/forge/storage-reference/hosted-storage-data-lifecycle/).
