export function shouldResetApprovalGate(currentGate, newVersion) {
  const targetVersion = Number(newVersion);
  if (!Number.isInteger(targetVersion) || targetVersion < 1) return false;

  return (
    Number(currentGate?.version) !== targetVersion ||
    Boolean(currentGate?.brandApproved) ||
    Boolean(currentGate?.brandApprovedBy) ||
    Boolean(currentGate?.legalApproved) ||
    Boolean(currentGate?.legalApprovedBy)
  );
}

export function isApprovalVersionCurrent({ requestedVersion, gateVersion, latestCreativeVersion }) {
  const requested = Number(requestedVersion);
  const gate = Number(gateVersion);
  const latest = Number(latestCreativeVersion);
  return (
    Number.isInteger(requested) &&
    requested > 0 &&
    requested === gate &&
    requested === latest
  );
}

export function getApprovalUiState({ selectedVersion, latestVersion, gateVersion }) {
  const selected = Number(selectedVersion);
  const latest = Number(latestVersion);
  const gate = Number(gateVersion);

  if (!Number.isInteger(selected) || selected < 1 || !Number.isInteger(latest) || latest < 1) {
    return { canApprove: false, reason: "no-creative", message: "Upload and audit a creative to enable approvals." };
  }

  if (selected !== latest) {
    return {
      canApprove: false,
      reason: "historical-version",
      message: `Approvals are only available for the latest creative (v${latest}).`
    };
  }

  if (gate !== latest) {
    return {
      canApprove: false,
      reason: gate > latest ? "creative-change-pending" : "approval-state-out-of-sync",
      message:
        gate > latest
          ? `A Jira attachment changed. Run a new audit to create creative v${gate} before approving.`
          : "Approval state is out of sync. Run a new audit of the latest creative before approving."
    };
  }

  return { canApprove: true, reason: null, message: null };
}
