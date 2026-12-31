import { Button } from "components/base/button";
import { Modal } from "components/base/modal";
import { useFlowNotices } from "components/flows/useFlowNotices";
import { GeoRestrictedButton } from "components/geoRestrictedButton";
import { RequireWalletConnected } from "components/requireWalletConnected";
import { useEthereumClient } from "hooks/useEthereumClient";
import { useEthereumWalletClient } from "hooks/useEthereumWalletClient";
import { useFlowCommand } from "hooks/useFlowCommand";
import { useStartFlow } from "hooks/useStartFlow";
import type { TFunction } from "i18next";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useFlowSnapshot } from "stores/flowStore";
import type { TokenWithGateway } from "types";
import { formatUnits } from "viem";

const getCancelLabel = function ({
  isCancelling,
  isPaused,
  t,
}: {
  isCancelling: boolean;
  isPaused: boolean;
  t: TFunction;
}) {
  if (isCancelling) {
    return t("pages.swap.redeem-queue.cancel-redeem-btn-cancelling");
  }
  return isPaused
    ? t("common.retry")
    : t("pages.swap.redeem-queue.cancel-redeem-btn-cancel");
};

type Props = {
  flowId?: string;
  onClose: VoidFunction;
  peggedToken: TokenWithGateway;
  redeemableAmount: bigint;
};

export function CancelRedeemModal({
  flowId,
  onClose,
  peggedToken,
  redeemableAmount,
}: Props) {
  const { mutate: retry } = useFlowCommand();
  const { mutate: runFlow } = useStartFlow("gateway.cancel-redeem-request");
  const { t } = useTranslation();
  const { data: walletClient } = useEthereumWalletClient();
  const publicClient = useEthereumClient();
  const snapshot = useFlowSnapshot(flowId);
  const { failureDescription, notice } = useFlowNotices(snapshot);
  const isCancelling = snapshot?.status === "running";
  const isPaused = snapshot?.status === "paused";

  const succeeded = snapshot?.status === "succeeded";
  useEffect(
    function closeOnSuccess() {
      if (succeeded) {
        onClose();
      }
    },
    [onClose, succeeded],
  );

  const handleCancel = function () {
    if (flowId && isPaused) {
      retry(flowId);
      return;
    }
    if (!walletClient || !publicClient) {
      return;
    }
    const activity = {
      page: "swap" as const,
      text: t("pages.swap.activity.cancel-redeem-text", {
        amount: formatUnits(redeemableAmount, peggedToken.decimals),
        symbol: peggedToken.symbol,
      }),
      title: `${t("nav.swap")} · ${t("pages.swap.redeem-queue.cancel-redeem")}`,
    };
    const toast = {
      description: t(
        "pages.swap.redeem-queue.cancel-redeem-toast-description",
        { symbol: peggedToken.symbol },
      ),
      title: t("pages.swap.redeem-queue.cancel-redeem-toast-title"),
    };
    runFlow({
      input: { address: peggedToken.gatewayAddress },
      meta: {
        peggedToken,
        redeemableAmount,
        tracked: [{ activity, stepId: "cancel", toast }],
        type: "gateway.cancel-redeem-request",
      },
      publicClient,
      walletClient,
    });
  };

  return (
    <Modal
      ariaLabel={t("pages.swap.redeem-queue.cancel-redeem")}
      onClose={onClose}
    >
      {({ close }) => (
        <div className="flex w-full flex-col gap-6 p-6 md:w-112">
          <div className="flex flex-col gap-y-1">
            <h4 className="text-gray-900">
              {t("pages.swap.redeem-queue.cancel-redeem")}
            </h4>
            <p className="text-b-regular text-gray-500">
              {failureDescription ??
                t(
                  isPaused
                    ? "pages.swap.redeem-queue.cancel-redeem-failed"
                    : "pages.swap.redeem-queue.cancel-redeem-description",
                  { symbol: peggedToken.symbol },
                )}
            </p>
            {notice}
          </div>
          <div className="flex gap-3 *:flex-1 [&_button]:w-full">
            <Button
              disabled={isCancelling}
              onClick={close}
              size="xSmall"
              variant="secondary"
            >
              {t("pages.swap.redeem-queue.keep-redeem")}
            </Button>
            <RequireWalletConnected size="xSmall">
              <GeoRestrictedButton
                disabled={isCancelling}
                onClick={handleCancel}
                size="xSmall"
                variant="danger"
              >
                {getCancelLabel({ isCancelling, isPaused, t })}
              </GeoRestrictedButton>
            </RequireWalletConnected>
          </div>
        </div>
      )}
    </Modal>
  );
}
