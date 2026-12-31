import { Drawer } from "components/base/drawer";
import { DrawerLoader } from "components/base/drawer/drawerLoader";
import type { EarnDepositEntry } from "flows/meta";
import { getStakeDisplay, getStakeStep } from "flows/status";
import { useTotalDepositFees } from "pages/earn/hooks/useTotalDepositFees";
import { Suspense } from "react";
import { useTranslation } from "react-i18next";
import { lazyWithReload } from "utils/lazyWithReload";

import { useFlowDrawer } from "./useFlowDrawer";

const StakeDepositProgressDrawer = lazyWithReload(() =>
  import("pages/earn/components/stakeForm/stakeDepositProgressDrawer").then(
    (m) => ({ default: m.StakeDepositProgressDrawer }),
  ),
);

type Props = { entry: EarnDepositEntry };

export function EarnDepositFlowDrawer({ entry }: Props) {
  const { meta } = entry;
  const { t } = useTranslation();
  const { failureDescription, notice, onClose, onRetry, snapshot } =
    useFlowDrawer(entry);
  const { input } = snapshot;
  const depositStep = getStakeStep(snapshot);
  const networkFee = useTotalDepositFees({
    amount: input.assets,
    approveAmount:
      input.approveAmount === input.assets ? undefined : input.approveAmount,
    stakingVaultAddress: input.address,
    token: meta.peggedToken,
  });

  return (
    <Drawer
      onClose={onClose}
      success={depositStep === "completed"}
      title={t("pages.earn.stake.deposit-in-progress")}
    >
      <Suspense fallback={<DrawerLoader />}>
        <StakeDepositProgressDrawer
          {...getStakeDisplay(snapshot, meta)}
          amount={meta.amount}
          assets={input.assets}
          depositStep={depositStep}
          failureDescription={failureDescription}
          networkFee={networkFee}
          notice={notice}
          onRetry={snapshot.status === "paused" ? onRetry : undefined}
          peggedToken={meta.peggedToken}
          shareToken={meta.shareToken}
          stakingVaultAddress={input.address}
        />
      </Suspense>
    </Drawer>
  );
}
