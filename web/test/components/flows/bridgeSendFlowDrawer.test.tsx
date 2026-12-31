import type { FlowSnapshot } from "@vetro-protocol/tx-flow";
import { zeroAddress } from "viem";
import { describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";

import { BridgeSendFlowDrawer } from "../../../src/components/flows/bridgeSendFlowDrawer";
import type { BridgeSendEntry } from "../../../src/flows/meta";

const mocked = vi.hoisted(() => ({
  noFee: () => ({ data: undefined, isError: false }),
  retry: vi.fn(),
  snapshot: undefined as unknown as FlowSnapshot,
}));

vi.mock("stores/flowStore", () => ({
  closeFlow: vi.fn(),
  useRunningFlowSnapshot: () => mocked.snapshot,
}));

vi.mock("hooks/useFlowCommand", () => ({
  useFlowCommand: () => ({ mutate: mocked.retry }),
}));

vi.mock("hooks/useBridgeLayerZeroFee", () => ({
  useBridgeLayerZeroFee: mocked.noFee,
}));
vi.mock("hooks/useBridgeNetworkFee", () => ({
  useBridgeNetworkFee: mocked.noFee,
}));
vi.mock("hooks/useTotalBridgeSendFees", () => ({
  useTotalBridgeSendFees: mocked.noFee,
}));

const account = "0x00000000000000000000000000000000000000aa";

const createToken = (chainId: number) => ({
  address: zeroAddress,
  chainId,
  decimals: 18,
  logoURI: "",
  name: "VUSD",
  symbol: "VUSD",
});

const createSnapshot = (error: Error) =>
  ({
    account,
    chainId: 1,
    current: "send#0",
    flowId: "bridge",
    input: {
      address: zeroAddress,
      amount: 10n ** 18n,
      amountSent: 10n ** 18n,
      destinationChainId: 43111,
      minAmount: 10n ** 18n,
      recipient: account,
      token: zeroAddress,
    },
    path: [
      {
        key: "approve#0",
        kind: "tx",
        state: { status: "skipped" },
        stepId: "approve",
      },
      {
        key: "send#0",
        kind: "tx",
        state: { error, phase: "prepare", status: "failed" },
        stepId: "send",
      },
    ],
    results: {},
    retry: "resend",
    status: "paused",
    type: "bridge.send",
  }) as FlowSnapshot;

const entry = {
  flow: {},
  flowId: "bridge",
  meta: {
    fromAmount: "1",
    fromToken: createToken(1),
    startedWithApproval: false,
    toAmount: "1",
    toToken: createToken(43111),
    tracked: [
      {
        activity: { page: "bridge", text: "1 VUSD bridged", title: "Bridge" },
        stepId: "send",
      },
    ],
    type: "bridge.send",
  },
  resumed: false,
} as unknown as BridgeSendEntry;

const switchText = "Switch your wallet to Ethereum, then retry.";

describe("BridgeSendFlowDrawer", function () {
  it("asks to switch the wallet to the source chain when the switch failed, and Retry sends the retry", async function () {
    mocked.snapshot = createSnapshot(
      Object.assign(new Error("The wallet is on chain 43111"), {
        code: "wrong-chain",
      }),
    );
    const screen = await render(<BridgeSendFlowDrawer entry={entry} />);

    await expect.element(screen.getByText(switchText)).toBeVisible();
    await screen.getByRole("button", { name: "Retry" }).click();
    expect(mocked.retry).toHaveBeenCalledExactlyOnceWith("bridge");
  });

  it("shows the new received amount of a retried approval", async function () {
    mocked.snapshot = {
      ...createSnapshot(new Error("insufficient balance for fee")),
      results: { approve: { preview: 995n * 10n ** 15n } },
    } as FlowSnapshot;
    const screen = await render(<BridgeSendFlowDrawer entry={entry} />);

    await expect.element(screen.getByText(/0\.995/)).toBeVisible();
  });

  it("does not ask to switch the wallet for another failure", async function () {
    mocked.snapshot = createSnapshot(new Error("insufficient balance for fee"));
    const screen = await render(<BridgeSendFlowDrawer entry={entry} />);

    await expect
      .element(screen.getByRole("button", { name: "Retry" }))
      .toBeVisible();
    expect(screen.getByText(switchText).elements()).toHaveLength(0);
  });
});
