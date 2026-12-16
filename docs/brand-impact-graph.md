# Brand Impact Graph

For the demo, open **BrandProof Campaign Gallery** from the KAN space navigation and select **What-If Simulator**. Expand **Channel dimensions** to try width and height changes. The simulator compares recalculated baseline and proposed findings from saved evidence. Warnings can coexist with a passing audit. Insufficient evidence blocks a pass and can coexist with a known failure. The illustrative rework estimate is 1.5 hours per affected creative plus 0.5 hours per dual approval flagged for review.

Campaign counts use Jira campaign labels or parent issues. Team ownership is unavailable. In the graph, remediation requests allow up to 20 selected tasks at a time.

Brand Impact Graph is a tab in the Jira **BrandProof Campaign Gallery**. It compares the last two valid, published **Brand & Ad Guidelines** rulebooks and evaluates each visible issue's latest saved creative evidence. The first visit saves a baseline. Later page visits and **Refresh Impact** fetch the configured Confluence page again; fallback rules never advance the baseline or create a change report. The latest comparison remains visible until another valid rulebook change is detected.

The snapshot is stored in the linked installation's Forge SQL database in `impact_rulebook_snapshot`. The additive `impact_remediation_tasks` table tracks Jira tasks created for the current rulebook signature, creative issue, and guideline. Existing audit, approval, pin and version rows are unchanged. There is no new Forge scope: `read:jira-work` and `write:jira-work` cover the Jira issue and link endpoints used here. The existing `BRANDPROOF_RULEBOOK_PAGE_ID` variable remains the only page selector; shared development uses page `917506`.

The dashboard uses saved dimensions, sampled colors and ad copy. It never guesses missing measurements. A changed check with insufficient evidence is marked **Manual review**. It reports worsening checks, previously approved creatives needing review, previously non-compliant creatives, unaffected creatives, and campaigns identified by a `campaign-*` Jira label or parent issue. Unlabelled, parentless issues remain unassigned and are not counted as a campaign. The dashboard does not rewrite audits or revoke approvals.

Each successful refresh replaces the visible report and clears the selected node, task preview and previous task-creation result. When a guideline change causes no new violation or manual-review need, the dashboard shows its readable rule change and a clean **No creatives require action** state instead of an old dependency graph. Tasks already created for the current guideline signature appear separately from new recommendations. Adding and then removing a phrase creates two successive valid comparisons; a further refresh without another page edit retains the latest comparison.

**Create Remediation Tasks** shows proposed corrections before the user selects and confirms them. The server recomputes the report, checks Jira permissions as the user, creates Jira Tasks, links them to affected creative issues, and records created keys to prevent repeat creation. A task link failure is reported while retaining the created task. Rovo Copilot's **Get Brand Impact** action reads the stored live snapshot and evaluates only issues visible to its caller. It asks for a dashboard refresh when the snapshot is stale.

## Shared browser check

1. Open the shared KAN project and **BrandProof Campaign Gallery → Brand Impact Graph**. The first visit should show a baseline with zero measured impacts.
2. On Confluence rulebook page `917506`, make a controlled, reversible change such as adding a banned phrase found in a disposable approved creative. This edits shared content and requires the team's agreement. Return to the graph and select **Refresh Impact**.
3. Check the old/new rule values, affected creative and campaign counts, approval review flag, graph nodes, filters, and issue link. Compare the creative's saved evidence with BrandProof Studio. A missing color or dimension measurement must show Manual review.
4. On an explicitly approved disposable Jira issue, preview a remediation task and confirm creation. Verify its description, Jira issue link, and that a second refresh offers no duplicate task. Do not use a real campaign for this test.
5. Ask BrandProof Copilot: “What changed in our brand guidelines, and which KAN creatives and campaigns are affected?” Compare its response with the graph. Restore the rulebook change when the team is finished.

## Prototype limits

- The graph compares the current valid rulebook with the immediately preceding valid snapshot. It is not a full rulebook history.
- Impact uses saved browser measurements and copy; it does not reprocess image pixels or change historical audit scores.
- Campaign grouping is based on a Jira label beginning `campaign-` or a parent issue. Counts omit unassigned issues.
- A Jira site must allow Task creation and issue linking for remediation. Users need Browse, Create Issues, and Link Issues permissions.
- Remediation deduplication is designed for normal sequential use of the dashboard. Concurrent task creation from multiple browser sessions is outside the hackathon scope.
