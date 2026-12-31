import { isAddressValid } from "@vetro-protocol/core";
import { type Address, type Client } from "viem";
import { readContract } from "viem/actions";

import { stakingVaultAbi } from "../../abi/stakingVaultAbi.ts";

export async function getActiveRequestIds(
  client: Client,
  parameters: {
    account: Address;
    address: Address;
    blockNumber?: bigint;
  },
) {
  if (!client) {
    throw new Error("Client is not defined");
  }

  if (!parameters) {
    throw new Error("Parameters are required");
  }

  if (!isAddressValid(parameters.address)) {
    throw new Error("StakingVault address is invalid");
  }

  if (!isAddressValid(parameters.account)) {
    throw new Error("Account address is invalid");
  }

  if (
    parameters.blockNumber !== undefined &&
    typeof parameters.blockNumber !== "bigint"
  ) {
    throw new Error("Block number must be a bigint");
  }

  return readContract(client, {
    abi: stakingVaultAbi,
    address: parameters.address,
    args: [parameters.account],
    blockNumber: parameters.blockNumber,
    functionName: "getActiveRequestIds",
  });
}
