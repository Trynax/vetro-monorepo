import type { QueryClient } from "@tanstack/react-query";
import { gatewayAddresses } from "@vetro-protocol/gateway";
import { isSanctioned } from "@vetro-protocol/treasury/actions";
import { treasuryAddressOptions } from "hooks/useTreasuryAddress";
import { mainnet } from "networks/mainnet";
import type { Address, Client } from "viem";

export const fetchIsSanctioned = async function ({
  address,
  client,
  queryClient,
}: {
  address: Address;
  client: Client;
  queryClient: QueryClient;
}) {
  const results = await Promise.allSettled(
    gatewayAddresses.map(async function (gatewayAddress) {
      const treasuryAddress = await queryClient.ensureQueryData(
        treasuryAddressOptions({
          chainId: mainnet.id,
          client,
          gatewayAddress,
        }),
      );
      return isSanctioned(client, {
        account: address,
        address: treasuryAddress,
      });
    }),
  );

  if (results.some((result) => result.status === "fulfilled" && result.value)) {
    return true;
  }

  // An unavailable check must not become a fresh, cached "not sanctioned".
  const failedRead = results.find((result) => result.status === "rejected");
  if (failedRead) {
    throw failedRead.reason;
  }

  return false;
};
