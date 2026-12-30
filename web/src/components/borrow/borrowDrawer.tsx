import { Drawer } from "components/base/drawer";
import { DrawerLoader } from "components/base/drawer/drawerLoader";
import { type Step, stepStatus } from "components/base/verticalStepper";
import { type ComponentProps, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { lazyWithReload } from "utils/lazyWithReload";

const BorrowProgressDrawer = lazyWithReload(() =>
  import("./borrowProgressDrawer").then((m) => ({
    default: m.BorrowProgressDrawer,
  })),
);

export type BorrowFlowStatus =
  | "approve-error"
  | "approved"
  | "approving"
  | "borrow-error"
  | "borrowed"
  | "borrowing"
  | "idle"
  | "supply-collateral-error"
  | "supply-collateral-ready"
  | "supplied-collateral"
  | "supplying-collateral";

const getApproveStepStatus = function (
  status: Exclude<BorrowFlowStatus, "idle">,
) {
  const exceptions: Partial<
    Record<Exclude<BorrowFlowStatus, "idle">, Step["status"]>
  > = {
    "approve-error": stepStatus.failed,
    approving: stepStatus.progress,
  };
  return exceptions[status] ?? stepStatus.completed;
};

const getSupplyCollateralStepStatus = function (
  status: Exclude<BorrowFlowStatus, "idle">,
) {
  const exceptions: Partial<
    Record<Exclude<BorrowFlowStatus, "idle">, Step["status"]>
  > = {
    "approve-error": stepStatus.notReady,
    approved: stepStatus.notReady,
    approving: stepStatus.notReady,
    "supply-collateral-error": stepStatus.failed,
    "supply-collateral-ready": stepStatus.ready,
    "supplying-collateral": stepStatus.progress,
  };
  return exceptions[status] ?? stepStatus.completed;
};

const getBorrowStepStatus = function (
  status: Exclude<BorrowFlowStatus, "idle">,
) {
  const exceptions: Partial<
    Record<Exclude<BorrowFlowStatus, "idle">, Step["status"]>
  > = {
    "borrow-error": stepStatus.failed,
    borrowed: stepStatus.completed,
    borrowing: stepStatus.progress,
  };
  return exceptions[status] ?? stepStatus.notReady;
};

type Props = {
  flowStatus: Exclude<BorrowFlowStatus, "idle">;
  onClose: VoidFunction;
  onRetry: VoidFunction;
  showApproveStep: boolean;
} & Omit<ComponentProps<typeof BorrowProgressDrawer>, "onRetry" | "steps">;

export function BorrowDrawer({
  flowStatus,
  onClose,
  onRetry,
  showApproveStep,
  ...props
}: Props) {
  const { t } = useTranslation();

  const isError =
    flowStatus === "approve-error" ||
    flowStatus === "borrow-error" ||
    flowStatus === "supply-collateral-error";

  const steps: Step[] = [
    {
      description: t("pages.borrow.progress.supply-collateral-description"),
      status: getSupplyCollateralStepStatus(flowStatus),
      title: t("pages.borrow.progress.supply-collateral-title"),
    },
    {
      description: t("pages.borrow.progress.confirm-description"),
      status: getBorrowStepStatus(flowStatus),
      title: t("pages.borrow.progress.confirm-title"),
    },
  ];

  if (showApproveStep) {
    steps.unshift({
      description: t("pages.borrow.progress.approve-description"),
      status: getApproveStepStatus(flowStatus),
      title: t("pages.borrow.progress.approve-title"),
    });
  }

  return (
    <Drawer
      onClose={onClose}
      success={flowStatus === "borrowed"}
      title={t("pages.borrow.progress.title")}
    >
      <Suspense fallback={<DrawerLoader />}>
        <BorrowProgressDrawer
          {...props}
          onRetry={isError ? onRetry : undefined}
          steps={steps}
        />
      </Suspense>
    </Drawer>
  );
}
