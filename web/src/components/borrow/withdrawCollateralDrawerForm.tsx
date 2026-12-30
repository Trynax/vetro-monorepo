import { Drawer } from "components/base/drawer";
import { DrawerLoader } from "components/base/drawer/drawerLoader";
import type { ToastContent } from "components/base/toast";
import type { MarketData } from "hooks/borrow/useMarketData";
import { Suspense, useState } from "react";
import { useTranslation } from "react-i18next";
import { lazyWithReload } from "utils/lazyWithReload";

const WithdrawCollateralForm = lazyWithReload(() =>
  import("./withdrawCollateralForm").then((m) => ({
    default: m.WithdrawCollateralForm,
  })),
);

type Props = {
  market: MarketData;
  onClose: VoidFunction;
  onSuccess: (toast: ToastContent) => void;
};

export function WithdrawCollateralDrawerForm({
  market,
  onClose,
  onSuccess,
}: Props) {
  const [success, setSuccess] = useState(false);
  const { t } = useTranslation();

  function handleSuccess(toast: ToastContent) {
    setSuccess(true);
    onSuccess(toast);
  }

  return (
    <Drawer
      onClose={onClose}
      success={success}
      title={t("pages.borrow.withdraw-collateral")}
    >
      <div className="flex h-full flex-col">
        <Suspense fallback={<DrawerLoader />}>
          <WithdrawCollateralForm market={market} onSuccess={handleSuccess} />
        </Suspense>
      </div>
    </Drawer>
  );
}
