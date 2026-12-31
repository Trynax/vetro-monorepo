import { isAddressValid } from "@vetro-protocol/core";
import type { Address, Client } from "viem";

import { hemiEarnRouterAddress } from "../../constants.ts";
import { readRemoteMaxDeposit } from "../internal/readRemoteMaxDeposit.ts";

import { getAssetData } from "./getAssetData.ts";

export async function getRemoteMaxDeposit(
  client: Client,
  {
    address = hemiEarnRouterAddress,
    asset: hemiAsset,
    ethereumClient,
  }: {
    address?: Address;
    asset: Address;
    ethereumClient: Client;
  },
) {
  if (!client) {
    throw new Error("Client is not defined");
  }
  if (!ethereumClient) {
    throw new Error("Ethereum client is not defined");
  }
  if (!isAddressValid(hemiAsset)) {
    throw new Error("Asset address is invalid");
  }

  const { enabled, remoteAsset, remoteShare } = await getAssetData(client, {
    address,
    asset: hemiAsset,
  });

  if (!enabled) {
    return 0n;
  }

  return readRemoteMaxDeposit({ ethereumClient, remoteAsset, remoteShare });
}
