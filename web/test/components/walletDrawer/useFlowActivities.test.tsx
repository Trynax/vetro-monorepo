import { act } from "react";
import type { TokenWithGateway } from "types";
import { zeroAddress } from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";

import { useFlowActivities } from "../../../src/components/walletDrawer/useFlowActivities";
import type { FlowEntry } from "../../../src/flows/meta";
import { formatDate } from "../../../src/utils/date";

const mocked = vi.hoisted(() => ({
  flows: [] as unknown[],
  waiting: [] as unknown[],
}));

vi.mock("../../../src/stores/flowStore", () => ({
  dismissFlow: vi.fn(),
  useActiveFlows: () => mocked.flows,
  useWaitingFlows: () => mocked.waiting,
}));

vi.mock("../../../src/components/walletDrawer/walletDrawerContext", () => ({
  useWalletDrawer: () => ({ selectFlow: vi.fn() }),
}));

vi.mock("wagmi", () => ({
  useAccount: () => ({ address: zeroAddress }),
}));

const createToken = (decimals: number, symbol: string): TokenWithGateway => ({
  address: zeroAddress,
  chainId: 1,
  decimals,
  gatewayAddress: zeroAddress,
  logoURI: "",
  name: symbol,
  symbol,
});

const createClaimEntry = (visits: number) =>
  ({
    flow: {
      getSnapshot: () => ({
        path: Array.from({ length: visits }, (_, index) => ({
          key: `claim#${index}`,
          state: { status: "signing" },
          stepId: "claim",
        })),
        status: "running",
      }),
    },
    flowId: "flow",
    meta: {
      tracked: [
        {
          activity: { page: "earn", text: "saved text", title: "Earn" },
          stepId: "claim",
        },
      ],
      type: "earn.claim-all",
      vaults: [
        {
          amount: 15n * 10n ** 17n,
          peggedToken: createToken(18, "VUSD"),
          stakingVaultAddress: zeroAddress,
        },
        {
          amount: 25n * 10n ** 6n,
          peggedToken: createToken(8, "vetBTC"),
          stakingVaultAddress: zeroAddress,
        },
      ],
    },
  }) as unknown as FlowEntry;

function Rows() {
  const { rows } = useFlowActivities();
  return (
    <ul>
      {rows.map((row) => (
        <li key={row.id}>{`${row.badge}: ${row.text}`}</li>
      ))}
    </ul>
  );
}

function Hashes() {
  const { hashes } = useFlowActivities();
  return (
    <ul>
      {[...hashes].map((hash) => (
        <li key={hash}>{hash}</li>
      ))}
    </ul>
  );
}

const tracked = (stepId: string, text: string) => ({
  activity: { page: "earn", text, title: "Earn · Withdraw" },
  stepId,
});

const createWithdrawEntry = ({
  claimableAt,
  status,
  stepId,
}: {
  claimableAt: bigint;
  status: string;
  stepId: string;
}) =>
  ({
    flow: {
      getSnapshot: () => ({
        current: `${stepId}#0`,
        path: [{ key: `${stepId}#0`, state: { status: "idle" }, stepId }],
        results: { cooldown: { claimableAt, requestId: 1n } },
        status,
      }),
    },
    flowId: "withdraw",
    meta: {
      amount: "1.5",
      peggedToken: createToken(18, "VUSD"),
      tracked: [
        tracked("request", "request text"),
        tracked("claim", "claim text"),
      ],
      type: "earn.withdraw",
    },
  }) as unknown as FlowEntry;

describe("useFlowActivities", function () {
  afterEach(function () {
    mocked.flows = [];
    mocked.waiting = [];
    vi.useRealTimers();
  });

  it("shows the tracked step of the current step of a withdrawal that continues after its cooldown", async function () {
    mocked.flows = [
      createWithdrawEntry({
        claimableAt: 0n,
        status: "running",
        stepId: "claim",
      }),
    ];
    const screen = await render(<Rows />);

    await expect
      .element(screen.getByRole("listitem"))
      .toHaveTextContent("pending: claim text");
  });

  it("hides only the activities of the transactions after the cooldown of a continued withdrawal", async function () {
    const requestHash = `0x${"a".repeat(64)}`;
    const claimHash = `0x${"b".repeat(64)}`;
    mocked.flows = [
      {
        ...createWithdrawEntry({
          claimableAt: 0n,
          status: "running",
          stepId: "claim",
        }),
        flow: {
          getSnapshot: () => ({
            current: "claim#0",
            path: [
              {
                key: "request#0",
                kind: "tx",
                state: { hash: requestHash, status: "succeeded" },
                stepId: "request",
              },
              {
                key: "cooldown#0",
                kind: "gate",
                state: { status: "completed" },
                stepId: "cooldown",
              },
              {
                key: "claim#0",
                kind: "tx",
                state: { hash: claimHash, status: "pending" },
                stepId: "claim",
              },
            ],
            results: {},
            status: "running",
          }),
        },
      },
    ];
    const screen = await render(<Hashes />);

    await expect
      .element(screen.getByRole("listitem"))
      .toHaveTextContent(claimHash);
    expect(screen.getByRole("listitem").elements()).toHaveLength(1);
  });

  it("shows a waiting withdrawal, and asks to claim it when its cooldown ends", async function () {
    const now = 1735689600;
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(now * 1000);
    mocked.waiting = [
      createWithdrawEntry({
        claimableAt: BigInt(now + 2),
        status: "waiting",
        stepId: "cooldown",
      }),
    ];
    const screen = await render(<Rows />);
    const row = () => screen.getByRole("listitem").element().textContent;

    expect(row()).toBe(
      `pending: 1.5 VUSD in cooldown until ${formatDate(String(now + 2), "en")}`,
    );

    await act(async function () {
      await vi.advanceTimersByTimeAsync(2000);
    });

    expect(row()).toBe("attention: 1.5 VUSD ready to withdraw");
  });

  it.each<[number, string]>([
    [1, "pending: 1.5 VUSD withdrawn"],
    [2, "pending: 0.25 vetBTC withdrawn"],
  ])(
    "shows the text of the vault of the current claim visit (%s visits)",
    async function (visits, expected) {
      mocked.flows = [createClaimEntry(visits)];
      const screen = await render(<Rows />);

      await expect
        .element(screen.getByRole("listitem"))
        .toHaveTextContent(expected);
    },
  );
});
