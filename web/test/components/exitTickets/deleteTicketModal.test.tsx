import type { FlowSnapshot } from "@vetro-protocol/tx-flow";
import type { FlowEntry } from "flows/meta";
import type { ReactNode } from "react";
import type { TokenWithGateway } from "types";
import { zeroAddress, zeroHash } from "viem";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";

import { DeleteTicketModal } from "../../../src/pages/earn/components/exitTickets/deleteTicketModal";
import type { ExitTicket } from "../../../src/pages/earn/types";

const mocked = vi.hoisted(() => ({
  retry: vi.fn(),
  runFlow: vi.fn(),
  snapshot: undefined as Partial<FlowSnapshot> | undefined,
}));

vi.mock("components/requireWalletConnected", () => ({
  RequireWalletConnected: ({ children }: { children: ReactNode }) => children,
}));

vi.mock("components/flows/useFlowNotices", () => ({
  useFlowNotices: () => ({}),
}));

vi.mock("hooks/useEthereumClient", () => ({
  useEthereumClient: () => ({}),
}));

vi.mock("hooks/useEthereumWalletClient", () => ({
  useEthereumWalletClient: () => ({ data: {} }),
}));

vi.mock("hooks/useFlowCommand", () => ({
  useFlowCommand: () => ({ mutate: mocked.retry }),
}));

vi.mock("hooks/useStartFlow", () => ({
  useStartFlow: () => ({ mutate: mocked.runFlow }),
}));

vi.mock("stores/flowStore", () => ({
  useFlowSnapshot: () => mocked.snapshot,
}));

const stakingVaultAddress = "0x1111111111111111111111111111111111111111";

const ticket = {
  assets: "1230000",
  cancelTxHash: null,
  claimableAt: "0",
  claimTxHash: null,
  owner: zeroAddress,
  requestId: "7",
  requestTxHash: zeroHash,
  shares: "1",
  stakingVaultAddress,
} satisfies ExitTicket;

const token = {
  address: zeroAddress,
  chainId: 1,
  decimals: 6,
  gatewayAddress: zeroAddress,
  logoURI: "",
  name: "Test token",
  symbol: "TEST",
} satisfies TokenWithGateway;

function setGeoRestricted(restricted: boolean) {
  document.cookie = `geo-restricted=${restricted ? "1" : "0"}; path=/`;
}

async function renderModal(flowId?: string) {
  const onClose = vi.fn();
  const screen = await render(
    <DeleteTicketModal
      flowId={flowId}
      onClose={onClose}
      peggedToken={token}
      ticket={ticket}
    />,
  );
  return {
    cancelButton: screen.getByRole("button", { exact: true, name: "Cancel" }),
    onClose,
    screen,
  };
}

describe("DeleteTicketModal", function () {
  beforeEach(function () {
    mocked.snapshot = undefined;
    vi.clearAllMocks();
  });

  afterEach(function () {
    setGeoRestricted(false);
  });

  it("starts the delete flow with the vault and the request id of the ticket", async function () {
    const { screen } = await renderModal();

    await screen.getByRole("button", { exact: true, name: "Delete" }).click();

    expect(mocked.runFlow).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        input: { address: stakingVaultAddress, requestId: 7n },
        meta: expect.objectContaining({
          peggedToken: token,
          ticket,
          type: "earn.cancel-withdraw",
        }),
      }),
    );
  });

  it("supersedes a paused claim of the ticket only", async function () {
    const claimOf = (requestIds: bigint[]) =>
      ({
        flow: {
          getSnapshot: () => ({
            input: {
              withdrawals: [{ address: stakingVaultAddress, requestIds }],
            },
          }),
        },
        meta: { type: "earn.claim-all" },
      }) as unknown as FlowEntry;
    const { screen } = await renderModal();

    await screen.getByRole("button", { exact: true, name: "Delete" }).click();

    const { supersedes } = mocked.runFlow.mock.calls[0]![0];
    expect([supersedes(claimOf([7n])), supersedes(claimOf([8n]))]).toEqual([
      true,
      false,
    ]);
  });

  it("disables both buttons while the delete runs", async function () {
    mocked.snapshot = { status: "running" };
    const { cancelButton, screen } = await renderModal("flow");

    await expect
      .element(screen.getByRole("button", { name: "Deleting..." }))
      .toBeDisabled();
    await expect.element(cancelButton).toBeDisabled();
  });

  it("shows Retry when the delete is paused and retries the flow on click", async function () {
    mocked.snapshot = { status: "paused" };
    const { screen } = await renderModal("flow");

    await expect
      .element(
        screen.getByText(
          "The exit ticket was not deleted. Your funds are still in cooldown.",
        ),
      )
      .toBeVisible();
    await screen.getByRole("button", { exact: true, name: "Retry" }).click();

    expect(mocked.retry).toHaveBeenCalledExactlyOnceWith("flow");
    expect(mocked.runFlow).not.toHaveBeenCalled();
  });

  it("closes when the delete succeeds", async function () {
    mocked.snapshot = { status: "succeeded" };
    const { onClose } = await renderModal("flow");

    expect(onClose).toHaveBeenCalledOnce();
  });

  it("disables Delete when the user is geo-restricted", async function () {
    setGeoRestricted(true);
    const { screen } = await renderModal();

    await expect
      .element(screen.getByRole("button", { exact: true, name: "Delete" }))
      .toBeDisabled();
  });
});
