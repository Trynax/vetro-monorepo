import type { FlowSnapshot, StepStatus, Visit } from "@vetro-protocol/tx-flow";
import type { BridgeSendEntry, RedeemEntry } from "flows/meta";
import type { DepositStep } from "pages/earn/components/earnForm/stakeFormReducer";
import { findOftSent, getReceivedAmount } from "utils/receipt";
import type { Address, TransactionReceipt } from "viem";

const failures: StepStatus[] = [
  "cancelled",
  "failed",
  "lost",
  "rejected",
  "replaced",
  "reverted",
];

const sent: StepStatus[] = [
  "cancelled",
  "lost",
  "pending",
  "replaced",
  "reverted",
  "succeeded",
];

const progress: StepStatus[] = ["lost", "pending", "succeeded"];

const isFailure = (status: StepStatus) => failures.includes(status);

export const findVisit = (snapshot: FlowSnapshot, stepId: string) =>
  snapshot.path.findLast((visit) => visit.stepId === stepId);

export const getVisitNumber = (visit: Visit) =>
  Number(visit.key.slice(visit.key.lastIndexOf("#") + 1));

export const findReceiptVisitNumber = function ({
  receipt,
  snapshot,
  stepId,
}: {
  receipt: TransactionReceipt;
  snapshot: FlowSnapshot;
  stepId: string;
}) {
  const visit = snapshot.path.find(
    ({ state, stepId: id }) =>
      id === stepId &&
      "receipt" in state &&
      state.receipt.transactionHash === receipt.transactionHash,
  );
  return visit && getVisitNumber(visit);
};

const getCurrentVisit = (snapshot: FlowSnapshot) =>
  snapshot.status === "succeeded"
    ? snapshot.path.at(-1)
    : snapshot.path.find((visit) => visit.key === snapshot.current);

export const getCurrentStepId = (snapshot: FlowSnapshot) =>
  getCurrentVisit(snapshot)?.stepId;

export const getReceivedOutput = function ({
  receiver,
  snapshot,
  stepId,
  token,
}: {
  receiver: Address;
  snapshot: FlowSnapshot;
  stepId: string;
  token: Address;
}) {
  const state = findVisit(snapshot, stepId)?.state;
  return state?.status === "succeeded"
    ? getReceivedAmount({
        account: receiver,
        logs: state.receipt.logs,
        token,
      })
    : undefined;
};

export const getRedeemOutput = (
  snapshot: ReturnType<RedeemEntry["flow"]["getSnapshot"]>,
) =>
  getReceivedOutput({
    receiver: snapshot.input.receiver,
    snapshot,
    stepId: "redeem",
    token: snapshot.input.tokenOut,
  }) ?? snapshot.results.redeem?.preview;

export const getBridgeOutput = function (
  snapshot: ReturnType<BridgeSendEntry["flow"]["getSnapshot"]>,
) {
  const { account, input, results } = snapshot;
  const state = findVisit(snapshot, "send")?.state;
  const event =
    state?.status === "succeeded"
      ? findOftSent({
          account,
          address: input.address,
          logs: state.receipt.logs,
        })
      : undefined;
  return (
    event?.args.amountReceivedLD ?? (results.send ?? results.approve)?.preview
  );
};

export const getVisitsAfterGate = function (snapshot: FlowSnapshot) {
  const gate = snapshot.path.findLastIndex(
    (visit) => visit.kind === "gate" && visit.state.status === "completed",
  );
  return snapshot.path.slice(gate + 1);
};

export const hasOnChainProgress = (snapshot: FlowSnapshot) =>
  getVisitsAfterGate(snapshot).some((visit) =>
    progress.includes(visit.state.status),
  );

const slowAfterMs = 60_000;

// The time (ms) at which the pending transaction of a running flow becomes
// slow, so the UI can suggest a speed up in the wallet.
export const getSlowAt = function (snapshot: FlowSnapshot) {
  const state = getCurrentVisit(snapshot)?.state;
  return snapshot.status === "running" && state?.status === "pending"
    ? state.since + slowAfterMs
    : undefined;
};

export const isSlow = function ({
  now,
  snapshot,
}: {
  now: number;
  snapshot: FlowSnapshot;
}) {
  const slowAt = getSlowAt(snapshot);
  return slowAt !== undefined && now >= slowAt;
};

export const getPrepareError = function (snapshot: FlowSnapshot) {
  const state = getCurrentVisit(snapshot)?.state;
  return snapshot.status === "paused" &&
    state?.status === "failed" &&
    "phase" in state &&
    state.phase === "prepare"
    ? state.error
    : undefined;
};

export const getFailureKind = function (snapshot: FlowSnapshot) {
  if (snapshot.status !== "paused") {
    return undefined;
  }
  const status = getCurrentVisit(snapshot)?.state.status;
  return status === "cancelled" || status === "lost" || status === "replaced"
    ? status
    : undefined;
};

type ApproveThenSendNames<Status> = {
  approved: Status;
  approveError: Status;
  approving: Status;
  done: Status;
  error: Status;
  ready: Status;
  sending: Status;
};

const isIdle = (status: StepStatus) =>
  status === "idle" || status === "preparing";

const failedToPrepare = (state: Visit["state"]) =>
  state.status === "failed" && "phase" in state && state.phase === "prepare";

const getApproveStatus = function <Status>({
  names,
  startedWithApproval,
  status,
}: {
  names: ApproveThenSendNames<Status>;
  startedWithApproval: boolean;
  status: StepStatus;
}) {
  if (isFailure(status)) {
    return names.approveError;
  }
  return isIdle(status) && !startedWithApproval ? names.ready : names.approving;
};

const getSendStatus = function <Status>({
  approved,
  names,
  status,
}: {
  approved: boolean;
  names: ApproveThenSendNames<Status>;
  status: StepStatus;
}) {
  if (isFailure(status)) {
    return names.error;
  }
  if (isIdle(status)) {
    return approved ? names.approved : names.ready;
  }
  return status === "signing" ? names.ready : names.sending;
};

const getApproveThenSendStatus = function <Status>({
  names,
  sendStepId,
  snapshot,
  startedWithApproval,
}: {
  names: ApproveThenSendNames<Status>;
  sendStepId: string;
  snapshot: FlowSnapshot;
  startedWithApproval: boolean;
}) {
  const visit = getCurrentVisit(snapshot);
  if (snapshot.status === "succeeded" || !visit) {
    return names.done;
  }
  const { state } = visit;
  const { status } = state;
  if (visit.stepId === "approve") {
    return failedToPrepare(state) && !startedWithApproval
      ? names.error
      : getApproveStatus({ names, startedWithApproval, status });
  }
  if (visit.stepId === sendStepId) {
    return getSendStatus({
      approved: findVisit(snapshot, "approve")?.state.status === "succeeded",
      names,
      status,
    });
  }
  return names.done;
};

export const getDepositFlowStatus = (
  snapshot: FlowSnapshot,
  { startedWithApproval }: { startedWithApproval: boolean },
) =>
  getApproveThenSendStatus({
    names: {
      approved: "approved",
      approveError: "approve-error",
      approving: "approving",
      done: "deposited",
      error: "deposit-error",
      ready: "deposit-ready",
      sending: "depositing",
    } as const,
    sendStepId: "deposit",
    snapshot,
    startedWithApproval,
  });

export const getRedeemFlowStatus = (
  snapshot: FlowSnapshot,
  { startedWithApproval }: { startedWithApproval: boolean },
) =>
  getApproveThenSendStatus({
    names: {
      approved: "approved",
      approveError: "approve-error",
      approving: "approving",
      done: "redeemed",
      error: "redeem-error",
      ready: "redeem-ready",
      sending: "redeeming",
    } as const,
    sendStepId: "redeem",
    snapshot,
    startedWithApproval,
  });

export const getRequestRedeemFlowStatus = (
  snapshot: FlowSnapshot,
  { startedWithApproval }: { startedWithApproval: boolean },
) =>
  getApproveThenSendStatus({
    names: {
      approved: "approved",
      approveError: "approve-error",
      approving: "approving",
      done: "request-redeemed",
      error: "request-redeem-error",
      ready: "request-redeem-ready",
      sending: "request-redeeming",
    } as const,
    sendStepId: "request",
    snapshot,
    startedWithApproval,
  });

export const getBridgeFlowStatus = (
  snapshot: FlowSnapshot,
  { startedWithApproval }: { startedWithApproval: boolean },
) =>
  getApproveThenSendStatus({
    names: {
      approved: "approved",
      approveError: "approve-error",
      approving: "approving",
      done: "sent",
      error: "send-error",
      ready: "send-ready",
      sending: "sending",
    } as const,
    sendStepId: "send",
    snapshot,
    startedWithApproval,
  });

export const getClaimFlowStatus = function (snapshot: FlowSnapshot) {
  const visit = getCurrentVisit(snapshot);
  if (snapshot.status === "succeeded" || !visit) {
    return "redeemed";
  }
  const { status } = visit.state;
  if (isFailure(status)) {
    return "redeem-error";
  }
  return snapshot.status === "running" ? "redeeming" : "redeem-ready";
};

export const showApproveStep = function (
  snapshot: FlowSnapshot,
  { startedWithApproval }: { startedWithApproval: boolean },
) {
  const approve = findVisit(snapshot, "approve");
  if (!approve) {
    return snapshot.status === "succeeded" ? false : startedWithApproval;
  }
  const { state } = approve;
  if (state.status === "skipped") {
    return false;
  }
  return isIdle(state.status) || failedToPrepare(state)
    ? startedWithApproval
    : true;
};

const getStakeApproveStep = (status: StepStatus) =>
  isFailure(status) ? "approve-failed" : isIdle(status) ? "idle" : "approving";

const getVaultDepositStep = function ({
  approved,
  status,
}: {
  approved: boolean;
  status: StepStatus;
}) {
  if (isFailure(status)) {
    return "deposit-failed";
  }
  if (status === "pending") {
    return "depositing";
  }
  return approved ? "approved" : "idle";
};

export const getStakeStep = function (snapshot: FlowSnapshot): DepositStep {
  const visit = getCurrentVisit(snapshot);
  if (!visit || !["stake", "stake-approve"].includes(visit.stepId)) {
    return "idle";
  }
  if (snapshot.status === "succeeded") {
    return "completed";
  }
  return visit.stepId === "stake-approve"
    ? getStakeApproveStep(visit.state.status)
    : getVaultDepositStep({
        approved:
          findVisit(snapshot, "stake-approve")?.state.status === "succeeded",
        status: visit.state.status,
      });
};

export const getStakeDisplay = function (
  snapshot: FlowSnapshot,
  { needsApproval }: { needsApproval: boolean },
) {
  const status = findVisit(snapshot, "stake-approve")?.state.status;
  return {
    approvalCompleted: status === "succeeded",
    needsApproval:
      status === "skipped"
        ? false
        : status !== undefined && (sent.includes(status) || isFailure(status))
          ? true
          : needsApproval,
  };
};

const withdrawStepNames = {
  claim: { failed: "claim-failed", idle: "claim-ready", pending: "claiming" },
  request: { failed: "request-failed", idle: "idle", pending: "requesting" },
  withdraw: { failed: "failed", idle: "idle", pending: "withdrawing" },
} as const;

export const getWithdrawStep = function (snapshot: FlowSnapshot) {
  if (snapshot.status === "succeeded") {
    return "completed";
  }
  const visit = getCurrentVisit(snapshot);
  if (!visit) {
    return "idle";
  }
  const { status } = visit.state;
  if (visit.stepId === "cooldown") {
    return isFailure(status) ? "cooldown-failed" : "cooldown";
  }
  const names =
    visit.stepId === "claim" || visit.stepId === "withdraw"
      ? withdrawStepNames[visit.stepId]
      : withdrawStepNames.request;
  if (isFailure(status)) {
    return names.failed;
  }
  return status === "pending" ? names.pending : names.idle;
};

export type WithdrawStep = ReturnType<typeof getWithdrawStep>;

const getVaultStatus = function (status: StepStatus) {
  if (status === "succeeded") {
    return "completed";
  }
  if (status === "pending") {
    return "claiming";
  }
  return isFailure(status) ? "failed" : "pending";
};

export const getClaimVaultStatuses = (snapshot: FlowSnapshot, count: number) =>
  Array.from({ length: count }, function (_, index) {
    const visit = snapshot.path.find(
      (item) => item.stepId === "claim" && getVisitNumber(item) === index,
    );
    return visit ? getVaultStatus(visit.state.status) : "pending";
  });
