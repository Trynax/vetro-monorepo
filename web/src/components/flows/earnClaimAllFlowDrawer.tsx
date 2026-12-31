import { Drawer } from "components/base/drawer";
import { DrawerLoader } from "components/base/drawer/drawerLoader";
import type { EarnClaimAllEntry } from "flows/meta";
import { getClaimVaultStatuses } from "flows/status";
import { Suspense } from "react";
import { useTranslation } from "react-i18next";
import { lazyWithReload } from "utils/lazyWithReload";

import { useFlowDrawer } from "./useFlowDrawer";

const WithdrawAllProgressDrawer = lazyWithReload(() =>
  import("pages/earn/components/exitTickets/withdrawAllProgressDrawer").then(
    (m) => ({ default: m.WithdrawAllProgressDrawer }),
  ),
);

type Props = { entry: EarnClaimAllEntry };

export function EarnClaimAllFlowDrawer({ entry }: Props) {
  const { vaults } = entry.meta;
  const { t } = useTranslation();
  const { failureDescription, notice, onClose, onRetry, snapshot } =
    useFlowDrawer(entry);
  const vaultStatuses = getClaimVaultStatuses(snapshot, vaults.length);

  return (
    <Drawer
      onClose={onClose}
      success={snapshot.status === "succeeded"}
      title={t("pages.earn.exit-tickets.withdraw-all-progress.title")}
    >
      <Suspense fallback={<DrawerLoader />}>
        <WithdrawAllProgressDrawer
          failureDescription={failureDescription}
          notice={notice}
          onRetry={snapshot.status === "paused" ? onRetry : undefined}
          statuses={Object.fromEntries(
            vaults.map((vault, index) => [
              vault.stakingVaultAddress,
              vaultStatuses[index],
            ]),
          )}
          vaults={vaults}
        />
      </Suspense>
    </Drawer>
  );
}
