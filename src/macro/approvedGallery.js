import { APPROVED_ASSET_BATCH_SIZE } from "../db/approvedAssets.js";

const PAGE_SIZE = 12;
const MAX_CANDIDATE_BATCHES = 4;
const ISSUE_KEY = /^[A-Z][A-Z0-9_]*-\d{1,20}$/i;
const IMAGE_DATA_URL = /^data:image\/(?:png|jpeg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/]+={0,2}$/i;

function inputText(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max).toLowerCase() : "";
}

function readCursor(value) {
  if (value == null) return null;
  if (
    typeof value.id !== "string" || !value.id || value.id.length > 64 ||
    typeof value.updatedAt !== "string" || !value.updatedAt || value.updatedAt.length > 64
  ) {
    throw new Error("Invalid gallery page cursor.");
  }
  return { id: value.id, updatedAt: value.updatedAt };
}

function readAuditScore(json) {
  try {
    const score = JSON.parse(json)?.score;
    return typeof score === "number" && Number.isFinite(score) && score >= 0 && score <= 100 ? score : null;
  } catch {
    return null;
  }
}

function cursorFor(row) {
  return { id: row.id, updatedAt: row.updated_at };
}

export function createApprovedGallery({ listRows, findPreview, getVisibleIssueKeys }) {
  return {
    async list({ search, channel, cursor } = {}) {
      const filters = {
        search: inputText(search, 120),
        channel: inputText(channel, 64)
      };
      const visibleRows = [];
      let position = readCursor(cursor);
      let moreCandidates = true;
      for (let batch = 0; batch < MAX_CANDIDATE_BATCHES && moreCandidates; batch++) {
        const rows = await listRows({ ...filters, cursor: position });
        const issueKeys = rows.map((row) => row.issue_key).filter((key) => ISSUE_KEY.test(key));
        const visible = issueKeys.length ? await getVisibleIssueKeys(issueKeys) : new Set();
        visibleRows.push(...rows.filter((row) => visible.has(row.issue_key)));
        moreCandidates = rows.length === APPROVED_ASSET_BATCH_SIZE;
        if (visibleRows.length > PAGE_SIZE || !moreCandidates) break;
        position = cursorFor(rows.at(-1));
      }
      if (moreCandidates && visibleRows.length <= PAGE_SIZE) {
        // Only cursors for visible assets may leave the resolver.
        throw new Error("Too many gallery candidates. Narrow the search or choose a channel.");
      }
      const page = visibleRows.slice(0, PAGE_SIZE);
      const assets = page.map((row) => ({
        id: row.id,
        issueKey: row.issue_key,
        projectKey: row.project_key,
        title: row.title,
        channel: row.channel,
        versionNum: Number(row.version_num),
        score: readAuditScore(row.audit_json),
        brandApprovedBy: row.brand_approved_by,
        legalApprovedBy: row.legal_approved_by,
        approvedAt: row.updated_at
      }));
      return {
        assets,
        nextCursor: visibleRows.length > PAGE_SIZE ? cursorFor(page.at(-1)) : null
      };
    },

    async preview({ issueKey, id } = {}) {
      if (typeof issueKey !== "string" || !ISSUE_KEY.test(issueKey) ||
          typeof id !== "string" || !id || id.length > 64) return null;
      if (!(await getVisibleIssueKeys([issueKey])).has(issueKey)) return null;
      const image = await findPreview(issueKey, id);
      return typeof image === "string" && IMAGE_DATA_URL.test(image) ? image : null;
    }
  };
}

export async function fetchVisibleIssueKeys(requestJira, issueKeys) {
  const response = await requestJira(issueKeys);
  if (!response.ok) {
    // A viewer without Jira access has no visible assets. Other failures should
    // surface in the macro so that an outage does not look like an empty gallery.
    if (response.status === 403) return new Set();
    throw new Error(`Jira issue visibility check failed (HTTP ${response.status}).`);
  }
  const body = await response.json();
  if (!Array.isArray(body?.issues)) throw new Error("Jira returned an invalid issue list.");
  const requested = new Set(issueKeys);
  return new Set(body.issues.map((issue) => issue?.key).filter((key) => requested.has(key)));
}
