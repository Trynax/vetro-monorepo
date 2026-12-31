import { ButtonIcon } from "components/base/button";
import { GeoRestrictedButton } from "components/geoRestrictedButton";
import { TrashIcon } from "components/icons/trashIcon";
import { RequireWalletConnected } from "components/requireWalletConnected";
import { Tooltip } from "components/tooltip";
import { isRequestBusy, isWithdrawOf } from "flows/rules";
import { useEthereumClient } from "hooks/useEthereumClient";
import { useEthereumWalletClient } from "hooks/useEthereumWalletClient";
import { useFlowCommand } from "hooks/useFlowCommand";
import { useNowTickingPast } from "hooks/useNowTickingPast";
import { useStartFlow } from "hooks/useStartFlow";
import { useVaultPeggedToken } from "hooks/useVaultPeggedToken";
import { useTranslation } from "react-i18next";
import {
  openFlow,
  openForm,
  useHasActiveFlow,
  useWaitingFlows,
} from "stores/flowStore";
import { isGeoRestricted } from "utils/geoRestriction";
import { formatAmount } from "utils/token";
import { useAccount } from "wagmi";

import type { ExitTicket } from "../../types";

import {
  getClaimTrackedStep,
  isClaimOfTicket,
  isClaimRunning,
} from "./claimFlows";
import { getTicketStatus } from "./getTicketStatus";

type Props = {
  disabled?: boolean;
  ticket: ExitTicket;
};

type WithdrawButtonProps = {
  disabled: boolean;
  isWithdrawing: boolean;
  onWithdraw: VoidFunction;
};

function WithdrawButton({
  disabled,
  isWithdrawing,
  onWithdraw,
}: WithdrawButtonProps) {
  const { t } = useTranslation();

  return (
    <RequireWalletConnected size="xSmall">
      <GeoRestrictedButton
        disabled={disabled || isWithdrawing}
        onClick={onWithdraw}
        size="xSmall"
        variant="primary"
      >
        <span className="invisible">
          {t("pages.earn.exit-tickets.withdrawing")}
        </span>
        <span className="absolute">
          {isWithdrawing
            ? t("pages.earn.exit-tickets.withdrawing")
            : t("pages.earn.exit-tickets.withdraw")}
        </span>
      </GeoRestrictedButton>
    </RequireWalletConnected>
  );
}

export function ActionsCell({ disabled = false, ticket }: Props) {
  const { address: account } = useAccount();
  const { t } = useTranslation();
  const geoRestricted = isGeoRestricted();
  const { data: walletClient } = useEthereumWalletClient();
  const publicClient = useEthereumClient();
  const { mutate: runFlow } = useStartFlow("earn.withdraw");
  const { mutate: continueFlow } = useFlowCommand("continue");

  const { data: peggedToken } = useVaultPeggedToken(ticket.stakingVaultAddress);
  const now = useNowTickingPast([ticket], () =>
    ticket.cancelTxHash || ticket.claimTxHash
      ? undefined
      : Number(ticket.claimableAt),
  );
  const status = getTicketStatus({ now, ticket });
  const isWithdrawing = useHasActiveFlow(
    account,
    (entry) => isClaimRunning(entry) && isClaimOfTicket(ticket)(entry),
  );
  const requestId = BigInt(ticket.requestId);
  const request = {
    address: ticket.stakingVaultAddress,
    requestIds: [requestId],
  };
  const isBusy = useHasActiveFlow(account, isRequestBusy([request]));
  const waitingFlow = useWaitingFlows(account).find(isWithdrawOf(request));
  const isDisabled = disabled || !peggedToken;

  function handleWithdraw() {
    if (waitingFlow) {
      openFlow(waitingFlow.flowId);
      continueFlow(waitingFlow.flowId);
      return;
    }
    if (!account || !peggedToken || !walletClient || !publicClient) {
      return;
    }
    const assets = BigInt(ticket.assets);
    const amount = formatAmount({
      amount: assets,
      decimals: peggedToken.decimals,
      isError: false,
    });
    runFlow({
      from: "claim",
      input: {
        address: ticket.stakingVaultAddress,
        mode: "claim",
        receiver: account,
        requestId,
      },
      meta: {
        amount,
        assets,
        cooldownDays: undefined,
        peggedToken,
        tracked: [getClaimTrackedStep({ amount, peggedToken, t })],
        type: "earn.withdraw",
      },
      publicClient,
      supersedes: isClaimOfTicket(ticket),
      walletClient,
    });
  }

  function handleDelete() {
    if (peggedToken) {
      openForm({
        account,
        form: { peggedToken, ticket, type: "earn.cancel-withdraw" },
      });
    }
  }

  if (status === "withdrawn") {
    return null;
  }

  return (
    <div className="flex items-center gap-3">
      {status === "ready" && (
        <WithdrawButton
          disabled={isDisabled || isBusy}
          isWithdrawing={isWithdrawing}
          onWithdraw={handleWithdraw}
        />
      )}
      <Tooltip
        content={
          geoRestricted
            ? t("common.geo-restriction-title")
            : t("pages.earn.exit-tickets.delete-tooltip")
        }
      >
        <ButtonIcon
          aria-label={t("pages.earn.exit-tickets.delete-tooltip")}
          disabled={isDisabled || isWithdrawing || geoRestricted}
          onClick={handleDelete}
          size="xSmall"
          variant="secondary"
        >
          <TrashIcon />
        </ButtonIcon>
      </Tooltip>
    </div>
  );
}
