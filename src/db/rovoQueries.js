import { sql } from "@forge/sql";
import { ensureSchema } from "./schema.js";
import { APPROVED_CURRENT_VERSION } from "./approvedAssets.js";

const projection = `
  SELECT cv.issue_key, cv.project_key, cv.version_num, cv.title, cv.channel, cv.filename,
         cv.ad_copy, cv.audit_json, cv.created_at, ag.version_num AS gate_version,
         ag.brand_approved, ag.legal_approved`;
const creativeJoin = "FROM creative_versions cv LEFT JOIN approval_gates ag ON ag.issue_key = cv.issue_key";

export const ROVO_LIST_LIMIT = 50;
export const ROVO_LIST_SQL = `${projection} ${creativeJoin}
  WHERE (? IS NULL OR cv.project_key = ?)
    AND NOT EXISTS (
      SELECT 1 FROM creative_versions newer
      WHERE newer.issue_key = cv.issue_key AND newer.version_num > cv.version_num
    )
  ORDER BY cv.created_at DESC, cv.issue_key LIMIT ${ROVO_LIST_LIMIT}`;

export const ROVO_APPROVED_LIST_SQL = `${projection} ${APPROVED_CURRENT_VERSION}
  AND (? IS NULL OR cv.project_key = ?)
  ORDER BY cv.created_at DESC, cv.issue_key LIMIT ${ROVO_LIST_LIMIT}`;

export const ROVO_ISSUE_SQL = `${projection} ${creativeJoin}
  WHERE cv.issue_key = ? ORDER BY cv.version_num DESC LIMIT 1`;

function readCreative(row) {
  let auditResult = null;
  try {
    auditResult = JSON.parse(row.audit_json);
  } catch {
    // Report unavailable evidence for this row without blocking other creatives.
  }
  return {
    issueKey: row.issue_key,
    projectKey: row.project_key,
    versionNum: Number(row.version_num),
    title: row.title,
    channel: row.channel,
    filename: row.filename,
    adCopy: row.ad_copy,
    auditResult,
    createdAt: row.created_at,
    gate: {
      version: row.gate_version == null ? null : Number(row.gate_version),
      brandApproved: Number(row.brand_approved) === 1,
      legalApproved: Number(row.legal_approved) === 1
    }
  };
}

export async function getRovoCreative(issueKey) {
  await ensureSchema();
  const result = await sql.prepare(ROVO_ISSUE_SQL).bindParams(issueKey).execute();
  return result.rows?.[0] ? readCreative(result.rows[0]) : null;
}

export async function listRovoCreatives(projectKey, approvedOnly = false) {
  await ensureSchema();
  const result = await sql.prepare(approvedOnly ? ROVO_APPROVED_LIST_SQL : ROVO_LIST_SQL)
    .bindParams(projectKey, projectKey).execute();
  return (result.rows || []).map(readCreative);
}
