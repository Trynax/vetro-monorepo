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

export type RequestRedeemParams = {
  address: Address;
  owner: Address;
  shares: bigint;
};

export function validateRequestRedeem({
  address,
  owner,
  shares,
}: RequestRedeemParams) {
  if (!isAddressValid(address)) {
    return "Invalid StakingVault address";
  }
  if (!owner || !isAddress(owner)) {
    return "Invalid owner address";
  }
  if (isAddressEqual(owner, zeroAddress)) {
    return "Owner address cannot be zero address";
  }
  if (typeof shares !== "bigint") {
    return "Shares must be a bigint";
  }
  if (shares <= 0n) {
    return "Shares must be greater than 0";
  }
  return undefined;
}

export async function checkRequestRedeem(
  client: Client,
  params: RequestRedeemParams,
) {
  const reason = validateRequestRedeem(params);
  if (reason) {
    return reason;
  }
  const cooldownEnabled = await getCooldownEnabled(client, {
    address: params.address,
  });
  return cooldownEnabled ? undefined : "Cooldown is not enabled";
}

export async function requestRedeem(
  client: Client,
  params: RequestRedeemParams,
) {
  if (!client.account) {
    throw new Error("Client must have an account");
  }
  if (!client.chain) {
    throw new Error("Chain is not defined on wallet client");
  }
  const reason = validateRequestRedeem(params);
  if (reason) {
    throw new Error(reason);
  }
  const { address, owner, shares } = params;
  return writeContract(client, {
    abi: stakingVaultAbi,
    account: client.account,
    address,
    args: [shares, owner],
    chain: client.chain,
    functionName: "requestRedeem",
  });
}

export const encodeRequestRedeem = ({
  owner,
  shares,
}: Omit<RequestRedeemParams, "address">) =>
  encodeFunctionData({
    abi: stakingVaultAbi,
    args: [shares, owner],
    functionName: "requestRedeem",
  });
