import type { FlowEntry } from "flows/meta";
import { useHasActiveFlow } from "stores/flowStore";
import { useAccount } from "wagmi";

export const isBridgeEntry = ({ meta }: FlowEntry) =>
  meta.type === "bridge.send";

export const isBridgeInProgress = (entry: FlowEntry) =>
  isBridgeEntry(entry) && entry.flow.getSnapshot().status === "running";

export const useBridgeInProgress = function () {
  const { address } = useAccount();
  return useHasActiveFlow(address, isBridgeInProgress);
};
