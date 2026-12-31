import type { RunningFlow } from "@vetro-protocol/tx-flow";
import type { ToastContent } from "components/base/toast";
import type { FlowEntry, TrackedStep } from "flows/meta";
import { findVisit } from "flows/status";
import { addActivity, updateActivity } from "stores/activityStore";
import { unixNowTimestamp } from "utils/date";
import type { Address, Hash, TransactionReceipt } from "viem";

import { getPendingText, getReceivedTexts } from "./receivedTexts";

type LooseEmitter = {
  on: (event: string, listener: (...args: never[]) => void) => LooseEmitter;
};

// The step id of a tracked step is a string of the saved meta, so the event
// names cannot be checked, and the helpers use a loose view of the flow.
const loosen = (flow: RunningFlow) => flow as unknown as LooseEmitter;

const trackActivity = function ({
  account,
  activity,
  flow,
  getSignedText,
  getText,
  stepId,
}: {
  account: Address;
  activity: TrackedStep["activity"];
  flow: RunningFlow;
  getSignedText: () => string | undefined;
  getText: (receipt: TransactionReceipt) => string | undefined;
  stepId: string;
}) {
  // A flow that resumes after a reload emits no signature event again.
  const snapshot = flow.getSnapshot();
  const saved = findVisit(snapshot, stepId)?.state;
  let hash: Hash | undefined =
    saved && "hash" in saved ? saved.hash : undefined;
  const markFailed = function () {
    if (hash) {
      updateActivity({
        address: account,
        txHash: hash,
        updates: { status: "failed" },
      });
    }
  };
  loosen(flow)
    .on(`user-signed-${stepId}`, function (signed: Hash) {
      hash = signed;
      addActivity(account, {
        chainId: snapshot.chainId,
        date: unixNowTimestamp(),
        page: activity.page,
        status: "pending",
        text: getSignedText() ?? activity.text,
        title: activity.title,
        txHash: signed,
      });
    })
    .on(
      `${stepId}-transaction-repriced`,
      function (repriced: Hash, previousHash: Hash) {
        hash = repriced;
        updateActivity({
          address: account,
          txHash: previousHash,
          updates: { txHash: repriced },
        });
      },
    )
    .on(
      `${stepId}-transaction-succeeded`,
      function (receipt: TransactionReceipt) {
        if (hash) {
          const text = getText(receipt);
          updateActivity({
            address: account,
            txHash: hash,
            updates: { status: "completed", ...(text && { text }) },
          });
        }
      },
    )
    .on(`${stepId}-transaction-reverted`, markFailed)
    .on(`${stepId}-transaction-cancelled`, markFailed)
    .on(`${stepId}-transaction-replaced`, markFailed)
    .on(`${stepId}-transaction-lost`, markFailed);
};

export const trackSteps = function ({
  entry,
  showToast,
}: {
  entry: FlowEntry;
  showToast: (toast: ToastContent) => void;
}) {
  const flow: RunningFlow = entry.flow;
  const { account } = flow.getSnapshot();
  entry.meta.tracked.forEach(function ({ activity, stepId, toast }) {
    const getTexts = (receipt: TransactionReceipt) =>
      getReceivedTexts({ entry, receipt, stepId });
    trackActivity({
      account,
      activity,
      flow,
      getSignedText: () => getPendingText({ entry, stepId }),
      getText: (receipt) => getTexts(receipt)?.text,
      stepId,
    });
    if (toast) {
      loosen(flow).on(
        `${stepId}-transaction-succeeded`,
        (receipt: TransactionReceipt) =>
          showToast(getTexts(receipt)?.toast ?? toast),
      );
    }
  });
};
