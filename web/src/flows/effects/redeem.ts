import { allowanceQueryKey } from "@hemilabs/react-hooks/useAllowance";
import { tokenBalanceQueryKey } from "@hemilabs/react-hooks/useTokenBalance";
import type { QueryClient } from "@tanstack/react-query";
import type { GatewayRedeemInput } from "flows/gatewayRedeem";
import type { RedeemEntry, RedeemMeta } from "flows/meta";
import { gatewayMaxDepositsQueryKey } from "hooks/useMaxDeposit";
import { maxMintQueryKey } from "hooks/useMaxMint";
import { maxWithdrawQueryKey } from "hooks/useMaxWithdraw";
import { previewRedeemQueryKey } from "hooks/usePreviewRedeem";
import { treasuryReservesQueryKey } from "hooks/useTreasuryReserves";
import { mainnet } from "networks/mainnet";
import { getReceivedAmount } from "utils/receipt";
import type { Address, TransactionReceipt } from "viem";

import {
  addToBalance,
  addToReserve,
  type FlowListenerParams,
  getRedeemRequestKeys,
  onFlowSettled,
} from "./shared";

const getKeys = function ({
  account,
  input,
}: {
  account: Address;
  input: GatewayRedeemInput;
}) {
  const gatewayAddress = input.address;
  return {
    allowance: allowanceQueryKey({
      owner: account,
      spender: gatewayAddress,
      token: { address: input.peggedToken, chainId: mainnet.id },
    }),
    maxDeposits: gatewayMaxDepositsQueryKey({
      chainId: mainnet.id,
      gatewayAddress,
    }),
    maxMint: maxMintQueryKey({ chainId: mainnet.id, gatewayAddress }),
    maxWithdraw: maxWithdrawQueryKey({
      chainId: mainnet.id,
      gatewayAddress,
      tokenOut: input.tokenOut,
    }),
    ...getRedeemRequestKeys({
      account,
      gatewayAddress,
      peggedToken: input.peggedToken,
    }),
    reserves: treasuryReservesQueryKey({ chainId: mainnet.id, gatewayAddress }),
    tokenOutBalance: tokenBalanceQueryKey(
      { address: input.tokenOut, chainId: mainnet.id },
      account,
    ),
  };
};

const onRedeemed = function ({
  account,
  hasDelay,
  input,
  keys,
  meta,
  queryClient,
  receipt,
}: {
  account: Address;
  hasDelay: boolean;
  input: GatewayRedeemInput;
  keys: ReturnType<typeof getKeys>;
  meta: RedeemMeta;
  queryClient: QueryClient;
  receipt: TransactionReceipt;
}) {
  const received =
    getReceivedAmount({
      account,
      logs: receipt.logs,
      token: input.tokenOut,
    }) ??
    meta.outputAmount ??
    0n;
  if (hasDelay) {
    queryClient.setQueryData(
      keys.request,
      (old: [bigint, bigint] | undefined) =>
        old && [old[0] - input.peggedTokenIn, old[1]],
    );
  } else {
    queryClient.setQueryData(
      keys.peggedBalance,
      addToBalance(-input.peggedTokenIn),
    );
  }
  queryClient.setQueryData(keys.tokenOutBalance, addToBalance(received));
  queryClient.setQueryData(
    keys.reserves,
    addToReserve({ delta: -received, token: input.tokenOut }),
  );
  queryClient.setQueryData(keys.maxWithdraw, addToBalance(-received));
};

export const redeemListeners = function ({
  emitter,
  entry: { flow, meta, resumed },
  queryClient,
}: FlowListenerParams<RedeemEntry>) {
  const { account, input } = flow.getSnapshot();
  const keys = getKeys({ account, input });
  const hasDelay = () => flow.getSnapshot().results.approve?.mode === "queued";
  const invalidateAllowance = () =>
    queryClient.invalidateQueries({ queryKey: keys.allowance });

  emitter.on("approve-transaction-succeeded", invalidateAllowance);
  emitter.on("approve-transaction-reverted", invalidateAllowance);
  emitter.on("redeem-transaction-succeeded", function (receipt) {
    if (resumed) {
      return;
    }
    onRedeemed({
      account,
      hasDelay: hasDelay(),
      input,
      keys,
      meta,
      queryClient,
      receipt,
    });
  });
  onFlowSettled(emitter, function () {
    [
      ...(hasDelay() ? [keys.request] : [keys.allowance, keys.peggedBalance]),
      keys.tokenOutBalance,
      keys.reserves,
      keys.maxDeposits,
      keys.maxMint,
      keys.maxWithdraw,
      keys.requests,
    ].forEach((queryKey) => queryClient.invalidateQueries({ queryKey }));

    queryClient.removeQueries({
      queryKey: previewRedeemQueryKey({
        chainId: mainnet.id,
        gatewayAddress: input.address,
        peggedTokenIn: input.peggedTokenIn,
        tokenOut: input.tokenOut,
      }),
    });
  });
};
