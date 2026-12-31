import type { FlowSnapshot } from "@vetro-protocol/tx-flow";
import { getFailureKind, isSlow } from "flows/status";
import { useSlowClock } from "hooks/useSlowClock";
import { useTranslation } from "react-i18next";

export const useFlowNotices = function (snapshot: FlowSnapshot | undefined) {
  const { t } = useTranslation();
  const now = useSlowClock(snapshot);
  const failure = snapshot && getFailureKind(snapshot);
  const failureDescriptions = {
    cancelled: t("common.tx-cancelled"),
    lost: t("common.tx-lost"),
    replaced: t("common.tx-replaced"),
  };
  return {
    failureDescription: failure ? failureDescriptions[failure] : undefined,
    notice:
      snapshot && isSlow({ now, snapshot }) ? (
        <p className="text-xsm pt-2 leading-5 text-gray-500" role="status">
          {t("common.tx-slow")}
        </p>
      ) : undefined,
  };
};
