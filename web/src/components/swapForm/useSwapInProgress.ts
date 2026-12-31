import type { FlowEntry } from "flows/meta";
import { useHasActiveFlow } from "stores/flowStore";
import { useAccount } from "wagmi";

export const isSwapEntry = ({ meta }: FlowEntry) =>
  meta.type === "gateway.deposit" ||
  meta.type === "gateway.request-redeem" ||
  (meta.type === "gateway.redeem" && meta.source === "form");

export const isSwapInProgress = (entry: FlowEntry) =>
  isSwapEntry(entry) && entry.flow.getSnapshot().status === "running";

export const useSwapInProgress = function () {
  const { address } = useAccount();
  return useHasActiveFlow(address, isSwapInProgress);
};
