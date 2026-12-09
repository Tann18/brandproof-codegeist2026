# Task 2 · Automatic approval reset

BrandProof reuses its Jira issue update trigger. When Jira reports an attachment addition or removal, the approval gate resets for the next creative version. The existing audit workflow creates that version when the user uploads and audits the file in BrandProof Studio. The latest saved audit remains visible while the new audit is pending. Approval writes require the requested version to match both the latest saved audit and the approval gate.

Unrelated issue updates and self-generated events are ignored. The trigger checks the Jira changelog ID against audit history when the ID is present. If a later audit already covers an older event, the trigger leaves the approval gate alone. No manifest, permission, schema, or dependency changes were needed.

## Isolated verification

Forge app version `2.3.0` was deployed to `ishita-dev` on `one-atlas-ouiz.atlassian.net`. The local suite passed all 32 tests. Project lint, the Jira UI production build, and `git diff --check` passed. Forge lint reported zero errors and one existing `app.rovo` warning unrelated to this change.

| Check on `DESIGN-1` | Result |
| --- | --- |
| Add a PNG using Jira's native attachment control | The before and after screenshots show that v7 went from both approvals granted to disabled approval controls and a warning to audit v8. |
| Upload and audit the same PNG in BrandProof | The tester confirmed v8 was created, the warning cleared, and both approvals were enabled and initially unapproved. |
| Reapprove v8 | The tester confirmed Brand approval left Legal pending. Legal approval restored the final approval status in the panel. |
| View v7 after v8 was approved | The tester confirmed the controls were disabled and the panel directed reviewers to v8. The approval gate stores one current state per issue, so the historical view does not establish which approvals were granted on v7. |
| Edit the Jira description | The tester confirmed both v8 approvals persisted after refresh. |

The filtered Forge log query returned no entries for the trigger. The attachment reset is confirmed by the Jira state change. Successful trigger handling records an audit history entry rather than writing a Forge console message. The general log query returned two Confluence fallback warnings and no error-level entries. The cause of those isolated rulebook lookups was outside this approval test. Duplicate events and attachment removal are covered by unit tests and were not part of the live run.

## Shared integration plan

1. Before deployment, compare the remote branch heads and the Forge `development` deployment history again. The initial review showed `main` at `cec1d5c` and no newer Tanmay deployment after the Task 1 shared release. Both shared product installations currently show major version 3.
2. After approval for shared deployment, build the Jira UI from the reviewed Task 2 commit on `feat/ishita-track-b` and deploy it to Forge `development` for `brandproof-dev.atlassian.net`. Keep the configured MFS rulebook page `917506`. Verify the resulting app version and both installations. A code-only deployment is expected to be a minor release. If Forge reports a major upgrade or asks for installation consent, report the reason before proceeding.
3. On an agreed shared test issue, verify the live Confluence rule source, approve both roles, add a disposable Jira attachment, audit the replacement, and approve both roles again. Confirm the version selector and an unrelated Jira edit behave as they did in isolation. Review shared logs and record the deployment and smoke test results.

## Shared deployment results

On 9 December 2026, Forge deployed reviewed commit `11f3dd49a28f3ee111532e2e1ecd74804bbda921` to `development` as version `3.1.0` for `brandproof-dev.atlassian.net`. Before deployment, GitHub listed `main` at `cec1d5c`, and Forge history showed the Task 1 release as the latest shared deployment. No newer remote branch or deployment from Tanmay was visible.

All 32 unit tests passed again and the Jira UI production build succeeded. Forge's predeployment lint reported one warning. After deployment, Forge listed the Jira and Confluence installations as up to date on major version 3. No installation upgrade was required. The shared `BRANDPROOF_RULEBOOK_PAGE_ID` was `917506` before and after deployment.

The shared Jira smoke test passed on `KAN-1`. The tester confirmed both approvals worked on v8. Adding a PNG through Jira's native attachment control disabled both approval buttons and displayed “A Jira attachment changed. Run a new audit to create creative v9 before approving.” A fresh v9 audit cleared the warning and started with both approvals unset. Brand and Legal then approved v9 successfully.

The tester also confirmed that the live Confluence rulebook, version selector, and Compare Versions worked on the shared issue. The post-test Forge log query for shared `development` returned no entries in the preceding 30 minutes. The Jira smoke test provides the evidence for trigger execution and successful reapproval.
