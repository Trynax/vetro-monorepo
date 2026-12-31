import { queryOptions, useQuery } from "@tanstack/react-query";
import { quoteOft } from "@vetro-protocol/bridge/actions";
import type { Address, Chain, Client } from "viem";
import { usePublicClient } from "wagmi";

export const quoteOftQueryKey = ({
  amount,
  destinationChainId,
  oftAddress,
  sourceChainId,
}: {
  amount: bigint;
  destinationChainId: Chain["id"];
  oftAddress: Address;
  sourceChainId: Chain["id"];
}) => [
  "quote-oft",
  sourceChainId,
  destinationChainId,
  oftAddress,
  amount.toString(),
];

export const quoteOftOptions = ({
  amount,
  client,
  destinationChainId,
  oftAddress,
  sourceChainId,
}: {
  amount: bigint;
  client: Client | undefined;
  destinationChainId: Chain["id"];
  oftAddress: Address;
  sourceChainId: Chain["id"];
}) =>
  queryOptions({
    enabled: !!client && amount > 0n,
    placeholderData:
      amount === 0n ? { amountReceived: 0n, amountSent: 0n } : undefined,
    queryFn: () =>
      quoteOft(client!, { address: oftAddress, amount, destinationChainId }),
    queryKey: quoteOftQueryKey({
      amount,
      destinationChainId,
      oftAddress,
      sourceChainId,
    }),
  });

export const useQuoteOft = function ({
  amount,
  destinationChainId,
  oftAddress,
  sourceChainId,
}: {
  amount: bigint;
  destinationChainId: Chain["id"];
  oftAddress: Address;
  sourceChainId: Chain["id"];
}) {
  const client = usePublicClient({ chainId: sourceChainId });

  return useQuery(
    quoteOftOptions({
      amount,
      client,
      destinationChainId,
      oftAddress,
      sourceChainId,
    }),
  );
};
