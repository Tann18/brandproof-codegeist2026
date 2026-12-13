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

## Shared deployment

With Ishita's approval, Forge deployed `3bee3efb22e807ca049a817266f5e3be1c483f28` from `feat/ishita-track-b` to `development` on 13 December 2026 at 14:46:40 IST as version `3.16.0`. Git ancestry checks confirmed that the commit includes the latest GitHub main (`b7df3b9`) and the previous shared release source (`e862040`). All 60 tests, project lint, Forge lint, and the production UI build passed again.

Forge marked deployment **Success** and reported the original linked installation `9c3ad377-fb5e-4f4c-ad1f-6d1c7a2278b6` on `brandproof-dev.atlassian.net` as **Up-to-date**, with Jira as the required product and Confluence linked. The rulebook setting remains `917506` in shared development and `3309579` in `ishita-dev`. The minor release kept the same installation and included no scope changes or database migration. The initial post-deployment log query returned no entries. For a code rollback if needed, rebuild and redeploy source `e862040` to `development` with the existing linked installation.

### Enable the shared tools and connect VS Code

1. An organization admin opens [Atlassian Administration](https://admin.atlassian.com/), selects the organization, then opens **Apps → Sites → brandproof-dev.atlassian.net → Connected apps**. Select the existing **BrandProof** app and choose **View app details → Tools**. Enable external access for **Check Creative Compliance**, **List Approved Assets**, and **Get Pending Feedback Pins**. [Atlassian Forge external client setup](https://developer.atlassian.com/platform/forge/build-a-hello-world-rovo-mcp/#connect-to-a-third-party-ai-client-preview)
2. The following separate entry was added to the local Codex `config.toml`. The existing `brandproof-isolated` entry remains in place. On another machine, add the entry in the Codex gear menu under **MCP servers** as a **Streamable HTTP** server, or use this TOML in the local Codex config.

   ```toml
   [mcp_servers.brandproof-shared]
   url = "https://mcp.atlassian.com/forge/c9089565-21f7-4fe3-8c41-cf0e5f7230ce"
   ```

3. Reload VS Code using **Developer: Reload Window**, then open **Codex settings → MCP servers** and select **Authenticate** for `brandproof-shared`. In the browser, choose **brandproof-dev.atlassian.net** and finish OAuth with a user who can view the test Jira issue and MFS rulebook. Both entries use the app endpoint, and the OAuth site choice identifies the installation. [Codex extension MCP setup](https://learn.chatgpt.com/docs/extend/mcp?surface=ide)
4. In a new Codex chat, type `/mcp` and confirm all three tools appear under `brandproof-shared`. Ask Codex to use that server explicitly for every test. If only isolated tools appear or discovery is empty, check the OAuth site choice and the tool settings on the shared site.

### Shared MCP smoke test

Use [KAN-1](https://brandproof-dev.atlassian.net/browse/KAN-1) if it has an accessible saved audit, or substitute another shared issue and its project key. Compare the actual tool outputs with Jira and Confluence.

| Tool and arguments | Expected result |
| --- | --- |
| `check-creative-compliance` with `{"issueKey":"KAN-1"}` | Latest saved version, score, findings, and approval status match BrandProof Studio. The current rule source is LIVE — Brand & Ad Guidelines. If the saved audit predates rule-source tracking, its saved source may be unknown. |
| `check-creative-compliance` with `{"guidelinesOnly":true}` | Live rules match the [MFS rulebook](https://brandproof-dev.atlassian.net/wiki/spaces/MFS/pages/917506/Brand+Ad+Guidelines). The result contains neither an issue audit nor a campaign summary. |
| `list-approved-assets` with `{"projectKey":"KAN"}` | A visible, recent, latest dual-approved creative matches its gallery card. A superseded creative or one awaiting re-audit is excluded. Use a known dual-approved issue for a populated check. |
| `get-pending-pins` with `{"issueKey":"KAN-1"}` | Unresolved pins match Studio, with `isLatestVersion` indicating which apply to the current creative. Use an issue with an existing unresolved pin for a populated check. |

### Shared execution results

On 13 December 2026, OAuth succeeded through the VS Code Codex extension using `brandproof-shared`. All three tools with the `_development` suffix were discovered, and all four authenticated calls completed successfully on shared Forge `development` version `3.16.0`.

| Call | Observed result |
| --- | --- |
| Compliance for `KAN-1` | Campaign Banner v15 scored 65/100. Brand and Legal approvals were both pending. The palette check failed on `#008058`, dimensions and contrast passed, and missing ad copy was a warning. The legacy audit's recorded rule source was unknown, while the current source was LIVE — Brand & Ad Guidelines. Publishing was blocked by pending approvals, the palette failure, and the missing saved rule source. |
| Compliance with only `guidelinesOnly: true` | Returned the live shared Confluence rules, including colors, channel dimensions, the 1:1 contrast threshold, banned phrases, and the required disclaimer. The call omitted `issueKey` and `adCopy` and returned no issue audit or campaign summary. |
| Approved assets for `KAN` | Returned 0 eligible assets among up to 50 recent candidates visible to the connected account. The live call verified the empty response. Automated tests verify a populated result. |
| Pending pins for `KAN-1` | Returned 3 unresolved pins, all on v1. All three had `isLatestVersion: false` because the latest creative was v15. |

Shared MCP execution is verified. The remaining browser comparisons are to check the returned audit, approvals, and pins against BrandProof Studio, compare the guidelines with the MFS page, and match a populated MCP result against a card in the Confluence gallery when a visible eligible asset is available. Task 4's shared BrandProof Copilot test in Rovo Chat remains pending until Tanmay restores Rovo access for Ishita.

The final shared Forge log query, covering the interval from the `3.16.0` deployment through the MCP test, returned no entries. All 60 regression tests, project lint, the production UI build, Forge lint, and the Git diff check passed. The documentation update used the existing shared release.

[Atlassian Forge MCP reference](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-mcp/) · [Atlassian external client setup](https://developer.atlassian.com/platform/forge/build-a-hello-world-rovo-mcp/) · [Codex MCP configuration](https://learn.chatgpt.com/docs/extend/mcp?surface=ide)
