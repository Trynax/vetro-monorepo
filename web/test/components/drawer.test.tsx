import { type ReactNode, act, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { Drawer } from "../../src/components/base/drawer";
import { Modal } from "../../src/components/base/modal";

import { moveMouseAway } from "./mouse";
import { endTransition, waitForClosed, waitForOpen } from "./transitions";

const walletModal = vi.hoisted(() => ({ isOpen: false }));

vi.mock("@rainbow-me/rainbowkit", () => ({
  useAccountModal: () => ({ accountModalOpen: walletModal.isOpen }),
  useChainModal: () => ({ chainModalOpen: false }),
  useConnectModal: () => ({ connectModalOpen: false }),
}));

type DrawerTreeProps = {
  onClose: VoidFunction;
  requestClose?: boolean;
};

const DrawerTree = ({ onClose, requestClose }: DrawerTreeProps) => (
  <>
    <button type="button">Outside</button>
    <Drawer onClose={onClose} requestClose={requestClose} title="Settings">
      <button type="button">Inside</button>
    </Drawer>
  </>
);

function DrawerWithModal({ onClose }: { onClose: VoidFunction }) {
  const [isModalOpen, setIsModalOpen] = useState(false);
  return (
    <Drawer onClose={onClose} title="Settings">
      <button onClick={() => setIsModalOpen(true)} type="button">
        Open modal
      </button>
      {isModalOpen && (
        <Modal ariaLabel="Confirm" onClose={() => setIsModalOpen(false)}>
          {() => <p>Modal content</p>}
        </Modal>
      )}
    </Drawer>
  );
}

async function renderDrawer(ui: ReactNode) {
  const screen = await render(ui);
  const drawer = screen.getByRole("dialog", { name: "Settings" });
  await waitForOpen(drawer);
  return { drawer, screen };
}

async function renderDrawerWithModal() {
  const onClose = vi.fn();
  const { drawer, screen } = await renderDrawer(
    <DrawerWithModal onClose={onClose} />,
  );
  await screen.getByRole("button", { name: "Open modal" }).click();
  const modal = screen.getByRole("dialog", { name: "Confirm" });
  await waitForOpen(modal);
  return { drawer, modal, onClose, screen };
}

describe("Drawer", function () {
  it("renders a modal dialog outside its parent, named by its title", async function () {
    const screen = await render(
      <div data-testid="parent">
        <Drawer onClose={vi.fn()} title="Settings">
          <p>Content</p>
        </Drawer>
      </div>,
    );
    const drawer = screen.getByRole("dialog", { name: "Settings" });

    await expect.element(drawer).toHaveAttribute("aria-modal", "true");
    await expect
      .element(drawer.getByRole("heading", { name: "Settings" }))
      .toBeVisible();
    await expect.element(drawer.getByText("Content")).toBeInTheDocument();
    await expect
      .element(screen.getByTestId("parent"))
      .not.toContainElement(drawer.element());
  });

  it("names the dialog by ariaLabel", async function () {
    const screen = await render(
      <Drawer ariaLabel="Wallet" onClose={vi.fn()}>
        <p>Content</p>
      </Drawer>,
    );

    const drawer = screen.getByRole("dialog", { name: "Wallet" });
    await expect.element(drawer).toBeInTheDocument();
    await expect
      .element(drawer.getByRole("button", { name: "Close" }))
      .toBeVisible();
  });

  it("calls onClose after the exit transition when the parent requests close", async function () {
    const onClose = vi.fn();
    const { drawer, screen } = await renderDrawer(
      <DrawerTree onClose={onClose} />,
    );

    await screen.rerender(<DrawerTree onClose={onClose} requestClose />);
    await waitForClosed(drawer);

    expect(onClose).not.toHaveBeenCalled();
    endTransition(drawer.element());
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("closes on Escape", async function () {
    const onClose = vi.fn();
    const { drawer, screen } = await renderDrawer(
      <DrawerTree onClose={onClose} />,
    );

    await userEvent.keyboard("{Escape}");
    await waitForClosed(drawer);
    endTransition(screen.getByRole("button", { name: "Inside" }).element());
    expect(onClose).not.toHaveBeenCalled();

    endTransition(drawer.element());
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("closes with the close button after the exit transition", async function () {
    const onClose = vi.fn();
    const { drawer } = await renderDrawer(<DrawerTree onClose={onClose} />);

    await drawer.getByRole("button", { name: "Close" }).click();
    await waitForClosed(drawer);

    expect(onClose).not.toHaveBeenCalled();
    endTransition(drawer.element());
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("closes on a click outside the drawer, but not on a click inside", async function () {
    const onClose = vi.fn();
    const { drawer, screen } = await renderDrawer(
      <DrawerTree onClose={onClose} />,
    );

    await screen.getByRole("button", { name: "Inside" }).click();
    endTransition(drawer.element());
    expect(onClose).not.toHaveBeenCalled();

    await screen.getByRole("button", { name: "Outside" }).click();
    await waitForClosed(drawer);
    endTransition(drawer.element());
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("stays open on a click inside a modal opened from it", async function () {
    const { drawer, modal, onClose, screen } = await renderDrawerWithModal();

    await screen.getByText("Modal content").click();
    endTransition(modal.element());
    endTransition(drawer.element());

    await expect.element(modal).toBeInTheDocument();
    await expect.element(drawer).toHaveAttribute("data-state", "open");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("closes on Escape again after a modal opened from it closes", async function () {
    const { drawer, modal, onClose } = await renderDrawerWithModal();

    await userEvent.keyboard("{Escape}");
    await waitForClosed(modal);
    endTransition(modal.element());
    await expect.element(modal).not.toBeInTheDocument();
    await expect.element(drawer).toHaveAttribute("data-state", "open");
    expect(onClose).not.toHaveBeenCalled();

    await userEvent.keyboard("{Escape}");
    await waitForClosed(drawer);
    endTransition(drawer.element());
    expect(onClose).toHaveBeenCalledOnce();
  });
});

type SuccessTreeProps = {
  onClose: VoidFunction;
  showRetry?: boolean;
  success?: boolean;
};

const SuccessTree = ({
  onClose,
  showRetry = true,
  success = false,
}: SuccessTreeProps) => (
  <>
    <Drawer onClose={onClose} success={success} title="Settings">
      {showRetry && <button type="button">Retry</button>}
    </Drawer>
    <button style={{ bottom: 0, position: "fixed", right: 0 }} type="button">
      Outside
    </button>
  </>
);

const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms));

async function tabTo(element: Element) {
  for (let i = 0; i < 5 && document.activeElement !== element; i++) {
    await userEvent.tab();
  }
  expect(document.activeElement).toBe(element);
}

async function renderSuccessDrawer() {
  const onClose = vi.fn();
  const { drawer, screen } = await renderDrawer(
    <SuccessTree onClose={onClose} />,
  );
  return {
    drawer,
    onClose,
    outside: screen.getByRole("button", { name: "Outside" }),
    retry: screen.getByRole("button", { name: "Retry" }),
    screen,
    succeed: (props: { showRetry?: boolean } = {}) =>
      screen.rerender(<SuccessTree onClose={onClose} success {...props} />),
  };
}

describe("Drawer close on success", function () {
  beforeEach(async function () {
    await moveMouseAway();
    vi.useFakeTimers({ toFake: ["Date", "clearTimeout", "setTimeout"] });
  });

  afterEach(function () {
    walletModal.isOpen = false;
    vi.useRealTimers();
  });

  it("pauses while the pointer is on the drawer, then continues with the remaining time", async function () {
    const { drawer, outside, succeed } = await renderSuccessDrawer();
    await succeed();
    advance(2_000);

    await drawer.getByRole("heading", { name: "Settings" }).hover();
    advance(10_000);
    expect(drawer.element()).toHaveAttribute("data-state", "open");

    await outside.hover();
    advance(999);
    expect(drawer.element()).toHaveAttribute("data-state", "open");
    advance(1);
    expect(drawer.element()).toHaveAttribute("data-state", "closed");
  });

  it("pauses while the drawer has keyboard focus, then continues with the remaining time", async function () {
    const { drawer, outside, retry, succeed } = await renderSuccessDrawer();
    await succeed();
    advance(2_000);

    await tabTo(retry.element());
    advance(10_000);
    expect(drawer.element()).toHaveAttribute("data-state", "open");

    act(() => (outside.element() as HTMLElement).focus());
    advance(999);
    expect(drawer.element()).toHaveAttribute("data-state", "open");
    advance(1);
    expect(drawer.element()).toHaveAttribute("data-state", "closed");
  });

  it("closes when the focused element is removed after the success", async function () {
    const { drawer, retry, succeed } = await renderSuccessDrawer();
    await tabTo(retry.element());
    await succeed();

    await succeed({ showRetry: false });
    advance(3_000);
    expect(drawer.element()).toHaveAttribute("data-state", "closed");
  });

  it("closes while a wallet modal is open", async function () {
    walletModal.isOpen = true;
    const { drawer, succeed } = await renderSuccessDrawer();

    await succeed();
    advance(3_000);
    expect(drawer.element()).toHaveAttribute("data-state", "closed");
  });

  it("does not pause for the focus that a mouse click leaves", async function () {
    const { drawer, outside, retry, succeed } = await renderSuccessDrawer();
    await succeed();
    await retry.click();
    await outside.hover();
    expect(document.activeElement).toBe(retry.element());

    advance(3_000);
    expect(drawer.element()).toHaveAttribute("data-state", "closed");
  });
});
