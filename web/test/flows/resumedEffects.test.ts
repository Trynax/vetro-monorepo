import { allowanceQueryKey } from "@hemilabs/react-hooks/useAllowance";
import { tokenBalanceQueryKey } from "@hemilabs/react-hooks/useTokenBalance";
import { QueryClient, type QueryKey } from "@tanstack/react-query";
import { oftAbi } from "@vetro-protocol/bridge";
import { stakingVaultAbi } from "@vetro-protocol/earn";
import { EventEmitter } from "events";
import {
  encodeAbiParameters,
  encodeEventTopics,
  getAddress,
  type TransactionReceipt,
} from "viem";
import { describe, expect, it, vi } from "vitest";
import { getBalanceQueryKey } from "wagmi/query";

import { bridgeSendListeners } from "../../src/flows/effects/bridgeSend";
import { cancelRedeemRequestListeners } from "../../src/flows/effects/cancelRedeemRequest";
import { depositListeners } from "../../src/flows/effects/deposit";
import { earnCancelWithdrawListeners } from "../../src/flows/effects/earnCancelWithdraw";
import { earnClaimAllListeners } from "../../src/flows/effects/earnClaimAll";
import { earnDepositListeners } from "../../src/flows/effects/earnDeposit";
import { earnWithdrawListeners } from "../../src/flows/effects/earnWithdraw";
import { redeemListeners } from "../../src/flows/effects/redeem";
import { requestRedeemListeners } from "../../src/flows/effects/requestRedeem";
import {
  type FlowListenerParams,
  getRedeemRequestKeys,
  trackNativeBalance,
} from "../../src/flows/effects/shared";
import type { FlowEntry } from "../../src/flows/meta";
import { costBasisQueryKey } from "../../src/hooks/useCostBasis";
import { previewBridgeQueryKey } from "../../src/hooks/usePreviewBridge";
import { stakedBalanceQueryKey } from "../../src/hooks/useStakedBalance";
import { mainnet } from "../../src/networks/mainnet";
import { canInstantWithdrawQueryKey } from "../../src/pages/earn/hooks/useCanInstantWithdraw";
import { exitTicketsQueryKey } from "../../src/pages/earn/hooks/useExitTickets";
import type { ExitTicket } from "../../src/pages/earn/types";

vi.mock("i18next", () => ({
  default: {
    t: (key: string, params?: object) =>
      params ? `${key} ${JSON.stringify(params)}` : key,
  },
}));

const account = "0x00000000000000000000000000000000000000aa";
const gateway = "0x0000000000000000000000000000000000000001";
const usdc = "0x0000000000000000000000000000000000000003";
const peggedToken = "0x0000000000000000000000000000000000000005";
const vaultAddress = "0x0000000000000000000000000000000000000006";

const receipt = {
  effectiveGasPrice: 2n,
  from: account,
  gasUsed: 50n,
  logs: [],
  status: "success",
} as unknown as TransactionReceipt;

const balanceKey = (token: string) =>
  tokenBalanceQueryKey(
    { address: token as `0x${string}`, chainId: mainnet.id },
    account,
  );

const requestKeys = getRedeemRequestKeys({
  account,
  gatewayAddress: gateway,
  peggedToken,
});

const stakedKey = stakedBalanceQueryKey({
  account,
  chainId: mainnet.id,
  stakingVaultAddress: vaultAddress,
});

const createEntry = function ({
  input,
  meta,
  path = [],
  results = {},
  resumed,
}: {
  input: object;
  meta: object;
  path?: object[];
  results?: object;
  resumed: boolean;
}) {
  const flow = Object.assign(new EventEmitter(), {
    getSnapshot: () => ({
      account,
      chainId: mainnet.id,
      input,
      path,
      results,
    }),
  });
  return { flow, meta, resumed } as unknown as FlowEntry;
};

const emitterOf = (entry: FlowEntry) => entry.flow as unknown as EventEmitter;

const listen = function <Entry extends FlowEntry>({
  entry,
  listeners,
  seed,
}: {
  entry: FlowEntry;
  listeners: (params: FlowListenerParams<Entry>) => void;
  seed: [QueryKey, unknown][];
}) {
  const queryClient = new QueryClient();
  seed.forEach(([queryKey, data]) => queryClient.setQueryData(queryKey, data));
  const removeClosedWithdrawals = vi.fn();
  const showToast = vi.fn();
  listeners({
    emitter: entry.flow,
    entry,
    queryClient,
    removeClosedWithdrawals,
    showToast,
  } as unknown as FlowListenerParams<Entry>);
  const read = (queryKey: QueryKey) => queryClient.getQueryData(queryKey);
  const isInvalidated = (queryKey: QueryKey) =>
    queryClient.getQueryState(queryKey)?.isInvalidated;
  return {
    emit: emitterOf(entry).emit.bind(emitterOf(entry)),
    isInvalidated,
    read,
    removeClosedWithdrawals,
    showToast,
  };
};

const depositInput = {
  address: gateway,
  amountIn: 1_000n,
  receiver: account,
  stake: { approve10x: false, peggedToken, vaultAddress },
  tokenIn: usdc,
};

const depositMeta = {
  outputAmount: 990n,
  toToken: {
    address: peggedToken,
    chainId: mainnet.id,
    gatewayAddress: gateway,
  },
};

describe("the deposit effects", function () {
  const mint = (resumed: boolean) =>
    listen({
      entry: createEntry({ input: depositInput, meta: depositMeta, resumed }),
      listeners: depositListeners,
      seed: [
        [balanceKey(usdc), 5_000n],
        [balanceKey(peggedToken), 0n],
      ],
    });

  it("patches the balances when the mint succeeds", function () {
    const { emit, read } = mint(false);
    emit("deposit-transaction-succeeded", receipt);
    expect([read(balanceKey(usdc)), read(balanceKey(peggedToken))]).toEqual([
      4_000n,
      990n,
    ]);
  });

  it("refetches the balances of a resumed mint instead of patching them", function () {
    const { emit, isInvalidated, read } = mint(true);
    emit("deposit-transaction-succeeded", receipt);
    expect([read(balanceKey(usdc)), read(balanceKey(peggedToken))]).toEqual([
      5_000n,
      0n,
    ]);
    expect(isInvalidated(balanceKey(usdc))).toBe(true);
  });

  const stake = (resumed: boolean) =>
    listen({
      entry: createEntry({
        input: depositInput,
        meta: depositMeta,
        path: [{ key: "stake-approve#0", stepId: "stake-approve" }],
        results: { stake: { assets: 500n } },
        resumed,
      }),
      listeners: depositListeners,
      seed: [
        [stakedKey, 1_000n],
        [costBasisQueryKey(account), { [vaultAddress]: 1_000n }],
      ],
    });

  it("patches the staked balance and the cost basis when the stake succeeds", function () {
    const { emit, read } = stake(false);
    emit("stake-transaction-succeeded", receipt);
    expect([read(stakedKey), read(costBasisQueryKey(account))]).toEqual([
      1_500n,
      { [vaultAddress]: 1_500n },
    ]);
  });

  it("keeps the staked balance and the cost basis of a resumed stake", function () {
    const { emit, read } = stake(true);
    emit("stake-transaction-succeeded", receipt);
    expect([read(stakedKey), read(costBasisQueryKey(account))]).toEqual([
      1_000n,
      { [vaultAddress]: 1_000n },
    ]);
  });

  it.each<[boolean, object | undefined]>([
    [false, { [vaultAddress]: 1_500n }],
    [true, undefined],
  ])(
    "keeps the bumped cost basis on settle unless the stake resumed (resumed %s)",
    function (resumed, expected) {
      const { emit, read } = stake(resumed);
      emit("stake-transaction-succeeded", receipt);
      emit("flow-paused");
      expect(read(costBasisQueryKey(account))).toEqual(expected);
    },
  );
});

describe("the redeem effects", function () {
  const redeem = (resumed: boolean) =>
    listen({
      entry: createEntry({
        input: {
          address: gateway,
          peggedToken,
          peggedTokenIn: 200n,
          tokenOut: usdc,
        },
        meta: { outputAmount: 199n },
        results: { approve: { allowance: 0n, mode: "instant" } },
        resumed,
      }),
      listeners: redeemListeners,
      seed: [
        [requestKeys.peggedBalance, 1_000n],
        [balanceKey(usdc), 0n],
      ],
    });

  it.each<[boolean, [bigint, bigint]]>([
    [false, [800n, 199n]],
    [true, [1_000n, 0n]],
  ])(
    "patches the balances of a redeem unless it resumed (resumed %s)",
    function (resumed, expected) {
      const { emit, read } = redeem(resumed);
      emit("redeem-transaction-succeeded", receipt);
      expect([read(requestKeys.peggedBalance), read(balanceKey(usdc))]).toEqual(
        expected,
      );
    },
  );
});

describe("the request redeem effects", function () {
  it.each<[boolean, bigint]>([
    [false, 800n],
    [true, 1_000n],
  ])(
    "patches the pegged balance of a request unless it resumed (resumed %s)",
    function (resumed, expected) {
      const { emit, read } = listen({
        entry: createEntry({
          input: {
            address: gateway,
            peggedToken,
            peggedTokenAmount: 200n,
          },
          meta: {},
          resumed,
        }),
        listeners: requestRedeemListeners,
        seed: [[requestKeys.peggedBalance, 1_000n]],
      });
      emit("request-transaction-succeeded", receipt);
      expect(read(requestKeys.peggedBalance)).toBe(expected);
    },
  );
});

describe("the cancel redeem request effects", function () {
  it.each<[boolean, [bigint, [bigint, bigint]]]>([
    [false, [1_200n, [0n, 0n]]],
    [true, [1_000n, [200n, 9n]]],
  ])(
    "patches the balance and the request of a cancel unless it resumed (resumed %s)",
    function (resumed, expected) {
      const { emit, read } = listen({
        entry: createEntry({
          input: { address: gateway },
          meta: {
            peggedToken: { address: peggedToken, gatewayAddress: gateway },
            redeemableAmount: 200n,
          },
          resumed,
        }),
        listeners: cancelRedeemRequestListeners,
        seed: [
          [requestKeys.peggedBalance, 1_000n],
          [requestKeys.request, [200n, 9n]],
        ],
      });
      emit("cancel-transaction-succeeded", receipt);
      expect([
        read(requestKeys.peggedBalance),
        read(requestKeys.request),
      ]).toEqual(expected);
    },
  );
});

const otherVault = "0x0000000000000000000000000000000000000007";
const otherPeggedToken = "0x0000000000000000000000000000000000000008";
const claimHash = `0x${"c".repeat(64)}` as const;

const createTicket = (
  stakingVaultAddress: `0x${string}`,
  requestId: string,
): ExitTicket => ({
  assets: "1200",
  cancelTxHash: null,
  claimableAt: "100",
  claimTxHash: null,
  owner: account,
  requestId,
  requestTxHash: `0x${"d".repeat(64)}`,
  shares: "1000",
  stakingVaultAddress,
});

const earnMeta = {
  peggedToken: { address: peggedToken },
  shareToken: { address: vaultAddress },
};

const stakeSeed: [QueryKey, unknown][] = [
  [balanceKey(peggedToken), 5_000n],
  [stakedKey, 5_000n],
  [costBasisQueryKey(account), { [vaultAddress]: 5_000n }],
];

const readStake = (read: (queryKey: QueryKey) => unknown) => [
  read(balanceKey(peggedToken)),
  read(stakedKey),
  read(costBasisQueryKey(account)),
];

describe("the earn deposit effects", function () {
  it.each<[boolean, unknown[]]>([
    [false, [3_800n, 6_200n, { [vaultAddress]: 6_200n }]],
    [true, [5_000n, 5_000n, { [vaultAddress]: 5_000n }]],
  ])(
    "patches the pegged balance, the staked balance and the cost basis unless the stake resumed (resumed %s)",
    function (resumed, expected) {
      const { emit, read } = listen({
        entry: createEntry({
          input: {
            address: vaultAddress,
            approveAmount: 1_200n,
            assets: 1_200n,
            peggedToken,
            receiver: account,
          },
          meta: earnMeta,
          resumed,
        }),
        listeners: earnDepositListeners,
        seed: stakeSeed,
      });
      emit("stake-transaction-succeeded", receipt);
      expect(readStake(read)).toEqual(expected);
    },
  );
});

describe("the earn withdraw effects", function () {
  const withdrawInput = {
    address: vaultAddress,
    assets: 1_200n,
    mode: "queued",
    owner: account,
    receiver: account,
  };

  const withdraw = ({
    results = {},
    resumed,
    seed = stakeSeed,
  }: {
    results?: object;
    resumed: boolean;
    seed?: [QueryKey, unknown][];
  }) =>
    listen({
      entry: createEntry({
        input: withdrawInput,
        meta: earnMeta,
        results,
        resumed,
      }),
      listeners: earnWithdrawListeners,
      seed,
    });

  it.each<[boolean, unknown[]]>([
    [false, [6_200n, 3_800n, { [vaultAddress]: 3_800n }]],
    [true, [5_000n, 5_000n, { [vaultAddress]: 5_000n }]],
  ])(
    "patches the pegged balance, the staked balance and the cost basis unless the instant withdrawal resumed (resumed %s)",
    function (resumed, expected) {
      const { emit, read } = withdraw({ resumed });
      emit("withdraw-transaction-succeeded", receipt);
      expect(readStake(read)).toEqual(expected);
    },
  );

  const requestLog = ({
    address = vaultAddress,
    owner = account,
    requestId,
  }: {
    address?: `0x${string}`;
    owner?: `0x${string}`;
    requestId: bigint;
  }) => ({
    address,
    data: encodeAbiParameters(
      [{ type: "uint256" }, { type: "uint256" }, { type: "uint256" }],
      [1_000n, 1_200n, 100n],
    ),
    topics: encodeEventTopics({
      abi: stakingVaultAbi,
      args: { owner, requestId },
      eventName: "WithdrawRequested",
    }),
  });

  // A smart wallet can batch the request with the requests of other vaults
  // and owners.
  const requestReceipt = {
    ...receipt,
    logs: [
      requestLog({ address: otherVault, requestId: 1n }),
      requestLog({ owner: otherVault, requestId: 2n }),
      requestLog({ requestId: 9n }),
    ],
    transactionHash: `0x${"d".repeat(64)}`,
  } as unknown as TransactionReceipt;

  const request = (resumed: boolean) =>
    withdraw({
      resumed,
      seed: [...stakeSeed, [exitTicketsQueryKey(account), []]],
    });

  it("moves the assets from the staked balance to a new exit ticket of the request of the input", function () {
    const { emit, read } = request(false);
    emit("request-transaction-succeeded", requestReceipt);
    expect(readStake(read)).toEqual([
      5_000n,
      3_800n,
      { [vaultAddress]: 3_800n },
    ]);
    expect(read(exitTicketsQueryKey(account))).toEqual([
      { ...createTicket(vaultAddress, "9"), owner: getAddress(account) },
    ]);
  });

  it("keeps the caches of a resumed request", function () {
    const { emit, read } = request(true);
    emit("request-transaction-succeeded", requestReceipt);
    expect(readStake(read)).toEqual([
      5_000n,
      5_000n,
      { [vaultAddress]: 5_000n },
    ]);
    expect(read(exitTicketsQueryKey(account))).toEqual([]);
  });

  it.each([
    [false, false],
    [true, true],
  ])(
    "refetches the exit tickets when the request reaches the cooldown only when it resumed (resumed %s)",
    function (resumed, invalidated) {
      const { emit, isInvalidated } = request(resumed);
      emit("flow-waiting");
      expect(isInvalidated(exitTicketsQueryKey(account))).toBe(invalidated);
    },
  );

  it("refetches only the chain reads when a cancel or a claim of its ticket abandons a resumed flow", function () {
    const { emit, isInvalidated, read } = request(true);
    emit("flow-abandoned");
    expect(isInvalidated(exitTicketsQueryKey(account))).toBe(false);
    expect(isInvalidated(balanceKey(peggedToken))).toBe(true);
    expect(readStake(read)).toEqual([
      5_000n,
      5_000n,
      { [vaultAddress]: 5_000n },
    ]);
  });

  it("refetches the withdraw mode when the flow pauses", function () {
    const modeKey = canInstantWithdrawQueryKey({
      account,
      chainId: mainnet.id,
      stakingVaultAddress: vaultAddress,
    });
    const { emit, isInvalidated } = withdraw({
      resumed: false,
      seed: [[modeKey, true]],
    });
    expect(isInvalidated(modeKey)).toBe(false);
    emit("flow-paused");
    expect(isInvalidated(modeKey)).toBe(true);
  });

  const claimReceipt = {
    ...receipt,
    transactionHash: claimHash,
  } as TransactionReceipt;

  const claim = (resumed: boolean) =>
    withdraw({
      results: { claim: { requestId: 3n } },
      resumed,
      seed: [
        [
          exitTicketsQueryKey(account),
          [createTicket(vaultAddress, "3"), createTicket(otherVault, "3")],
        ],
      ],
    });

  it.each<[string, boolean, boolean, string | null]>([
    ["a claim of this page", false, false, claimHash],
    [
      "a resumed flow that signed the claim in this page",
      true,
      true,
      claimHash,
    ],
    ["a resumed claim that was signed before the reload", true, false, null],
  ])(
    "marks the ticket of the claimed request for %s",
    function (_, resumed, signed, claimTxHash) {
      const { emit, isInvalidated, read } = claim(resumed);
      if (signed) {
        emit("user-signed-claim", claimHash);
      }
      emit("claim-transaction-succeeded", claimReceipt);
      emit("flow-succeeded");
      expect(read(exitTicketsQueryKey(account))).toEqual([
        { ...createTicket(vaultAddress, "3"), claimTxHash },
        createTicket(otherVault, "3"),
      ]);
      expect(isInvalidated(exitTicketsQueryKey(account))).toBe(
        claimTxHash === null,
      );
    },
  );

  it.each([false, true])(
    "removes the other closed withdrawals of the claimed request (resumed %s)",
    function (resumed) {
      const { emit, removeClosedWithdrawals } = claim(resumed);
      emit("claim-transaction-succeeded", claimReceipt);
      expect(removeClosedWithdrawals).toHaveBeenCalledExactlyOnceWith({
        account,
        address: vaultAddress,
        requestIds: [3n],
      });
    },
  );
});

describe("the earn cancel withdraw effects", function () {
  it.each<[boolean, [unknown[], ExitTicket[]]]>([
    [
      false,
      [
        [5_000n, 6_200n, { [vaultAddress]: 6_200n }],
        [createTicket(otherVault, "3")],
      ],
    ],
    [
      true,
      [
        [5_000n, 5_000n, { [vaultAddress]: 5_000n }],
        [createTicket(vaultAddress, "3"), createTicket(otherVault, "3")],
      ],
    ],
  ])(
    "moves the ticket back to the staked balance unless the delete resumed (resumed %s)",
    function (resumed, [stake, tickets]) {
      const { emit, read, removeClosedWithdrawals } = listen({
        entry: createEntry({
          input: { address: vaultAddress, requestId: 3n },
          meta: {
            peggedToken: { address: peggedToken },
            ticket: createTicket(vaultAddress, "3"),
          },
          resumed,
        }),
        listeners: earnCancelWithdrawListeners,
        seed: [
          ...stakeSeed,
          [
            exitTicketsQueryKey(account),
            [createTicket(vaultAddress, "3"), createTicket(otherVault, "3")],
          ],
        ],
      });
      emit("cancel-transaction-succeeded", receipt);
      expect([readStake(read), read(exitTicketsQueryKey(account))]).toEqual([
        stake,
        tickets,
      ]);
      expect(removeClosedWithdrawals).toHaveBeenCalledExactlyOnceWith({
        account,
        address: vaultAddress,
        requestIds: [3n],
      });
    },
  );

  it.each([
    [false, false],
    [true, true],
  ])(
    "refetches the exit tickets on pause only when the delete resumed (resumed %s)",
    function (resumed, invalidated) {
      const { emit, isInvalidated } = listen({
        entry: createEntry({
          input: { address: vaultAddress, requestId: 3n },
          meta: {
            peggedToken: { address: peggedToken },
            ticket: createTicket(vaultAddress, "3"),
          },
          resumed,
        }),
        listeners: earnCancelWithdrawListeners,
        seed: [
          [exitTicketsQueryKey(account), [createTicket(vaultAddress, "3")]],
        ],
      });
      emit("flow-paused");
      expect(isInvalidated(exitTicketsQueryKey(account))).toBe(invalidated);
    },
  );

  it("refetches only the chain reads when the removal of a closed request abandons a resumed delete", function () {
    const { emit, isInvalidated, read } = listen({
      entry: createEntry({
        input: { address: vaultAddress, requestId: 3n },
        meta: {
          peggedToken: { address: peggedToken },
          ticket: createTicket(vaultAddress, "3"),
        },
        resumed: true,
      }),
      listeners: earnCancelWithdrawListeners,
      seed: [
        ...stakeSeed,
        [exitTicketsQueryKey(account), [createTicket(vaultAddress, "3")]],
      ],
    });
    emit("flow-abandoned");
    expect(isInvalidated(exitTicketsQueryKey(account))).toBe(false);
    expect(isInvalidated(balanceKey(peggedToken))).toBe(true);
    expect(read(costBasisQueryKey(account))).toEqual({
      [vaultAddress]: 5_000n,
    });
  });
});

describe("the earn claim withdraw effects", function () {
  const otherClaimHash = `0x${"e".repeat(64)}` as const;
  const tickets = [
    createTicket(vaultAddress, "1"),
    createTicket(vaultAddress, "2"),
    createTicket(otherVault, "1"),
  ];

  // A smart account sends the claim through itself, so receipt.to is the
  // account and not the staking vault.
  const claimReceipt = (transactionHash: `0x${string}`) =>
    ({ ...receipt, to: account, transactionHash }) as TransactionReceipt;

  const claim = ({ resumed }: { resumed: boolean }) =>
    listen({
      entry: createEntry({
        input: {
          receiver: account,
          withdrawals: [
            { address: vaultAddress, requestIds: [1n, 2n] },
            { address: otherVault, requestIds: [1n] },
          ],
        },
        meta: {
          vaults: [
            {
              amount: 2_400n,
              peggedToken: { address: peggedToken, chainId: mainnet.id },
              stakingVaultAddress: vaultAddress,
            },
            {
              amount: 1_200n,
              peggedToken: { address: otherPeggedToken, chainId: mainnet.id },
              stakingVaultAddress: otherVault,
            },
          ],
        },
        path: [claimHash, otherClaimHash].map((hash, index) => ({
          key: `claim#${index}`,
          state: { receipt: claimReceipt(hash), status: "succeeded" },
          stepId: "claim",
        })),
        resumed,
      }),
      listeners: earnClaimAllListeners,
      seed: [
        [balanceKey(peggedToken), 5_000n],
        [exitTicketsQueryKey(account), tickets],
      ],
    });

  it("marks the tickets of the vault of each visit as claimed, also when the receipt is not sent to the vault", function () {
    const { emit, read } = claim({ resumed: false });
    emit("claim-transaction-succeeded", claimReceipt(claimHash));
    expect(read(exitTicketsQueryKey(account))).toEqual([
      { ...tickets[0], claimTxHash: claimHash },
      { ...tickets[1], claimTxHash: claimHash },
      tickets[2],
    ]);
    emit("claim-transaction-succeeded", claimReceipt(otherClaimHash));
    expect(read(exitTicketsQueryKey(account))).toEqual([
      { ...tickets[0], claimTxHash: claimHash },
      { ...tickets[1], claimTxHash: claimHash },
      { ...tickets[2], claimTxHash: otherClaimHash },
    ]);
  });

  it("keeps the tickets of a resumed claim", function () {
    const { emit, read } = claim({ resumed: true });
    emit("claim-transaction-succeeded", claimReceipt(claimHash));
    expect(read(exitTicketsQueryKey(account))).toEqual(tickets);
  });

  it.each([false, true])(
    "removes the waiting withdrawals of the requests of each claimed vault (resumed %s)",
    function (resumed) {
      const { emit, removeClosedWithdrawals } = claim({ resumed });
      emit("claim-transaction-succeeded", claimReceipt(otherClaimHash));
      expect(removeClosedWithdrawals).toHaveBeenCalledExactlyOnceWith({
        account,
        address: otherVault,
        requestIds: [1n],
      });
    },
  );

  it.each([
    [false, false],
    [true, true],
  ])(
    "refetches the exit tickets on settle only when the claim resumed (resumed %s)",
    async function (resumed, invalidated) {
      const { emit, isInvalidated } = claim({ resumed });
      emit("flow-paused");
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(isInvalidated(exitTicketsQueryKey(account))).toBe(invalidated);
    },
  );

  it("refetches only the chain reads when the removal of a closed request abandons a resumed claim of all", async function () {
    const { emit, isInvalidated } = claim({ resumed: true });
    emit("flow-abandoned");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(isInvalidated(exitTicketsQueryKey(account))).toBe(false);
    expect(isInvalidated(balanceKey(peggedToken))).toBe(true);
  });

  it("shows the withdraw-all toast when the claim succeeds", function () {
    const { emit, showToast } = claim({ resumed: false });
    emit("flow-succeeded");
    expect(showToast).toHaveBeenCalledOnce();
  });
});

describe("the bridge effects", function () {
  const oft = "0x0000000000000000000000000000000000000009";
  const hemiVusd = "0x000000000000000000000000000000000000000b";
  const bridgeInput = {
    address: oft,
    amount: 1_000n,
    destinationChainId: 43111,
    recipient: account,
    token: usdc,
  };
  const toToken = { address: hemiVusd, chainId: 43111 } as const;
  const allowanceKey = allowanceQueryKey({
    owner: account,
    spender: oft,
    token: { address: usdc, chainId: mainnet.id },
  });
  const destinationBalanceKey = tokenBalanceQueryKey(toToken, account);
  const previewKey = previewBridgeQueryKey({
    amount: 1_000n,
    destinationChainId: 43111,
    oftAddress: oft,
    recipient: account,
    sourceChainId: mainnet.id,
  });
  const sentReceipt = {
    ...receipt,
    logs: [
      {
        address: oft,
        data: encodeAbiParameters(
          [{ type: "uint32" }, { type: "uint256" }, { type: "uint256" }],
          [30329, 999n, 999n],
        ),
        topics: encodeEventTopics({
          abi: oftAbi,
          args: { fromAddress: account, guid: `0x${"1".repeat(64)}` },
          eventName: "OFTSent",
        }),
      },
    ],
  } as unknown as TransactionReceipt;

  const bridge = (resumed: boolean) =>
    listen({
      entry: createEntry({
        input: bridgeInput,
        meta: { toToken },
        resumed,
      }),
      listeners: bridgeSendListeners,
      seed: [
        [allowanceKey, 0n],
        [balanceKey(usdc), 5_000n],
        [destinationBalanceKey, 0n],
        [previewKey, { lzTokenFee: 0n, nativeFee: 1n }],
      ],
    });

  it.each(["approve-transaction-succeeded", "approve-transaction-reverted"])(
    "refetches the allowance on %s",
    function (event) {
      const { emit, isInvalidated } = bridge(false);
      emit(event, receipt);
      expect(isInvalidated(allowanceKey)).toBe(true);
    },
  );

  it.each<[boolean, bigint]>([
    [false, 4_001n],
    [true, 5_000n],
  ])(
    "takes the sent amount of the OFTSent event from the source balance unless the flow resumed (resumed %s)",
    function (resumed, expected) {
      const { emit, read } = bridge(resumed);
      emit("send-transaction-succeeded", sentReceipt);
      expect(read(balanceKey(usdc))).toBe(expected);
    },
  );

  it("refetches the source reads and drops the fee quote when the flow succeeds", function () {
    const { emit, isInvalidated, read } = bridge(false);
    emit("flow-succeeded");
    expect([
      isInvalidated(allowanceKey),
      isInvalidated(balanceKey(usdc)),
      read(previewKey),
    ]).toEqual([true, true, undefined]);
  });
});

describe("the gas of a flow", function () {
  const nativeKey = getBalanceQueryKey({
    address: account,
    chainId: mainnet.id,
  });

  it.each<[boolean, bigint, boolean]>([
    [false, 900n, false],
    [true, 1_000n, true],
  ])(
    "subtracts the gas of a step unless the flow resumed (resumed %s)",
    function (resumed, value, invalidated) {
      const entry = createEntry({ input: {}, meta: {}, resumed });
      const queryClient = new QueryClient();
      queryClient.setQueryData(nativeKey, { value: 1_000n });
      trackNativeBalance({ entry, queryClient });
      emitterOf(entry).emit(
        "change",
        {
          path: [
            {
              key: "deposit#0",
              state: { receipt, status: "succeeded" },
              stepId: "deposit",
            },
          ],
        },
        { key: "deposit#0", kind: "step", to: "succeeded" },
      );
      expect(queryClient.getQueryData(nativeKey)).toEqual({ value });
      expect(queryClient.getQueryState(nativeKey)?.isInvalidated).toBe(
        invalidated,
      );
    },
  );
});
