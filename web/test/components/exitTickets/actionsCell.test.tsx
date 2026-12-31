import type { FlowSnapshot } from "@vetro-protocol/tx-flow";
import type { ReactNode } from "react";
import type { TokenWithGateway } from "types";
import { zeroHash } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";

import type { FlowEntry } from "../../../src/flows/meta";
import { ActionsCell } from "../../../src/pages/earn/components/exitTickets/actionsCell";
import type { ExitTicket } from "../../../src/pages/earn/types";

const mocked = vi.hoisted(() => ({
  continueFlow: vi.fn(),
  entries: [] as unknown[],
  openFlow: vi.fn(),
  openForm: vi.fn(),
  peggedToken: undefined as { decimals: number; symbol: string } | undefined,
  runFlow: vi.fn(),
  waiting: [] as unknown[],
}));

const account = "0x00000000000000000000000000000000000000aa";
const stakingVaultAddress = "0x1111111111111111111111111111111111111111";

vi.mock("components/requireWalletConnected", () => ({
  RequireWalletConnected: ({ children }: { children: ReactNode }) => children,
}));

vi.mock("hooks/useEthereumClient", () => ({
  useEthereumClient: () => ({}),
}));

vi.mock("hooks/useEthereumWalletClient", () => ({
  useEthereumWalletClient: () => ({ data: {} }),
}));

vi.mock("hooks/useFlowCommand", () => ({
  useFlowCommand: () => ({ mutate: mocked.continueFlow }),
}));

vi.mock("hooks/useStartFlow", () => ({
  useStartFlow: () => ({ mutate: mocked.runFlow }),
}));

vi.mock("hooks/useVaultPeggedToken", async function (importOriginal) {
  const actual =
    await importOriginal<typeof import("hooks/useVaultPeggedToken")>();

  return {
    ...actual,
    useVaultPeggedToken: vi.fn(() => ({ data: mocked.peggedToken })),
  };
});

vi.mock("stores/flowStore", () => ({
  openFlow: mocked.openFlow,
  openForm: mocked.openForm,
  useHasActiveFlow: (_: unknown, predicate: (entry: unknown) => boolean) =>
    mocked.entries.some(predicate),
  useWaitingFlows: () => mocked.waiting,
}));

vi.mock("utils/geoRestriction", () => ({
  isGeoRestricted: () => false,
}));

vi.mock("wagmi", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useAccount: () => ({ address: account }),
}));

const ticket = {
  assets: "1230000",
  cancelTxHash: null,
  claimableAt: "0",
  claimTxHash: null,
  owner: account,
  requestId: "1",
  requestTxHash: zeroHash,
  shares: "1",
  stakingVaultAddress,
} satisfies ExitTicket;

const token = {
  address: "0x2222222222222222222222222222222222222222",
  chainId: 1,
  decimals: 6,
  gatewayAddress: "0x3333333333333333333333333333333333333333",
  logoURI: "",
  name: "Test token",
  symbol: "TEST",
} satisfies TokenWithGateway;

const createClaimEntry = ({
  requestId,
  status,
}: {
  requestId: bigint;
  status: FlowSnapshot["status"];
}) =>
  ({
    flow: {
      getSnapshot: () => ({
        input: {
          receiver: account,
          withdrawals: [
            { address: stakingVaultAddress, requestIds: [requestId] },
          ],
        },
        path: [],
        status,
      }),
    },
    meta: { type: "earn.claim-all" },
  }) as unknown as FlowEntry;

const createWithdrawEntry = ({
  flowId = "withdraw",
  requestId,
  status,
  stepId,
}: {
  flowId?: string;
  requestId: bigint;
  status: FlowSnapshot["status"];
  stepId: string;
}) =>
  ({
    flow: {
      getSnapshot: () => ({
        current: `${stepId}#0`,
        input: { address: stakingVaultAddress },
        path: [{ key: `${stepId}#0`, state: { status: "idle" }, stepId }],
        results: { cooldown: { claimableAt: 0n, requestId } },
        status,
      }),
    },
    flowId,
    meta: { type: "earn.withdraw" },
  }) as unknown as FlowEntry;

describe("ActionsCell", function () {
  beforeEach(function () {
    mocked.entries = [];
    mocked.peggedToken = token;
    mocked.waiting = [];
    vi.clearAllMocks();
  });

  it("disables ticket actions until the token is known", async function () {
    mocked.peggedToken = undefined;

    const screen = await render(<ActionsCell ticket={ticket} />);

    await expect
      .element(screen.getByRole("button", { name: /withdraw/i }))
      .toBeDisabled();
    await expect
      .element(screen.getByRole("button", { name: /delete/i }))
      .toBeDisabled();
  });

  it("starts the withdraw flow of the ticket at its claim on Withdraw", async function () {
    mocked.waiting = [
      createWithdrawEntry({
        requestId: 2n,
        status: "waiting",
        stepId: "cooldown",
      }),
    ];
    const screen = await render(<ActionsCell ticket={ticket} />);

    await screen.getByRole("button", { name: /withdraw/i }).click();

    expect(mocked.runFlow).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        from: "claim",
        input: {
          address: stakingVaultAddress,
          mode: "claim",
          receiver: account,
          requestId: 1n,
        },
        meta: expect.objectContaining({
          amount: "1.23",
          assets: 1_230_000n,
          peggedToken: token,
          type: "earn.withdraw",
        }),
      }),
    );
    expect(mocked.continueFlow).not.toHaveBeenCalled();
  });

  it("opens and continues the waiting flow of the ticket on Withdraw", async function () {
    mocked.waiting = [
      createWithdrawEntry({
        flowId: "waiting",
        requestId: 1n,
        status: "waiting",
        stepId: "cooldown",
      }),
    ];
    const screen = await render(<ActionsCell ticket={ticket} />);

    await screen.getByRole("button", { name: /withdraw/i }).click();

    expect(mocked.openFlow).toHaveBeenCalledExactlyOnceWith("waiting");
    expect(mocked.continueFlow).toHaveBeenCalledExactlyOnceWith("waiting");
    expect(mocked.runFlow).not.toHaveBeenCalled();
  });

  it("opens the delete form of the ticket on Delete", async function () {
    const screen = await render(<ActionsCell ticket={ticket} />);

    await screen.getByRole("button", { name: /delete/i }).click();

    expect(mocked.openForm).toHaveBeenCalledExactlyOnceWith({
      account,
      form: { peggedToken: token, ticket, type: "earn.cancel-withdraw" },
    });
  });

  it.each([
    ["Withdraw all", createClaimEntry({ requestId: 1n, status: "running" })],
    [
      "the ticket",
      createWithdrawEntry({
        requestId: 1n,
        status: "running",
        stepId: "claim",
      }),
    ],
  ])(
    "disables both actions while a claim of %s runs",
    async function (_, entry) {
      mocked.entries = [entry];

      const screen = await render(<ActionsCell ticket={ticket} />);

      await expect
        .element(screen.getByRole("button", { name: /withdrawing/i }))
        .toBeDisabled();
      await expect
        .element(screen.getByRole("button", { name: /delete/i }))
        .toBeDisabled();
    },
  );

  it.each<[bigint, FlowSnapshot["status"]]>([
    [2n, "running"],
    [1n, "paused"],
  ])(
    "keeps the actions enabled for a claim of request %s that is %s",
    async function (requestId, status) {
      mocked.entries = [createClaimEntry({ requestId, status })];

      const screen = await render(<ActionsCell ticket={ticket} />);

      await expect
        .element(screen.getByRole("button", { name: /withdraw/i }))
        .toBeEnabled();
      await expect
        .element(screen.getByRole("button", { name: /delete/i }))
        .toBeEnabled();
    },
  );
});
