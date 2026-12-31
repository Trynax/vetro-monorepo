import { Drawer } from "components/base/drawer";
import { DrawerLoader } from "components/base/drawer/drawerLoader";
import { withdrawModeChanged } from "flows/earnWithdraw";
import type { EarnWithdrawEntry } from "flows/meta";
import { getOpenRequests, isRequestBusy } from "flows/rules";
import {
  getCurrentStepId,
  getPrepareError,
  getWithdrawStep,
} from "flows/status";
import { useFlowCommand } from "hooks/useFlowCommand";
import { useNowTickingPast } from "hooks/useNowTickingPast";
import {
  getCooldownValues,
  getNextChangeTime,
} from "pages/earn/components/exitTickets/getCooldownTiming";
import { useCooldownDuration } from "pages/earn/hooks/useCooldownDuration";
import { useTotalWithdrawFees } from "pages/earn/hooks/useTotalWithdrawFees";
import { Suspense, useState } from "react";
import { useTranslation } from "react-i18next";
import { useHasActiveFlow } from "stores/flowStore";
import { unixNowTimestamp } from "utils/date";
import { lazyWithReload } from "utils/lazyWithReload";

import { useFlowDrawer } from "./useFlowDrawer";

const StakeWithdrawProgressDrawer = lazyWithReload(() =>
  import("pages/earn/components/stakeForm/stakeWithdrawProgressDrawer").then(
    (m) => ({ default: m.StakeWithdrawProgressDrawer }),
  ),
);

type Props = { entry: EarnWithdrawEntry };

const timeLeftUnitKeys = {
  days: "pages.earn.stake.time-left-days",
  hours: "pages.earn.stake.time-left-hours",
  minutes: "pages.earn.stake.time-left-minutes",
} as const;

const useCooldownCountdown = function (claimableAt: string | undefined) {
  const { t } = useTranslation();
  const now = useNowTickingPast(
    claimableAt === undefined ? undefined : [claimableAt],
    (at) => getNextChangeTime({ claimableAt: at, now: unixNowTimestamp() }),
  );
  if (claimableAt === undefined || Number(claimableAt) <= now) {
    return { canClaim: claimableAt !== undefined, cooldownLeft: undefined };
  }
  const { count, unit } = getCooldownValues({ claimableAt, now });
  return {
    canClaim: false,
    cooldownLeft: t(timeLeftUnitKeys[unit], { count }),
  };
};

const useCanClaimRequest = function ({
  canClaim,
  entry,
}: {
  canClaim: boolean;
  entry: EarnWithdrawEntry;
}) {
  const isBusy = useHasActiveFlow(
    entry.flow.getSnapshot().account,
    isRequestBusy(getOpenRequests(entry)),
  );
  return canClaim && !isBusy;
};

export function EarnWithdrawFlowDrawer({ entry }: Props) {
  const { flowId, meta } = entry;
  const { t } = useTranslation();
  const { failureDescription, notice, onClose, onRetry, snapshot } =
    useFlowDrawer(entry);
  const { mutate: continueFlow } = useFlowCommand("continue");
  const { input, results } = snapshot;
  const withdrawStep = getWithdrawStep(snapshot);
  const { canClaim, cooldownLeft } = useCooldownCountdown(
    results.cooldown?.claimableAt.toString(),
  );
  const canClaimRequest = useCanClaimRequest({ canClaim, entry });
  const isWaiting = snapshot.status === "waiting";
  const [openedAtGate] = useState(isWaiting);
  const { data: cooldownDays = meta.cooldownDays } = useCooldownDuration(
    input.address,
  );
  const currentStepId = getCurrentStepId(snapshot);
  const sendsWithdraw =
    currentStepId === "request" || currentStepId === "withdraw";
  const networkFee = useTotalWithdrawFees({
    amount: sendsWithdraw ? meta.assets : 0n,
    stakingVaultAddress: input.address,
  });

  return (
    <Drawer
      onClose={onClose}
      success={withdrawStep === "completed" || (isWaiting && !openedAtGate)}
      title={t("pages.earn.stake.withdraw-in-progress")}
    >
      <Suspense fallback={<DrawerLoader />}>
        <StakeWithdrawProgressDrawer
          amount={meta.amount}
          assets={meta.assets}
          canClaim={canClaimRequest}
          canInstantWithdraw={input.mode === "instant"}
          cooldownDays={cooldownDays}
          cooldownLeft={cooldownLeft}
          failureDescription={
            getPrepareError(snapshot)?.message === withdrawModeChanged
              ? t("pages.earn.stake.withdraw-mode-changed")
              : failureDescription
          }
          networkFee={sendsWithdraw ? networkFee : undefined}
          notice={notice}
          onClaim={
            isWaiting && openedAtGate ? () => continueFlow(flowId) : undefined
          }
          onRetry={snapshot.status === "paused" ? onRetry : undefined}
          peggedToken={meta.peggedToken}
          shareToken={meta.shareToken}
          stakingVaultAddress={input.address}
          withdrawStep={withdrawStep}
        />
      </Suspense>
    </Drawer>
  );
}
