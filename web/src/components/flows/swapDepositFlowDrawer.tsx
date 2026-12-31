import { SwapDepositDrawer } from "components/swapForm/swapDepositDrawer";
import type { DepositEntry } from "flows/meta";
import {
  getDepositFlowStatus,
  getReceivedOutput,
  getStakeDisplay,
  getStakeStep,
  showApproveStep,
} from "flows/status";
import { useMintFee } from "hooks/useMintFee";
import { usePreviewDeposit } from "hooks/usePreviewDeposit";
import { useSwapMintFees } from "hooks/useSwapMintFees";
import { useTotalMintFees } from "hooks/useTotalMintFees";
import { applyBps } from "utils/bigint";
import { formatUnits, parseUnits } from "viem";

import { useFlowDrawer } from "./useFlowDrawer";

type Props = { entry: DepositEntry };

export function SwapDepositFlowDrawer({ entry }: Props) {
  const { meta } = entry;
  const { failureDescription, notice, onClose, onRetry, snapshot } =
    useFlowDrawer(entry);
  const { input } = snapshot;
  const { fromToken, toToken } = meta;
  const approveAmount =
    input.approveAmount === input.amountIn ? undefined : input.approveAmount;
  const feeStake =
    input.stake && meta.stake
      ? {
          amount: meta.stake.previewAssets,
          approveAmount: input.stake.approve10x
            ? meta.stake.previewAssets * 10n
            : undefined,
          stakingVaultAddress: input.stake.vaultAddress,
          token: toToken,
        }
      : undefined;
  const feeParams = {
    amount: input.amountIn,
    approveAmount,
    fromToken,
    minPeggedTokenOut: input.minPeggedTokenOut,
    stake: feeStake,
  };
  const networkFee = useSwapMintFees(feeParams);
  const totalFees = useTotalMintFees(feeParams);
  const protocolFee = useMintFee({
    gatewayAddress: fromToken.gatewayAddress,
    select: (fee) => applyBps(input.amountIn, fee),
    token: fromToken.address,
  });
  const unitPreview = usePreviewDeposit({
    amountIn: parseUnits("1", fromToken.decimals),
    gatewayAddress: fromToken.gatewayAddress,
    tokenIn: fromToken.address,
  });

  const outputAmount =
    getReceivedOutput({
      receiver: input.receiver,
      snapshot,
      stepId: "deposit",
      token: toToken.address,
    }) ?? snapshot.results.deposit?.preview;

  const stake = meta.stake && {
    ...getStakeDisplay(snapshot, meta.stake),
    output: {
      assets: outputAmount ?? meta.stake.previewAssets,
      shareToken: meta.stake.shareToken,
      stakingVaultAddress: meta.stake.stakingVaultAddress,
    },
    step: getStakeStep(snapshot),
  };

  return (
    <SwapDepositDrawer
      failureDescription={failureDescription}
      flowStatus={getDepositFlowStatus(snapshot, meta)}
      fromAmount={meta.fromAmount}
      fromToken={fromToken}
      networkFee={networkFee}
      notice={notice}
      onClose={onClose}
      onRetry={onRetry}
      oracleToken={fromToken.address}
      outputAmount={outputAmount ?? meta.outputAmount}
      outputValue={
        outputAmount === undefined
          ? meta.outputValue
          : formatUnits(outputAmount, toToken.decimals)
      }
      protocolFee={protocolFee}
      showApproveStep={showApproveStep(snapshot, meta)}
      stake={stake}
      totalFees={totalFees}
      toToken={toToken}
      unitPreview={unitPreview}
    />
  );
}
