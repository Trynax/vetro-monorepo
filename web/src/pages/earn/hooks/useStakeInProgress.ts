import { type FlowEntry, isEntryOf } from "flows/meta";
import { getCurrentStepId } from "flows/status";
import { useHasActiveFlow } from "stores/flowStore";
import { type Address, isAddressEqual } from "viem";
import { useAccount } from "wagmi";

export const isEarnEntry = (stakingVaultAddress: Address) =>
  function (entry: FlowEntry) {
    if (
      !isEntryOf(entry, "earn.deposit") &&
      !isEntryOf(entry, "earn.withdraw")
    ) {
      return false;
    }
    const snapshot = entry.flow.getSnapshot();
    return (
      isAddressEqual(snapshot.input.address, stakingVaultAddress) &&
      getCurrentStepId(snapshot) !== "claim"
    );
  };

export const isStakeInProgress =
  (stakingVaultAddress: Address) => (entry: FlowEntry) =>
    isEarnEntry(stakingVaultAddress)(entry) &&
    entry.flow.getSnapshot().status === "running";

export const useStakeInProgress = function (stakingVaultAddress: Address) {
  const { address } = useAccount();
  return useHasActiveFlow(address, isStakeInProgress(stakingVaultAddress));
};
