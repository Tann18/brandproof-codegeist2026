import {
  getLatestCreativeVersion,
  hasProcessedAttachmentEvent,
  recordAttachmentChangeHandled,
  resetApprovalsForNewVersion
} from "../db/queries.js";

const RESET_ACTOR = "Jira Attachment Trigger";

function isAttachmentField(item) {
  const field = String(item?.field || "").trim().toLowerCase();
  const fieldId = String(item?.fieldId || "").trim().toLowerCase();
  return field === "attachment" || fieldId === "attachment";
}

export function getAttachmentChange(event) {
  if (!event || event.selfGenerated === true) return null;

  const issueKey = String(event.issue?.key || "").trim();
  const changes = event.changelog?.items;
  if (!issueKey || !Array.isArray(changes) || !changes.some(isAttachmentField)) return null;

  const rawEventId = event.changelog?.id;
  const eventId = rawEventId === null || rawEventId === undefined ? null : String(rawEventId).trim() || null;
  return {
    issueKey,
    eventId,
    issueUpdatedAt: event.issue?.fields?.updated || null
  };
}

export function isCreativeAuditAfterIssueUpdate(latestCreative, issueUpdatedAt) {
  if (!latestCreative?.createdAt || !issueUpdatedAt) return false;
  const creativeCreatedAt = Date.parse(latestCreative.createdAt);
  const issueUpdated = Date.parse(issueUpdatedAt);
  return Number.isFinite(creativeCreatedAt) && Number.isFinite(issueUpdated) && creativeCreatedAt > issueUpdated;
}

export function createIssueUpdatedHandler(dependencies = {}) {
  const getLatest = dependencies.getLatestCreativeVersion || getLatestCreativeVersion;
  const hasProcessed = dependencies.hasProcessedAttachmentEvent || hasProcessedAttachmentEvent;
  const resetApprovals = dependencies.resetApprovalsForNewVersion || resetApprovalsForNewVersion;
  const markHandled = dependencies.recordAttachmentChangeHandled || recordAttachmentChangeHandled;

  return async function handleIssueUpdated(event) {
    const change = getAttachmentChange(event);
    if (!change) return { handled: false, reason: "not-an-attachment-update" };

    if (change.eventId && (await hasProcessed(change.issueKey, change.eventId))) {
      return { handled: false, reason: "duplicate-event" };
    }

    const latestCreative = await getLatest(change.issueKey);
    if (isCreativeAuditAfterIssueUpdate(latestCreative, change.issueUpdatedAt)) {
      if (change.eventId) {
        await markHandled({
          issueKey: change.issueKey,
          eventId: change.eventId,
          actor: RESET_ACTOR,
          outcome: `already covered by creative v${latestCreative.versionNum}`
        });
      }
      return { handled: true, reset: false, reason: "creative-audited-after-attachment" };
    }

    const latestVersion = Number(latestCreative?.versionNum || 0);
    const pendingVersion = (Number.isInteger(latestVersion) && latestVersion > 0 ? latestVersion : 0) + 1;
    const reset = await resetApprovals(
      change.issueKey,
      pendingVersion,
      RESET_ACTOR,
      change.eventId
        ? `Jira attachment event ${change.eventId}: approvals reset for pending creative v${pendingVersion}`
        : undefined
    );

    if (change.eventId && !reset) {
      await markHandled({
        issueKey: change.issueKey,
        eventId: change.eventId,
        actor: RESET_ACTOR,
        outcome: `approvals were already pending for creative v${pendingVersion}`
      });
    }

    return { handled: true, reset: Boolean(reset), pendingVersion };
  };
}

export const handleIssueUpdated = createIssueUpdatedHandler();
