import { Drawer } from "components/base/drawer";
import { DrawerLoader } from "components/base/drawer/drawerLoader";
import { type Step, stepStatus } from "components/base/verticalStepper";
import { type ComponentProps, type ReactNode, Suspense } from "react";
import { useTranslation } from "react-i18next";
import type { TokenWithGateway } from "types";
import { lazyWithReload } from "utils/lazyWithReload";

import type { SwapFees } from "./swapFees";

const SwapProgressDrawer = lazyWithReload(() =>
  import("./swapProgressDrawer").then((m) => ({
    default: m.SwapProgressDrawer,
  })),
);

type RequestRedeemFlowStatus =
  | "approve-error"
  | "approved"
  | "approving"
  | "idle"
  | "request-redeem-error"
  | "request-redeem-ready"
  | "request-redeemed"
  | "request-redeeming";

const approveStepStatuses: Record<
  Exclude<RequestRedeemFlowStatus, "idle">,
  Step["status"]
> = {
  "approve-error": stepStatus.failed,
  approved: stepStatus.completed,
  approving: stepStatus.progress,
  "request-redeem-error": stepStatus.completed,
  "request-redeem-ready": stepStatus.completed,
  "request-redeemed": stepStatus.completed,
  "request-redeeming": stepStatus.completed,
};

const confirmStepStatuses: Record<
  Exclude<RequestRedeemFlowStatus, "idle">,
  Step["status"]
> = {
  "approve-error": stepStatus.notReady,
  approved: stepStatus.notReady,
  approving: stepStatus.notReady,
  "request-redeem-error": stepStatus.failed,
  "request-redeem-ready": stepStatus.ready,
  "request-redeemed": stepStatus.completed,
  "request-redeeming": stepStatus.progress,
};

type Props = {
  failureDescription?: string;
  flowStatus: Exclude<RequestRedeemFlowStatus, "idle">;
  fromAmount: string;
  fromToken: TokenWithGateway;
  notice?: ReactNode;
  onClose: VoidFunction;
  onRetry: VoidFunction;
  showApproveStep: boolean;
  subtitle: ReactNode;
} & Pick<
  ComponentProps<typeof SwapFees>,
  "networkFee" | "protocolFee" | "totalFees"
>;

export function SwapRequestRedeemDrawer({
  flowStatus,
  onClose,
  onRetry,
  showApproveStep,
  ...props
}: Props) {
  const { t } = useTranslation();

  const isError =
    flowStatus === "approve-error" || flowStatus === "request-redeem-error";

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
      success={flowStatus === "request-redeemed"}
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
