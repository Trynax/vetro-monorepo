import { Drawer } from "components/base/drawer";
import { DrawerLoader } from "components/base/drawer/drawerLoader";
import { Suspense, useState } from "react";
import { useTranslation } from "react-i18next";
import { lazyWithReload } from "utils/lazyWithReload";

import { WalletDrawerContext } from "./walletDrawerContext";

const WalletDrawerContent = lazyWithReload(() =>
  import("./walletDrawerContent").then((m) => ({
    default: m.WalletDrawerContent,
  })),
);

type Props = {
  onClose: (flowId?: string) => void;
};

export function WalletDrawer({ onClose }: Props) {
  const [requestClose, setRequestClose] = useState(false);
  const [selectedFlowId, setSelectedFlowId] = useState<string>();
  const { t } = useTranslation();

  function close() {
    setRequestClose(true);
  }

  function selectFlow(flowId: string) {
    setSelectedFlowId(flowId);
    close();
  }

  return (
    <WalletDrawerContext.Provider value={{ close, selectFlow }}>
      <Drawer
        ariaLabel={t("pages.wallet.title")}
        onClose={() => onClose(selectedFlowId)}
        requestClose={requestClose}
      >
        <Suspense fallback={<DrawerLoader />}>
          <WalletDrawerContent />
        </Suspense>
      </Drawer>
    </WalletDrawerContext.Provider>
  );
}
