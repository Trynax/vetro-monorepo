import { Drawer } from "components/base/drawer";
import { DrawerLoader } from "components/base/drawer/drawerLoader";
import { type Step, stepStatus } from "components/base/verticalStepper";
import { type ComponentProps, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { lazyWithReload } from "utils/lazyWithReload";

import { type ClaimRedeemFlowStatus } from "./types";

const ClaimRedeemProgressDrawer = lazyWithReload(() =>
  import("./claimRedeemProgressDrawer").then((m) => ({
    default: m.ClaimRedeemProgressDrawer,
  })),
);

const confirmStepStatuses: Record<ClaimRedeemFlowStatus, Step["status"]> = {
  idle: stepStatus.notReady,
  "redeem-error": stepStatus.failed,
  "redeem-ready": stepStatus.ready,
  redeemed: stepStatus.completed,
  redeeming: stepStatus.progress,
};

type Props = {
  onClose: VoidFunction;
} & Omit<ComponentProps<typeof ClaimRedeemProgressDrawer>, "onRetry" | "steps">;

export function ClaimRedeemDrawer({ onClose, ...props }: Props) {
  const { flowStatus, onSubmit } = props;
  const { t } = useTranslation();

  const isError = flowStatus === "redeem-error";

  const steps: Step[] = [
    {
      description: t("pages.swap.progress.confirm-description"),
      status: confirmStepStatuses[flowStatus],
      title: t("pages.swap.progress.confirm-title"),
    },
  ];

  return (
    <Drawer
      onClose={onClose}
      success={flowStatus === "redeemed"}
      title={t("pages.swap.redeem-queue.drawer-title", {
        symbol: props.fromToken.symbol,
      })}
    >
      <Suspense fallback={<DrawerLoader />}>
        <ClaimRedeemProgressDrawer
          {...props}
          onRetry={isError ? onSubmit : undefined}
          steps={steps}
        />
      </Suspense>
    </Drawer>
  );
}
