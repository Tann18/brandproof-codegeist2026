export const DEFAULT_VERSION_FILTER = "all";

export function campaignApprovalStatus(creative) {
  if (!creative.isLatest) return "Sign-off inactive";
  if (creative.needsReaudit) return "Re-audit required";
  if (creative.brandApproved && creative.legalApproved) return "Final Approved";
  if (creative.brandApproved) return "Awaiting Legal approval";
  if (creative.legalApproved) return "Awaiting Brand approval";
  return "Awaiting Brand + Legal approval";
}

export function filterCampaignGallery(creatives, statusFilter, versionFilter = DEFAULT_VERSION_FILTER) {
  return creatives.filter((creative) => {
    if (versionFilter === "latest" && !creative.isLatest) return false;
    const status = campaignApprovalStatus(creative);
    if (statusFilter === "approved") return status === "Final Approved";
    if (statusFilter === "needs_fix") return creative.passed !== true || creative.needsReaudit;
    if (statusFilter === "pending_signoff") {
      return creative.isLatest && !creative.needsReaudit && creative.passed === true && status !== "Final Approved";
    }
    return true;
  });
}
