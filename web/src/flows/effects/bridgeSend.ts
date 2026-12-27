import { allowanceQueryKey } from "@hemilabs/react-hooks/useAllowance";
import { tokenBalanceQueryKey } from "@hemilabs/react-hooks/useTokenBalance";
import { findOftSent } from "flows/bridgeSend";
import type { BridgeSendEntry } from "flows/meta";
import { previewBridgeQueryKey } from "hooks/usePreviewBridge";

import { addToBalance, type FlowListenerParams, onFlowSettled } from "./shared";

export const bridgeSendListeners = function ({
  emitter,
  entry: { flow, resumed },
  queryClient,
}: FlowListenerParams<BridgeSendEntry>) {
  const { account, chainId, input } = flow.getSnapshot();
  const allowanceKey = allowanceQueryKey({
    owner: account,
    spender: input.address,
    token: { address: input.token, chainId },
  });
  const sourceBalanceKey = tokenBalanceQueryKey(
    { address: input.token, chainId },
    account,
  );
  const invalidateAllowance = () =>
    queryClient.invalidateQueries({ queryKey: allowanceKey });

  emitter.on("approve-transaction-succeeded", invalidateAllowance);
  emitter.on("approve-transaction-reverted", invalidateAllowance);
  emitter.on("send-transaction-succeeded", function (receipt) {
    if (resumed) {
      return;
    }
    const amountSent =
      findOftSent({ account, address: input.address, logs: receipt.logs })?.args
        .amountSentLD ?? input.amount;
    queryClient.setQueryData(sourceBalanceKey, addToBalance(-amountSent));
  });
  onFlowSettled(emitter, function () {
    invalidateAllowance();
    queryClient.invalidateQueries({ queryKey: sourceBalanceKey });
    queryClient.removeQueries({
      queryKey: previewBridgeQueryKey({
        amount: input.amount,
        destinationChainId: input.destinationChainId,
        oftAddress: input.address,
        recipient: input.recipient,
        sourceChainId: chainId,
      }),
    });
  });
};
