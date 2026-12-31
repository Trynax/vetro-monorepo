import { allowanceQueryKey } from "@hemilabs/react-hooks/useAllowance";
import { gatewayAbi } from "@vetro-protocol/gateway";
import type { RequestRedeemEntry } from "flows/meta";
import { mainnet } from "networks/mainnet";
import { parseEventLogs } from "viem";

import {
  addToBalance,
  type FlowListenerParams,
  getRedeemRequestKeys,
  onFlowSettled,
} from "./shared";

export const requestRedeemListeners = function ({
  emitter,
  entry: { flow, resumed },
  queryClient,
}: FlowListenerParams<RequestRedeemEntry>) {
  const { account, input } = flow.getSnapshot();
  const keys = getRedeemRequestKeys({
    account,
    gatewayAddress: input.address,
    peggedToken: input.peggedToken,
  });
  const allowanceKey = allowanceQueryKey({
    owner: account,
    spender: input.address,
    token: { address: input.peggedToken, chainId: mainnet.id },
  });
  const invalidateAllowance = () =>
    queryClient.invalidateQueries({ queryKey: allowanceKey });

  emitter.on("approve-transaction-succeeded", invalidateAllowance);
  emitter.on("approve-transaction-reverted", invalidateAllowance);
  emitter.on("request-transaction-succeeded", function (receipt) {
    if (resumed) {
      return;
    }
    queryClient.setQueryData(
      keys.peggedBalance,
      addToBalance(-input.peggedTokenAmount),
    );
    const [event] = parseEventLogs({
      abi: gatewayAbi,
      eventName: "RedeemRequested",
      logs: receipt.logs,
    });
    if (event) {
      queryClient.setQueryData(keys.request, [
        event.args.amount,
        event.args.claimableAt,
      ] as [bigint, bigint]);
    }
  });
  onFlowSettled(emitter, function () {
    [allowanceKey, keys.request, keys.requests, keys.peggedBalance].forEach(
      (queryKey) => queryClient.invalidateQueries({ queryKey }),
    );
  });
};
