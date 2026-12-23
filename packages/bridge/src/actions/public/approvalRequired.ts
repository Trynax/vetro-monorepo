import { isAddressValid } from "@vetro-protocol/core";
import { type Address, type Client } from "viem";
import { readContract } from "viem/actions";

import { oftAbi } from "../../abi/oftAbi.ts";

export type ApprovalRequiredParams = {
  oftAddress: Address;
};

export async function approvalRequired(
  client: Client,
  parameters: ApprovalRequiredParams,
) {
  if (!client) {
    throw new Error("Client is not defined");
  }

  if (!parameters) {
    throw new Error("Parameters are required");
  }

  const { oftAddress } = parameters;

  if (!isAddressValid(oftAddress)) {
    throw new Error("OFT address is invalid");
  }

  return readContract(client, {
    abi: oftAbi,
    address: oftAddress,
    functionName: "approvalRequired",
  });
}
