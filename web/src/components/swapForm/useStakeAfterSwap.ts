import { useAllowance } from "@hemilabs/react-hooks/useAllowance";
import type { Token } from "@vetro-protocol/core";
import { useShareTokenForPeggedToken } from "hooks/useShareTokenForPeggedToken";
import { useStakingVaultForPeggedToken } from "hooks/useStakingVaultForPeggedToken";
import { useState } from "react";
import type { TokenWithGateway } from "types";
import type { Address } from "viem";
import { useAccount } from "wagmi";

const getStakeTarget = ({
  active,
  shareToken,
  stakingVaultAddress,
}: {
  active: boolean;
  shareToken: Token | undefined;
  stakingVaultAddress: Address | undefined;
}) =>
  active && shareToken && stakingVaultAddress
    ? { shareToken, stakingVaultAddress }
    : undefined;

const getFeeStake = ({
  active,
  approve10x,
  depositPreview,
  peggedToken,
  stakingVaultAddress,
}: {
  active: boolean;
  approve10x: boolean;
  depositPreview: bigint | undefined;
  peggedToken: TokenWithGateway;
  stakingVaultAddress: Address | undefined;
}) =>
  active && stakingVaultAddress !== undefined && depositPreview !== undefined
    ? {
        amount: depositPreview,
        approveAmount: approve10x ? depositPreview * 10n : undefined,
        stakingVaultAddress,
        token: peggedToken,
      }
    : undefined;

export const useStakeAfterSwap = function ({
  approve10x,
  depositPreview,
  peggedToken,
}: {
  approve10x: boolean;
  depositPreview: bigint | undefined;
  peggedToken: TokenWithGateway;
}) {
  const { address: account } = useAccount();
  const [active, setActive] = useState(false);

  const { data: stakingVaultAddress } = useStakingVaultForPeggedToken({
    peggedTokenAddress: peggedToken.address,
  });
  const { data: shareToken } = useShareTokenForPeggedToken({ peggedToken });
  const enabled = active && stakingVaultAddress !== undefined;

  const { data: allowance, isError: isAllowanceError } = useAllowance({
    owner: account,
    spender: stakingVaultAddress,
    token: peggedToken,
  });

  return {
    enabled,
    feeStake: getFeeStake({
      active,
      approve10x,
      depositPreview,
      peggedToken,
      stakingVaultAddress,
    }),
    isAllowanceError: enabled && isAllowanceError,
    isLoading: enabled && (allowance === undefined || shareToken === undefined),
    stakeStart:
      enabled && shareToken && allowance !== undefined
        ? {
            needsApproval: allowance < (depositPreview ?? 0n),
            previewAssets: depositPreview ?? 0n,
            shareToken,
            stakingVaultAddress: stakingVaultAddress!,
          }
        : undefined,
    stakeTarget: getStakeTarget({ active, shareToken, stakingVaultAddress }),
    toggle: {
      active,
      available: stakingVaultAddress !== undefined,
      onToggle: () => setActive((prev) => !prev),
      shareToken,
    },
  };
};
