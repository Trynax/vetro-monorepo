import { isAddressValid } from "@vetro-protocol/core";
import {
  type Address,
  type Client,
  encodeFunctionData,
  isAddressEqual,
} from "viem";
import { writeContract } from "viem/actions";

import { stakingVaultAbi } from "../../abi/stakingVaultAbi.ts";
import { getRequestDetails } from "../public/getRequestDetails.ts";

export type CancelWithdrawParams = {
  address: Address;
  requestId: bigint;
};

export function validateCancelWithdraw({
  address,
  requestId,
}: CancelWithdrawParams) {
  if (!isAddressValid(address)) {
    return "Invalid StakingVault address";
  }
  if (typeof requestId !== "bigint") {
    return "Request ID must be a bigint";
  }
  return undefined;
}

export async function checkCancelWithdraw(
  client: Client,
  { account, ...params }: CancelWithdrawParams & { account: Address },
) {
  const reason = validateCancelWithdraw(params);
  if (reason) {
    return reason;
  }
  const { assets, owner } = await getRequestDetails(client, params);
  if (assets === 0n) {
    return "No open withdraw request";
  }
  return isAddressEqual(owner, account)
    ? undefined
    : "Account is not the owner of the withdraw request";
}

export async function cancelWithdraw(
  client: Client,
  params: CancelWithdrawParams,
) {
  if (!client.account) {
    throw new Error("Client must have an account");
  }
  if (!client.chain) {
    throw new Error("Chain is not defined on wallet client");
  }
  const reason = validateCancelWithdraw(params);
  if (reason) {
    throw new Error(reason);
  }
  return writeContract(client, {
    abi: stakingVaultAbi,
    account: client.account,
    address: params.address,
    args: [params.requestId],
    chain: client.chain,
    functionName: "cancelWithdraw",
  });
}

export const encodeCancelWithdraw = ({
  requestId,
}: Omit<CancelWithdrawParams, "address">) =>
  encodeFunctionData({
    abi: stakingVaultAbi,
    args: [requestId],
    functionName: "cancelWithdraw",
  });
