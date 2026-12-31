import { isAddressValid } from "@vetro-protocol/core";
import { type Address, type Client, encodeFunctionData } from "viem";
import { writeContract } from "viem/actions";

import { oftAbi } from "../../abi/oftAbi.ts";
import { layerZeroEids } from "../../layerZeroEids.ts";
import type { MessagingFee } from "../../types.ts";
import { buildSendParam } from "../../utils/buildSendParam.ts";
import { quoteOft } from "../public/quoteOft.ts";

export type SendParams = {
  address: Address;
  amount: bigint;
  destinationChainId: number;
  fee: MessagingFee;
  minAmount: bigint;
  recipient: Address;
};

type SendCheckParams = Omit<SendParams, "fee">;

export function validateSend({
  address,
  amount,
  destinationChainId,
  minAmount,
  recipient,
}: SendCheckParams) {
  if (!isAddressValid(address)) {
    return "OFT address is invalid";
  }
  if (!isAddressValid(recipient)) {
    return "Recipient address is invalid";
  }
  if (typeof amount !== "bigint") {
    return "Amount must be a bigint";
  }
  if (amount <= 0n) {
    return "Amount must be greater than 0";
  }
  if (typeof minAmount !== "bigint") {
    return "Min amount must be a bigint";
  }
  if (minAmount <= 0n) {
    return "Min amount must be greater than 0";
  }
  if (minAmount > amount) {
    return "Min amount must be less than or equal to amount";
  }
  if (layerZeroEids[destinationChainId] === undefined) {
    return "Unsupported destination chain";
  }
  return undefined;
}

const sameChainReason = "Destination chain must be different from source chain";

export async function checkSend(client: Client, params: SendCheckParams) {
  const reason = validateSend(params);
  if (reason) {
    return reason;
  }
  if (!client.chain) {
    return "Chain is not defined on client";
  }
  if (client.chain.id === params.destinationChainId) {
    return sameChainReason;
  }
  const { amountReceived } = await quoteOft(client, {
    address: params.address,
    amount: params.amount,
    destinationChainId: params.destinationChainId,
  });
  return amountReceived < params.minAmount
    ? "Received amount is below the min amount"
    : undefined;
}

export async function send(client: Client, params: SendParams) {
  if (!client.account) {
    throw new Error("Client must have an account");
  }
  if (!client.chain) {
    throw new Error("Chain is not defined on wallet client");
  }
  const reason = validateSend(params);
  if (reason) {
    throw new Error(reason);
  }
  if (client.chain.id === params.destinationChainId) {
    throw new Error(sameChainReason);
  }
  if (typeof params.fee?.nativeFee !== "bigint") {
    throw new Error("Fee must have a bigint native fee");
  }
  if (params.fee.lzTokenFee !== 0n) {
    throw new Error("LayerZero token fee is not supported");
  }
  return writeContract(client, {
    abi: oftAbi,
    account: client.account,
    address: params.address,
    args: [
      buildSendParam({
        amount: params.amount,
        destinationChainId: params.destinationChainId,
        minAmount: params.minAmount,
        recipient: params.recipient,
      }),
      params.fee,
      client.account.address,
    ],
    chain: client.chain,
    functionName: "send",
    value: params.fee.nativeFee,
  });
}

export type EncodeSendParams = {
  amount: bigint;
  destinationChainId: number;
  fee: MessagingFee;
  minAmount: bigint;
  recipient: Address;
  refundAddress: Address;
};

export const encodeSend = ({
  amount,
  destinationChainId,
  fee,
  minAmount,
  recipient,
  refundAddress,
}: EncodeSendParams) =>
  encodeFunctionData({
    abi: oftAbi,
    args: [
      buildSendParam({ amount, destinationChainId, minAmount, recipient }),
      fee,
      refundAddress,
    ],
    functionName: "send",
  });
