import { BridgeSubmitDrawer } from "components/bridgeForm/bridgeSubmitDrawer";
import type { BridgeSendEntry } from "flows/meta";
import {
  getBridgeFlowStatus,
  getCurrentStepId,
  getPrepareError,
  showApproveStep,
} from "flows/status";
import { useBridgeLayerZeroFee } from "hooks/useBridgeLayerZeroFee";
import { useBridgeNetworkFee } from "hooks/useBridgeNetworkFee";
import { useTotalBridgeSendFees } from "hooks/useTotalBridgeSendFees";
import { getChainById } from "networks";
import { useTranslation } from "react-i18next";
import { formatAmount } from "utils/token";

import { useFlowDrawer } from "./useFlowDrawer";

type Props = { entry: BridgeSendEntry };

const isWrongChain = (error: Error | undefined) =>
  error !== undefined && "code" in error && error.code === "wrong-chain";

export function BridgeSendFlowDrawer({ entry }: Props) {
  const { meta } = entry;
  const { t } = useTranslation();
  const { failureDescription, notice, onClose, onRetry, snapshot } =
    useFlowDrawer(entry);
  const { input, results } = snapshot;
  const { fromToken, toToken } = meta;
  const currentStepId = getCurrentStepId(snapshot);
  const sendsTx =
    snapshot.status !== "succeeded" &&
    (currentStepId === "approve" || currentStepId === "send");
  const feeParams = {
    amount: sendsTx ? input.amount : 0n,
    approveAmount: input.approveAmount,
    destinationChainId: input.destinationChainId,
    sourceToken: fromToken,
  };
  const layerZeroFee = useBridgeLayerZeroFee({
    amount: feeParams.amount,
    destinationChainId: input.destinationChainId,
    oftAddress: input.address,
    sourceChainId: fromToken.chainId,
  });
  const networkFee = useBridgeNetworkFee(feeParams);
  const total = useTotalBridgeSendFees(feeParams);
  const received = (results.send ?? results.approve)?.preview;

  return (
    <BridgeSubmitDrawer
      failureDescription={
        isWrongChain(getPrepareError(snapshot))
          ? t("pages.bridge.progress.wrong-chain", {
              chain: getChainById(fromToken.chainId).name,
            })
          : failureDescription
      }
      fees={
        sendsTx
          ? {
              layerZeroFee: {
                data: layerZeroFee.data,
                isError: layerZeroFee.isError,
              },
              networkFee: {
                data: networkFee.data,
                isError: networkFee.isError,
              },
              total: { data: total.data, isError: total.isError },
            }
          : undefined
      }
      flowStatus={getBridgeFlowStatus(snapshot, meta)}
      fromAmount={meta.fromAmount}
      fromToken={fromToken}
      notice={notice}
      onClose={onClose}
      onRetry={snapshot.status === "paused" ? onRetry : undefined}
      showApproveStep={showApproveStep(snapshot, meta)}
      toAmount={
        received === undefined
          ? meta.toAmount
          : formatAmount({
              amount: received,
              decimals: fromToken.decimals,
              isError: false,
            })
      }
      toToken={toToken}
    />
  );
}
