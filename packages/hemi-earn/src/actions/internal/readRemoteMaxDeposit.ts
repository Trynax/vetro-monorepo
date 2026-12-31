import { getGateway, getMaxDeposit } from "@vetro-protocol/gateway/actions";
import type { Address, Client } from "viem";
import { asset } from "viem-erc4626/actions";

export async function readRemoteMaxDeposit({
  ethereumClient,
  remoteAsset,
  remoteShare,
}: {
  ethereumClient: Client;
  remoteAsset: Address;
  remoteShare: Address;
}) {
  const peggedToken = await asset(ethereumClient, { address: remoteShare });
  const gateway = await getGateway(ethereumClient, { address: peggedToken });

  return getMaxDeposit(ethereumClient, {
    address: gateway,
    tokenIn: remoteAsset,
  });
}
