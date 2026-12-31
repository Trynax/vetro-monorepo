import { isAddressValid } from "@vetro-protocol/core";
import {
  type Address,
  type Client,
  isAddress,
  isAddressEqual,
  zeroAddress,
} from "viem";
import { writeContract } from "viem/actions";

import { stakingVaultAbi } from "../../abi/stakingVaultAbi.ts";

export type DepositParams = {
  address: Address;
  assets: bigint;
  receiver: Address;
};

export function validateDeposit({ address, assets, receiver }: DepositParams) {
  if (!isAddressValid(address)) {
    return "Invalid StakingVault address";
  }
  if (!receiver || !isAddress(receiver)) {
    return "Invalid receiver address";
  }
  if (isAddressEqual(receiver, zeroAddress)) {
    return "Receiver address cannot be zero address";
  }
  if (typeof assets !== "bigint") {
    return "Assets must be a bigint";
  }
  if (assets <= 0n) {
    return "Assets must be greater than 0";
  }
  return undefined;
}

export async function deposit(client: Client, params: DepositParams) {
  if (!client.account) {
    throw new Error("Client must have an account");
  }
  if (!client.chain) {
    throw new Error("Chain is not defined on wallet client");
  }
  const reason = validateDeposit(params);
  if (reason) {
    throw new Error(reason);
  }
  const { address, assets, receiver } = params;
  return writeContract(client, {
    abi: stakingVaultAbi,
    account: client.account,
    address,
    args: [assets, receiver],
    chain: client.chain,
    functionName: "deposit",
  });
}
