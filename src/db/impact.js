import { createHash } from "node:crypto";
import { sql } from "@forge/sql";
import { ensureSchema } from "./schema.js";
import { advanceRulebookSnapshot, baselineRulebookSnapshot, isLiveRulebook } from "../impact/analysis.js";

export async function readRulebookSnapshot() {
  await ensureSchema();
  const result = await sql.prepare("SELECT current_json, previous_json, changed_at FROM impact_rulebook_snapshot WHERE id = 1").execute();
  const row = result.rows?.[0];
  return row ? {
    current: JSON.parse(row.current_json), previous: row.previous_json ? JSON.parse(row.previous_json) : null,
    changedAt: row.changed_at
  } : null;
}

export async function observeRulebook(rules) {
  if (!isLiveRulebook(rules)) return { snapshot: await readRulebookSnapshot(), live: false };
  const existing = await readRulebookSnapshot();
  const { snapshot: next, changed } = advanceRulebookSnapshot(existing, rules);
  if (!existing) {
    try {
      await sql.prepare("INSERT INTO impact_rulebook_snapshot (id, current_json, previous_json, changed_at) VALUES (1, ?, NULL, ?)")
        .bindParams(JSON.stringify(next.current), next.changedAt).execute();
    } catch (error) {
      if (error?.context?.debug?.errno !== 1062) throw error;
    }
  } else if (changed) {
    await sql.prepare("UPDATE impact_rulebook_snapshot SET previous_json = current_json, current_json = ?, changed_at = ? WHERE id = 1")
      .bindParams(JSON.stringify(next.current), next.changedAt).execute();
  }
  return { snapshot: await readRulebookSnapshot(), live: true };
}

export async function resetRulebookBaseline(rules, changedAt = new Date().toISOString()) {
  const next = baselineRulebookSnapshot(rules, changedAt);
  if (!next) return { snapshot: await readRulebookSnapshot(), live: false };
  const existing = await readRulebookSnapshot();
  if (!existing) {
    try {
      await sql.prepare("INSERT INTO impact_rulebook_snapshot (id, current_json, previous_json, changed_at) VALUES (1, ?, NULL, ?)")
        .bindParams(JSON.stringify(next.current), next.changedAt).execute();
    } catch (error) {
      if (error?.context?.debug?.errno !== 1062) throw error;
    }
  } else {
    await sql.prepare("UPDATE impact_rulebook_snapshot SET previous_json = NULL, current_json = ?, changed_at = ? WHERE id = 1")
      .bindParams(JSON.stringify(next.current), next.changedAt).execute();
  }
  return { snapshot: await readRulebookSnapshot(), live: true };
}

export function remediationId(signature, issueKey, guideline) {
  return createHash("sha256").update(`${signature}:${issueKey}:${guideline}`).digest("hex");
}

export async function listRemediationTasks() {
  await ensureSchema();
  const result = await sql.prepare("SELECT id, issue_key, task_key FROM impact_remediation_tasks").execute();
  return new Map((result.rows || []).map((row) => [row.id, { issueKey: row.issue_key, taskKey: row.task_key }]));
}

export async function saveRemediationTask(id, issueKey, taskKey) {
  await ensureSchema();
  await sql.prepare("INSERT INTO impact_remediation_tasks (id, issue_key, task_key, created_at) VALUES (?, ?, ?, ?)")
    .bindParams(id, issueKey, taskKey, new Date().toISOString()).execute();
}
