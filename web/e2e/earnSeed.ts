import { TEST_ADDRESS } from "@hemilabs/anvil-fork-setup/utils";
import { type Page, expect } from "@playwright/test";
import { stakingVaultAbi } from "@vetro-protocol/earn";
import { type Address, parseEventLogs } from "viem";
import { waitForTransactionReceipt, writeContract } from "viem/actions";
import { approve } from "viem-erc20/actions";

import { fastForwardTime } from "../scripts/fastForwardTime.ts";

import { ANVIL_URL, createTestWalletClient } from "./anvil";

export async function openVusdPoolDetails(page: Page) {
  await page.goto("/earn");

  // The mock wallet auto-connects silently via EIP-6963 (see fixtures/wallet),
  // so just wait for the header button to switch from "Connect wallet" to the
  // 0x… short address — don't open the RainbowKit connect modal.
  await expect(
    page.getByRole("button", { name: /^0x[a-f0-9]{4}/i }),
  ).toBeVisible({ timeout: 30_000 });

  const vusdPool = page
    .locator("div")
    .filter({ has: page.getByText("VUSD", { exact: true }) })
    .filter({ has: page.getByRole("link", { name: "Pool details" }) })
    .last();
  await vusdPool.getByRole("link", { name: "Pool details" }).click();

  await expect(
    page.getByRole("heading", { level: 1, name: /variable yield/i }),
  ).toBeVisible();
}

// Give the test account a real staked position by actually depositing the
// vault's pegged token (approve + deposit) as the test account, signing directly
// against Anvil rather than through the browser mock wallet.
export async function stake({
  assets,
  token,
  vaultAddress,
}: {
  assets: bigint;
  token: Address;
  vaultAddress: Address;
}) {
  const walletClient = createTestWalletClient();

  const approvalHash = await approve(walletClient, {
    address: token,
    amount: assets,
    spender: vaultAddress,
  });
  await waitForTransactionReceipt(walletClient, { hash: approvalHash });

  const depositHash = await writeContract(walletClient, {
    abi: stakingVaultAbi,
    address: vaultAddress,
    args: [assets, TEST_ADDRESS],
    functionName: "deposit",
  });
  const receipt = await waitForTransactionReceipt(walletClient, {
    hash: depositHash,
  });
  expect(receipt.status).toBe("success");
}

// Queue an exit ticket for the test account without going through the UI: the
// request → cooldown flow is already covered by the two-step test in
// earn.spec.ts, so this signs the request straight against Anvil and returns
// the WithdrawRequested args the exit-tickets API would have indexed.
export async function requestWithdraw({
  assets,
  vaultAddress,
}: {
  assets: bigint;
  vaultAddress: Address;
}) {
  const walletClient = createTestWalletClient();

  // One block after the deposit, the gas estimate still sees a zero yield drip
  // while the mined tx sees a non-zero one — the request then runs out of gas.
  // Forwarding the clock puts both on the same side of the drip.
  await fastForwardTime({ forkUrl: ANVIL_URL, seconds: 60 });

  const requestHash = await writeContract(walletClient, {
    abi: stakingVaultAbi,
    address: vaultAddress,
    args: [assets, TEST_ADDRESS],
    functionName: "requestWithdraw",
  });
  const receipt = await waitForTransactionReceipt(walletClient, {
    hash: requestHash,
  });
  expect(receipt.status).toBe("success");

  const requestLogs = parseEventLogs({
    abi: stakingVaultAbi,
    args: { owner: TEST_ADDRESS },
    eventName: "WithdrawRequested",
    logs: receipt.logs,
  });
  expect(requestLogs).toHaveLength(1);

  return {
    ...requestLogs[0].args,
    requestTxHash: receipt.transactionHash,
  };
}

// The status of each flow that the app saved for the test account.
export const readSavedFlowStatuses = (page: Page) =>
  page.evaluate(function (key) {
    const records = JSON.parse(localStorage.getItem(key) ?? "{}") as Record<
      string,
      { snapshot: { status: string } }
    >;
    return Object.values(records).map(({ snapshot }) => snapshot.status);
  }, `vetro:tx-flows:${TEST_ADDRESS.toLowerCase()}`);
