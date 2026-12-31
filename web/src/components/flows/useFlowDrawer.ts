import type { RunningFlow } from "@vetro-protocol/tx-flow";
import { useFlowCommand } from "hooks/useFlowCommand";
import { useCallback } from "react";
import { closeFlow, useRunningFlowSnapshot } from "stores/flowStore";

import { useFlowNotices } from "./useFlowNotices";

export const useFlowDrawer = function <Input, Results>({
  flow,
  flowId,
}: {
  flow: RunningFlow<Input, Results>;
  flowId: string;
}) {
  const { mutate: retry } = useFlowCommand();
  const snapshot = useRunningFlowSnapshot(flow);
  const onClose = useCallback(() => closeFlow(flowId), [flowId]);
  return {
    ...useFlowNotices(snapshot),
    onClose,
    onRetry: () => retry(flowId),
    snapshot,
  };
};
