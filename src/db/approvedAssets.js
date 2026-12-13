import { sql } from "@forge/sql";
import { ensureSchema } from "./schema.js";

export const APPROVED_ASSET_BATCH_SIZE = 50;

// A gate only belongs to its exact version. A newer creative can exist even
// before the Jira audit resolver has finished resetting the gate.
export const APPROVED_CURRENT_VERSION = `
  FROM creative_versions cv
  JOIN approval_gates ag ON ag.issue_key = cv.issue_key AND ag.version_num = cv.version_num
  WHERE ag.brand_approved = 1 AND ag.legal_approved = 1
    AND NOT EXISTS (
      SELECT 1 FROM creative_versions newer
      WHERE newer.issue_key = cv.issue_key AND newer.version_num > cv.version_num
    )`;

// Forge SQL rejected a bound LIMIT. Use the fixed batch size and continue to
// bind every value that can come from the caller.
export const APPROVED_ASSET_LIST_SQL = `
  SELECT cv.id, cv.issue_key, cv.project_key, cv.version_num, cv.title, cv.channel,
         cv.audit_json, ag.brand_approved_by, ag.legal_approved_by, ag.updated_at
  ${APPROVED_CURRENT_VERSION}
    AND (? = '' OR LOWER(cv.channel) = ?)
    AND (? = '' OR INSTR(LOWER(CONCAT_WS(' ', cv.title, cv.issue_key, cv.project_key)), ?) > 0)
    AND (? IS NULL OR ag.updated_at < ? OR (ag.updated_at = ? AND cv.id < ?))
  ORDER BY ag.updated_at DESC, cv.id DESC LIMIT ${APPROVED_ASSET_BATCH_SIZE}`;

export const APPROVED_ASSET_PREVIEW_SQL = `
  SELECT cv.image_data_url ${APPROVED_CURRENT_VERSION} AND cv.id = ? AND cv.issue_key = ?`;

export async function listApprovedAssetRows({ search, channel, cursor }) {
  await ensureSchema();
  const beforeDate = cursor?.updatedAt ?? null;
  const beforeId = cursor?.id ?? null;
  const result = await sql.prepare(APPROVED_ASSET_LIST_SQL)
    .bindParams(channel, channel, search, search, beforeDate, beforeDate, beforeDate, beforeId)
    .execute();
  return result.rows || [];
}

export async function findApprovedAssetPreview(issueKey, id) {
  await ensureSchema();
  const result = await sql.prepare(APPROVED_ASSET_PREVIEW_SQL).bindParams(id, issueKey).execute();
  return result.rows?.[0]?.image_data_url ?? null;
}
