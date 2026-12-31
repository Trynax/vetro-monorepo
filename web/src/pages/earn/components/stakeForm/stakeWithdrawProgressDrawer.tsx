import type { Token } from "@vetro-protocol/core";
import { RenderCryptoValue } from "components/base/cryptoValue";
import { DollarSign } from "components/base/dollarSign";
import { DrawerRetryFooter } from "components/base/drawer/drawerRetryFooter";
import { RenderFiatValue } from "components/base/fiatValue";
import {
  TokenInteraction,
  TokenInteractionList,
} from "components/base/tokenInteraction";
import { VerticalStepper, stepStatus } from "components/base/verticalStepper";
import { DrawerFeesContainer } from "components/feesContainer";
import { GeoRestrictedButton } from "components/geoRestrictedButton";
import { NetworkFees } from "components/networkFees";
import { withFailureDescription } from "components/swapForm/swapProgressDrawer";
import type { WithdrawStep } from "flows/status";
import { useVaultPreviewWithdraw } from "hooks/useVaultPreviewWithdraw";
import type { ComponentProps, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import Skeleton from "react-loading-skeleton";
import type { TokenWithGateway } from "types";
import { formatFiatNumberRoundDown } from "utils/format";
import type { Address } from "viem";

type SummaryProps = {
  amount: string;
  assets: bigint;
  peggedToken: TokenWithGateway;
};

type Props = SummaryProps & {
  canClaim: boolean;
  canInstantWithdraw: boolean;
  cooldownDays: number | undefined;
  cooldownLeft: string | undefined;
  failureDescription?: string;
  networkFee?: ComponentProps<typeof NetworkFees>["networkFee"];
  notice?: ReactNode;
  onClaim?: VoidFunction;
  onRetry?: VoidFunction;
  shareToken?: Token;
  stakingVaultAddress: Address;
  withdrawStep: WithdrawStep;
};

type StepParams = { canClaim: boolean; withdrawStep: WithdrawStep };

function getRequestStepStatus(withdrawStep: WithdrawStep) {
  switch (withdrawStep) {
    case "idle":
      return stepStatus.ready;
    case "requesting":
    case "withdrawing":
      return stepStatus.progress;
    case "failed":
    case "request-failed":
      return stepStatus.failed;
    default:
      return stepStatus.completed;
  }
}

function getCooldownStepStatus({ canClaim, withdrawStep }: StepParams) {
  switch (withdrawStep) {
    case "cooldown":
      return canClaim ? stepStatus.completed : stepStatus.progress;
    case "cooldown-failed":
      return stepStatus.failed;
    case "claim-failed":
    case "claim-ready":
    case "claiming":
    case "completed":
      return stepStatus.completed;
    default:
      return stepStatus.notReady;
  }
}

function getClaimStepStatus({ canClaim, withdrawStep }: StepParams) {
  switch (withdrawStep) {
    case "claim-ready":
      return stepStatus.ready;
    case "claiming":
      return stepStatus.progress;
    case "claim-failed":
      return stepStatus.failed;
    case "completed":
      return stepStatus.completed;
    case "cooldown":
      return canClaim ? stepStatus.ready : stepStatus.notReady;
    default:
      return stepStatus.notReady;
  }
}

function useWithdrawSteps({
  canClaim,
  canInstantWithdraw,
  cooldownDays,
  cooldownLeft,
  withdrawStep,
}: Pick<
  Props,
  | "canClaim"
  | "canInstantWithdraw"
  | "cooldownDays"
  | "cooldownLeft"
  | "withdrawStep"
>) {
  const { t } = useTranslation();
  const requestStatus = getRequestStepStatus(withdrawStep);

  if (canInstantWithdraw) {
    return [
      {
        description: t("pages.earn.stake.instant-withdraw-step-description"),
        status: requestStatus,
        title: t("pages.earn.stake.instant-withdraw-step-title"),
      },
    ];
  }

  return [
    {
      description: t("pages.earn.stake.withdraw-step-1-description"),
      status: requestStatus,
      title: t("pages.earn.stake.withdraw-step-1-title"),
    },
    {
      description: cooldownLeft ? (
        t("pages.earn.stake.withdraw-cooldown-left", { time: cooldownLeft })
      ) : cooldownDays !== undefined ? (
        t("pages.earn.stake.withdraw-step-2-description", {
          count: cooldownDays,
        })
      ) : (
        <Skeleton width={200} />
      ),
      status: getCooldownStepStatus({ canClaim, withdrawStep }),
      title:
        cooldownDays !== undefined ? (
          t("pages.earn.stake.withdraw-step-2-title", {
            count: cooldownDays,
          })
        ) : (
          <Skeleton width={140} />
        ),
    },
    {
      description: t("pages.earn.stake.withdraw-step-3-description"),
      status: getClaimStepStatus({ canClaim, withdrawStep }),
      title: t("pages.earn.stake.withdraw-step-3-title"),
    },
  ];
}

function InstantWithdrawSummary({
  amount,
  assets,
  peggedToken,
  shareToken,
  stakingVaultAddress,
}: SummaryProps & { shareToken: Token; stakingVaultAddress: Address }) {
  const { t } = useTranslation();
  const { data: sharesBurned, status: sharesBurnedStatus } =
    useVaultPreviewWithdraw({ assets, stakingVaultAddress });

  const fiatDetail = (
    <>
      <DollarSign />
      <RenderFiatValue token={peggedToken} value={assets} />
    </>
  );

  const receivedFiatDetail = (
    <>
      <DollarSign />
      <RenderFiatValue
        customFormatter={formatFiatNumberRoundDown}
        token={peggedToken}
        value={assets}
      />
    </>
  );

  return (
    <>
      <TokenInteraction
        amount={
          <RenderCryptoValue
            status={sharesBurnedStatus}
            token={shareToken}
            value={sharesBurned}
          />
        }
        detail={fiatDetail}
        label={t("pages.earn.stake.you-will-unstake-estimated")}
        token={shareToken}
      />
      <TokenInteraction
        amount={amount}
        detail={receivedFiatDetail}
        label={t("pages.earn.stake.you-will-receive")}
        token={peggedToken}
      />
    </>
  );
}

function useQueuedSummaryText({
  canClaim,
  cooldownDays,
  withdrawStep,
}: StepParams & { cooldownDays: number | undefined }) {
  const { t } = useTranslation();
  if (getRequestStepStatus(withdrawStep) === stepStatus.completed) {
    return {
      label: t("pages.earn.stake.you-will-withdraw"),
      subtitle:
        getClaimStepStatus({ canClaim, withdrawStep }) === stepStatus.ready
          ? t("pages.earn.exit-tickets.ready-to-withdraw")
          : undefined,
    };
  }
  return {
    label: t("pages.earn.stake.you-are-requesting-to-withdraw"),
    subtitle:
      cooldownDays !== undefined ? (
        t("pages.earn.stake.ready-to-withdraw-in", { count: cooldownDays })
      ) : (
        <Skeleton width={160} />
      ),
  };
}

function QueuedWithdrawSummary({
  amount,
  assets,
  canClaim,
  cooldownDays,
  peggedToken,
  withdrawStep,
}: SummaryProps & StepParams & { cooldownDays: number | undefined }) {
  const { label, subtitle } = useQueuedSummaryText({
    canClaim,
    cooldownDays,
    withdrawStep,
  });

  return (
    <TokenInteraction
      amount={amount}
      detail={
        <>
          <DollarSign />
          <RenderFiatValue token={peggedToken} value={assets} />
        </>
      }
      label={label}
      subtitle={subtitle}
      token={peggedToken}
    />
  );
}

function ClaimFooter({
  canClaim,
  onClaim,
}: Pick<Props, "canClaim" | "onClaim">) {
  const { t } = useTranslation();
  return (
    <div className="border-t border-gray-200 bg-gray-50 px-6 py-3 *:w-full [&_button]:w-full">
      <GeoRestrictedButton
        disabled={!canClaim}
        onClick={onClaim}
        size="small"
        variant="primary"
      >
        {t("pages.earn.stake.withdraw")}
      </GeoRestrictedButton>
    </div>
  );
}

export function StakeWithdrawProgressDrawer({
  amount,
  assets,
  canClaim,
  canInstantWithdraw,
  cooldownDays,
  cooldownLeft,
  failureDescription,
  networkFee,
  notice,
  onClaim,
  onRetry,
  peggedToken,
  shareToken,
  stakingVaultAddress,
  withdrawStep,
}: Props) {
  const { t } = useTranslation();

  const steps = useWithdrawSteps({
    canClaim,
    canInstantWithdraw,
    cooldownDays,
    cooldownLeft,
    withdrawStep,
  });

  return (
    <div className="flex h-full flex-col">
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <TokenInteractionList>
          {canInstantWithdraw && shareToken ? (
            <InstantWithdrawSummary
              amount={amount}
              assets={assets}
              peggedToken={peggedToken}
              shareToken={shareToken}
              stakingVaultAddress={stakingVaultAddress}
            />
          ) : (
            <QueuedWithdrawSummary
              amount={amount}
              assets={assets}
              canClaim={canClaim}
              cooldownDays={cooldownDays}
              peggedToken={peggedToken}
              withdrawStep={withdrawStep}
            />
          )}
        </TokenInteractionList>

        {networkFee && (
          <DrawerFeesContainer>
            <NetworkFees networkFee={networkFee} />
          </DrawerFeesContainer>
        )}

        <div className="flex-1" />

        <div className="flex flex-col gap-2 px-6 pb-6">
          <p className="text-caption text-gray-500">
            {t("pages.earn.stake.withdraw-progress")}
          </p>
          <div className="border-t border-gray-200">
            <VerticalStepper
              steps={withFailureDescription(steps, failureDescription)}
            />
          </div>
          {notice}
        </div>
      </div>

      {onClaim ? (
        <ClaimFooter canClaim={canClaim} onClaim={onClaim} />
      ) : (
        <DrawerRetryFooter onRetry={onRetry} />
      )}
    </div>
  );
}
