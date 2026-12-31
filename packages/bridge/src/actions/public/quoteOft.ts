import { isAddressValid } from "@vetro-protocol/core";
import { type Client, zeroAddress } from "viem";
import { readContract } from "viem/actions";

import { oftAbi } from "../../abi/oftAbi.ts";
import type { QuoteOftParams } from "../../types.ts";
import { buildSendParam } from "../../utils/buildSendParam.ts";

export async function quoteOft(client: Client, parameters: QuoteOftParams) {
  if (!client) {
    throw new Error("Client is not defined");
  }

  if (!parameters) {
    throw new Error("Parameters are required");
  }

  const { address, amount, destinationChainId } = parameters;

  if (!isAddressValid(address)) {
    throw new Error("OFT address is invalid");
  }

  if (typeof amount !== "bigint") {
    throw new Error("Amount must be a bigint");
  }

  if (amount <= 0n) {
    throw new Error("Amount must be greater than 0");
  }

  const sendParam = buildSendParam({
    amount,
    destinationChainId,
    // quoteOFT checks minAmountLD against the received amount, so a zero
    // min-out lets it return the amount without the dust instead of reverting.
    minAmount: 0n,
    recipient: zeroAddress,
  });

  const [, , { amountReceivedLD, amountSentLD }] = await readContract(client, {
    abi: oftAbi,
    address,
    args: [sendParam],
    functionName: "quoteOFT",
  });

  return { amountReceived: amountReceivedLD, amountSent: amountSentLD };
}
