import { useMutation } from "@tanstack/react-query";
import { waitForOutcome } from "@vetro-protocol/tx-flow";
import {
  type FlowType,
  type StartFlowParams,
  startFlow,
} from "stores/flowStore";

export const useStartFlow = <Type extends FlowType>(type: Type) =>
  useMutation({
    mutationFn: (params: Omit<StartFlowParams<Type>, "type">) =>
      waitForOutcome(startFlow({ ...params, type }).flow),
  });
