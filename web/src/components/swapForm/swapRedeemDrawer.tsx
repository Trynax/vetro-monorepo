import { Drawer } from "components/base/drawer";
import { DrawerLoader } from "components/base/drawer/drawerLoader";
import { type Step, stepStatus } from "components/base/verticalStepper";
import { type ComponentProps, type ReactNode, Suspense } from "react";
import { useTranslation } from "react-i18next";
import type { TokenWithGateway } from "types";
import { lazyWithReload } from "utils/lazyWithReload";
import type { Address } from "viem";

import type { UnitPreview } from "./outputLabel";
import type { SwapFees } from "./swapFees";

const SwapProgressDrawer = lazyWithReload(() =>
  import("./swapProgressDrawer").then((m) => ({
    default: m.SwapProgressDrawer,
  })),
);

type RedeemFlowStatus =
  | "approve-error"
  | "approved"
  | "approving"
  | "idle"
  | "redeem-error"
  | "redeem-ready"
  | "redeemed"
  | "redeeming";

const approveStepStatuses: Record<
  Exclude<RedeemFlowStatus, "idle">,
  Step["status"]
> = {
  "approve-error": stepStatus.failed,
  approved: stepStatus.completed,
  approving: stepStatus.progress,
  "redeem-error": stepStatus.completed,
  "redeem-ready": stepStatus.completed,
  redeemed: stepStatus.completed,
  redeeming: stepStatus.completed,
};

const confirmStepStatuses: Record<
  Exclude<RedeemFlowStatus, "idle">,
  Step["status"]
> = {
  "approve-error": stepStatus.notReady,
  approved: stepStatus.notReady,
  approving: stepStatus.notReady,
  "redeem-error": stepStatus.failed,
  "redeem-ready": stepStatus.ready,
  redeemed: stepStatus.completed,
  redeeming: stepStatus.progress,
};

type Props = {
  failureDescription?: string;
  flowStatus: Exclude<RedeemFlowStatus, "idle">;
  fromAmount: string;
  fromToken: TokenWithGateway;
  notice?: ReactNode;
  onClose: VoidFunction;
  onRetry: VoidFunction;
  oracleToken: Address;
  outputAmount: bigint | undefined;
  outputValue: string;
  showApproveStep: boolean;
  toToken: TokenWithGateway;
  unitPreview: UnitPreview;
} & Pick<
  ComponentProps<typeof SwapFees>,
  "networkFee" | "protocolFee" | "totalFees"
>;

export function SwapRedeemDrawer({
  flowStatus,
  onClose,
  onRetry,
  showApproveStep,
  ...props
}: Props) {
  const { t } = useTranslation();

  const isError =
    flowStatus === "approve-error" || flowStatus === "redeem-error";

  const steps: Step[] = [
    {
      description: t("pages.swap.progress.confirm-description"),
      status: confirmStepStatuses[flowStatus],
      title: t("pages.swap.progress.confirm-title"),
    },
  ];

  if (showApproveStep) {
    steps.unshift({
      description: t("pages.swap.progress.approve-description"),
      status: approveStepStatuses[flowStatus],
      title: t("pages.swap.progress.approve-title"),
    });
  }

  return (
    <Drawer
      onClose={onClose}
      success={flowStatus === "redeemed"}
      title={t("pages.swap.progress.title")}
    >
      <Suspense fallback={<DrawerLoader />}>
        <SwapProgressDrawer
          {...props}
          onRetry={isError ? onRetry : undefined}
          steps={steps}
        />
      </Suspense>
    </Drawer>
  );
}
