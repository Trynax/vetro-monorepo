import { allowanceQueryKey } from "@hemilabs/react-hooks/useAllowance";
import { tokenBalanceQueryKey } from "@hemilabs/react-hooks/useTokenBalance";
import type { QueryClient } from "@tanstack/react-query";
import { costBasisQueryKey } from "hooks/useCostBasis";
import { earnedAmountUsdQueryKey } from "hooks/useEarnedAmountUsd";
import { poolDepositsQueryKey } from "hooks/usePoolDeposits";
import { stakedBalanceQueryKey } from "hooks/useStakedBalance";
import { stakedUsdQueryKey } from "hooks/useStakedUsd";
import { mainnet } from "networks/mainnet";
import {
  bumpCostBasis,
  type CostBases,
  reduceCostBasisProportionally,
} from "utils/costBasis";
import type { Address } from "viem";

import { addToBalance } from "./shared";

type StakeParams = {
  account: Address;
  assets: bigint;
  queryClient: QueryClient;
  stakingVaultAddress: Address;
};

const peggedBalanceKey = ({
  account,
  peggedToken,
}: {
  account: Address;
  peggedToken: Address;
}) =>
  tokenBalanceQueryKey({ address: peggedToken, chainId: mainnet.id }, account);

export const addToStake = function ({
  account,
  assets,
  queryClient,
  stakingVaultAddress,
}: StakeParams) {
  queryClient.setQueryData(
    stakedBalanceQueryKey({
      account,
      chainId: mainnet.id,
      stakingVaultAddress,
    }),
    addToBalance(assets),
  );
  queryClient.setQueryData(
    poolDepositsQueryKey({ chainId: mainnet.id, stakingVaultAddress }),
    addToBalance(assets),
  );
  queryClient.setQueryData(
    costBasisQueryKey(account),
    (old: CostBases | undefined) =>
      bumpCostBasis({ assets, costBases: old, stakingVaultAddress }),
  );
};

export const removeFromStake = function ({
  account,
  assets,
  queryClient,
  stakingVaultAddress,
}: StakeParams) {
  const stakedKey = stakedBalanceQueryKey({
    account,
    chainId: mainnet.id,
    stakingVaultAddress,
  });
  const stakedBefore = queryClient.getQueryData<bigint>(stakedKey);
  queryClient.setQueryData(stakedKey, addToBalance(-assets));
  queryClient.setQueryData(
    poolDepositsQueryKey({ chainId: mainnet.id, stakingVaultAddress }),
    addToBalance(-assets),
  );
  queryClient.setQueryData(
    costBasisQueryKey(account),
    (old: CostBases | undefined) =>
      reduceCostBasisProportionally({
        assets,
        costBases: old,
        stakedBefore,
        stakingVaultAddress,
      }),
  );
};

export const applyStake = function ({
  peggedToken,
  ...params
}: StakeParams & { peggedToken: Address }) {
  params.queryClient.setQueryData(
    peggedBalanceKey({ account: params.account, peggedToken }),
    addToBalance(-params.assets),
  );
  addToStake(params);
};

export const applyInstantWithdraw = function ({
  peggedToken,
  ...params
}: StakeParams & { peggedToken: Address }) {
  params.queryClient.setQueryData(
    peggedBalanceKey({ account: params.account, peggedToken }),
    addToBalance(params.assets),
  );
  removeFromStake(params);
};

export const invalidateStake = async function ({
  account,
  peggedToken,
  queryClient,
  resumed,
  stakingVaultAddress,
}: {
  account: Address;
  peggedToken: Address;
  queryClient: QueryClient;
  resumed: boolean;
  stakingVaultAddress: Address;
}) {
  [
    allowanceQueryKey({
      owner: account,
      spender: stakingVaultAddress,
      token: { address: peggedToken, chainId: mainnet.id },
    }),
    peggedBalanceKey({ account, peggedToken }),
  ].forEach((queryKey) => queryClient.invalidateQueries({ queryKey }));
  if (resumed) {
    queryClient.removeQueries({ queryKey: costBasisQueryKey(account) });
  }
  await queryClient.refetchQueries({
    queryKey: tokenBalanceQueryKey(
      { address: stakingVaultAddress, chainId: mainnet.id },
      account,
    ),
  });
  [
    stakedBalanceQueryKey({
      account,
      chainId: mainnet.id,
      stakingVaultAddress,
    }),
    stakedUsdQueryKey({ account, chainId: mainnet.id, stakingVaultAddress }),
    earnedAmountUsdQueryKey({
      account,
      chainId: mainnet.id,
      stakingVaultAddress,
    }),
    poolDepositsQueryKey({ chainId: mainnet.id, stakingVaultAddress }),
  ].forEach((queryKey) => queryClient.invalidateQueries({ queryKey }));
};
