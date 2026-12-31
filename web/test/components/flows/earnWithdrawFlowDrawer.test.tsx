import type { FlowSnapshot } from "@vetro-protocol/tx-flow";
import { act } from "react";
import { zeroAddress } from "viem";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { render } from "vitest-browser-react";

import { EarnWithdrawFlowDrawer } from "../../../src/components/flows/earnWithdrawFlowDrawer";
import { withdrawModeChanged } from "../../../src/flows/earnWithdraw";
import type { EarnWithdrawEntry } from "../../../src/flows/meta";

const mocked = vi.hoisted(() => ({
  continueFlow: vi.fn(),
  snapshot: undefined as unknown as FlowSnapshot,
}));

vi.mock("components/base/fiatValue", () => ({
  RenderFiatValue: () => null,
}));

vi.mock("components/flows/useFlowDrawer", () => ({
  useFlowDrawer: () => ({
    onClose: vi.fn(),
    onRetry: vi.fn(),
    snapshot: mocked.snapshot,
  }),
}));

vi.mock("hooks/useFlowCommand", () => ({
  useFlowCommand: () => ({ mutate: mocked.continueFlow }),
}));

vi.mock("pages/earn/hooks/useCooldownDuration", () => ({
  useCooldownDuration: () => ({ data: 7 }),
}));

vi.mock("pages/earn/hooks/useTotalWithdrawFees", () => ({
  useTotalWithdrawFees: () => undefined,
}));

const account = "0x00000000000000000000000000000000000000aa";
const vault = "0x1111111111111111111111111111111111111111";
const hash = `0x${"a".repeat(64)}` as const;
const now = 1735689600;

const peggedToken = {
  address: zeroAddress,
  chainId: 1,
  decimals: 6,
  gatewayAddress: zeroAddress,
  logoURI: "",
  name: "VUSD",
  symbol: "VUSD",
};

const createSnapshot = function ({
  claimableAt,
  gate = true,
}: {
  claimableAt: number;
  gate?: boolean;
}) {
  const request = {
    key: "request#0",
    kind: "tx",
    state: gate
      ? { hash, status: "succeeded" }
      : { hash, history: [], since: 1, status: "pending" },
    stepId: "request",
  };
  const cooldown = {
    key: "cooldown#0",
    kind: "gate",
    state: { since: 1, status: "waiting" },
    stepId: "cooldown",
  };
  return {
    account,
    chainId: 1,
    current: gate ? "cooldown#0" : "request#0",
    flowId: "flow",
    input: {
      address: vault,
      assets: 1_500_000n,
      mode: "queued",
      owner: account,
      receiver: account,
    },
    path: gate ? [request, cooldown] : [request],
    results: gate
      ? { cooldown: { claimableAt: BigInt(claimableAt), requestId: 1n } }
      : {},
    status: gate ? "waiting" : "running",
    type: "earn.withdraw",
  } as unknown as FlowSnapshot;
};

const entry = {
  flow: { getSnapshot: () => mocked.snapshot },
  flowId: "flow",
  meta: {
    amount: "1.5",
    assets: 1_500_000n,
    cooldownDays: 7,
    peggedToken,
    tracked: [],
    type: "earn.withdraw",
  },
} as unknown as EarnWithdrawEntry;

const setGeoRestricted = function (restricted: boolean) {
  document.cookie = `geo-restricted=${restricted ? "1" : "0"}; path=/`;
};

const renderDrawer = async function () {
  const screen = await render(<EarnWithdrawFlowDrawer entry={entry} />);
  const withdrawButton = screen.getByRole("button", {
    exact: true,
    name: "Withdraw",
  });
  await vi.waitFor(() => withdrawButton.element());
  return { screen, withdrawButton };
};

describe("EarnWithdrawFlowDrawer", function () {
  // The drawer loads its content lazily. Loading it first keeps the first test
  // within the waitFor timeout on a slow runner.
  beforeAll(async function () {
    await import("../../../src/pages/earn/components/stakeForm/stakeWithdrawProgressDrawer");
  });

  beforeEach(function () {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(now * 1000);
  });

  afterEach(function () {
    vi.clearAllMocks();
    vi.useRealTimers();
    setGeoRestricted(false);
  });

  it("enables the Withdraw button when the cooldown ends and continues the flow on click", async function () {
    mocked.snapshot = createSnapshot({ claimableAt: now + 2 });
    const { screen, withdrawButton } = await renderDrawer();

    expect(withdrawButton.element()).toBeDisabled();
    expect(screen.getByText("You will withdraw").element()).toBeTruthy();

    act(() => vi.advanceTimersByTime(2_000));

    expect(withdrawButton.element()).toBeEnabled();
    expect(screen.getByText("Ready to withdraw").element()).toBeTruthy();
    await withdrawButton.click();
    expect(mocked.continueFlow).toHaveBeenCalledExactlyOnceWith("flow");
  });

  it("does not say ready to withdraw while the claim runs", async function () {
    const snapshot = createSnapshot({ claimableAt: now - 1 });
    mocked.snapshot = {
      ...snapshot,
      current: "claim#0",
      path: [
        ...snapshot.path,
        {
          key: "claim#0",
          kind: "tx",
          state: { hash, history: [], since: 1, status: "pending" },
          stepId: "claim",
        },
      ],
      status: "running",
    } as unknown as FlowSnapshot;
    const screen = await render(<EarnWithdrawFlowDrawer entry={entry} />);
    await vi.waitFor(() => screen.getByText("You will withdraw").element());

    expect(screen.getByText("Ready to withdraw").query()).toBeNull();
  });

  it("shows the mode-changed text when the mode of the vault changed", async function () {
    mocked.snapshot = {
      ...createSnapshot({ claimableAt: now, gate: false }),
      current: "request#0",
      path: [
        {
          key: "request#0",
          kind: "tx",
          state: {
            error: new Error(withdrawModeChanged),
            phase: "prepare",
            status: "failed",
          },
          stepId: "request",
        },
      ],
      retry: "resend",
      status: "paused",
    } as unknown as FlowSnapshot;
    const screen = await render(<EarnWithdrawFlowDrawer entry={entry} />);

    const text = await vi.waitFor(() =>
      screen
        .getByText(
          "The withdrawal mode of this pool changed. Close this window and withdraw again.",
        )
        .element(),
    );

    expect(text).toBeVisible();
  });

  it("disables the Withdraw button when the user is geo-restricted", async function () {
    setGeoRestricted(true);
    mocked.snapshot = createSnapshot({ claimableAt: now - 1 });
    const { withdrawButton } = await renderDrawer();

    expect(withdrawButton.element()).toBeDisabled();
  });

  it("does not show the Withdraw button when the request reaches the cooldown in an open drawer", async function () {
    mocked.snapshot = createSnapshot({ claimableAt: now + 2, gate: false });
    const screen = await render(<EarnWithdrawFlowDrawer entry={entry} />);
    await vi.waitFor(() =>
      screen.getByText("You are requesting to withdraw").element(),
    );

    mocked.snapshot = createSnapshot({ claimableAt: now + 2 });
    await screen.rerender(<EarnWithdrawFlowDrawer entry={entry} />);

    expect(screen.getByText("You will withdraw").element()).toBeTruthy();
    expect(
      screen.getByRole("button", { exact: true, name: "Withdraw" }).query(),
    ).toBeNull();
  });
});
