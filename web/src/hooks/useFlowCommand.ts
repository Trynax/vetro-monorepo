import { useMutation } from "@tanstack/react-query";
import { waitForOutcome } from "@vetro-protocol/tx-flow";
import { getFlow, sendFlowCommand } from "stores/flowStore";

export const useFlowCommand = (type: "continue" | "retry" = "retry") =>
  useMutation({
    async mutationFn(flowId: string) {
      const flow = getFlow(flowId);
      if (!flow || !sendFlowCommand(flowId, { type })) {
        throw new Error(`Flow ${flowId} cannot ${type}`);
      }
      return waitForOutcome(flow);
    },
  });
