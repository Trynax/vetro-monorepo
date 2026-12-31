import { QueryClient } from "@tanstack/react-query";
import { EventEmitter } from "events";
import { describe, expect, it } from "vitest";

import { depositListeners } from "../../src/flows/effects/deposit";
import { redeemListeners } from "../../src/flows/effects/redeem";
import type { FlowListenerParams } from "../../src/flows/effects/shared";
import type { DepositEntry, RedeemEntry } from "../../src/flows/meta";
import { gatewayMaxDepositsQueryKey } from "../../src/hooks/useMaxDeposit";
import { mainnet } from "../../src/networks/mainnet";

const account = "0x00000000000000000000000000000000000000aa";
const gateway = "0x0000000000000000000000000000000000000001";
const otherGateway = "0x0000000000000000000000000000000000000002";
const usdc = "0x0000000000000000000000000000000000000003";
const usdt = "0x0000000000000000000000000000000000000004";
const peggedToken = "0x0000000000000000000000000000000000000005";

const capKey = (gatewayAddress: string, token: string) => [
  ...gatewayMaxDepositsQueryKey({
    chainId: mainnet.id,
    gatewayAddress: gatewayAddress as `0x${string}`,
  }),
  token,
];

const capKeys = [
  capKey(gateway, usdc),
  capKey(gateway, usdt),
  capKey(otherGateway, usdc),
];

const settle = function <Entry extends DepositEntry | RedeemEntry>(
  listeners: (params: FlowListenerParams<Entry>) => void,
  { input, meta }: { input: object; meta: object },
) {
  const queryClient = new QueryClient();
  capKeys.forEach((queryKey) => queryClient.setQueryData(queryKey, 1_000n));
  const emitter = new EventEmitter();
  const flow = {
    getSnapshot: () => ({ account, input, path: [], results: {} }),
  };
  listeners({
    emitter,
    entry: { flow, meta },
    queryClient,
  } as unknown as FlowListenerParams<Entry>);
  emitter.emit("flow-succeeded");
  return capKeys.map(
    (queryKey) => queryClient.getQueryState(queryKey)?.isInvalidated,
  );
};

describe("the max deposit after a flow", function () {
  it("invalidates the cap of every token of the gateway after a deposit", function () {
    expect(
      settle(depositListeners, {
        input: { address: gateway, amountIn: 1n, tokenIn: usdc },
        meta: { toToken: { address: peggedToken, gatewayAddress: gateway } },
      }),
    ).toEqual([true, true, false]);
  });

  it("invalidates the cap of every token of the gateway after a redeem", function () {
    expect(
      settle(redeemListeners, {
        input: {
          address: gateway,
          peggedToken,
          peggedTokenIn: 1n,
          tokenOut: usdc,
        },
        meta: {},
      }),
    ).toEqual([true, true, false]);
  });
});
