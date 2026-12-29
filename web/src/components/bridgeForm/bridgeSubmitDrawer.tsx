import { Drawer } from "components/base/drawer";
import { DrawerRetryFooter } from "components/base/drawer/drawerRetryFooter";
import {
  TokenInteraction,
  TokenInteractionList,
} from "components/base/tokenInteraction";
import {
  type Step,
  VerticalStepper,
  stepStatus,
} from "components/base/verticalStepper";
import { DrawerFeesContainer } from "components/feesContainer";
import { withFailureDescription } from "components/swapForm/swapProgressDrawer";
import { getChainById } from "networks";
import type { ComponentProps, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { BridgeableToken } from "types";
import { getNativeToken } from "utils/nativeToken";

import { BridgeFees } from "./bridgeFees";
import { TokenChainLogo } from "./tokenChainLogo";

type BridgeFlowStatus =
  | "approve-error"
  | "approved"
  | "approving"
  | "send-error"
  | "send-ready"
  | "sending"
  | "sent";

const approveStepStatuses: Record<BridgeFlowStatus, Step["status"]> = {
  "approve-error": stepStatus.failed,
  approved: stepStatus.completed,
  approving: stepStatus.progress,
  "send-error": stepStatus.completed,
  "send-ready": stepStatus.completed,
  sending: stepStatus.completed,
  sent: stepStatus.completed,
};

const sendStepStatuses: Record<BridgeFlowStatus, Step["status"]> = {
  "approve-error": stepStatus.notReady,
  approved: stepStatus.ready,
  approving: stepStatus.notReady,
  "send-error": stepStatus.failed,
  "send-ready": stepStatus.ready,
  sending: stepStatus.progress,
  sent: stepStatus.completed,
};

const waitingStepStatuses: Record<BridgeFlowStatus, Step["status"]> = {
  "approve-error": stepStatus.notReady,
  approved: stepStatus.notReady,
  approving: stepStatus.notReady,
  "send-error": stepStatus.notReady,
  "send-ready": stepStatus.notReady,
  sending: stepStatus.notReady,
  sent: stepStatus.ready,
};

type Props = {
  failureDescription?: string;
  fees?: Pick<
    ComponentProps<typeof BridgeFees>,
    "layerZeroFee" | "networkFee" | "total"
  >;
  flowStatus: BridgeFlowStatus;
  fromAmount: string;
  fromToken: BridgeableToken;
  notice?: ReactNode;
  onClose: VoidFunction;
  onRetry?: VoidFunction;
  showApproveStep: boolean;
  toAmount: string;
  toToken: BridgeableToken;
};

export function BridgeSubmitDrawer({
  failureDescription,
  fees,
  flowStatus,
  fromAmount,
  fromToken,
  notice,
  onClose,
  onRetry,
  showApproveStep,
  toAmount,
  toToken,
}: Props) {
  const { t } = useTranslation();

  const fromChain = getChainById(fromToken.chainId);
  const toChain = getChainById(toToken.chainId);

  const steps: Step[] = [
    {
      description: t("pages.bridge.progress.send-description"),
      status: sendStepStatuses[flowStatus],
      title: t("pages.bridge.progress.send-title"),
    },
    {
      description: t("pages.bridge.progress.waiting-description"),
      status: waitingStepStatuses[flowStatus],
      title: t("pages.bridge.progress.waiting-title"),
    },
  ];

  if (showApproveStep) {
    steps.unshift({
      description: t("pages.bridge.progress.approve-description"),
      status: approveStepStatuses[flowStatus],
      title: t("pages.bridge.progress.approve-title"),
    });
  }

  return (
    <Drawer onClose={onClose} title={t("pages.bridge.progress.title")}>
      <div className="flex h-full flex-col">
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          <TokenInteractionList>
            <TokenInteraction
              amount={fromAmount}
              detail={t("pages.bridge.form.from-chain", {
                chain: fromChain.name,
              })}
              label={t("pages.bridge.form.you-are-sending")}
              logo={<TokenChainLogo size="large" token={fromToken} />}
              token={fromToken}
            />

            <TokenInteraction
              amount={toAmount}
              detail={t("pages.bridge.form.on-chain", { chain: toChain.name })}
              label={t("pages.bridge.form.you-will-receive")}
              logo={<TokenChainLogo size="large" token={toToken} />}
              token={toToken}
            />
          </TokenInteractionList>

          {fees && (
            <DrawerFeesContainer>
              <BridgeFees {...fees} nativeToken={getNativeToken(fromChain)} />
            </DrawerFeesContainer>
          )}

          <div className="flex-1" />

          <div className="flex flex-col gap-2 px-6 pb-6">
            <p className="text-caption text-gray-500">
              {t("pages.bridge.progress.bridge-progress")}
            </p>
            <div className="border-t border-gray-200">
              <VerticalStepper
                steps={withFailureDescription(steps, failureDescription)}
              />
            </div>
            {notice}
          </div>
        </div>

        <DrawerRetryFooter onRetry={onRetry} />
      </div>
    </Drawer>
  );
}
