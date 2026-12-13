import { sql } from "@forge/sql";
import { ensureSchema } from "./schema.js";
import { isApprovalVersionCurrent, shouldResetApprovalGate } from "../engine/approvalGate.js";

function nowIso() {
  return new Date().toISOString();
}

function makeId(prefix) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function insertCreativeVersion({
  issueKey,
  projectKey,
  versionNum,
  title,
  channel,
  attachmentId = null,
  filename = null,
  adCopy = "",
  imageDataUrl = null,
  auditResult
}) {
  await ensureSchema();
  const id = `${issueKey}_v${versionNum}`;
  const createdAt = nowIso();
  const auditJson = JSON.stringify(auditResult);

  try {
    await sql
      .prepare(
        `INSERT INTO creative_versions
        (id, issue_key, project_key, version_num, title, channel, attachment_id, filename, ad_copy, image_data_url, audit_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bindParams(id, issueKey, projectKey, versionNum, title, channel, attachmentId, filename, adCopy, imageDataUrl, auditJson, createdAt)
      .execute();
  } catch (error) {
    if (error?.context?.debug?.errno === 1062) {
      throw new Error("That creative version already exists. Refresh Studio and try again.");
    }
    throw error;
  }

  await logAuditEvent({
    issueKey,
    actor: "BrandProof Engine",
    action: "AUDIT_RECORDED",
    details: `Version v${versionNum} (${channel}) audited — score ${auditResult.score}/100`
  });

  return { id, issueKey, projectKey, versionNum, title, channel, filename, adCopy, imageDataUrl, auditResult, createdAt };
}

export async function getCreativeVersions(issueKey) {
  await ensureSchema();
  const res = await sql
    .prepare(
      `SELECT id, issue_key, project_key, version_num, title, channel, attachment_id, filename, ad_copy, image_data_url, audit_json, created_at
       FROM creative_versions WHERE issue_key = ? ORDER BY version_num DESC`
    )
    .bindParams(issueKey)
    .execute();

  return (res.rows || []).map((row) => ({
    id: row.id,
    issueKey: row.issue_key,
    projectKey: row.project_key,
    versionNum: Number(row.version_num),
    title: row.title,
    channel: row.channel,
    attachmentId: row.attachment_id,
    filename: row.filename,
    adCopy: row.ad_copy,
    imageDataUrl: row.image_data_url,
    auditResult: JSON.parse(row.audit_json || "{}"),
    createdAt: row.created_at
  }));
}

export async function getLatestCreativeVersion(issueKey) {
  await ensureSchema();
  const res = await sql
    .prepare(
      `SELECT version_num, created_at
       FROM creative_versions WHERE issue_key = ? ORDER BY version_num DESC LIMIT 1`
    )
    .bindParams(issueKey)
    .execute();

  const row = res.rows?.[0];
  if (!row) return null;
  return { versionNum: Number(row.version_num), createdAt: row.created_at };
}

export async function deleteCreativeVersion(issueKey, versionNum, actor = "Team Member") {
  await ensureSchema();
  const targetVer = Number(versionNum);
  await sql
    .prepare(`DELETE FROM creative_versions WHERE issue_key = ? AND version_num = ?`)
    .bindParams(issueKey, targetVer)
    .execute();
  await sql
    .prepare(`DELETE FROM image_pins WHERE issue_key = ? AND version_num = ?`)
    .bindParams(issueKey, targetVer)
    .execute();

  const remainingLatest = await getLatestCreativeVersion(issueKey);
  if (!remainingLatest) {
    await sql
      .prepare(`DELETE FROM approval_gates WHERE issue_key = ? AND version_num = ?`)
      .bindParams(issueKey, targetVer)
      .execute();
  } else {
    const currentGate = await getApprovalGate(issueKey);
    if (Number(currentGate.version) === targetVer) {
      await sql
        .prepare(
          `REPLACE INTO approval_gates
          (issue_key, version_num, brand_approved, brand_approved_by, legal_approved, legal_approved_by, updated_at)
          VALUES (?, ?, 0, NULL, 0, NULL, ?)`
        )
        .bindParams(issueKey, remainingLatest.versionNum, nowIso())
        .execute();
    }
  }

  await logAuditEvent({
    issueKey,
    actor,
    action: "VERSION_DELETED",
    details: `Deleted creative v${targetVer}`
  });

  return { deleted: true, versionNum: targetVer };
}

export async function getPinsForIssue(issueKey, versionNum = null) {
  await ensureSchema();
  const query = versionNum
    ? sql
        .prepare(
          `SELECT id, issue_key, version_num, x_percent, y_percent, author, comment, resolved, created_at
           FROM image_pins WHERE issue_key = ? AND version_num = ? ORDER BY created_at ASC`
        )
        .bindParams(issueKey, versionNum)
    : sql
        .prepare(
          `SELECT id, issue_key, version_num, x_percent, y_percent, author, comment, resolved, created_at
           FROM image_pins WHERE issue_key = ? ORDER BY created_at ASC`
        )
        .bindParams(issueKey);

  const res = await query.execute();
  return (res.rows || []).map((row) => ({
    id: row.id,
    issueKey: row.issue_key,
    version: Number(row.version_num),
    xPercent: Number(row.x_percent),
    yPercent: Number(row.y_percent),
    author: row.author,
    comment: row.comment,
    resolved: Boolean(row.resolved),
    createdAt: row.created_at
  }));
}

export async function addPin({ issueKey, version, xPercent, yPercent, author, comment }) {
  if (!Number.isSafeInteger(version) || version < 1) throw new Error("Select a creative version first.");
  await ensureSchema();
  const id = makeId("pin");
  const createdAt = nowIso();
  const result = await sql
    .prepare(
      `INSERT INTO image_pins (id, issue_key, version_num, x_percent, y_percent, author, comment, resolved, created_at)
       SELECT ?, ?, ?, ?, ?, ?, ?, 0, ?
       WHERE EXISTS (SELECT 1 FROM creative_versions WHERE issue_key = ? AND version_num = ?)`
    )
    .bindParams(id, issueKey, version, xPercent, yPercent, author, comment, createdAt, issueKey, version)
    .execute();
  if (result.rows.affectedRows === 0) throw new Error("That creative version is unavailable.");

  await logAuditEvent({
    issueKey,
    actor: author,
    action: "PIN_ADDED",
    details: `Pin on v${version} (${Math.round(xPercent)}%, ${Math.round(yPercent)}%): ${comment}`
  });

  return { id, issueKey, version, xPercent, yPercent, author, comment, resolved: false, createdAt };
}

export async function togglePinResolved(issueKey, version, pinId, resolved, actor = "Reviewer") {
  if (!Number.isSafeInteger(version) || version < 1) throw new Error("Select a creative version first.");
  await ensureSchema();
  const result = await sql
    .prepare(`UPDATE image_pins SET resolved = ? WHERE issue_key = ? AND version_num = ? AND id = ?
      AND EXISTS (SELECT 1 FROM creative_versions WHERE issue_key = ? AND version_num = ?)`)
    .bindParams(resolved ? 1 : 0, issueKey, version, pinId, issueKey, version)
    .execute();
  if (result.rows.affectedRows === 0) throw new Error("The pin could not be changed on this creative version. Refresh and try again.");
  return { id: pinId, resolved: Boolean(resolved), actor };
}

export async function getApprovalGate(issueKey) {
  await ensureSchema();
  const res = await sql
    .prepare(
      `SELECT issue_key, version_num, brand_approved, brand_approved_by, legal_approved, legal_approved_by, updated_at
       FROM approval_gates WHERE issue_key = ?`
    )
    .bindParams(issueKey)
    .execute();

  const row = res.rows?.[0];
  if (!row) {
    return {
      issueKey,
      version: 1,
      brandApproved: false,
      brandApprovedBy: null,
      legalApproved: false,
      legalApprovedBy: null,
      updatedAt: nowIso()
    };
  }

  return {
    issueKey: row.issue_key,
    version: Number(row.version_num),
    brandApproved: Boolean(row.brand_approved),
    brandApprovedBy: row.brand_approved_by,
    legalApproved: Boolean(row.legal_approved),
    legalApprovedBy: row.legal_approved_by,
    updatedAt: row.updated_at
  };
}

export async function setApprovalRole({ issueKey, version = 1, role, approved, actor }) {
  if (role !== "brand" && role !== "legal") throw new Error("Choose Brand or Legal sign-off.");
  await ensureSchema();
  const current = await getApprovalGate(issueKey);
  const latestCreative = await getLatestCreativeVersion(issueKey);
  if (
    !isApprovalVersionCurrent({
      requestedVersion: version,
      gateVersion: current.version,
      latestCreativeVersion: latestCreative?.versionNum
    })
  ) {
    throw new Error("Approvals can only be changed for the latest audited creative version.");
  }

  const updatedAt = nowIso();
  // First versions created by older builds may not have a gate row yet.
  if (version === 1) {
    await sql
      .prepare(`INSERT INTO approval_gates
        (issue_key, version_num, brand_approved, legal_approved, updated_at)
        VALUES (?, 1, 0, 0, ?) ON DUPLICATE KEY UPDATE issue_key = issue_key`)
      .bindParams(issueKey, updatedAt)
      .execute();
  }

  const result = await sql
    .prepare(
      `UPDATE approval_gates SET ${role}_approved = ?, ${role}_approved_by = ?, updated_at = ?
       WHERE issue_key = ? AND version_num = ?
         AND EXISTS (SELECT 1 FROM creative_versions WHERE issue_key = ? AND version_num = ?)
         AND NOT EXISTS (SELECT 1 FROM creative_versions WHERE issue_key = ? AND version_num > ?)`
    )
    .bindParams(
      approved ? 1 : 0, approved ? actor : null, updatedAt, issueKey, version,
      issueKey, version, issueKey, version
    )
    .execute();
  if (result.rows.affectedRows === 0) {
    const [gate, latest] = await Promise.all([getApprovalGate(issueKey), getLatestCreativeVersion(issueKey)]);
    if (!isApprovalVersionCurrent({ requestedVersion: version, gateVersion: gate.version, latestCreativeVersion: latest?.versionNum })) {
      throw new Error("Approvals can only be changed for the latest audited creative version.");
    }
    return gate;
  }

  await logAuditEvent({
    issueKey,
    actor,
    action: `${role.toUpperCase()}_${approved ? "APPROVED" : "REVOKED"}`,
    details: `${role} approval ${approved ? "granted" : "revoked"} on v${version}`
  });

  return getApprovalGate(issueKey);
}

export async function hasProcessedAttachmentEvent(issueKey, eventId) {
  if (!eventId) return false;
  await ensureSchema();
  const prefix = `Jira attachment event ${eventId}:`;
  const res = await sql
    .prepare(
      `SELECT id FROM audit_history
       WHERE issue_key = ?
         AND action IN ('APPROVALS_RESET', 'ATTACHMENT_CHANGE_HANDLED')
         AND LEFT(details, ?) = ?
       LIMIT 1`
    )
    .bindParams(issueKey, prefix.length, prefix)
    .execute();
  return Boolean(res.rows?.length);
}

export async function recordAttachmentChangeHandled({ issueKey, eventId, actor, outcome }) {
  if (!eventId) return false;
  await logAuditEvent({
    issueKey,
    actor,
    action: "ATTACHMENT_CHANGE_HANDLED",
    details: `Jira attachment event ${eventId}: ${outcome}`
  });
  return true;
}

export async function resetApprovalsForNewVersion(issueKey, newVersion, actor = "System", eventDetails = null) {
  await ensureSchema();
  const targetVersion = Number(newVersion);
  if (!Number.isInteger(targetVersion) || targetVersion < 1) {
    throw new Error("A creative version must be a positive integer before approvals can be reset.");
  }

  const current = await getApprovalGate(issueKey);
  if (current.version > targetVersion) return false;
  if (!shouldResetApprovalGate(current, targetVersion)) return false;

  const updatedAt = nowIso();
  await sql
    .prepare(
      `REPLACE INTO approval_gates
      (issue_key, version_num, brand_approved, brand_approved_by, legal_approved, legal_approved_by, updated_at)
      VALUES (?, ?, 0, NULL, 0, NULL, ?)`
    )
    .bindParams(issueKey, targetVersion, updatedAt)
    .execute();

  await logAuditEvent({
    issueKey,
    actor,
    action: "APPROVALS_RESET",
    details: eventDetails || `Reset Brand & Legal approvals for new creative v${targetVersion}`
  });
  return true;
}

export async function listCampaignCreatives(projectKey = null) {
  await ensureSchema();
  const query = projectKey
    ? sql
        .prepare(
          `SELECT cv.id, cv.issue_key, cv.project_key, cv.version_num, cv.title, cv.channel, cv.filename, cv.ad_copy, cv.image_data_url, cv.audit_json, cv.created_at,
                  ag.brand_approved, ag.legal_approved, ag.brand_approved_by, ag.legal_approved_by
           FROM creative_versions cv
           LEFT JOIN approval_gates ag ON cv.issue_key = ag.issue_key AND cv.version_num = ag.version_num
           WHERE cv.project_key = ?
           ORDER BY cv.created_at DESC`
        )
        .bindParams(projectKey)
    : sql.prepare(
        `SELECT cv.id, cv.issue_key, cv.project_key, cv.version_num, cv.title, cv.channel, cv.filename, cv.ad_copy, cv.image_data_url, cv.audit_json, cv.created_at,
                ag.brand_approved, ag.legal_approved, ag.brand_approved_by, ag.legal_approved_by
         FROM creative_versions cv
         LEFT JOIN approval_gates ag ON cv.issue_key = ag.issue_key AND cv.version_num = ag.version_num
         ORDER BY cv.created_at DESC`
      );

  const res = await query.execute();
  // Keep latest version per issueKey
  const byIssue = new Map();
  for (const row of res.rows || []) {
    const existing = byIssue.get(row.issue_key);
    if (!existing || Number(row.version_num) > existing.versionNum) {
      byIssue.set(row.issue_key, {
        id: row.id,
        issueKey: row.issue_key,
        projectKey: row.project_key,
        versionNum: Number(row.version_num),
        title: row.title,
        channel: row.channel,
        filename: row.filename,
        adCopy: row.ad_copy,
        imageDataUrl: row.image_data_url,
        auditResult: JSON.parse(row.audit_json || "{}"),
        brandApproved: Boolean(row.brand_approved),
        legalApproved: Boolean(row.legal_approved),
        brandApprovedBy: row.brand_approved_by || null,
        legalApprovedBy: row.legal_approved_by || null,
        createdAt: row.created_at
      });
    }
  }
  return Array.from(byIssue.values());
}

export async function logAuditEvent({ issueKey, actor, action, details }) {
  await ensureSchema();
  const id = makeId("aud");
  await sql
    .prepare(
      `INSERT INTO audit_history (id, issue_key, actor, action, details, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .bindParams(id, issueKey, actor, action, details, nowIso())
    .execute();
}

export async function getAuditHistory(issueKey) {
  await ensureSchema();
  const res = await sql
    .prepare(
      `SELECT id, issue_key, actor, action, details, created_at
       FROM audit_history WHERE issue_key = ? ORDER BY created_at DESC LIMIT 20`
    )
    .bindParams(issueKey)
    .execute();
  return res.rows || [];
}
