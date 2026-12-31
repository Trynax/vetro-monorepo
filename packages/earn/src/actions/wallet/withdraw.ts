import { isAddressValid } from "@vetro-protocol/core";
import {
  type Address,
  type Client,
  isAddress,
  isAddressEqual,
  zeroAddress,
} from "viem";
import { withdraw as erc4626Withdraw } from "viem-erc4626/actions";

import { getCooldownEnabled } from "../public/getCooldownEnabled.ts";
import { getInstantWithdrawWhitelist } from "../public/getInstantWithdrawWhitelist.ts";

export type WithdrawParams = {
  address: Address;
  assets: bigint;
  owner: Address;
  receiver: Address;
};

export function validateWithdraw({
  address,
  assets,
  owner,
  receiver,
}: WithdrawParams) {
  if (!isAddressValid(address)) {
    return "Invalid StakingVault address";
  }
  if (!owner || !isAddress(owner)) {
    return "Invalid owner address";
  }
  if (isAddressEqual(owner, zeroAddress)) {
    return "Owner address cannot be zero address";
  }
  if (!receiver || !isAddress(receiver)) {
    return "Invalid receiver address";
  }
  if (isAddressEqual(receiver, zeroAddress)) {
    return "Receiver address cannot be zero address";
  }
  if (typeof assets !== "bigint") {
    return "Assets must be a bigint";
  }
  if (assets <= 0n) {
    return "Assets must be greater than 0";
  }
  return undefined;
}

export async function checkWithdraw(client: Client, params: WithdrawParams) {
  const reason = validateWithdraw(params);
  if (reason) {
    return reason;
  }
  const [cooldownEnabled, whitelisted] = await Promise.all([
    getCooldownEnabled(client, { address: params.address }),
    getInstantWithdrawWhitelist(client, {
      account: params.owner,
      address: params.address,
    }),
  ]);
  return cooldownEnabled && !whitelisted
    ? "Instant withdraw is not allowed"
    : undefined;
}

export async function withdraw(client: Client, params: WithdrawParams) {
  if (!client.account) {
    throw new Error("Client must have an account");
  }
  if (!client.chain) {
    throw new Error("Chain is not defined on wallet client");
  }
  const reason = validateWithdraw(params);
  if (reason) {
    throw new Error(reason);
  }
  return erc4626Withdraw(client, params);
}
