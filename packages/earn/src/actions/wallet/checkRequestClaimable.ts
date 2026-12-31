import { type Address, type Client, isAddressEqual } from "viem";

import { getRequestDetails } from "../public/getRequestDetails.ts";

export async function checkRequestClaimable(
  client: Client,
  {
    account,
    address,
    blockTimestamp,
    requestId,
  }: {
    account: Address;
    address: Address;
    blockTimestamp: bigint;
    requestId: bigint;
  },
) {
  const { assets, claimableAt, owner } = await getRequestDetails(client, {
    address,
    requestId,
  });
  if (assets === 0n) {
    return "No open withdraw request";
  }
  if (!isAddressEqual(owner, account)) {
    return "Account is not the owner of the withdraw request";
  }
  const now = BigInt(Math.floor(Date.now() / 1000));
  return (blockTimestamp > now ? blockTimestamp : now) < claimableAt
    ? "Withdraw request is not claimable yet"
    : undefined;
}
