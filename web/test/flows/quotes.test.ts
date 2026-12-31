import { encodeSend } from "@vetro-protocol/bridge/actions";
import { stakingVaultAbi } from "@vetro-protocol/earn";
import type { StepContext, WalletClient } from "@vetro-protocol/tx-flow";
import {
  type Client,
  encodeAbiParameters,
  encodeEventTopics,
  type TransactionReceipt,
} from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { bridgeSendFlow } from "../../src/flows/bridgeSend";
import { earnCancelWithdrawFlow } from "../../src/flows/earnCancelWithdraw";
import { earnClaimAllFlow } from "../../src/flows/earnClaimAll";
import { earnDepositFlow } from "../../src/flows/earnDeposit";
import {
  earnWithdrawFlow,
  withdrawModeChanged,
} from "../../src/flows/earnWithdraw";
import { gatewayCancelRedeemRequestFlow } from "../../src/flows/gatewayCancelRedeemRequest";
import { gatewayDepositFlow } from "../../src/flows/gatewayDeposit";
import { gatewayRedeemFlow } from "../../src/flows/gatewayRedeem";
import { gatewayRequestRedeemFlow } from "../../src/flows/gatewayRequestRedeem";

vi.mock("@vetro-protocol/gateway/actions", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  checkCancelRedeemRequest: vi.fn(),
  checkDeposit: vi.fn(),
  checkRedeem: vi.fn(),
  checkRequestRedeem: vi.fn(),
  getWithdrawalDelayEnabled: vi.fn(),
  isInstantRedeemWhitelisted: vi.fn(),
  previewDeposit: vi.fn(),
  previewRedeem: vi.fn(),
}));

vi.mock("@vetro-protocol/earn/actions", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  checkCancelWithdraw: vi.fn(),
  checkClaimWithdraw: vi.fn(),
  checkClaimWithdrawBatch: vi.fn(),
  checkRequestWithdraw: vi.fn(),
  checkWithdraw: vi.fn(),
  getCooldownEnabled: vi.fn(),
  getInstantWithdrawWhitelist: vi.fn(),
}));

vi.mock("@vetro-protocol/bridge/actions", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  approvalRequired: vi.fn(),
  checkSend: vi.fn(),
  quoteOft: vi.fn(),
  quoteSend: vi.fn(),
}));

vi.mock("viem-erc20/actions", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  allowance: vi.fn(),
}));

vi.mock("viem/actions", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  estimateContractGas: vi.fn(),
  estimateFeesPerGas: vi.fn(),
  estimateGas: vi.fn(),
  getBalance: vi.fn(),
  getChainId: vi.fn(),
}));

vi.mock("wagmi/actions", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  switchChain: vi.fn(),
}));

vi.mock("providers/web3Provider", () => ({ config: { name: "config" } }));

const bridge = await import("@vetro-protocol/bridge/actions");
const earn = await import("@vetro-protocol/earn/actions");
const gateway = await import("@vetro-protocol/gateway/actions");
const erc20 = await import("viem-erc20/actions");
const viemActions = await import("viem/actions");
const wagmiActions = await import("wagmi/actions");
const { config } = await import("providers/web3Provider");

const address = "0x0000000000000000000000000000000000000001";
const token = "0x0000000000000000000000000000000000000002";
const account = "0x0000000000000000000000000000000000000003";

const createContext = <Input>({
  input,
  receipts = {},
  resendCount,
  results = {},
  visit = 0,
}: {
  input: Input;
  receipts?: StepContext<Input>["receipts"];
  resendCount: number;
  results?: StepContext<Input>["results"];
  visit?: number;
}): StepContext<Input> => ({
  account,
  chainId: 1,
  input,
  publicClients: { 1: {} as Client },
  receipts,
  resendCount,
  results,
  signatures: {},
  visit,
  walletClient: { chain: { id: 1 } } as WalletClient,
});

const depositInput = {
  address,
  amountIn: 1_000_000n,
  approveAmount: 1_000_000n,
  minPeggedTokenOut: 990_000n,
  receiver: account,
  slippage: 1,
  tokenIn: token,
} as const;

const redeemInput = {
  address,
  approveAmount: 2_000n,
  minAmountOut: 1_900n,
  peggedToken: token,
  peggedTokenIn: 2_000n,
  receiver: account,
  slippage: 1,
  tokenOut: token,
} as const;

const requestInput = {
  address,
  approveAmount: 2_000n,
  peggedToken: token,
  peggedTokenAmount: 2_000n,
} as const;

beforeEach(function () {
  vi.mocked(gateway.checkDeposit).mockResolvedValue(undefined);
  vi.mocked(gateway.checkRedeem).mockResolvedValue(undefined);
  vi.mocked(gateway.previewDeposit).mockResolvedValue(900_000n);
  vi.mocked(gateway.previewRedeem).mockResolvedValue(1_500n);
});

const getBefore = function <Step extends { before?: unknown; kind: string }>(
  step: Step,
) {
  if (!step.before) {
    throw new Error("The step has no before");
  }
  return step.before as NonNullable<Step["before"]>;
};

const depositBefore = function () {
  const step = gatewayDepositFlow.steps.deposit;
  if (step.kind !== "tx" || !step.before) {
    throw new Error("The deposit step has no before");
  }
  return step.before;
};

const redeemBefore = function () {
  const step = gatewayRedeemFlow.steps.redeem;
  if (step.kind !== "tx" || !step.before) {
    throw new Error("The redeem step has no before");
  }
  return step.before;
};

describe("the min-out of a retry", function () {
  it("sends the min-out of the input on the first deposit try", async function () {
    const before = depositBefore();
    await expect(
      before(createContext({ input: depositInput, resendCount: 0 })),
    ).resolves.toStrictEqual({
      minPeggedTokenOut: 990_000n,
      preview: undefined,
    });
    expect(gateway.previewDeposit).not.toHaveBeenCalled();
  });

  it("quotes the deposit again on a retry", async function () {
    const before = depositBefore();
    await expect(
      before(createContext({ input: depositInput, resendCount: 1 })),
    ).resolves.toEqual({ minPeggedTokenOut: 891_000n, preview: 900_000n });
  });

  it("sends the min-out of the input on the first redeem try", async function () {
    const before = redeemBefore();
    await expect(
      before(createContext({ input: redeemInput, resendCount: 0 })),
    ).resolves.toStrictEqual({ minAmountOut: 1_900n, preview: undefined });
    expect(gateway.previewRedeem).not.toHaveBeenCalled();
  });

  it("quotes the redeem again on a retry", async function () {
    const before = redeemBefore();
    await expect(
      before(createContext({ input: redeemInput, resendCount: 1 })),
    ).resolves.toEqual({ minAmountOut: 1_485n, preview: 1_500n });
  });
});

describe("the on-chain checks", function () {
  it("fails the deposit approval with the reason of checkDeposit, before it reads the allowance", async function () {
    vi.mocked(gateway.checkDeposit).mockResolvedValue(
      "Amount exceeds the maximum deposit for this token",
    );
    const before = getBefore(gatewayDepositFlow.steps.approve);
    await expect(
      before(createContext({ input: depositInput, resendCount: 0 })),
    ).rejects.toThrow("Amount exceeds the maximum deposit for this token");
    expect(gateway.checkDeposit).toHaveBeenCalledExactlyOnceWith(
      {},
      depositInput,
    );
    expect(erc20.allowance).not.toHaveBeenCalled();
  });

  it("reads the allowance for the deposit approval when checkDeposit passes", async function () {
    vi.mocked(erc20.allowance).mockResolvedValue(5n);
    const before = getBefore(gatewayDepositFlow.steps.approve);
    await expect(
      before(createContext({ input: depositInput, resendCount: 0 })),
    ).resolves.toEqual({ allowance: 5n });
  });

  it("fails the deposit with the reason of checkDeposit", async function () {
    vi.mocked(gateway.checkDeposit).mockResolvedValue(
      "Deposits are not active for this token",
    );
    const before = depositBefore();
    await expect(
      before(createContext({ input: depositInput, resendCount: 0 })),
    ).rejects.toThrow("Deposits are not active for this token");
  });

  it("checks the redeem with the min-out of the new quote on a retry", async function () {
    const before = redeemBefore();
    await before(createContext({ input: redeemInput, resendCount: 1 }));
    expect(gateway.checkRedeem).toHaveBeenCalledExactlyOnceWith(
      {},
      { ...redeemInput, account, minAmountOut: 1_485n },
    );
  });

  it("fails the redeem approval with the reason of checkRedeem, before it reads the allowance", async function () {
    vi.mocked(gateway.checkRedeem).mockResolvedValue(
      "Withdrawals are not active for this token",
    );
    const before = getBefore(gatewayRedeemFlow.steps.approve);
    await expect(
      before(createContext({ input: redeemInput, resendCount: 0 })),
    ).rejects.toThrow("Withdrawals are not active for this token");
    expect(gateway.checkRedeem).toHaveBeenCalledExactlyOnceWith(
      {},
      { ...redeemInput, account },
    );
    expect(erc20.allowance).not.toHaveBeenCalled();
  });

  it("reads the allowance for the redeem approval when checkRedeem passes", async function () {
    vi.mocked(erc20.allowance).mockResolvedValue(5n);
    vi.mocked(gateway.getWithdrawalDelayEnabled).mockResolvedValue(false);
    vi.mocked(gateway.isInstantRedeemWhitelisted).mockResolvedValue(false);
    const before = getBefore(gatewayRedeemFlow.steps.approve);
    await expect(
      before(createContext({ input: redeemInput, resendCount: 0 })),
    ).resolves.toEqual({ allowance: 5n, mode: "instant" });
  });

  it("fails the redeem with the reason of checkRedeem", async function () {
    vi.mocked(gateway.checkRedeem).mockResolvedValue(
      "Not enough balance in treasury",
    );
    const before = redeemBefore();
    await expect(
      before(createContext({ input: redeemInput, resendCount: 0 })),
    ).rejects.toThrow("Not enough balance in treasury");
  });

  it("fails the request approval with the reason of checkRequestRedeem, before it reads the allowance", async function () {
    vi.mocked(gateway.checkRequestRedeem).mockResolvedValue(
      "Withdrawal delay is not enabled",
    );
    const before = getBefore(gatewayRequestRedeemFlow.steps.approve);
    await expect(
      before(createContext({ input: requestInput, resendCount: 0 })),
    ).rejects.toThrow("Withdrawal delay is not enabled");
    expect(gateway.checkRequestRedeem).toHaveBeenCalledExactlyOnceWith(
      {},
      requestInput,
    );
    expect(erc20.allowance).not.toHaveBeenCalled();
  });

  it("reads the allowance for the request approval when checkRequestRedeem passes", async function () {
    vi.mocked(gateway.checkRequestRedeem).mockResolvedValue(undefined);
    vi.mocked(erc20.allowance).mockResolvedValue(5n);
    const before = getBefore(gatewayRequestRedeemFlow.steps.approve);
    await expect(
      before(createContext({ input: requestInput, resendCount: 0 })),
    ).resolves.toEqual({ allowance: 5n });
  });

  it("fails the request with the reason of checkRequestRedeem", async function () {
    vi.mocked(gateway.checkRequestRedeem).mockResolvedValue(
      "Withdrawal delay is not enabled",
    );
    const before = getBefore(gatewayRequestRedeemFlow.steps.request);
    await expect(
      before(createContext({ input: requestInput, resendCount: 0 })),
    ).rejects.toThrow("Withdrawal delay is not enabled");
    expect(gateway.checkRequestRedeem).toHaveBeenCalledExactlyOnceWith(
      {},
      requestInput,
    );
  });

  it("fails the cancel with the reason of checkCancelRedeemRequest", async function () {
    vi.mocked(gateway.checkCancelRedeemRequest).mockResolvedValue(
      "No active redeem request",
    );
    const before = getBefore(gatewayCancelRedeemRequestFlow.steps.cancel);
    await expect(
      before(createContext({ input: { address }, resendCount: 0 })),
    ).rejects.toThrow("No active redeem request");
    expect(gateway.checkCancelRedeemRequest).toHaveBeenCalledExactlyOnceWith(
      {},
      { account, address },
    );
  });
});

describe("the earn on-chain checks", function () {
  const vault = "0x0000000000000000000000000000000000000004";
  const otherVault = "0x0000000000000000000000000000000000000005";

  it("reads the allowance of the pegged token for the earn deposit approval", async function () {
    vi.mocked(erc20.allowance).mockResolvedValue(5n);
    const before = getBefore(earnDepositFlow.steps["stake-approve"]);
    await expect(
      before(
        createContext({
          input: {
            address: vault,
            approveAmount: 10n,
            assets: 10n,
            peggedToken: token,
            receiver: account,
          },
          resendCount: 0,
        }),
      ),
    ).resolves.toEqual({ allowance: 5n });
    expect(erc20.allowance).toHaveBeenCalledExactlyOnceWith(
      {},
      { address: token, owner: account, spender: vault },
    );
  });

  it("fails the delete with the reason of checkCancelWithdraw", async function () {
    const input = { address: vault, requestId: 3n } as const;
    vi.mocked(earn.checkCancelWithdraw).mockResolvedValue(
      "No open withdraw request",
    );
    const before = getBefore(earnCancelWithdrawFlow.steps.cancel);
    await expect(
      before(createContext({ input, resendCount: 0 })),
    ).rejects.toThrow("No open withdraw request");
    expect(earn.checkCancelWithdraw).toHaveBeenCalledExactlyOnceWith(
      {},
      { ...input, account },
    );
  });

  it("fails the claim of a visit with the reason of checkClaimWithdrawBatch for the vault of that visit", async function () {
    vi.mocked(earn.checkClaimWithdrawBatch).mockResolvedValue(
      "Withdraw request is not claimable yet",
    );
    const before = getBefore(earnClaimAllFlow.steps.claim);
    await expect(
      before(
        createContext({
          input: {
            receiver: account,
            withdrawals: [
              { address: vault, requestIds: [1n] },
              { address: otherVault, requestIds: [2n, 4n] },
            ],
          },
          resendCount: 0,
          visit: 1,
        }),
      ),
    ).rejects.toThrow("Withdraw request is not claimable yet");
    expect(earn.checkClaimWithdrawBatch).toHaveBeenCalledExactlyOnceWith(
      {},
      {
        account,
        address: otherVault,
        receiver: account,
        requestIds: [2n, 4n],
      },
    );
  });
});

describe("the earn withdraw checks", function () {
  const vault = "0x0000000000000000000000000000000000000004";
  const otherVault = "0x0000000000000000000000000000000000000005";
  const otherOwner = "0x0000000000000000000000000000000000000006";

  const withdrawInput = (mode: "instant" | "queued") =>
    ({
      address: vault,
      assets: 10n,
      mode,
      owner: account,
      receiver: account,
    }) as const;

  const setMode = function (mode: "instant" | "queued") {
    vi.mocked(earn.getCooldownEnabled).mockResolvedValue(true);
    vi.mocked(earn.getInstantWithdrawWhitelist).mockResolvedValue(
      mode === "instant",
    );
  };

  beforeEach(function () {
    vi.mocked(earn.checkRequestWithdraw).mockResolvedValue(undefined);
    vi.mocked(earn.checkWithdraw).mockResolvedValue(undefined);
  });

  it.each<["instant" | "queued", "instant" | "queued"]>([
    ["instant", "queued"],
    ["queued", "instant"],
  ])(
    "pauses the request of a %s withdraw when the chain mode is %s",
    async function (mode, chainMode) {
      setMode(chainMode);
      const before = getBefore(earnWithdrawFlow.steps.request);
      await expect(
        before(createContext({ input: withdrawInput(mode), resendCount: 0 })),
      ).rejects.toThrow(withdrawModeChanged);
      expect(earn.checkRequestWithdraw).not.toHaveBeenCalled();
    },
  );

  it("pauses the instant withdraw when the chain mode becomes queued", async function () {
    setMode("queued");
    const before = getBefore(earnWithdrawFlow.steps.withdraw);
    await expect(
      before(
        createContext({ input: withdrawInput("instant"), resendCount: 1 }),
      ),
    ).rejects.toThrow(withdrawModeChanged);
    expect(earn.checkWithdraw).not.toHaveBeenCalled();
  });

  it("fails the queued request with the reason of checkRequestWithdraw", async function () {
    setMode("queued");
    vi.mocked(earn.checkRequestWithdraw).mockResolvedValue(
      "Cooldown is not enabled",
    );
    const before = getBefore(earnWithdrawFlow.steps.request);
    await expect(
      before(createContext({ input: withdrawInput("queued"), resendCount: 0 })),
    ).rejects.toThrow("Cooldown is not enabled");
    expect(earn.checkRequestWithdraw).toHaveBeenCalledExactlyOnceWith(
      {},
      { address: vault, assets: 10n, owner: account },
    );
  });

  it("does not check the request of an instant withdraw", async function () {
    setMode("instant");
    const before = getBefore(earnWithdrawFlow.steps.request);
    await expect(
      before(
        createContext({ input: withdrawInput("instant"), resendCount: 0 }),
      ),
    ).resolves.toBeUndefined();
    expect(earn.checkRequestWithdraw).not.toHaveBeenCalled();
  });

  it("fails the instant withdraw with the reason of checkWithdraw", async function () {
    setMode("instant");
    vi.mocked(earn.checkWithdraw).mockResolvedValue(
      "Assets must be greater than 0",
    );
    const before = getBefore(earnWithdrawFlow.steps.withdraw);
    await expect(
      before(
        createContext({ input: withdrawInput("instant"), resendCount: 0 }),
      ),
    ).rejects.toThrow("Assets must be greater than 0");
    expect(earn.checkWithdraw).toHaveBeenCalledExactlyOnceWith(
      {},
      { address: vault, assets: 10n, owner: account, receiver: account },
    );
  });

  const requestLog = ({
    assets = 10n,
    owner = account,
    requestId,
    vaultAddress = vault,
  }: {
    assets?: bigint;
    owner?: `0x${string}`;
    requestId: bigint;
    vaultAddress?: `0x${string}`;
  }) => ({
    address: vaultAddress,
    data: encodeAbiParameters(
      [{ type: "uint256" }, { type: "uint256" }, { type: "uint256" }],
      [9n, assets, 1_000n + requestId],
    ),
    topics: encodeEventTopics({
      abi: stakingVaultAbi,
      args: { owner, requestId },
      eventName: "WithdrawRequested",
    }),
  });

  const readGate = (logs: ReturnType<typeof requestLog>[]) =>
    getBefore(earnWithdrawFlow.steps.cooldown)(
      createContext({
        input: withdrawInput("queued"),
        receipts: { request: { logs } as unknown as TransactionReceipt },
        resendCount: 0,
      }),
    );

  it("reads the request of the vault, owner and assets of the input from the request receipt", function () {
    expect(
      readGate([
        requestLog({ requestId: 1n, vaultAddress: otherVault }),
        requestLog({ owner: otherOwner, requestId: 2n }),
        requestLog({ assets: 11n, requestId: 3n }),
        requestLog({ requestId: 4n }),
      ]),
    ).toEqual({ claimableAt: 1_004n, requestId: 4n });
  });

  it("fails the cooldown when the request receipt has no request of the input", function () {
    expect(() =>
      readGate([requestLog({ requestId: 1n, vaultAddress: otherVault })]),
    ).toThrow("The request transaction has no withdraw request");
  });

  const claimInput = {
    address: vault,
    mode: "claim",
    receiver: account,
    requestId: 5n,
  } as const;

  it.each<
    [
      string,
      Parameters<typeof earnWithdrawFlow.validate>[0],
      Record<string, unknown>,
      bigint,
    ]
  >([
    [
      "the cooldown",
      withdrawInput("queued"),
      { cooldown: { claimableAt: 1n, requestId: 7n } },
      7n,
    ],
    ["the input, for a flow that starts at the claim", claimInput, {}, 5n],
  ])(
    "claims the request id of %s",
    async function (_, input, results, requestId) {
      vi.mocked(earn.checkClaimWithdraw).mockResolvedValue(undefined);
      const before = getBefore(earnWithdrawFlow.steps.claim);
      await expect(
        before(createContext({ input, resendCount: 0, results })),
      ).resolves.toEqual({ requestId });
      expect(earn.checkClaimWithdraw).toHaveBeenCalledExactlyOnceWith(
        {},
        { account, address: vault, receiver: account, requestId },
      );
    },
  );

  it("fails the claim with the reason of checkClaimWithdraw", async function () {
    vi.mocked(earn.checkClaimWithdraw).mockResolvedValue(
      "Withdraw request is not claimable yet",
    );
    const before = getBefore(earnWithdrawFlow.steps.claim);
    await expect(
      before(createContext({ input: claimInput, resendCount: 0 })),
    ).rejects.toThrow("Withdraw request is not claimable yet");
  });

  it("does not check the mode or the request of a claim input", async function () {
    const before = getBefore(earnWithdrawFlow.steps.request);
    await expect(
      before(createContext({ input: claimInput, resendCount: 0 })),
    ).resolves.toBeUndefined();
    expect(earn.getCooldownEnabled).not.toHaveBeenCalled();
    expect(earn.checkRequestWithdraw).not.toHaveBeenCalled();
  });

  it("fails the claim of a flow with no request id", async function () {
    const before = getBefore(earnWithdrawFlow.steps.claim);
    await expect(
      before(createContext({ input: withdrawInput("queued"), resendCount: 0 })),
    ).rejects.toThrow("The flow has no withdraw request");
    expect(earn.checkClaimWithdraw).not.toHaveBeenCalled();
  });
});

describe("the bridge checks", function () {
  const oft = "0x0000000000000000000000000000000000000007";
  const destinationChainId = 43111;
  const sourceClient = { name: "source" } as unknown as Client;
  const destinationClient = { name: "destination" } as unknown as Client;
  const fee = { lzTokenFee: 0n, nativeFee: 100n };

  const bridgeInput = {
    address: oft,
    amount: 1_000n,
    amountSent: 995n,
    approveAmount: 10_000n,
    destinationChainId,
    minAmount: 990n,
    recipient: account,
    token,
  } as const;

  const createBridgeContext = ({
    approveAmount = 10_000n,
    resendCount = 0,
    results,
  }: {
    approveAmount?: bigint | null;
    resendCount?: number;
    results?: StepContext<typeof bridgeInput>["results"];
  } = {}) => ({
    ...createContext({
      input: { ...bridgeInput, approveAmount: approveAmount ?? undefined },
      resendCount,
      results,
    }),
    publicClients: { 1: sourceClient, [destinationChainId]: destinationClient },
  });

  const approveBefore = (resendCount = 0) =>
    getBefore(bridgeSendFlow.steps.approve)(
      createBridgeContext({ resendCount }),
    );

  const sendBefore = (resendCount = 0) =>
    getBefore(bridgeSendFlow.steps.send)(createBridgeContext({ resendCount }));

  beforeEach(function () {
    vi.mocked(bridge.checkSend).mockResolvedValue(undefined);
    vi.mocked(bridge.quoteSend).mockResolvedValue(fee);
    vi.mocked(viemActions.getChainId).mockResolvedValue(1);
    vi.mocked(viemActions.estimateFeesPerGas).mockResolvedValue({
      maxFeePerGas: 2n,
      maxPriorityFeePerGas: 1n,
    });
  });

  describe.each([
    ["approve", approveBefore],
    ["send", sendBefore],
  ])("the wallet chain in the %s step", function (_, before) {
    beforeEach(function () {
      vi.mocked(bridge.approvalRequired).mockResolvedValue(false);
      vi.mocked(viemActions.estimateGas).mockResolvedValue(50n);
      vi.mocked(viemActions.getBalance).mockResolvedValue(1_000n);
    });

    it("does not ask for a switch when the wallet is on the source chain", async function () {
      await before();
      expect(wagmiActions.switchChain).not.toHaveBeenCalled();
    });

    it("switches the wallet to the source chain with wagmi", async function () {
      vi.mocked(viemActions.getChainId).mockResolvedValue(10);
      vi.mocked(wagmiActions.switchChain).mockResolvedValue({} as never);
      await before();
      expect(wagmiActions.switchChain).toHaveBeenCalledExactlyOnceWith(config, {
        chainId: 1,
      });
    });

    it("fails with wrong-chain when the user declines the switch", async function () {
      vi.mocked(viemActions.getChainId).mockResolvedValue(10);
      vi.mocked(wagmiActions.switchChain).mockRejectedValue(
        new Error("User rejected"),
      );
      await expect(before()).rejects.toMatchObject({ code: "wrong-chain" });
    });

    it("does not switch the wallet when a check fails", async function () {
      vi.mocked(viemActions.getChainId).mockResolvedValue(10);
      vi.mocked(viemActions.getBalance).mockResolvedValue(99n);
      await expect(before()).rejects.toThrow("insufficient balance for fee");
      expect(wagmiActions.switchChain).not.toHaveBeenCalled();
    });
  });

  it("fails the approval with the reason of checkSend, before it reads the chain", async function () {
    vi.mocked(bridge.checkSend).mockResolvedValue(
      "Destination chain must be different from source chain",
    );
    await expect(approveBefore()).rejects.toThrow(
      "Destination chain must be different from source chain",
    );
    expect(bridge.checkSend).toHaveBeenCalledExactlyOnceWith(sourceClient, {
      address: oft,
      amount: 1_000n,
      destinationChainId,
      minAmount: 990n,
      recipient: account,
    });
    expect(bridge.approvalRequired).not.toHaveBeenCalled();
    expect(viemActions.getBalance).not.toHaveBeenCalled();
  });

  it("fails the approval when the native balance is below the fee", async function () {
    vi.mocked(bridge.approvalRequired).mockResolvedValue(false);
    vi.mocked(viemActions.getBalance).mockResolvedValue(99n);
    await expect(approveBefore()).rejects.toThrow(
      "insufficient balance for fee",
    );
  });

  it("skips the allowance and the approval gas of a native OFT", async function () {
    vi.mocked(bridge.approvalRequired).mockResolvedValue(false);
    vi.mocked(viemActions.getBalance).mockResolvedValue(100n);
    await expect(approveBefore()).resolves.toEqual({
      amountSent: 995n,
      approveAmount: 10_000n,
      minAmount: 990n,
      needsApproval: false,
    });
    expect(erc20.allowance).not.toHaveBeenCalled();
    expect(viemActions.estimateContractGas).not.toHaveBeenCalled();
  });

  it("skips the approval when the allowance covers the amount sent, but not the dust of the input", async function () {
    vi.mocked(bridge.approvalRequired).mockResolvedValue(true);
    vi.mocked(erc20.allowance).mockResolvedValue(995n);
    vi.mocked(viemActions.getBalance).mockResolvedValue(100n);
    await expect(approveBefore()).resolves.toEqual({
      amountSent: 995n,
      approveAmount: 10_000n,
      minAmount: 990n,
      needsApproval: false,
    });
    expect(erc20.allowance).toHaveBeenCalledExactlyOnceWith(sourceClient, {
      address: token,
      owner: account,
      spender: oft,
    });
    expect(viemActions.estimateContractGas).not.toHaveBeenCalled();
  });

  const mockApproval = function (balance: bigint) {
    vi.mocked(bridge.approvalRequired).mockResolvedValue(true);
    vi.mocked(erc20.allowance).mockResolvedValue(994n);
    vi.mocked(viemActions.getBalance).mockResolvedValue(balance);
    vi.mocked(viemActions.estimateContractGas).mockResolvedValue(10n);
  };

  it("fails the approval when the native balance is below the fee plus the approval gas", async function () {
    mockApproval(119n);
    await expect(approveBefore()).rejects.toThrow(
      "insufficient balance for fee and gas",
    );
    expect(viemActions.estimateContractGas).toHaveBeenCalledExactlyOnceWith(
      sourceClient,
      expect.objectContaining({
        account,
        address: token,
        args: [oft, 10_000n],
        functionName: "approve",
      }),
    );
  });

  it("sends the approval when the native balance covers the fee plus the approval gas", async function () {
    mockApproval(120n);
    await expect(approveBefore()).resolves.toEqual({
      amountSent: 995n,
      approveAmount: 10_000n,
      minAmount: 990n,
      needsApproval: true,
    });
  });

  it.each([
    [0, 995n],
    [1, 992n],
  ])(
    "approves the quoted amount sent when the input has no approve amount (retry %s)",
    async function (resendCount, expected) {
      mockApproval(120n);
      vi.mocked(bridge.quoteOft).mockResolvedValue({
        amountReceived: 985n,
        amountSent: 992n,
      });
      vi.mocked(erc20.allowance).mockResolvedValue(expected - 1n);
      await expect(
        getBefore(bridgeSendFlow.steps.approve)(
          createBridgeContext({ approveAmount: null, resendCount }),
        ),
      ).resolves.toMatchObject({
        approveAmount: expected,
        needsApproval: true,
      });
      expect(viemActions.estimateContractGas).toHaveBeenCalledExactlyOnceWith(
        sourceClient,
        expect.objectContaining({ args: [oft, expected] }),
      );
    },
  );

  it("sends the min-out of the input on the first try", async function () {
    vi.mocked(viemActions.getBalance).mockResolvedValue(1_000n);
    vi.mocked(viemActions.estimateGas).mockResolvedValue(50n);
    await expect(sendBefore()).resolves.toStrictEqual({
      fee,
      minAmount: 990n,
      preview: undefined,
    });
    expect(bridge.quoteOft).not.toHaveBeenCalled();
    expect(bridge.quoteSend).toHaveBeenCalledExactlyOnceWith(sourceClient, {
      amount: 1_000n,
      destinationChainId,
      minAmount: 990n,
      oftAddress: oft,
      recipient: account,
    });
    expect(viemActions.estimateGas).toHaveBeenCalledExactlyOnceWith(
      sourceClient,
      {
        account,
        data: encodeSend({
          amount: 1_000n,
          destinationChainId,
          fee,
          minAmount: 990n,
          recipient: account,
          refundAddress: account,
        }),
        to: oft,
        value: 100n,
      },
    );
  });

  it("quotes the received amount again on a retry of the approval, and checks and quotes the fee with the new min-out", async function () {
    vi.mocked(bridge.approvalRequired).mockResolvedValue(false);
    vi.mocked(bridge.quoteOft).mockResolvedValue({
      amountReceived: 985n,
      amountSent: 992n,
    });
    vi.mocked(viemActions.getBalance).mockResolvedValue(100n);
    await expect(approveBefore(1)).resolves.toEqual({
      amountSent: 992n,
      approveAmount: 10_000n,
      minAmount: 985n,
      needsApproval: false,
      preview: 985n,
    });
    expect(bridge.checkSend).toHaveBeenCalledExactlyOnceWith(
      sourceClient,
      expect.objectContaining({ minAmount: 985n }),
    );
    expect(bridge.quoteSend).toHaveBeenCalledExactlyOnceWith(
      sourceClient,
      expect.objectContaining({ minAmount: 985n }),
    );
  });

  it("sends the new min-out of a retried approval on the first try of the send", async function () {
    vi.mocked(viemActions.getBalance).mockResolvedValue(1_000n);
    vi.mocked(viemActions.estimateGas).mockResolvedValue(50n);
    await expect(
      getBefore(bridgeSendFlow.steps.send)(
        createBridgeContext({
          results: {
            approve: { amountSent: 992n, minAmount: 985n, preview: 985n },
          },
        }),
      ),
    ).resolves.toStrictEqual({ fee, minAmount: 985n, preview: 985n });
    expect(bridge.quoteOft).not.toHaveBeenCalled();
    expect(bridge.checkSend).toHaveBeenCalledExactlyOnceWith(
      sourceClient,
      expect.objectContaining({ minAmount: 985n }),
    );
  });

  it("quotes the send again on a retry, and checks and quotes the fee with the new min-out", async function () {
    vi.mocked(bridge.quoteOft).mockResolvedValue({
      amountReceived: 985n,
      amountSent: 992n,
    });
    vi.mocked(viemActions.getBalance).mockResolvedValue(1_000n);
    vi.mocked(viemActions.estimateGas).mockResolvedValue(50n);
    await expect(sendBefore(1)).resolves.toStrictEqual({
      fee,
      minAmount: 985n,
      preview: 985n,
    });
    expect(bridge.checkSend).toHaveBeenCalledExactlyOnceWith(
      sourceClient,
      expect.objectContaining({ minAmount: 985n }),
    );
    expect(bridge.quoteSend).toHaveBeenCalledExactlyOnceWith(
      sourceClient,
      expect.objectContaining({ minAmount: 985n }),
    );
  });

  it("fails the send when the native balance is below the fee, before it estimates the gas", async function () {
    vi.mocked(viemActions.getBalance).mockResolvedValue(99n);
    await expect(sendBefore()).rejects.toThrow("insufficient balance for fee");
    expect(viemActions.estimateGas).not.toHaveBeenCalled();
  });

  it("fails the send when the native balance is below the fee plus the send gas", async function () {
    vi.mocked(viemActions.getBalance).mockResolvedValue(199n);
    vi.mocked(viemActions.estimateGas).mockResolvedValue(50n);
    await expect(sendBefore()).rejects.toThrow(
      "insufficient balance for fee and gas",
    );
  });
});
