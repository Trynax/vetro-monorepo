import { isAddressValid } from "@vetro-protocol/core";
import { type Client } from "viem";
import { readContract } from "viem/actions";

import { oftAbi } from "../../abi/oftAbi.ts";
import type { QuoteSendParams } from "../../types.ts";
import { buildSendParam } from "../../utils/buildSendParam.ts";

export async function quoteSend(client: Client, parameters: QuoteSendParams) {
  if (!client) {
    throw new Error("Client is not defined");
  }

  if (!parameters) {
    throw new Error("Parameters are required");
  }

  const { amount, destinationChainId, minAmount, oftAddress, recipient } =
    parameters;

  if (!isAddressValid(oftAddress)) {
    throw new Error("OFT address is invalid");
  }

  if (!isAddressValid(recipient)) {
    throw new Error("Recipient address is invalid");
  }

  if (typeof amount !== "bigint") {
    throw new Error("Amount must be a bigint");
  }

  if (amount <= 0n) {
    throw new Error("Amount must be greater than 0");
  }

  if (typeof minAmount !== "bigint") {
    throw new Error("Min amount must be a bigint");
  }

  if (minAmount <= 0n) {
    throw new Error("Min amount must be greater than 0");
  }

  if (minAmount > amount) {
    throw new Error("Min amount must be less than or equal to amount");
  }

  const sendParam = buildSendParam({
    amount,
    destinationChainId,
    minAmount,
    recipient,
  });

  return readContract(client, {
    abi: oftAbi,
    address: oftAddress,
    args: [sendParam, false],
    functionName: "quoteSend",
  });
}
