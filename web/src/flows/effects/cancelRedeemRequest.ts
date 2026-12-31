import type { CancelRedeemEntry } from "flows/meta";

import {
  addToBalance,
  type FlowListenerParams,
  getRedeemRequestKeys,
  onFlowSettled,
} from "./shared";

export const cancelRedeemRequestListeners = function ({
  emitter,
  entry: { flow, meta, resumed },
  queryClient,
}: FlowListenerParams<CancelRedeemEntry>) {
  const { account } = flow.getSnapshot();
  const keys = getRedeemRequestKeys({
    account,
    gatewayAddress: meta.peggedToken.gatewayAddress,
    peggedToken: meta.peggedToken.address,
  });

  emitter.on("cancel-transaction-succeeded", function () {
    if (resumed) {
      return;
    }
    queryClient.setQueryData(
      keys.peggedBalance,
      addToBalance(meta.redeemableAmount),
    );
    queryClient.setQueryData(keys.request, [0n, 0n] as [bigint, bigint]);
  });
  onFlowSettled(emitter, function () {
    [keys.request, keys.requests, keys.peggedBalance].forEach((queryKey) =>
      queryClient.invalidateQueries({ queryKey }),
    );
  });
};
