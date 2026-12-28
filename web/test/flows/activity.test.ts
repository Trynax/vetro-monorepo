import { oftAbi } from "@vetro-protocol/bridge";
import { EventEmitter } from "events";
import i18next from "i18next";
import {
  encodeAbiParameters,
  encodeEventTopics,
  erc20Abi,
  padHex,
  type TransactionReceipt,
} from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { getBridgeActivityText } from "../../src/components/bridgeForm/bridgeActivity";
import {
  getClaimActivityText,
  getStakeActivityText,
  getSwapActivity,
} from "../../src/components/swapForm/swapActivity";
import { trackSteps } from "../../src/flows/effects/activity";
import type { FlowEntry, TrackedStep } from "../../src/flows/meta";
import { addActivity, updateActivity } from "../../src/stores/activityStore";

vi.mock("../../src/stores/activityStore", () => ({
  addActivity: vi.fn(),
  updateActivity: vi.fn(),
}));
vi.mock("../../src/utils/date", () => ({ unixNowTimestamp: () => 1234 }));
vi.mock("providers/web3Provider", () => ({ config: {} }));
vi.mock("i18next", () => ({
  default: {
    t: (key: string, params: object) => `${key} ${JSON.stringify(params)}`,
  },
}));

const account = "0x00000000000000000000000000000000000000aa";
const hashA = `0x${"a".repeat(64)}` as const;
const hashB = `0x${"b".repeat(64)}` as const;
const activity = { page: "swap" as const, text: "Swap 1 USDC", title: "Swap" };

const track = function (
  tracked: TrackedStep[],
  path: { state: object; stepId: string }[] = [],
  { meta, snapshot }: { meta?: object; snapshot?: object } = {},
) {
  const emitter = new EventEmitter();
  const flow = {
    getSnapshot: () => ({ account, chainId: 43111, path, ...snapshot }),
    on(event: string, listener: (...args: unknown[]) => void) {
      emitter.on(event, listener);
      return flow;
    },
  };
  const showToast = vi.fn();
  trackSteps({
    entry: { flow, meta: { ...meta, tracked } } as unknown as FlowEntry,
    showToast,
  });
  return {
    emit: (event: string, ...args: unknown[]) => emitter.emit(event, ...args),
    showToast,
  };
};

const trackDeposit = () => track([{ activity, stepId: "deposit" }]);

beforeEach(function () {
  vi.clearAllMocks();
});

describe("trackSteps: activity", function () {
  it("adds a pending activity at the signature and completes it on success", function () {
    const { emit } = trackDeposit();
    emit("user-signed-approve", hashB);
    expect(addActivity).not.toHaveBeenCalled();
    emit("user-signed-deposit", hashA);
    expect(addActivity).toHaveBeenCalledExactlyOnceWith(account, {
      chainId: 43111,
      date: 1234,
      page: "swap",
      status: "pending",
      text: "Swap 1 USDC",
      title: "Swap",
      txHash: hashA,
    });
    emit("deposit-transaction-succeeded", {});
    expect(updateActivity).toHaveBeenCalledExactlyOnceWith({
      address: account,
      txHash: hashA,
      updates: { status: "completed" },
    });
  });

  it("moves the activity to the new hash on a speed up and completes the new hash", function () {
    const { emit } = trackDeposit();
    emit("user-signed-deposit", hashA);
    emit("deposit-transaction-repriced", hashB, hashA);
    emit("deposit-transaction-succeeded", {});
    expect(vi.mocked(updateActivity).mock.calls).toEqual([
      [{ address: account, txHash: hashA, updates: { txHash: hashB } }],
      [{ address: account, txHash: hashB, updates: { status: "completed" } }],
    ]);
  });

  it.each([
    "deposit-transaction-reverted",
    "deposit-transaction-cancelled",
    "deposit-transaction-replaced",
    "deposit-transaction-lost",
  ])("marks the activity failed on %s", function (event) {
    const { emit } = trackDeposit();
    emit("user-signed-deposit", hashA);
    emit(event, {});
    expect(updateActivity).toHaveBeenCalledExactlyOnceWith({
      address: account,
      txHash: hashA,
      updates: { status: "failed" },
    });
  });

  it.each([
    ["deposit-transaction-succeeded", "completed"],
    ["deposit-transaction-replaced", "failed"],
  ])(
    "updates the activity of a transaction that was pending before a reload on %s",
    function (event, status) {
      const { emit } = track(
        [{ activity, stepId: "deposit" }],
        [
          { state: { hash: hashB, status: "succeeded" }, stepId: "approve" },
          { state: { hash: hashA, status: "pending" }, stepId: "deposit" },
        ],
      );
      emit(event, {});
      expect(addActivity).not.toHaveBeenCalled();
      expect(updateActivity).toHaveBeenCalledExactlyOnceWith({
        address: account,
        txHash: hashA,
        updates: { status },
      });
    },
  );

  it("adds a new activity for the signature of a retry", function () {
    const { emit } = trackDeposit();
    emit("user-signed-deposit", hashA);
    emit("deposit-transaction-reverted", {});
    emit("user-signed-deposit", hashB);
    emit("deposit-transaction-succeeded", {});
    expect(
      vi.mocked(addActivity).mock.calls.map(([, added]) => added.txHash),
    ).toEqual([hashA, hashB]);
    expect(vi.mocked(updateActivity).mock.calls.at(-1)).toEqual([
      { address: account, txHash: hashB, updates: { status: "completed" } },
    ]);
  });
});

describe("trackSteps: toast", function () {
  it("shows the toast only when the transaction of its step succeeds", function () {
    const toast = { description: "d", title: "t" };
    const { emit, showToast } = track([
      { activity, stepId: "approve" },
      { activity, stepId: "deposit", toast },
    ]);
    emit("approve-transaction-succeeded", {});
    expect(showToast).not.toHaveBeenCalled();
    emit("deposit-transaction-succeeded", {});
    expect(showToast).toHaveBeenCalledExactlyOnceWith(toast);
  });

  it("tracks each step of the meta with its own activity", function () {
    const stake = { page: "earn" as const, text: "Stake", title: "Earn" };
    const { emit } = track([
      { activity, stepId: "deposit" },
      { activity: stake, stepId: "stake" },
    ]);
    emit("user-signed-deposit", hashA);
    emit("user-signed-stake", hashB);
    expect(
      vi
        .mocked(addActivity)
        .mock.calls.map(([, added]) => [added.page, added.txHash]),
    ).toEqual([
      ["swap", hashA],
      ["earn", hashB],
    ]);
  });
});

describe("trackSteps: received amount", function () {
  const usdc = "0x0000000000000000000000000000000000000003";
  const vusd = "0x0000000000000000000000000000000000000005";
  const fromToken = { address: usdc, decimals: 6, symbol: "USDC" };
  const toToken = { address: vusd, decimals: 18, symbol: "VUSD" };
  const storedToast = { description: "100 VUSD", title: "Swap" };

  const receiptOf = (token: string, value: bigint) =>
    ({
      logs: [
        {
          address: token,
          data: encodeAbiParameters([{ type: "uint256" }], [value]),
          topics: encodeEventTopics({
            abi: erc20Abi,
            args: { from: token as `0x${string}`, to: account },
            eventName: "Transfer",
          }),
        },
      ],
    }) as unknown as TransactionReceipt;

  const amounts = {
    fromAmount: "100",
    fromToken,
    t: i18next.t,
    toAmount: "90",
    toToken,
  } as unknown as Parameters<typeof getSwapActivity>[0];

  const trackSwap = (type: string, stepId: string, meta: object = {}) =>
    track([{ activity, stepId, toast: storedToast }], [], {
      meta: { fromAmount: "100", fromToken, toToken, type, ...meta },
      snapshot: { input: { receiver: account } },
    });

  it.each([
    ["gateway.deposit", "deposit", vusd],
    ["gateway.redeem", "redeem", vusd],
  ])(
    "builds the texts of a %s from the received amount",
    function (type, stepId, token) {
      const { emit, showToast } = trackSwap(type, stepId, { source: "form" });
      emit(`user-signed-${stepId}`, hashA);
      emit(
        `${stepId}-transaction-succeeded`,
        receiptOf(token, 90n * 10n ** 18n),
      );
      const expected = getSwapActivity(amounts);
      expect(updateActivity).toHaveBeenCalledExactlyOnceWith({
        address: account,
        txHash: hashA,
        updates: { status: "completed", text: expected.activity.text },
      });
      expect(showToast).toHaveBeenCalledExactlyOnceWith(expected.toast);
    },
  );

  it("builds the claim text of a redeem from the queue from the received amount", function () {
    const { emit } = trackSwap("gateway.redeem", "redeem", { source: "queue" });
    emit("user-signed-redeem", hashA);
    emit("redeem-transaction-succeeded", receiptOf(vusd, 90n * 10n ** 18n));
    expect(updateActivity).toHaveBeenCalledExactlyOnceWith({
      address: account,
      txHash: hashA,
      updates: { status: "completed", text: getClaimActivityText(amounts) },
    });
  });

  it("builds the stake text from the minted assets", function () {
    const { emit } = track([{ activity, stepId: "stake" }], [], {
      meta: { fromAmount: "100", fromToken, toToken, type: "gateway.deposit" },
      snapshot: {
        input: { receiver: account },
        results: { stake: { assets: 90n * 10n ** 18n } },
      },
    });
    emit("user-signed-stake", hashA);
    emit("stake-transaction-succeeded", { logs: [] });
    expect(updateActivity).toHaveBeenCalledExactlyOnceWith({
      address: account,
      txHash: hashA,
      updates: {
        status: "completed",
        text: getStakeActivityText({
          amount: "90",
          t: i18next.t,
          token: toToken as unknown as Parameters<
            typeof getStakeActivityText
          >[0]["token"],
        }),
      },
    });
  });

  it("builds the bridge text from the received amount and keeps the saved toast", function () {
    const oft = "0x0000000000000000000000000000000000000008";
    const { emit, showToast } = track(
      [{ activity, stepId: "send", toast: storedToast }],
      [],
      {
        meta: { fromToken: toToken, type: "bridge.send" },
        snapshot: { input: { address: oft } },
      },
    );
    emit("user-signed-send", hashA);
    emit("send-transaction-succeeded", {
      logs: [
        {
          address: oft,
          data: encodeAbiParameters(
            [{ type: "uint32" }, { type: "uint256" }, { type: "uint256" }],
            [30329, 100n * 10n ** 18n, 90n * 10n ** 18n],
          ),
          topics: encodeEventTopics({
            abi: oftAbi,
            args: { fromAddress: account, guid: padHex("0x1", { size: 32 }) },
            eventName: "OFTSent",
          }),
        },
      ],
    });
    expect(updateActivity).toHaveBeenCalledExactlyOnceWith({
      address: account,
      txHash: hashA,
      updates: {
        status: "completed",
        text: getBridgeActivityText({
          amount: "90",
          symbol: "VUSD",
          t: i18next.t,
        }),
      },
    });
    expect(showToast).toHaveBeenCalledExactlyOnceWith(storedToast);
  });

  it("keeps the saved texts when the receipt has no transfer to the receiver", function () {
    const { emit, showToast } = trackSwap("gateway.deposit", "deposit");
    emit("user-signed-deposit", hashA);
    emit("deposit-transaction-succeeded", receiptOf(usdc, 1n));
    expect(updateActivity).toHaveBeenCalledExactlyOnceWith({
      address: account,
      txHash: hashA,
      updates: { status: "completed" },
    });
    expect(showToast).toHaveBeenCalledExactlyOnceWith(storedToast);
  });
});

describe("trackSteps: claim of several vaults", function () {
  const vault = "0x0000000000000000000000000000000000000006";
  const otherVault = "0x0000000000000000000000000000000000000007";
  const claimText = (amount: string, symbol: string) =>
    `pages.earn.activity.claim-withdraw-text ${JSON.stringify({ amount, symbol })}`;

  it("adds one activity for each vault, with the text of that vault, also when the receipt is not sent to the vault", function () {
    const path: { key: string; state: object; stepId: string }[] = [];
    const { emit } = track(
      [{ activity: { ...activity, page: "earn" }, stepId: "claim" }],
      path as never,
      {
        meta: {
          source: "all",
          type: "earn.claim-all",
          vaults: [
            {
              amount: 15n * 10n ** 17n,
              peggedToken: { decimals: 18, symbol: "VUSD" },
              stakingVaultAddress: vault,
            },
            {
              amount: 25n * 10n ** 6n,
              peggedToken: { decimals: 8, symbol: "vetBTC" },
              stakingVaultAddress: otherVault,
            },
          ],
        },
      },
    );
    path.push({
      key: "claim#0",
      state: { status: "signing" },
      stepId: "claim",
    });
    emit("user-signed-claim", hashA);
    const claimReceipt = { logs: [], to: account, transactionHash: hashA };
    path[0].state = { receipt: claimReceipt, status: "succeeded" };
    emit("claim-transaction-succeeded", claimReceipt);
    path.push({
      key: "claim#1",
      state: { status: "signing" },
      stepId: "claim",
    });
    emit("user-signed-claim", hashB);
    expect(
      vi.mocked(addActivity).mock.calls.map(([, item]) => item.text),
    ).toEqual([claimText("1.5", "VUSD"), claimText("0.25", "vetBTC")]);
    expect(updateActivity).toHaveBeenCalledExactlyOnceWith({
      address: account,
      txHash: hashA,
      updates: { status: "completed", text: claimText("1.5", "VUSD") },
    });
  });
});
