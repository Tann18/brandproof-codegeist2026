# Task 5 · BrandProof MCP integration

BrandProof uses Atlassian's hosted Forge MCP endpoint. Its existing `rovo:mcp` module publishes the same three read-only actions used by BrandProof Copilot. Task 5 keeps their keys, existing Jira and Confluence permissions, and existing storage. It adds no remote service, write tools, scopes, or dependencies.

## Tool contract

| Action | Example arguments for the isolated site | Expected result |
| --- | --- | --- |
| `check-creative-compliance` | `{"issueKey":"DESIGN-1"}` | Latest saved audit and rule provenance, separate failures and warnings, current rule source, approval status, and publishing blockers. |
| `check-creative-compliance` | `{"guidelinesOnly":true}` | Live or fallback guidelines only. Even when Jira supplies an open-issue context, this call does not read issue or campaign data. Omit `issueKey` and `adCopy`. |
| `check-creative-compliance` | `{"adCopy":"Save 20% today!"}` | Deterministic copy findings, including any missing promotional disclaimer required by the active rules. It does not create a saved audit. |
| `list-approved-assets` | `{"projectKey":"DESIGN"}` | Visible creatives with both approvals on the latest version. The list considers up to 50 recent candidates. |
| `get-pending-pins` | `{"issueKey":"DESIGN-1"}` | Unresolved pins and an indication of whether each pin belongs to the latest version. An empty list can be valid. |

Malformed inputs return `INVALID_INPUT`. A missing or inaccessible Jira issue returns `ISSUE_UNAVAILABLE`. A visible issue without a saved audit returns `NO_AUDIT`. A transport, access, or backend read failure returns `ACTION_UNAVAILABLE` without raw error details. The issue result places its codes under `issueAudit`; other action errors include the code at the top level. The handlers use the connected user's Jira and Confluence permissions.

## Connect the VS Code Codex extension to the isolated site

1. In [Atlassian Administration](https://admin.atlassian.com/), open **Apps → Sites → one-atlas-ouiz.atlassian.net → Connected apps**. Open the existing **BrandProof** app details. In **Tools**, enable external MCP exposure for the isolated installation. If controls are per tool, select the three BrandProof actions above.
2. In the Codex panel in VS Code, open the gear menu, select **MCP servers**, and add a **Streamable HTTP** server named `brandproof-isolated`. Set its URL to `https://mcp.atlassian.com/forge/c9089565-21f7-4fe3-8c41-cf0e5f7230ce`, save, and restart Codex. Alternatively, open the Codex `config.toml` through the gear menu and add this entry if it is missing.

   ```toml
   [mcp_servers.brandproof-isolated]
   url = "https://mcp.atlassian.com/forge/c9089565-21f7-4fe3-8c41-cf0e5f7230ce"
   ```

3. Select **Authenticate** for the server when prompted. Select only **one-atlas-ouiz.atlassian.net** in the browser consent screen. Start a new Codex chat and use `/mcp` to confirm the connection and discover the three names ending in `_ishita_dev`.
4. Ask Codex to invoke each tool with the arguments in the contract table and inspect the actual tool output. Compare the saved score, rule source, findings, and approval status with BrandProof Studio. A successful guidelines-only result contains neither an issue audit nor a campaign summary.

The MCP URL is app-specific. The OAuth site choice is what selects the installation. Tool exposure is administered per installation. The external connection uses the existing Forge tool registry and the connected Atlassian account.

## Isolated validation

Forge deployed the refinement on 13 December 2026 as `ishita-dev` version `2.10.0` on the linked isolated Jira and Confluence installation. The isolated rulebook ID is `3309579`. The hosted endpoint returned HTTP 401 with an OAuth challenge for an unauthenticated MCP `initialize` request.

Ishita completed OAuth and discovered all three isolated tools in the VS Code Codex extension. All four authenticated calls succeeded without authentication or execution errors.

| Call | Observed result |
| --- | --- |
| Compliance for `DESIGN-1` | Saved v11, 65/100, LIVE — Brand & Ad Guidelines, correct findings, pending approvals, and publishing blockers. |
| Approved assets | 0 results. A follow-up call without a project filter also returned 0. |
| Pending pins for `DESIGN-1` | 0 results. A follow-up call confirmed latest version 11, with 0 total and 0 pending pins. |
| Compliance with only `guidelinesOnly: true` | Returned live brand guidelines with neither `issueKey` nor `adCopy` supplied. |

The read-only follow-up found only `DESIGN-1` among the recent creatives visible to the isolated account. Populated responses were verified in automated tests with one visible latest dual-approved creative and two unresolved pins, one on the latest version and one historical. The tests also cover exclusion of stale approvals and restricted issue data. To repeat a populated check over OAuth, use a disposable isolated creative with both approvals and one unresolved pin, then verify the approved card and pin version flag through MCP.

Final regression checks passed on 13 December 2026. All 60 tests passed, including the rulebook, approval reset, gallery, Copilot, and MCP regression tests. The production UI build, project lint, Forge lint, and `git diff --check` passed.

## Shared rollout

1. After explicit approval, fetch GitHub and confirm the feature branch still contains the latest `origin/main` and the source of the active shared release. The 13 December preflight confirmed both `b7df3b9` and Task 4 source `e862040` are included. Forge showed no deployment after the recorded Task 4 release `3.15.0` and reported the existing linked Jira and Confluence installation as up to date.
2. Build and deploy the approved feature-branch commit to Forge `development` for `brandproof-dev.atlassian.net`. Verify the existing linked installation and `BRANDPROOF_RULEBOOK_PAGE_ID=917506` before and after. Task 5 adds no scopes, storage migration, or dependencies. Keep the current installation in place. If a regression requires rollback, redeploy the recorded Task 4 source `e862040` to the same environment.
3. In Atlassian Administration, verify which BrandProof tools are exposed for the shared installation. A shared site admin must enable the three tools if they are off before testing external MCP. Authenticate in the extension and select the shared site explicitly. Run compliance and guidelines-only calls on a known shared issue, and use a visible approved asset and an issue with unresolved pins if available. Compare the results with Studio and the Confluence gallery.
4. Check shared Forge logs after testing and record the deployed version and live results. Task 4's shared browser test for BrandProof Copilot in Rovo Chat remains pending until Tanmay restores Rovo access for Ishita.

[Atlassian Forge MCP reference](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-mcp/) · [Atlassian external client setup](https://developer.atlassian.com/platform/forge/build-a-hello-world-rovo-mcp/) · [Codex MCP configuration](https://learn.chatgpt.com/docs/extend/mcp?surface=ide)
