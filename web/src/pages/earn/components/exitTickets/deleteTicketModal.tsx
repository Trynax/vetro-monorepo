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
import { formatAmount } from "utils/token";

import type { ExitTicket } from "../../types";

import { isClaimOfTicket } from "./claimFlows";

const getDeleteLabel = function ({
  isDeleting,
  isPaused,
  t,
}: {
  isDeleting: boolean;
  isPaused: boolean;
  t: TFunction;
}) {
  if (isDeleting) {
    return t("pages.earn.exit-tickets.delete-btn-deleting");
  }
  return isPaused ? t("common.retry") : t("pages.earn.exit-tickets.delete-btn");
};

type Props = {
  flowId?: string;
  onClose: VoidFunction;
  peggedToken: TokenWithGateway;
  ticket: ExitTicket;
};

export function DeleteTicketModal({
  flowId,
  onClose,
  peggedToken,
  ticket,
}: Props) {
  const { mutate: retry } = useFlowCommand();
  const { mutate: runFlow } = useStartFlow("earn.cancel-withdraw");
  const { t } = useTranslation();
  const { data: walletClient } = useEthereumWalletClient();
  const publicClient = useEthereumClient();
  const snapshot = useFlowSnapshot(flowId);
  const { failureDescription, notice } = useFlowNotices(snapshot);
  const isDeleting = snapshot?.status === "running";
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

  const handleDelete = function () {
    if (flowId && isPaused) {
      retry(flowId);
      return;
    }
    if (!walletClient || !publicClient) {
      return;
    }
    const activity = {
      page: "earn" as const,
      text: t("pages.earn.activity.cancel-withdraw-text", {
        amount: formatAmount({
          amount: BigInt(ticket.assets),
          decimals: peggedToken.decimals,
          isError: false,
        }),
        symbol: peggedToken.symbol,
      }),
      title: `${t("nav.earn")} · ${t("pages.earn.exit-tickets.delete-title")}`,
    };
    const toast = {
      description: t("pages.earn.exit-tickets.delete-toast-description"),
      title: t("pages.earn.exit-tickets.delete-toast-title"),
    };
    runFlow({
      input: {
        address: ticket.stakingVaultAddress,
        requestId: BigInt(ticket.requestId),
      },
      meta: {
        peggedToken,
        ticket,
        tracked: [{ activity, stepId: "cancel", toast }],
        type: "earn.cancel-withdraw",
      },
      publicClient,
      supersedes: isClaimOfTicket(ticket),
      walletClient,
    });
  };

  return (
    <Modal
      ariaLabel={t("pages.earn.exit-tickets.delete-title")}
      onClose={onClose}
    >
      {({ close }) => (
        <div className="flex w-full flex-col gap-6 p-6 md:w-112">
          <div className="flex flex-col gap-2">
            <h4 className="text-base font-semibold tracking-tight text-gray-900">
              {t("pages.earn.exit-tickets.delete-title")}
            </h4>
            <p className="text-xsm font-normal text-gray-500">
              {failureDescription ??
                t(
                  isPaused
                    ? "pages.earn.exit-tickets.delete-failed"
                    : "pages.earn.exit-tickets.delete-description",
                )}
            </p>
            {notice}
          </div>
          <div className="flex gap-3 *:flex-1 [&_button]:w-full">
            <Button
              disabled={isDeleting}
              onClick={close}
              size="xSmall"
              variant="secondary"
            >
              {t("pages.earn.exit-tickets.delete-btn-cancel")}
            </Button>
            <RequireWalletConnected size="xSmall">
              <GeoRestrictedButton
                disabled={isDeleting}
                onClick={handleDelete}
                size="xSmall"
                variant="danger"
              >
                {getDeleteLabel({ isDeleting, isPaused, t })}
              </GeoRestrictedButton>
            </RequireWalletConnected>
          </div>
        </div>
      )}
    </Modal>
  );
}
