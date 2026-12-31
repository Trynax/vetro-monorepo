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

export type ClaimWithdrawBatchParams = {
  address: Address;
  receiver: Address;
  requestIds: readonly bigint[];
};

export function validateClaimWithdrawBatch({
  address,
  receiver,
  requestIds,
}: ClaimWithdrawBatchParams) {
  if (!isAddressValid(address)) {
    return "Invalid StakingVault address";
  }
  if (!receiver || !isAddress(receiver)) {
    return "Invalid receiver address";
  }
  if (isAddressEqual(receiver, zeroAddress)) {
    return "Receiver address cannot be zero address";
  }
  if (!Array.isArray(requestIds)) {
    return "Request IDs must be an array";
  }
  if (requestIds.length === 0) {
    return "Request IDs array cannot be empty";
  }
  if (requestIds.some((requestId) => typeof requestId !== "bigint")) {
    return "All request IDs must be bigints";
  }
  return undefined;
}

export async function checkClaimWithdrawBatch(
  client: Client,
  { account, ...params }: ClaimWithdrawBatchParams & { account: Address },
) {
  const reason = validateClaimWithdrawBatch(params);
  if (reason) {
    return reason;
  }
  const { timestamp } = await getBlock(client);
  const reasons = await Promise.all(
    params.requestIds.map((requestId) =>
      checkRequestClaimable(client, {
        account,
        address: params.address,
        blockTimestamp: timestamp,
        requestId,
      }),
    ),
  );
  return reasons.find((requestReason) => requestReason !== undefined);
}

export async function claimWithdrawBatch(
  client: Client,
  params: ClaimWithdrawBatchParams,
) {
  if (!client.account) {
    throw new Error("Client must have an account");
  }
  if (!client.chain) {
    throw new Error("Chain is not defined on wallet client");
  }
  const reason = validateClaimWithdrawBatch(params);
  if (reason) {
    throw new Error(reason);
  }
  const { address, receiver, requestIds } = params;
  return writeContract(client, {
    abi: stakingVaultAbi,
    account: client.account,
    address,
    args: [requestIds, receiver],
    chain: client.chain,
    functionName: "claimWithdrawBatch",
  });
}

export const encodeClaimWithdrawBatch = ({
  receiver,
  requestIds,
}: Omit<ClaimWithdrawBatchParams, "address">) =>
  encodeFunctionData({
    abi: stakingVaultAbi,
    args: [requestIds, receiver],
    functionName: "claimWithdrawBatch",
  });
