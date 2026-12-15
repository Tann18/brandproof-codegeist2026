import api, { route } from "@forge/api";

export async function visibleIssueMetadata(issueKeys) {
  const metadata = {};
  for (let i = 0; i < issueKeys.length; i += 50) {
    const batch = issueKeys.slice(i, i + 50);
    const response = await api.asUser().requestJira(route`/rest/api/3/issue/bulkfetch`, {
      method: "POST", headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ issueIdsOrKeys: batch, fields: ["summary", "labels", "parent"] })
    });
    if (!response.ok) throw new Error(`Could not verify Jira issue visibility (HTTP ${response.status}).`);
    const body = await response.json();
    for (const issue of body.issues || []) {
      if (!batch.includes(issue.key)) continue;
      const campaignLabel = (issue.fields?.labels || []).find((label) => /^campaign[-_]/i.test(label));
      metadata[issue.key] = {
        campaign: campaignLabel || issue.fields?.parent?.key || null,
        summary: issue.fields?.summary || issue.key
      };
    }
  }
  return metadata;
}

function adf(text) {
  return { type: "doc", version: 1, content: [{ type: "paragraph", content: [{ type: "text", text }] }] };
}

export async function createLinkedRemediationTask({ projectKey, issueKey, guideline, reason, correction }) {
  const permission = await api.asUser().requestJira(route`/rest/api/3/mypermissions?projectKey=${projectKey}&permissions=CREATE_ISSUES,LINK_ISSUES`);
  if (!permission.ok) throw new Error("Could not verify Jira create and link permissions.");
  const allowed = (await permission.json()).permissions;
  if (!allowed?.CREATE_ISSUES?.havePermission || !allowed?.LINK_ISSUES?.havePermission) {
    throw new Error("Jira Create Issues and Link Issues permissions are required.");
  }
  const description = `Affected creative: ${issueKey}\nChanged guideline: ${guideline}\nDetected impact: ${reason}\nRecommended correction: ${correction}`;
  const create = await api.asUser().requestJira(route`/rest/api/3/issue`, {
    method: "POST", headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ fields: {
      project: { key: projectKey }, issuetype: { name: "Task" },
      summary: `BrandProof: review ${issueKey} for ${guideline}`.slice(0, 255),
      description: adf(description), labels: ["brandproof-remediation"]
    } })
  });
  if (!create.ok) throw new Error(`Jira could not create a remediation task (HTTP ${create.status}).`);
  const task = await create.json();
  const link = await api.asUser().requestJira(route`/rest/api/3/issueLink`, {
    method: "POST", headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ type: { name: "Relates" }, inwardIssue: { key: issueKey }, outwardIssue: { key: task.key } })
  });
  return { taskKey: task.key, linked: link.ok, warning: link.ok ? null : `Task created, but Jira linking returned HTTP ${link.status}.` };
}
