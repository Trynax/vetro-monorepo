import { isAddressValid } from "@vetro-protocol/core";
import {
  type Address,
  type Client,
  encodeFunctionData,
  isAddress,
  isAddressEqual,
  zeroAddress,
} from "viem";
import { writeContract } from "viem/actions";

import { stakingVaultAbi } from "../../abi/stakingVaultAbi.ts";
import { getCooldownEnabled } from "../public/getCooldownEnabled.ts";

export type RequestWithdrawParams = {
  address: Address;
  assets: bigint;
  owner: Address;
};

export function validateRequestWithdraw({
  address,
  assets,
  owner,
}: RequestWithdrawParams) {
  if (!isAddressValid(address)) {
    return "Invalid StakingVault address";
  }
  if (!owner || !isAddress(owner)) {
    return "Invalid owner address";
  }
  if (isAddressEqual(owner, zeroAddress)) {
    return "Owner address cannot be zero address";
  }
  if (typeof assets !== "bigint") {
    return "Assets must be a bigint";
  }
  if (assets <= 0n) {
    return "Assets must be greater than 0";
  }
  return undefined;
}

export async function checkRequestWithdraw(
  client: Client,
  params: RequestWithdrawParams,
) {
  const reason = validateRequestWithdraw(params);
  if (reason) {
    return reason;
  }
  const cooldownEnabled = await getCooldownEnabled(client, {
    address: params.address,
  });
  return cooldownEnabled ? undefined : "Cooldown is not enabled";
}

export async function requestWithdraw(
  client: Client,
  params: RequestWithdrawParams,
) {
  if (!client.account) {
    throw new Error("Client must have an account");
  }
  if (!client.chain) {
    throw new Error("Chain is not defined on wallet client");
  }
  const reason = validateRequestWithdraw(params);
  if (reason) {
    throw new Error(reason);
  }
  const { address, assets, owner } = params;
  return writeContract(client, {
    abi: stakingVaultAbi,
    account: client.account,
    address,
    args: [assets, owner],
    chain: client.chain,
    functionName: "requestWithdraw",
  });
}

export const encodeRequestWithdraw = ({
  assets,
  owner,
}: Omit<RequestWithdrawParams, "address">) =>
  encodeFunctionData({
    abi: stakingVaultAbi,
    args: [assets, owner],
    functionName: "requestWithdraw",
  });
