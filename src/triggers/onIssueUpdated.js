import { resetApprovalsForNewVersion } from "../db/queries.js";

/**
 * Track B (Ishita): Triggered on avi:jira:updated:issue.
 * Resets Brand & Legal approvals if a new attachment version is detected.
 */
export async function handleIssueUpdated(event) {
  const issueKey = event?.issue?.key;
  if (!issueKey) return;

  const changelogItems = event?.changelog?.items || [];
  const attachmentChanged = changelogItems.some((item) => item.field === "Attachment");
  if (attachmentChanged) {
    await resetApprovalsForNewVersion(issueKey, Date.now() % 1000, "Jira Attachment Trigger");
  }
}
