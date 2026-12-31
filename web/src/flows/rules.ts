import type { FlowSnapshot } from "@vetro-protocol/tx-flow";
import type { ToastData } from "components/base/toast";
import { type Address, isAddressEqual } from "viem";

import {
  type EarnClaimAllEntry,
  type EarnWithdrawEntry,
  type FlowEntry,
  type FlowForm,
  isEntryOf,
} from "./meta";
import { hasOnChainProgress } from "./status";

type FlowUiState = {
  form?: FlowForm;
  nextToastId: number;
  openFlowId?: string;
  toasts: ToastData[];
};

export type FlowUiAction =
  | { flowId: string | undefined; form: FlowForm | undefined; type: "open" }
  | { type: "close" }
  | { flowId: string; type: "flow-removed" }
  | { id: number | string; type: "toast-dismissed" }
  | { toast: Omit<ToastData, "id">; type: "toast-shown" };

export const initialFlowUiState: FlowUiState = { nextToastId: 1, toasts: [] };

export const flowUiReducer = function (
  state: FlowUiState,
  action: FlowUiAction,
) {
  switch (action.type) {
    case "open":
      return { ...state, form: action.form, openFlowId: action.flowId };
    case "close":
      return { ...state, form: undefined, openFlowId: undefined };
    case "flow-removed":
      return state.openFlowId === action.flowId
        ? { ...state, openFlowId: undefined }
        : state;
    case "toast-shown":
      return {
        ...state,
        nextToastId: state.nextToastId + 1,
        toasts: [...state.toasts, { ...action.toast, id: state.nextToastId }],
      };
    case "toast-dismissed":
      return {
        ...state,
        toasts: state.toasts.filter((toast) => toast.id !== action.id),
      };
    default:
      return state;
  }
};

export const isSettled = (snapshot: FlowSnapshot) =>
  snapshot.status === "succeeded" || snapshot.status === "abandoned";

export const isActive = (snapshot: FlowSnapshot) =>
  snapshot.status === "running" || snapshot.status === "paused";

export const getRelease = function (snapshot: FlowSnapshot) {
  if (isSettled(snapshot)) {
    return "remove";
  }
  return snapshot.status === "paused" && !hasOnChainProgress(snapshot)
    ? "abandon"
    : "keep";
};

const selectFlows =
  (isSelected: (snapshot: FlowSnapshot) => boolean) =>
  ({
    account,
    entries,
  }: {
    account: Address | undefined;
    entries: FlowEntry[];
  }) =>
    account === undefined
      ? []
      : entries.filter(function (entry) {
          const snapshot = entry.flow.getSnapshot();
          return (
            isSelected(snapshot) && isAddressEqual(snapshot.account, account)
          );
        });

export const selectActiveFlows = selectFlows(isActive);

export const selectWaitingFlows = selectFlows(
  (snapshot) => snapshot.status === "waiting",
);

const getWithdrawRequestId = ({
  input,
  results,
}: ReturnType<EarnWithdrawEntry["flow"]["getSnapshot"]>) =>
  input.mode === "claim" ? input.requestId : results.cooldown?.requestId;

export const isWithdrawOf = ({
  address,
  requestIds,
}: {
  address: Address;
  requestIds: bigint[];
}) =>
  function (entry: FlowEntry) {
    if (!isEntryOf(entry, "earn.withdraw")) {
      return false;
    }
    const snapshot = entry.flow.getSnapshot();
    const requestId = getWithdrawRequestId(snapshot);
    return (
      isAddressEqual(snapshot.input.address, address) &&
      requestId !== undefined &&
      requestIds.includes(requestId)
    );
  };

const getRemainingClaims = function (entry: EarnClaimAllEntry) {
  const { input, path } = entry.flow.getSnapshot();
  const claimed = path.filter(
    (visit) => visit.state.status === "succeeded",
  ).length;
  return input.withdrawals.slice(claimed);
};

type Withdrawal = { address: Address; requestIds: bigint[] };

export const getOpenRequests = function (entry: FlowEntry): Withdrawal[] {
  if (isEntryOf(entry, "earn.cancel-withdraw")) {
    const { input } = entry.flow.getSnapshot();
    return [{ address: input.address, requestIds: [input.requestId] }];
  }
  if (isEntryOf(entry, "earn.claim-all")) {
    return getRemainingClaims(entry);
  }
  if (!isEntryOf(entry, "earn.withdraw")) {
    return [];
  }
  const snapshot = entry.flow.getSnapshot();
  const requestId = getWithdrawRequestId(snapshot);
  return requestId === undefined
    ? []
    : [{ address: snapshot.input.address, requestIds: [requestId] }];
};

export const selectRemovableFlows = selectFlows(
  (snapshot) =>
    snapshot.status === "waiting" ||
    (snapshot.status === "paused" && snapshot.retry !== "recheck"),
);

export const isFlowOfClosedRequest =
  ({ address, requestIds }: Withdrawal) =>
  (entry: FlowEntry) =>
    getOpenRequests(entry).some(
      (withdrawal) =>
        isAddressEqual(withdrawal.address, address) &&
        withdrawal.requestIds.some((requestId) =>
          requestIds.includes(requestId),
        ),
    );

export const isRequestBusy =
  (withdrawals: Withdrawal[]) => (entry: FlowEntry) =>
    entry.flow.getSnapshot().status === "running" &&
    withdrawals.some((withdrawal) => isFlowOfClosedRequest(withdrawal)(entry));

const matchesForm = function (entry: FlowEntry, form: FlowForm) {
  if (form.type === "earn.cancel-withdraw") {
    if (!isEntryOf(entry, "earn.cancel-withdraw")) {
      return false;
    }
    const { input } = entry.flow.getSnapshot();
    return (
      isAddressEqual(input.address, form.ticket.stakingVaultAddress) &&
      input.requestId === BigInt(form.ticket.requestId)
    );
  }
  return (
    (isEntryOf(entry, "gateway.cancel-redeem-request") ||
      (isEntryOf(entry, "gateway.redeem") && entry.meta.source === "queue")) &&
    entry.meta.type === form.type &&
    isAddressEqual(
      entry.flow.getSnapshot().input.address,
      form.peggedToken.gatewayAddress,
    )
  );
};

export const findFormFlow = ({
  account,
  entries,
  form,
}: {
  account: Address | undefined;
  entries: FlowEntry[];
  form: FlowForm;
}) =>
  selectActiveFlows({ account, entries }).find(
    (entry) =>
      (entry.flow.getSnapshot().status === "running" ||
        isEntryOf(entry, "earn.cancel-withdraw")) &&
      matchesForm(entry, form),
  )?.flowId;
