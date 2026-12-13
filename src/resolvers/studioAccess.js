const ISSUE_KEY = /^[A-Z][A-Z0-9_]*-\d{1,20}$/;
const PROJECT_KEY = /^[A-Z][A-Z0-9_]*$/;
const NO_ISSUE_ACCESS = "The Jira issue is unavailable or you do not have permission to view it.";
const NO_WRITE_ACCESS = "You need permission to edit this Jira issue to make that change.";

function normalizeKey(value) {
  return typeof value === "string" ? value.trim().toUpperCase() : "";
}

function requireUser(context) {
  if (!context?.accountId) throw new Error("Sign in to Jira to use BrandProof.");
}

export function requireStudioProject(context, payload = {}) {
  requireUser(context);
  const projectKey = normalizeKey(context.extension?.project?.key);
  if (!PROJECT_KEY.test(projectKey) || projectKey.length > 32 ||
      (payload?.projectKey != null && normalizeKey(payload.projectKey) !== projectKey)) {
    throw new Error("Open BrandProof from the Jira project you want to view.");
  }
  return projectKey;
}

export function createStudioIssueAccess({ getIssue, canEditIssue }) {
  return async function requireIssue({ context, payload = {}, write = false, allowProjectSelection = false }) {
    requireUser(context);
    const contextKey = normalizeKey(context.extension?.issue?.key);
    const suppliedKey = normalizeKey(payload?.issueKey);
    const issueKey = contextKey || (allowProjectSelection ? suppliedKey : "");
    if (!ISSUE_KEY.test(issueKey) || issueKey.length > 32 ||
        (payload?.issueKey != null && suppliedKey !== issueKey)) {
      throw new Error("Select a valid Jira issue in this BrandProof view.");
    }

    const projectKey = contextKey
      ? normalizeKey(context.extension?.project?.key)
      : requireStudioProject(context, payload);
    const issue = await getIssue(issueKey);
    const actualProject = normalizeKey(issue?.fields?.project?.key);
    if (normalizeKey(issue?.key) !== issueKey || !issue?.id ||
        !PROJECT_KEY.test(actualProject) || actualProject.length > 32 ||
        (projectKey && actualProject !== projectKey)) {
      throw new Error(NO_ISSUE_ACCESS);
    }
    if (write && !(await canEditIssue(issue.id))) throw new Error(NO_WRITE_ACCESS);
    return { issueKey, projectKey: actualProject };
  };
}

export async function filterVisibleCreatives(creatives, getVisibleIssueKeys) {
  const visible = new Set();
  const issueKeys = [...new Set(creatives.map((creative) => creative.issueKey).filter((key) => ISSUE_KEY.test(key)))];
  const batchSize = 50;
  for (let start = 0; start < issueKeys.length; start += batchSize) {
    const batch = issueKeys.slice(start, start + batchSize);
    for (const key of await getVisibleIssueKeys(batch)) visible.add(key);
  }
  return creatives.filter((creative) => visible.has(creative.issueKey));
}
