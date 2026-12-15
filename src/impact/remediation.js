import { remediationId } from "../db/impact.js";

export function proposedRemediations(report, existingTasks = new Map()) {
  return report.items.flatMap((item) => item.impacts
    .filter((impact) => impact.worsened && !impact.manual)
    .map((impact) => {
      const id = remediationId(report.signature, item.issueKey, impact.guideline);
      const correction = impact.guideline === "colors" ? "Update the creative to use approved brand colors."
        : impact.guideline === "contrast" ? "Increase contrast to the current minimum."
          : impact.guideline.startsWith("dimensions:") ? "Resize the creative for its target channel."
            : impact.guideline === "bannedPhrases" ? "Remove the newly prohibited phrase."
              : "Add the required disclaimer to promotional copy.";
      return {
        id, issueKey: item.issueKey, projectKey: item.projectKey,
        guideline: impact.label, reason: impact.after.reason, correction,
        existingTaskKey: existingTasks.get(id)?.taskKey || null
      };
    }));
}
