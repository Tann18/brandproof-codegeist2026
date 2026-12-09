import test from "node:test";
import assert from "node:assert/strict";
import {
  getApprovalUiState,
  isApprovalVersionCurrent,
  shouldResetApprovalGate
} from "../src/engine/approvalGate.js";

test("approval reset is a no-op for an already pending gate at the target version", () => {
  assert.equal(
    shouldResetApprovalGate(
      {
        version: 3,
        brandApproved: false,
        brandApprovedBy: null,
        legalApproved: false,
        legalApprovedBy: null
      },
      3
    ),
    false
  );
});

test("approval reset is required when the version or either approval changes", () => {
  assert.equal(shouldResetApprovalGate({ version: 2, brandApproved: false, legalApproved: false }, 3), true);
  assert.equal(
    shouldResetApprovalGate({ version: 3, brandApproved: true, legalApproved: false }, 3),
    true
  );
  assert.equal(
    shouldResetApprovalGate({ version: 3, brandApproved: false, legalApproved: false, legalApprovedBy: "Legal" }, 3),
    true
  );
});

test("only the latest audited creative version can be approved", () => {
  assert.equal(
    isApprovalVersionCurrent({ requestedVersion: 4, gateVersion: 4, latestCreativeVersion: 4 }),
    true
  );
  assert.equal(
    isApprovalVersionCurrent({ requestedVersion: 3, gateVersion: 4, latestCreativeVersion: 4 }),
    false
  );
  assert.equal(
    isApprovalVersionCurrent({ requestedVersion: 4, gateVersion: 5, latestCreativeVersion: 4 }),
    false
  );
  assert.equal(
    isApprovalVersionCurrent({ requestedVersion: 4, gateVersion: 4, latestCreativeVersion: 0 }),
    false
  );
});

test("approval controls are enabled only for the latest creative with a matching gate", () => {
  assert.equal(
    getApprovalUiState({ selectedVersion: 4, latestVersion: 4, gateVersion: 4 }).canApprove,
    true
  );
  assert.equal(
    getApprovalUiState({ selectedVersion: 3, latestVersion: 4, gateVersion: 4 }).reason,
    "historical-version"
  );
  assert.equal(
    getApprovalUiState({ selectedVersion: 4, latestVersion: 4, gateVersion: 5 }).reason,
    "creative-change-pending"
  );
  assert.match(
    getApprovalUiState({ selectedVersion: 4, latestVersion: 4, gateVersion: 5 }).message,
    /new audit to create creative v5/
  );
  assert.equal(
    getApprovalUiState({ selectedVersion: 4, latestVersion: 4, gateVersion: 3 }).reason,
    "approval-state-out-of-sync"
  );
});
