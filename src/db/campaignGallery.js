import { sql } from "@forge/sql";
import { ensureSchema } from "./schema.js";

export const CAMPAIGN_GALLERY_SQL = `
  SELECT cv.id, cv.issue_key, cv.version_num, cv.title, cv.channel, cv.ad_copy,
         cv.audit_json, cv.image_data_url IS NOT NULL AS has_preview,
         newest.latest_version, ag.version_num AS gate_version,
         ag.brand_approved, ag.legal_approved
  FROM creative_versions cv
  JOIN (
    SELECT issue_key, MAX(version_num) AS latest_version
    FROM creative_versions
    WHERE project_key = ?
    GROUP BY issue_key
  ) newest ON newest.issue_key = cv.issue_key
  LEFT JOIN approval_gates ag ON ag.issue_key = cv.issue_key
  WHERE cv.project_key = ?
  ORDER BY cv.created_at DESC, cv.issue_key, cv.version_num DESC`;

export function readCampaignCard(row) {
  let audit;
  try {
    audit = JSON.parse(row.audit_json);
  } catch {
    // An unreadable historical audit should not hide the creative.
  }
  const versionNum = Number(row.version_num);
  const isLatest = versionNum === Number(row.latest_version);
  const gateVersion = row.gate_version == null ? null : Number(row.gate_version);
  const gateMatches = isLatest && versionNum === gateVersion;

  return {
    id: row.id,
    issueKey: row.issue_key,
    versionNum,
    title: row.title,
    channel: row.channel,
    adCopy: row.ad_copy,
    hasPreview: Number(row.has_preview) === 1,
    score: Number.isFinite(audit?.score) && audit.score >= 0 && audit.score <= 100 ? audit.score : null,
    passed: typeof audit?.passed === "boolean" ? audit.passed : null,
    isLatest,
    needsReaudit: isLatest && gateVersion > versionNum,
    brandApproved: gateMatches && Number(row.brand_approved) === 1,
    legalApproved: gateMatches && Number(row.legal_approved) === 1
  };
}

export async function listCampaignGalleryVersions(projectKey) {
  await ensureSchema();
  const result = await sql.prepare(CAMPAIGN_GALLERY_SQL).bindParams(projectKey, projectKey).execute();
  return (result.rows || []).map(readCampaignCard);
}

export async function findCampaignPreview(projectKey, issueKey, version) {
  await ensureSchema();
  const result = await sql.prepare(`
    SELECT image_data_url FROM creative_versions
    WHERE project_key = ? AND issue_key = ? AND version_num = ?
  `).bindParams(projectKey, issueKey, version).execute();
  const preview = result.rows?.[0]?.image_data_url;
  return typeof preview === "string" && /^data:image\/(?:png|jpeg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/]+={0,2}$/i.test(preview)
    ? preview : null;
}
