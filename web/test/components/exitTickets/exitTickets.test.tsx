import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, type ReactNode } from "react";
import type { TokenWithGateway } from "types";
import { type Address, zeroHash } from "viem";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";

import { ExitTickets } from "../../../src/pages/earn/components/exitTickets";
import type { ExitTicket } from "../../../src/pages/earn/types";

const account = "0x00000000000000000000000000000000000000aa";
const vault = "0x1111111111111111111111111111111111111111";
const otherVault = "0x2222222222222222222222222222222222222222";

const mocked = vi.hoisted(() => ({
  runFlow: vi.fn(),
  tickets: [] as ExitTicket[],
}));

const createToken = (address: Address, symbol: string): TokenWithGateway => ({
  address,
  chainId: 1,
  decimals: 6,
  gatewayAddress: address,
  logoURI: "",
  name: symbol,
  symbol,
});

const tokens: Record<string, TokenWithGateway> = {
  [otherVault]: createToken(
    "0x4444444444444444444444444444444444444444",
    "OTHER",
  ),
  [vault]: createToken("0x3333333333333333333333333333333333333333", "TEST"),
};

vi.mock("pages/earn/hooks/useExitTickets", async function (importOriginal) {
  const actual =
    await importOriginal<typeof import("pages/earn/hooks/useExitTickets")>();
  return {
    ...actual,
    useExitTickets: () => ({ data: mocked.tickets, isLoading: false }),
  };
});

vi.mock("pages/earn/hooks/useCooldownDuration", () => ({
  useCooldownDuration: () => ({ data: 1, status: "success" }),
}));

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
  useFlowCommand: () => ({ mutate: vi.fn() }),
}));

vi.mock("hooks/useStartFlow", () => ({
  useStartFlow: () => ({ mutate: mocked.runFlow }),
}));

vi.mock("hooks/useVaultPeggedToken", () => ({
  useVaultPeggedToken: (stakingVaultAddress: Address) => ({
    data: tokens[stakingVaultAddress],
    status: "success",
  }),
  vaultPeggedTokenQueryOptions: ({
    stakingVaultAddress,
  }: {
    stakingVaultAddress: Address;
  }) => ({
    queryFn: () => tokens[stakingVaultAddress],
    queryKey: ["vault-pegged-token", stakingVaultAddress],
  }),
}));

vi.mock("stores/flowStore", () => ({
  openFlow: vi.fn(),
  openForm: vi.fn(),
  useHasActiveFlow: () => false,
  useWaitingFlows: () => [],
}));

vi.mock("utils/geoRestriction", () => ({
  isGeoRestricted: () => false,
}));

vi.mock("wagmi", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useAccount: () => ({ address: account }),
}));

const now = 1735689600;

const ticket = ({
  assets = "1000",
  claimableAt,
  requestId,
  stakingVaultAddress = vault,
}: {
  assets?: string;
  claimableAt: number;
  requestId: string;
  stakingVaultAddress?: Address;
}): ExitTicket => ({
  assets,
  cancelTxHash: null,
  claimableAt: String(claimableAt),
  claimTxHash: null,
  owner: account,
  requestId,
  requestTxHash: zeroHash,
  shares: "1000",
  stakingVaultAddress,
});

const renderTickets = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ExitTickets />
    </QueryClientProvider>,
  );

describe("ExitTickets", function () {
  beforeEach(function () {
    vi.clearAllMocks();
  });

  afterEach(function () {
    vi.useRealTimers();
    mocked.tickets = [];
  });

  it("shows a ticket as ready when its cooldown ends", async function () {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(now * 1000);
    mocked.tickets = [
      ticket({ claimableAt: now - 1, requestId: "1" }),
      ticket({ claimableAt: now + 2, requestId: "2" }),
    ];
    const screen = await renderTickets();
    expect(screen.getByText("Cooldown in progress").query()).not.toBeNull();

    await act(async function () {
      await vi.advanceTimersByTimeAsync(2000);
    });

    expect(screen.getByText("Cooldown in progress").query()).toBeNull();
    expect(screen.getByText("Ready to withdraw").elements()).toHaveLength(2);
  });

  it("starts one claim flow with every ready ticket, grouped by vault, on Withdraw all", async function () {
    mocked.tickets = [
      ticket({ assets: "1000", claimableAt: 0, requestId: "1" }),
      ticket({
        assets: "500",
        claimableAt: 0,
        requestId: "2",
        stakingVaultAddress: otherVault,
      }),
      ticket({ assets: "300", claimableAt: 0, requestId: "3" }),
      ticket({ claimableAt: 4_000_000_000, requestId: "4" }),
    ];
    const screen = await renderTickets();
    const withdrawAll = screen.getByRole("button", { name: /^Withdraw all/ });

    await expect.element(withdrawAll).toBeEnabled();
    await withdrawAll.click();

    expect(mocked.runFlow).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        input: {
          receiver: account,
          withdrawals: [
            { address: vault, requestIds: [1n, 3n] },
            { address: otherVault, requestIds: [2n] },
          ],
        },
        meta: expect.objectContaining({
          type: "earn.claim-all",
          vaults: [
            {
              amount: 1_300n,
              peggedToken: tokens[vault],
              stakingVaultAddress: vault,
            },
            {
              amount: 500n,
              peggedToken: tokens[otherVault],
              stakingVaultAddress: otherVault,
            },
          ],
        }),
      }),
    );
  });
});
