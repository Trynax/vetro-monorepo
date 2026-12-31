import { SwapRequestRedeemDrawer } from "components/swapForm/swapRequestRedeemDrawer";
import type { RequestRedeemEntry } from "flows/meta";
import { getRequestRedeemFlowStatus, showApproveStep } from "flows/status";
import { useSwapRequestRedeemFees } from "hooks/useSwapRequestRedeemFees";
import { useTotalRequestRedeemFees } from "hooks/useTotalRequestRedeemFees";

import { useFlowDrawer } from "./useFlowDrawer";

type Props = { entry: RequestRedeemEntry };

export function SwapRequestRedeemFlowDrawer({ entry }: Props) {
  const { meta } = entry;
  const { failureDescription, notice, onClose, onRetry, snapshot } =
    useFlowDrawer(entry);
  const { input } = snapshot;
  const feeParams = {
    amount: input.peggedTokenAmount,
    approveAmount:
      input.approveAmount === input.peggedTokenAmount
        ? undefined
        : input.approveAmount,
    fromToken: meta.fromToken,
  };
  const networkFee = useSwapRequestRedeemFees(feeParams);
  const totalFees = useTotalRequestRedeemFees(feeParams);

  return (
    <SwapRequestRedeemDrawer
      failureDescription={failureDescription}
      flowStatus={getRequestRedeemFlowStatus(snapshot, meta)}
      fromAmount={meta.fromAmount}
      fromToken={meta.fromToken}
      networkFee={networkFee}
      notice={notice}
      onClose={onClose}
      onRetry={onRetry}
      showApproveStep={showApproveStep(snapshot, meta)}
      subtitle={meta.subtitle}
      totalFees={totalFees}
    />
  );
}
