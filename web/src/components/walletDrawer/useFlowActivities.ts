import type { FlowSnapshot } from "@vetro-protocol/tx-flow";
import type { ActivityRow } from "components/base/activityList/types";
import { getPendingText } from "flows/effects/receivedTexts";
import { type FlowEntry, isEntryOf } from "flows/meta";
import { getCurrentStepId, getVisitsAfterGate } from "flows/status";
import { useNowTickingPast } from "hooks/useNowTickingPast";
import { useTranslation } from "react-i18next";
import { dismissFlow, useActiveFlows, useWaitingFlows } from "stores/flowStore";
import { formatDate } from "utils/date";
import { useAccount } from "wagmi";

import { useWalletDrawer } from "./walletDrawerContext";

const getHashes = (snapshot: FlowSnapshot) =>
  getVisitsAfterGate(snapshot).flatMap(({ state }) =>
    "hash" in state ? [state.hash] : [],
  );

const getTrackedStep = function (entry: FlowEntry) {
  const [first] = entry.meta.tracked;
  if (!isEntryOf(entry, "earn.withdraw")) {
    return first;
  }
  const stepId = getCurrentStepId(entry.flow.getSnapshot());
  return entry.meta.tracked.find((item) => item.stepId === stepId) ?? first;
};

const getWaitingWithdrawals = (entries: FlowEntry[]) =>
  entries.flatMap(function (entry) {
    if (!isEntryOf(entry, "earn.withdraw")) {
      return [];
    }
    const claimableAt = entry.flow.getSnapshot().results.cooldown?.claimableAt;
    return claimableAt === undefined ? [] : [{ claimableAt, entry }];
  });

export const useFlowActivities = function () {
  const { address } = useAccount();
  const flows = useActiveFlows(address);
  const waiting = getWaitingWithdrawals(useWaitingFlows(address));
  const { selectFlow } = useWalletDrawer();
  const { i18n, t } = useTranslation();
  const now = useNowTickingPast(waiting, ({ claimableAt }) =>
    Number(claimableAt),
  );

  const activeRows: ActivityRow[] = flows.map(function (entry) {
    const { flow, flowId } = entry;
    const { activity, stepId } = getTrackedStep(entry);
    const { page, title } = activity;
    const text = getPendingText({ entry, stepId }) ?? activity.text;
    return {
      badge: flow.getSnapshot().status === "paused" ? "attention" : "pending",
      id: flowId,
      onClick: () => selectFlow(flowId),
      onDismiss: () => dismissFlow(flowId),
      page,
      text,
      title,
    };
  });

  const waitingRows: ActivityRow[] = waiting.map(function ({
    claimableAt,
    entry: { flowId, meta },
  }) {
    const isReady = claimableAt <= BigInt(now);
    const params = { amount: meta.amount, symbol: meta.peggedToken.symbol };
    return {
      badge: isReady ? "attention" : "pending",
      id: flowId,
      onClick: () => selectFlow(flowId),
      onDismiss: () => dismissFlow(flowId),
      page: "earn",
      text: isReady
        ? t("pages.earn.activity.withdraw-ready-text", params)
        : t("pages.earn.activity.withdraw-cooldown-text", {
            ...params,
            date: formatDate(claimableAt.toString(), i18n.language),
          }),
      title: meta.tracked[0].activity.title,
    };
  });

  const hashes = new Set<string>(
    flows.flatMap(({ flow }) => getHashes(flow.getSnapshot())),
  );

  return { hashes, rows: [...activeRows, ...waitingRows] };
};
