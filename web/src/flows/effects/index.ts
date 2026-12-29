import type { QueryClient } from "@tanstack/react-query";
import type { ToastContent } from "components/base/toast";
import type { FlowEntry } from "flows/meta";

import { trackSteps } from "./activity";
import { bridgeSendListeners } from "./bridgeSend";
import { cancelRedeemRequestListeners } from "./cancelRedeemRequest";
import { depositListeners } from "./deposit";
import { earnCancelWithdrawListeners } from "./earnCancelWithdraw";
import { earnClaimAllListeners } from "./earnClaimAll";
import { earnDepositListeners } from "./earnDeposit";
import { earnWithdrawListeners } from "./earnWithdraw";
import { redeemListeners } from "./redeem";
import { requestRedeemListeners } from "./requestRedeem";
import {
  type FlowListenerParams,
  type RemoveClosedWithdrawals,
  trackNativeBalance,
} from "./shared";

type FlowType = FlowEntry["meta"]["type"];

const listenersByType: {
  [Type in FlowType]: (
    params: FlowListenerParams<Extract<FlowEntry, { meta: { type: Type } }>>,
  ) => void;
} = {
  "bridge.send": bridgeSendListeners,
  "earn.cancel-withdraw": earnCancelWithdrawListeners,
  "earn.claim-all": earnClaimAllListeners,
  "earn.deposit": earnDepositListeners,
  "earn.withdraw": earnWithdrawListeners,
  "gateway.cancel-redeem-request": cancelRedeemRequestListeners,
  "gateway.deposit": depositListeners,
  "gateway.redeem": redeemListeners,
  "gateway.request-redeem": requestRedeemListeners,
};

export const listenToFlow = function ({
  entry,
  queryClient,
  removeClosedWithdrawals,
  showToast,
}: {
  entry: FlowEntry;
  queryClient: QueryClient;
  removeClosedWithdrawals: RemoveClosedWithdrawals;
  showToast: (toast: ToastContent) => void;
}) {
  trackNativeBalance({ entry, queryClient });
  trackSteps({ entry, showToast });
  // TypeScript cannot relate the listeners of a type to the entry of that type.
  const listeners = listenersByType[entry.meta.type] as (
    params: FlowListenerParams<FlowEntry>,
  ) => void;
  listeners({
    emitter: entry.flow,
    entry,
    queryClient,
    removeClosedWithdrawals,
    showToast,
  });
};
