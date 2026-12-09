# Task 3 shared inventory diagnostic proposal

## Standalone Forge SQL

Prepare the diagnostic from the current shared release baseline `cb38a43` in a temporary checkout, using the existing app ID and standalone manifest. Add one temporary `scheduledTrigger` with interval `hour`, one function, and its export. Keep the existing manifest compatibility, scopes, resource paths, and Jira modules. A scheduled function avoids an externally callable endpoint and can run without a browser. Forge schedules its first run shortly after deployment.

The handler should run only when trusted `getAppContext()` returns app ID `c9089565-21f7-4fe3-8c41-cf0e5f7230ce` and standalone shared Confluence installation ID `48ef029c-af9d-4513-adfb-6080c450fec0`. Check both before touching SQL. In particular, Jira installation `9c3ad377-fb5e-4f4c-ad1f-6d1c7a2278b6` must take the no-op path. There is no payload and no way for callers to select an installation.

The complete query set is read-only:

1. Query `INFORMATION_SCHEMA.TABLES` in the current database for an inventory of base tables. Check that the current database is identified and the metadata read succeeded before treating an empty result as evidence.
2. For each discovered table among `creative_versions`, `approval_gates`, `image_pins`, and `audit_history`, run its predefined `SELECT COUNT(*) AS row_count FROM ...`. Record absent tables separately from present tables with zero rows. Flag any unfamiliar table name for review without executing additional SQL against it.
3. Write one summary with the installation ID, app version, per-table counts, and any unresolved metadata or count errors to Forge logs. Never log row contents. Do not call `ensureSchema()`; it can create tables. An inaccessible database, missing diagnostic invocation, metadata failure, unfamiliar table, or count failure is an incomplete result.

After approval, lint and deploy the temporary build to shared `development`, capture the scheduled function's logs with `forge logs --environment development --functionKey conf-sql-inventory --since 20m --grouped --non-interactive`, then redeploy the clean Task 2 baseline to remove the trigger. Verify both installation IDs and the MFS setting after cleanup. This is two deployments to the same environment and can change its reported minor version. Inspect the diff and stop if Forge requests new scopes, a major upgrade, or any installation action.

Zero rows across a complete inventory means no Forge SQL data needs exporting. If any rows exist, leave the old installation in place and confirm ownership with Ishita and Tanmay. Obtain a sanctioned, verified export or recovery path before relinking. The diagnostic does not export rows. Keep any sensitive data outside the repository.

## Confluence page inventory and backups

1. An authenticated Confluence administrator should inspect the published rulebook at [page 917506](https://brandproof-dev.atlassian.net/wiki/spaces/MFS/pages/917506/Brand+Ad+Guidelines), recording its page ID, version, restrictions, and any attachments. Preserve the original page. The page ID is referenced by the shared Forge variable.
2. Use a read-only Confluence REST v2 scan for visible published pages and blog posts. List with `GET /wiki/api/v2/pages` and `GET /wiki/api/v2/blogposts`, follow pagination, and retrieve the ADF bodies for entries that do not include them in the list. Match extension references to this app ID and `brandproof-approved-library`. Record content ID, space ID, published version, link, and whether the match needs verification. Record request failures and any restricted spaces that the scanning user could not read. Have the relevant space owners check restricted content and drafts where applicable. A CQL macro search is a useful cross-check, but an empty indexed search is insufficient to establish that there are no Forge macro instances.
3. Export the rulebook and confirmed affected content using Confluence's native custom space export in an approved private location. Include relevant attachments and keep the original page IDs and versions in the inventory. Reopen the archives and check their coverage. Keep native page exports separate from any Forge SQL export. A page export is a recovery copy and importing it later is not a guarantee of retaining the original page ID or restrictions.

The admin can perform these reads using their existing session or an approved REST client without sharing credentials. No connected tool in this session has authenticated access to the shared Confluence tenant. No live SQL counts, page inventory, or export have been obtained.

### Run the page scan in your signed-in browser

1. Open the shared [MFS rulebook](https://brandproof-dev.atlassian.net/wiki/spaces/MFS/pages/917506/Brand+Ad+Guidelines) in Chrome or Edge as the Confluence administrator. Verify you can read it and note any page restrictions or unpublished edits.
2. Open [the scanner](task-3-scan-shared-confluence.js) in the workspace. Review and copy the code. In the shared Confluence tab, press **F12**, select **Console**, run the script, and wait for `BRANDPROOF_PAGE_INVENTORY`. The script runs only on the shared Confluence origin. It uses authenticated GET requests, follows pagination, and prints metadata for matches and failures. It sends nothing to another site. If the browser or your organization blocks running a console script, use an approved REST client with the same endpoints and your own credentials.
3. Save the JSON printed after `BRANDPROOF_PAGE_INVENTORY` in an approved private location. Open each match, verify the macro in the editor if the report says the app must be confirmed, and leave the page as published. Review every entry in `failures`. Ask owners of spaces or pages you cannot read to check them, and ask owners to check any relevant archived pages and drafts. The script scans published pages and blog posts visible to your account.
4. In each affected space, use the **More actions** menu beside the space name, then **Space settings → General → Export space**. Choose a custom export and include the MFS rulebook and confirmed affected pages, grouped by space. Save the downloaded archive privately. Choose an archive format that includes attachments if they are needed, and open the archive to verify coverage. If space export is unavailable, use the page's **More actions → Export** and record any missing attachments or versions separately. Record page restrictions and IDs in the inventory because exports do not guarantee they can be restored under the same IDs.
5. Share only the affected page IDs, any unresolved coverage gaps, and whether each export was checked. Keep the page bodies and archives in the approved private location.

[Forge scheduled triggers](https://developer.atlassian.com/platform/forge/manifest-reference/modules/scheduled-trigger/) · [Trusted runtime context](https://developer.atlassian.com/platform/forge/runtime-reference/app-context-api/) · [Forge SQL query policy](https://developer.atlassian.com/platform/forge/storage-reference/sql-query-policy/) · [Confluence REST v2](https://developer.atlassian.com/cloud/confluence/rest/v2/intro/) · [Confluence content export](https://support.atlassian.com/confluence-cloud/docs/export-content-to-word-pdf-html-and-xml/)

## Attempt on 9 December 2026

Forge rejected the first manifest at lint because the function key exceeded 23 characters. With the shorter key, the temporary deployment succeeded as shared development `3.2.0`. A local fixture verified the Jira and wrong-app contexts return before SQL and that the mocked Confluence case issues only SELECT statements. The scheduled function produced no Forge log entries during the observation window or the final check after cleanup. Table existence and counts remain unknown for all four expected tables. No SQL export was created.

The clean `cb38a43` Task 2 baseline was restored as version `3.3.0`, removing the scheduled function. Both existing installation IDs remained up to date. The shared rulebook variable was still `917506`. All 32 baseline tests, project lint and the UI build passed. Recent shared logs contained no entries. A post-cleanup interactive Jira smoke test is still needed to verify live functionality independently.

## Browser-invoked diagnostic prepared for approval

The temporary build starts from clean Task 2 commit `cb38a43`. It points the existing Confluence macro at a separate diagnostic resource, preserving its module key and resolver binding. The resolver uses the trusted Forge runtime app and installation IDs plus the server-side authenticated account ID. It permits only the standalone shared Confluence installation and the Ishita account verified by Forge CLI. It does not accept parameters. Jira, the linked isolated installation, other accounts, and an unexpected Forge environment fail before any SQL.

The resolver issues fixed SELECT counts for the four known tables plus a schema-catalog read. It returns only table names and counts, classifying a missing table, a failed read and an empty table separately. Unexpected catalog entries are surfaced by name without querying those tables. An incomplete result must not be treated as zero rows. It performs no schema initialization and does not log query results, database errors, or record contents.

The resolver was tested locally against an in-memory SQLite fixture behind a mock Forge client. Tests checked zero SQL on denied requests, counts, missing and unexpected tables, and suppression of raw errors. The real target is the only authorized Forge installation, so a positive Forge runtime invocation remains pending. All 32 Task 2 tests and both UI builds passed, and Forge lint reported only the existing Rovo warning.

### Deployment and immediate cleanup after approval

1. Recheck the clean shared Task 2 release, both installation IDs, and the rulebook setting. Agree on a short browser test window because the existing shared Confluence macro will temporarily display the diagnostic. Keep a separate clean `cb38a43` build available for cleanup.
2. In the temporary diagnostic checkout, build the existing Jira UI with `npm run build:ui`. Build the diagnostic from `static/jira-ui` with `npm exec -- vite build --config inventory.vite.config.js`. Run `forge lint --environment development --non-interactive`, then `forge deploy --environment development --non-interactive`. Stop for review if Forge requests a major upgrade or installation action. The two installations stay separate.
3. Have Ishita invoke the diagnostic using the browser steps below and report the summary or error. Redeploy the clean `cb38a43` build immediately after receiving the output. Also restore it if the browser test cannot be performed within the agreed window. Verify both installation IDs, the rulebook setting, Forge logs, and a read-only Jira smoke test after cleanup.

### Exact browser steps

1. Sign in to `brandproof-dev.atlassian.net` with the same Ishita account used by Forge CLI.
2. Open a shared Confluence test page that already contains **BrandProof Approved Assets** and reload it after deployment. If there is no suitable page, start a disposable Confluence draft and insert **BrandProof Approved Assets** from the slash menu. Start in the editor preview. If the editor cannot run the macro, use a disposable published test page with approval. Leave the MFS rulebook page unchanged.
3. In **BrandProof storage inventory**, click **Run read-only inventory** once. Copy the displayed summary, including `complete`, `installation`, `version`, `tables`, and `catalog`, or send the error shown. The expected installation ends in `080c450fec0`. The result contains no row contents.
4. After cleanup is confirmed, reload the test page to verify the original macro view returns. Discard a diagnostic-only draft after you have saved the summary.

## Browser diagnostic result on 9 December 2026

Shared version `3.4.0` returned `authorized: true`, `complete: true`, and a checked catalog for standalone Confluence installation `48ef029c-af9d-4513-adfb-6080c450fec0`. All four expected tables were absent: `creative_versions`, `approval_gates`, `image_pins`, and `audit_history`. The catalog found no other base tables, so no Forge SQL rows require backup or migration from this installation. The Confluence page inventory and native content backups are separate.

Receipt of the result ended the test window early. The automatic restore redeployed clean Task 2 commit `cb38a43` as shared version `3.5.0`. The original installations remained separate and up to date, and Forge still reported rulebook page ID `917506`. All 32 baseline tests passed after cleanup. The tester confirmed the inventory button disappeared, a fresh Jira audit used the live rulebook without fallback, both approval roles worked, and a native Jira attachment disabled approvals and prompted for the next audit. The recent Forge log query returned no entries.
