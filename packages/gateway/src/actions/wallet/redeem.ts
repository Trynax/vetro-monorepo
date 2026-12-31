import { getTokenConfig } from "@vetro-protocol/treasury/actions";
import {
  type Address,
  type Client,
  encodeFunctionData,
  isAddress,
  isAddressEqual,
  zeroAddress,
} from "viem";
import { getBlock, writeContract } from "viem/actions";

import { gatewayAbi } from "../../abi/gatewayAbi.ts";
import { getMaxWithdraw } from "../public/getMaxWithdraw.ts";
import { getRedeemRequest } from "../public/getRedeemRequest.ts";
import { getTreasury } from "../public/getTreasury.ts";
import { getWithdrawalDelayEnabled } from "../public/getWithdrawalDelayEnabled.ts";
import { isInstantRedeemWhitelisted } from "../public/isInstantRedeemWhitelisted.ts";

export type RedeemParams = {
  address: Address;
  minAmountOut: bigint;
  peggedTokenIn: bigint;
  receiver: Address;
  tokenOut: Address;
};

export function validateRedeem({
  address,
  minAmountOut,
  peggedTokenIn,
  receiver,
  tokenOut,
}: RedeemParams) {
  if (!address || !isAddress(address)) {
    return "Invalid gateway address";
  }
  if (isAddressEqual(address, zeroAddress)) {
    return "Gateway address cannot be zero address";
  }
  if (!tokenOut || !isAddress(tokenOut)) {
    return "Invalid token address";
  }
  if (isAddressEqual(tokenOut, zeroAddress)) {
    return "Token address cannot be zero address";
  }
  if (!receiver || !isAddress(receiver)) {
    return "Invalid receiver address";
  }
  if (isAddressEqual(receiver, zeroAddress)) {
    return "Receiver address cannot be zero address";
  }
  if (typeof peggedTokenIn !== "bigint") {
    return "Amount must be a bigint";
  }
  if (peggedTokenIn <= 0n) {
    return "Amount must be greater than 0";
  }
  if (typeof minAmountOut !== "bigint") {
    return "Minimum output must be a bigint";
  }
  if (minAmountOut < 0n) {
    return "Minimum output cannot be negative";
  }
  return undefined;
}

const checkRedeemPermission = async function (
  client: Client,
  {
    account,
    address,
    peggedTokenIn,
  }: { account: Address; address: Address; peggedTokenIn: bigint },
) {
  const [[amountLocked, claimableAt], delayEnabled, whitelisted, block] =
    await Promise.all([
      getRedeemRequest(client, { address, user: account }),
      getWithdrawalDelayEnabled(client, { address }),
      isInstantRedeemWhitelisted(client, { account, address }),
      getBlock(client),
    ]);
  if (!delayEnabled || whitelisted) {
    return undefined;
  }
  if (claimableAt === 0n) {
    return "Instant redeem is not allowed";
  }
  const now = BigInt(Math.floor(Date.now() / 1000));
  if ((block.timestamp > now ? block.timestamp : now) < claimableAt) {
    return "Redeem request is not claimable yet";
  }
  return peggedTokenIn > amountLocked
    ? "Amount is more than the locked amount"
    : undefined;
};

export async function checkRedeem(
  client: Client,
  { account, ...params }: RedeemParams & { account: Address },
) {
  const reason = validateRedeem(params);
  if (reason) {
    return reason;
  }
  const { address, minAmountOut, peggedTokenIn, tokenOut } = params;
  const [{ withdrawActive }, maxWithdraw, permissionReason] = await Promise.all(
    [
      getTreasury(client, { address }).then((treasury) =>
        getTokenConfig(client, { address: treasury, token: tokenOut }),
      ),
      getMaxWithdraw(client, { address, tokenOut }),
      checkRedeemPermission(client, { account, address, peggedTokenIn }),
    ],
  );
  if (!withdrawActive) {
    return "Withdrawals are not active for this token";
  }
  if (minAmountOut > maxWithdraw) {
    return "Not enough balance in treasury";
  }
  return permissionReason;
}

export async function redeem(client: Client, params: RedeemParams) {
  if (!client.account) {
    throw new Error("Client must have an account");
  }
  if (!client.chain) {
    throw new Error("Chain is not defined on wallet client");
  }
  const reason = validateRedeem(params);
  if (reason) {
    throw new Error(reason);
  }
  const { address, minAmountOut, peggedTokenIn, receiver, tokenOut } = params;
  return writeContract(client, {
    abi: gatewayAbi,
    account: client.account,
    address,
    args: [tokenOut, peggedTokenIn, minAmountOut, receiver],
    chain: client.chain,
    functionName: "redeem",
  });
}

export const encodeRedeem = ({
  minAmountOut,
  peggedTokenIn,
  receiver,
  tokenOut,
}: Omit<RedeemParams, "address">) =>
  encodeFunctionData({
    abi: gatewayAbi,
    args: [tokenOut, peggedTokenIn, minAmountOut, receiver],
    functionName: "redeem",
  });
