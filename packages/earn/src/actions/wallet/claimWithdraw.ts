import { isAddressValid } from "@vetro-protocol/core";
import {
  type Address,
  type Client,
  encodeFunctionData,
  isAddress,
  isAddressEqual,
  zeroAddress,
} from "viem";
import { getBlock, writeContract } from "viem/actions";

import { stakingVaultAbi } from "../../abi/stakingVaultAbi.ts";

import { checkRequestClaimable } from "./checkRequestClaimable.ts";

export type ClaimWithdrawParams = {
  address: Address;
  receiver: Address;
  requestId: bigint;
};

export function validateClaimWithdraw({
  address,
  receiver,
  requestId,
}: ClaimWithdrawParams) {
  if (!isAddressValid(address)) {
    return "Invalid StakingVault address";
  }
  if (!receiver || !isAddress(receiver)) {
    return "Invalid receiver address";
  }
  if (isAddressEqual(receiver, zeroAddress)) {
    return "Receiver address cannot be zero address";
  }
  if (typeof requestId !== "bigint") {
    return "Request ID must be a bigint";
  }
  return undefined;
}

export async function checkClaimWithdraw(
  client: Client,
  { account, ...params }: ClaimWithdrawParams & { account: Address },
) {
  const reason = validateClaimWithdraw(params);
  if (reason) {
    return reason;
  }
  const { timestamp } = await getBlock(client);
  return checkRequestClaimable(client, {
    account,
    address: params.address,
    blockTimestamp: timestamp,
    requestId: params.requestId,
  });
}

export async function claimWithdraw(
  client: Client,
  params: ClaimWithdrawParams,
) {
  if (!client.account) {
    throw new Error("Client must have an account");
  }
  if (!client.chain) {
    throw new Error("Chain is not defined on wallet client");
  }
  const reason = validateClaimWithdraw(params);
  if (reason) {
    throw new Error(reason);
  }
  const { address, receiver, requestId } = params;
  return writeContract(client, {
    abi: stakingVaultAbi,
    account: client.account,
    address,
    args: [requestId, receiver],
    chain: client.chain,
    functionName: "claimWithdraw",
  });
}

export const encodeClaimWithdraw = ({
  receiver,
  requestId,
}: Omit<ClaimWithdrawParams, "address">) =>
  encodeFunctionData({
    abi: stakingVaultAbi,
    args: [requestId, receiver],
    functionName: "claimWithdraw",
  });
