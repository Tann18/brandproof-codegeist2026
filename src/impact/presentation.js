export function describeGuidelineChange(change) {
  if (Array.isArray(change.before) && Array.isArray(change.after)) {
    const before = new Set(change.before);
    const after = new Set(change.after);
    return {
      kind: "list",
      added: change.after.filter((value) => !before.has(value)),
      removed: change.before.filter((value) => !after.has(value)),
      unchanged: change.after.filter((value) => before.has(value))
    };
  }
  const format = (value) => {
    if (value == null) return "Not set";
    if (typeof value === "number") return `${value}:1`;
    if (typeof value === "object" && Number.isFinite(value.width) && Number.isFinite(value.height)) {
      return `${value.width} × ${value.height} px`;
    }
    return String(value);
  };
  return { kind: "value", before: format(change.before), after: format(change.after) };
}

export function visibleImpactItems(report, campaign = "all", status = "all") {
  if (!report || (report.counts?.affectedCreatives || 0) === 0 && (report.counts?.manualReview || 0) === 0) return [];
  return (report.items || []).filter((item) =>
    (campaign === "all" || item.campaign === campaign) &&
    (status === "all" || item.status === status));
}
export const REMEDIATION_LIMIT = 20;

export function selectRemediationTask(selection, id, checked) {
  if (!checked) return selection.filter((value) => value !== id);
  if (selection.includes(id) || selection.length >= REMEDIATION_LIMIT) return selection;
  return [...selection, id];
}

export function formatSnapshotDate(value) {
  const date = new Date(value);
  return value && Number.isFinite(date.getTime()) ? date.toLocaleString() : "Unavailable";
}
