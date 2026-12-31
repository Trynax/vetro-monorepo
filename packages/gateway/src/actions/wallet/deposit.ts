import { getTokenConfig } from "@vetro-protocol/treasury/actions";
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
import { getMaxDeposit } from "../public/getMaxDeposit.ts";
import { getMaxMint } from "../public/getMaxMint.ts";
import { getTreasury } from "../public/getTreasury.ts";
import { previewDeposit } from "../public/previewDeposit.ts";

export type DepositParams = {
  address: Address;
  amountIn: bigint;
  minPeggedTokenOut: bigint;
  receiver: Address;
  tokenIn: Address;
};

export function validateDeposit({
  address,
  amountIn,
  minPeggedTokenOut,
  receiver,
  tokenIn,
}: DepositParams) {
  if (!address || !isAddress(address)) {
    return "Invalid gateway address";
  }
  if (isAddressEqual(address, zeroAddress)) {
    return "Gateway address cannot be zero address";
  }
  if (!tokenIn || !isAddress(tokenIn)) {
    return "Invalid token address";
  }
  if (isAddressEqual(tokenIn, zeroAddress)) {
    return "Token address cannot be zero address";
  }
  if (!receiver || !isAddress(receiver)) {
    return "Invalid receiver address";
  }
  if (isAddressEqual(receiver, zeroAddress)) {
    return "Receiver address cannot be zero address";
  }
  if (typeof amountIn !== "bigint") {
    return "Amount must be a bigint";
  }
  if (amountIn <= 0n) {
    return "Amount must be greater than 0";
  }
  if (typeof minPeggedTokenOut !== "bigint") {
    return "Minimum output must be a bigint";
  }
  if (minPeggedTokenOut < 0n) {
    return "Minimum output cannot be negative";
  }
  return undefined;
}

export async function checkDeposit(client: Client, params: DepositParams) {
  const reason = validateDeposit(params);
  if (reason) {
    return reason;
  }
  const { address, amountIn, tokenIn } = params;
  const [{ depositActive }, maxDeposit, maxMint, peggedTokenOut] =
    await Promise.all([
      getTreasury(client, { address }).then((treasury) =>
        getTokenConfig(client, { address: treasury, token: tokenIn }),
      ),
      getMaxDeposit(client, { address, tokenIn }),
      getMaxMint(client, { address }),
      previewDeposit(client, { address, amountIn, tokenIn }),
    ]);
  if (!depositActive) {
    return "Deposits are not active for this token";
  }
  if (amountIn > maxDeposit) {
    return "Amount exceeds the maximum deposit for this token";
  }
  return peggedTokenOut > maxMint ? "Mint limit exceeded" : undefined;
}

export async function deposit(client: Client, params: DepositParams) {
  if (!client.account) {
    throw new Error("Client must have an account");
  }
  if (!client.chain) {
    throw new Error("Chain is not defined on wallet client");
  }
  const reason = validateDeposit(params);
  if (reason) {
    throw new Error(reason);
  }
  const { address, amountIn, minPeggedTokenOut, receiver, tokenIn } = params;
  return writeContract(client, {
    abi: gatewayAbi,
    account: client.account,
    address,
    args: [tokenIn, amountIn, minPeggedTokenOut, receiver],
    chain: client.chain,
    functionName: "deposit",
  });
}

export const encodeDeposit = ({
  amountIn,
  minPeggedTokenOut,
  receiver,
  tokenIn,
}: Omit<DepositParams, "address">) =>
  encodeFunctionData({
    abi: gatewayAbi,
    args: [tokenIn, amountIn, minPeggedTokenOut, receiver],
    functionName: "deposit",
  });
