import { allowanceQueryKey } from "@hemilabs/react-hooks/useAllowance";
import { tokenBalanceQueryKey } from "@hemilabs/react-hooks/useTokenBalance";
import type { DepositEntry } from "flows/meta";
import { findVisit } from "flows/status";
import { analyticsTreasuryQueryKey } from "hooks/useAnalyticsTreasury";
import { gatewayMaxDepositsQueryKey } from "hooks/useMaxDeposit";
import { maxMintQueryKey } from "hooks/useMaxMint";
import { maxWithdrawQueryKey } from "hooks/useMaxWithdraw";
import { previewDepositQueryKey } from "hooks/usePreviewDeposit";
import { treasuryReservesQueryKey } from "hooks/useTreasuryReserves";
import { mainnet } from "networks/mainnet";
import type { TreasuryToken } from "types";
import { getReceivedAmount } from "utils/receipt";
import { type Address, isAddressEqual, type TransactionReceipt } from "viem";

import {
  addToBalance,
  addToReserve,
  type FlowListenerParams,
  onFlowSettled,
  watchToken,
} from "./shared";
import { applyStake, invalidateStake } from "./stake";

type Params = Omit<FlowListenerParams<DepositEntry>, "emitter">;

const applyMint = function ({
  entry,
  queryClient,
  receipt,
}: Params & { receipt: TransactionReceipt }) {
  const { meta } = entry;
  const { account, input } = entry.flow.getSnapshot();
  const minted =
    getReceivedAmount({
      account,
      logs: receipt.logs,
      token: meta.toToken.address,
    }) ??
    meta.outputAmount ??
    0n;
  queryClient.setQueryData(
    tokenBalanceQueryKey(
      { address: input.tokenIn, chainId: mainnet.id },
      account,
    ),
    addToBalance(-input.amountIn),
  );
  queryClient.setQueryData(
    tokenBalanceQueryKey(meta.toToken, account),
    addToBalance(minted),
  );
  queryClient.setQueryData(
    treasuryReservesQueryKey({
      chainId: mainnet.id,
      gatewayAddress: input.address,
    }),
    addToReserve({ delta: input.amountIn, token: input.tokenIn }),
  );
  queryClient.setQueryData(
    analyticsTreasuryQueryKey(meta.toToken.gatewayAddress),
    (old: TreasuryToken[] | undefined) =>
      old?.map((item) =>
        isAddressEqual(item.tokenAddress as Address, input.tokenIn)
          ? {
              ...item,
              withdrawable: (
                BigInt(item.withdrawable) + input.amountIn
              ).toString(),
            }
          : item,
      ),
  );
};

const applyDepositStake = function ({ entry, queryClient }: Params) {
  const {
    account,
    input,
    results: { stake },
  } = entry.flow.getSnapshot();
  if (!stake || !input.stake) {
    return;
  }
  applyStake({
    account,
    assets: stake.assets,
    peggedToken: input.stake.peggedToken,
    queryClient,
    stakingVaultAddress: input.stake.vaultAddress,
  });
};

const invalidateMint = function ({ entry, queryClient }: Params) {
  const { meta } = entry;
  const { account, input } = entry.flow.getSnapshot();
  const keys = [
    allowanceQueryKey({
      owner: account,
      spender: input.address,
      token: { address: input.tokenIn, chainId: mainnet.id },
    }),
    tokenBalanceQueryKey(
      { address: input.tokenIn, chainId: mainnet.id },
      account,
    ),
    tokenBalanceQueryKey(meta.toToken, account),
    treasuryReservesQueryKey({
      chainId: mainnet.id,
      gatewayAddress: input.address,
    }),
    analyticsTreasuryQueryKey(meta.toToken.gatewayAddress),
    gatewayMaxDepositsQueryKey({
      chainId: mainnet.id,
      gatewayAddress: input.address,
    }),
    maxMintQueryKey({ chainId: mainnet.id, gatewayAddress: input.address }),
    maxWithdrawQueryKey({
      chainId: mainnet.id,
      gatewayAddress: input.address,
      tokenOut: input.tokenIn,
    }),
  ];
  keys.forEach((queryKey) => queryClient.invalidateQueries({ queryKey }));
  queryClient.removeQueries({
    queryKey: previewDepositQueryKey({
      amountIn: input.amountIn,
      chainId: mainnet.id,
      gatewayAddress: input.address,
      tokenIn: input.tokenIn,
    }),
  });
};

const invalidateDepositStake = function ({ entry, queryClient }: Params) {
  const snapshot = entry.flow.getSnapshot();
  const { account, input } = snapshot;
  if (!input.stake || !findVisit(snapshot, "stake-approve")) {
    return;
  }
  invalidateStake({
    account,
    peggedToken: input.stake.peggedToken,
    queryClient,
    resumed: entry.resumed,
    stakingVaultAddress: input.stake.vaultAddress,
  });
};

const watchReceivedToken = function ({ entry }: Params) {
  const { meta } = entry;
  const { account } = entry.flow.getSnapshot();
  const token = meta.stake
    ? { ...meta.stake.shareToken, chainId: mainnet.id }
    : meta.toToken;
  watchToken({
    account,
    token: {
      address: token.address,
      chainId: token.chainId,
      logoURI: token.logoURI,
    },
  });
};

export const depositListeners = function ({
  emitter,
  ...params
}: FlowListenerParams<DepositEntry>) {
  const { entry, queryClient } = params;
  const { account, input } = entry.flow.getSnapshot();

  const invalidateAllowance = () =>
    queryClient.invalidateQueries({
      queryKey: allowanceQueryKey({
        owner: account,
        spender: input.address,
        token: { address: input.tokenIn, chainId: mainnet.id },
      }),
    });

  emitter.on("approve-transaction-succeeded", invalidateAllowance);
  emitter.on("approve-transaction-reverted", invalidateAllowance);
  emitter.on("deposit-transaction-succeeded", (receipt) =>
    entry.resumed ? invalidateMint(params) : applyMint({ ...params, receipt }),
  );
  emitter.on("stake-transaction-succeeded", function () {
    if (!entry.resumed) {
      applyDepositStake(params);
    }
  });
  emitter.on("flow-succeeded", () => watchReceivedToken(params));
  onFlowSettled(emitter, function () {
    invalidateMint(params);
    invalidateDepositStake(params);
  });
};
