import { queryOptions, useQuery } from "@tanstack/react-query";
import { fetchIsSanctioned } from "fetchers/fetchIsSanctioned";
import { useEthereumClient } from "hooks/useEthereumClient";
import type { Address, Client } from "viem";
import { useAccount } from "wagmi";

const isSanctionedOptions = ({
  address,
  client,
}: {
  address: Address | undefined;
  client: Client | undefined;
}) =>
  queryOptions({
    enabled: !!address && !!client,
    queryFn: ({ client: queryClient }) =>
      fetchIsSanctioned({ address: address!, client: client!, queryClient }),
    // Checks always use mainnet, independently of the connected wallet's chain.
    queryKey: ["is-sanctioned", address],
    retry: false,
    // Sanction status changes very infrequently; avoid unnecessary mainnet RPC
    // calls on remounts and window refocus.
    staleTime: 1000 * 60 * 60,
  });

export const useIsSanctioned = function () {
  const { address } = useAccount();
  const client = useEthereumClient();

  // Fail open without data: contracts still revert for sanctioned senders.
  // A failed refetch preserves any previously confirmed sanctioned status.
  const { data: isSanctioned = false } = useQuery(
    isSanctionedOptions({ address, client }),
  );

  return isSanctioned;
};
