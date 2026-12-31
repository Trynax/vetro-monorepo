import { queryOptions } from "@tanstack/react-query";
import { quoteSend } from "@vetro-protocol/bridge/actions";
import { quoteOftOptions } from "hooks/useQuoteOft";
import type { Address, Chain, Client } from "viem";

export const previewBridgeQueryKey = ({
  amount,
  destinationChainId,
  oftAddress,
  recipient,
  sourceChainId,
}: {
  amount: bigint;
  destinationChainId: Chain["id"];
  oftAddress: Address;
  recipient: Address;
  sourceChainId: Chain["id"];
}) => [
  "preview-bridge",
  sourceChainId,
  destinationChainId,
  oftAddress,
  recipient,
  amount.toString(),
];

export const previewBridgeQueryOptions = ({
  amount,
  client,
  destinationChainId,
  oftAddress,
  recipient,
  sourceChainId,
}: {
  amount: bigint;
  client: Client;
  destinationChainId: Chain["id"];
  oftAddress: Address;
  recipient: Address;
  sourceChainId: Chain["id"];
}) =>
  queryOptions({
    enabled: !!client && amount > 0n && !!recipient,
    async queryFn({ client: queryClient }) {
      const { amountReceived } = await queryClient.ensureQueryData(
        quoteOftOptions({
          amount,
          client,
          destinationChainId,
          oftAddress,
          sourceChainId,
        }),
      );
      return quoteSend(client, {
        amount,
        destinationChainId,
        minAmount: amountReceived,
        oftAddress,
        recipient,
      });
    },
    queryKey: previewBridgeQueryKey({
      amount,
      destinationChainId,
      oftAddress,
      recipient,
      sourceChainId,
    }),
  });
