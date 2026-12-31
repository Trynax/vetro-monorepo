import { SwapRedeemDrawer } from "components/swapForm/swapRedeemDrawer";
import type { RedeemEntry } from "flows/meta";
import {
  getRedeemFlowStatus,
  getRedeemOutput,
  showApproveStep,
} from "flows/status";
import { usePreviewRedeem } from "hooks/usePreviewRedeem";
import { useRedeemFee } from "hooks/useRedeemFee";
import { useSwapRedeemFees } from "hooks/useSwapRedeemFees";
import { useTotalRedeemFees } from "hooks/useTotalRedeemFees";
import { applyBps } from "utils/bigint";
import { formatUnits, parseUnits } from "viem";

import { useFlowDrawer } from "./useFlowDrawer";

type Props = { entry: RedeemEntry };

export function SwapRedeemFlowDrawer({ entry }: Props) {
  const { meta } = entry;
  const { failureDescription, notice, onClose, onRetry, snapshot } =
    useFlowDrawer(entry);
  const { input } = snapshot;
  const { fromToken, toToken } = meta;
  const feeParams = {
    amount: input.peggedTokenIn,
    approveAmount:
      input.approveAmount === input.peggedTokenIn
        ? undefined
        : input.approveAmount,
    fromToken,
    minAmountOut: input.minAmountOut,
    tokenOut: toToken.address,
  };
  const networkFee = useSwapRedeemFees(feeParams);
  const totalFees = useTotalRedeemFees(feeParams);
  const protocolFee = useRedeemFee({
    gatewayAddress: fromToken.gatewayAddress,
    select: (fee) => applyBps(input.peggedTokenIn, fee),
    token: toToken.address,
  });
  const unitPreview = usePreviewRedeem({
    gatewayAddress: fromToken.gatewayAddress,
    peggedTokenIn: parseUnits("1", fromToken.decimals),
    tokenOut: toToken.address,
  });

  const outputAmount = getRedeemOutput(snapshot);

  return (
    <SwapRedeemDrawer
      failureDescription={failureDescription}
      flowStatus={getRedeemFlowStatus(snapshot, meta)}
      fromAmount={meta.fromAmount}
      fromToken={fromToken}
      networkFee={networkFee}
      notice={notice}
      onClose={onClose}
      onRetry={onRetry}
      oracleToken={toToken.address}
      outputAmount={outputAmount ?? meta.outputAmount}
      outputValue={
        outputAmount === undefined
          ? meta.outputValue
          : formatUnits(outputAmount, toToken.decimals)
      }
      protocolFee={protocolFee}
      showApproveStep={showApproveStep(snapshot, meta)}
      totalFees={totalFees}
      toToken={toToken}
      unitPreview={unitPreview}
    />
  );
}
