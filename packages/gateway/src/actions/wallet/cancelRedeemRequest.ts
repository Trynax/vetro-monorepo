import {
  type Address,
  type Client,
  encodeFunctionData,
  isAddress,
  isAddressEqual,
  zeroAddress,
} from "viem";
import { writeContract } from "viem/actions";

import { gatewayAbi } from "../../abi/gatewayAbi.ts";
import { getRedeemRequest } from "../public/getRedeemRequest.ts";

export type CancelRedeemRequestParams = {
  address: Address;
};

export function validateCancelRedeemRequest({
  address,
}: CancelRedeemRequestParams) {
  if (!address || !isAddress(address)) {
    return "Invalid gateway address";
  }
  if (isAddressEqual(address, zeroAddress)) {
    return "Gateway address cannot be zero address";
  }
  return undefined;
}

export async function checkCancelRedeemRequest(
  client: Client,
  { account, ...params }: CancelRedeemRequestParams & { account: Address },
) {
  const reason = validateCancelRedeemRequest(params);
  if (reason) {
    return reason;
  }
  const [, claimableAt] = await getRedeemRequest(client, {
    address: params.address,
    user: account,
  });
  return claimableAt === 0n ? "No active redeem request" : undefined;
}

export async function cancelRedeemRequest(
  client: Client,
  params: CancelRedeemRequestParams,
) {
  if (!client.account) {
    throw new Error("Client must have an account");
  }
  if (!client.chain) {
    throw new Error("Chain is not defined on wallet client");
  }
  const reason = validateCancelRedeemRequest(params);
  if (reason) {
    throw new Error(reason);
  }
  return writeContract(client, {
    abi: gatewayAbi,
    account: client.account,
    address: params.address,
    chain: client.chain,
    functionName: "cancelRedeemRequest",
  });
}

export const encodeCancelRedeemRequest = () =>
  encodeFunctionData({
    abi: gatewayAbi,
    functionName: "cancelRedeemRequest",
  });
