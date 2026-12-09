# Task 3 shared rollout preflight

## Observed on 9 December 2026

| Item | Result |
| --- | --- |
| Release candidate | `55e0228d9e624218e1eeaa78aeac3b0cdeeeb517` on `origin/feat/ishita-track-b`, tested on `ishita-dev` as Forge `2.5.0`. |
| Latest remote main | `cec1d5ce65bfd52c9e2d98370f16ce52ea3c42ca`. GitHub listed no additional remote branches. |
| Latest shared release | Task 2, `3.1.0`, deployed by Ishita. No subsequent Tanmay deployment appeared in the Forge history. |
| Shared Jira installation | `9c3ad377-fb5e-4f4c-ad1f-6d1c7a2278b6`, major version 3, up to date. |
| Standalone shared Confluence installation | `48ef029c-af9d-4513-adfb-6080c450fec0`, major version 3, up to date. |
| Rulebook configuration | `BRANDPROOF_RULEBOOK_PAGE_ID=917506`, MFS on `brandproof-dev.atlassian.net`. The variable was read directly from Forge. |
| Regression tests | All 38 passed again, including the Tasks 1 and 2 suites. |

## Inventory and backup status

**Inventory update, 9 December 2026.** The installation-specific browser diagnostic found all four expected SQL tables absent and no other base tables. No Forge SQL export was required. Shared development was restored to Task 2 as `3.5.0`, and the live rulebook and attachment reset passed the post-cleanup smoke test. The authenticated Confluence scan covered 10 published pages and zero blog posts, with zero scan failures. It confirmed rulebook page `917506` and found one macro page, the disposable **BrandProof SQL Diagnostic** page `1146881`. Ishita explicitly chose to skip the native page export and approved the shared rollout. See the [SQL diagnostic result](task-3-shared-inventory-diagnostic.md#browser-diagnostic-result-on-9-december-2026).

- **Standalone Confluence app data.** The shared release's only Confluence module is the placeholder macro. Its resolver reads creative and approval rows and can create empty SQL tables on initialization. The reviewed code has no Confluence path that writes creative, approval, pin, or audit rows. The live diagnostic confirmed `creative_versions`, `approval_gates`, `image_pins`, and `audit_history` were absent and found no other base tables. No standalone SQL backup was needed.
- **Confluence content.** The MFS space, rulebook, its page history, and pages embedding the macro are Confluence content. Relinking changes the app installation association. The authenticated inventory identified the disposable page as the only published macro page visible to the scanning account. Verify that page and the MFS rulebook after reconnect.
- **Jira data.** Jira is the required installation in the candidate manifest. The existing Jira database is the source of creative versions, images, approvals, pins, and audit history. Version comparison reads the saved versions and pins. The candidate changes no Jira tables or approval write paths and the migration keeps the Jira installation ID. This was exercised on the isolated site. Establish the shared baseline before rollout and compare it after reconnect.

Before uninstalling, have a Confluence administrator record the IDs of pages that use the macro and export the MFS rulebook and any affected pages that need a content backup. A native space export is separate from the completed Forge SQL inventory. Retain content backups in a restricted location, outside Git. Record any pages or attachments the export does not cover.

## Execution after explicit approval

1. Agree on a maintenance window and confirm Tanmay's baseline with a fresh GitHub and deployment-history check. In shared Jira, use an existing approved issue to record its two latest versions, score, approval names, review pins, and how the version comparison looks. If audit history can be retrieved through an authorized read, record its latest entries. Open the existing MFS rulebook, record its page ID and current version, and keep the export from the preflight.
2. From a clean checkout of `55e0228`, run `npm test`, `npm run lint`, `npm run build:ui`, and `forge lint --environment development --non-interactive`. Inspect `forge install list --environment development --json` and `forge variables list --environment development` immediately before the change. Make sure the Jira and Confluence IDs match the table and the rulebook ID remains `917506`.
3. Remove only Forge's standalone Confluence installation with `forge uninstall --site brandproof-dev.atlassian.net --product confluence --environment development --non-interactive`. Confirm the existing Jira installation is still listed. Deploy with `forge deploy --environment development --non-interactive`, then reconnect using `forge install --site brandproof-dev.atlassian.net --product confluence --environment development --non-interactive --confirm-scopes`. Stop for review if Forge requests unexpected permission changes. Check that one row now lists Jira as required and Confluence as connected, with the original Jira installation ID.
4. Reopen the MFS rulebook and existing Jira issue. Compare them with the baseline, including versions, approvals, pins, and Compare Versions. On a separate disposable issue, run a fresh Task 1 audit and confirm **Brand & Ad Guidelines** appears without fallback. Verify Task 2's native Jira attachment resets both approvals and identifies the next version. In the macro, verify filters, preview, metadata, and Jira link. Confirm the invalidated version is removed on refresh, one new approval leaves it absent, and both new approvals publish only the newest version. Use `forge logs --environment development --since <deployment-time-UTC> --grouped --non-interactive` to inspect errors after the release.

## Recovery

If deployment fails before the compatibility change is accepted, verify that Forge still serves the previous Jira release. Restore standalone Confluence only after confirming the deployment remains on the previous compatibility model and arranging recovery of any old app data. A reinstall is not proof that the former storage was reattached.

If Forge accepts the linked manifest but reconnecting Confluence fails, retain the original Jira installation and retry just the optional Confluence connection. If the build must be rolled back, deploy a prepared corrective build based on Task 2 that retains the linked manifest and Jira SQL module. Verify installation IDs, the MFS rulebook, and Jira baseline again. Atlassian limits switching back to the former compatibility model with active installations. The old standalone database is not migrated automatically, so any retained Confluence app data needs a separate recovery or migration plan.

[Atlassian migration guidance](https://developer.atlassian.com/platform/forge/migrating-a-forge-app-to-support-multiple-atlassian-apps/) · [Forge hosted storage lifecycle](https://developer.atlassian.com/platform/forge/storage-reference/hosted-storage-data-lifecycle/) · [Confluence content export](https://support.atlassian.com/confluence-cloud/docs/export-content-to-word-pdf-html-and-xml/)
