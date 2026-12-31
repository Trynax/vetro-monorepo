import { beforeEach, describe, expect, it, vi } from "vitest";

import { bridgeSendFlow } from "../../src/flows/bridgeSend";
import { earnCancelWithdrawFlow } from "../../src/flows/earnCancelWithdraw";
import { earnClaimAllFlow } from "../../src/flows/earnClaimAll";
import { earnDepositFlow } from "../../src/flows/earnDeposit";
import { earnWithdrawFlow } from "../../src/flows/earnWithdraw";
import { gatewayDepositFlow } from "../../src/flows/gatewayDeposit";
import { gatewayRedeemFlow } from "../../src/flows/gatewayRedeem";

vi.mock("@vetro-protocol/bridge/actions", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  send: vi.fn(),
}));

vi.mock("@vetro-protocol/gateway/actions", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  deposit: vi.fn(),
  redeem: vi.fn(),
}));

vi.mock("@vetro-protocol/earn/actions", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  cancelWithdraw: vi.fn(),
  claimWithdraw: vi.fn(),
  claimWithdrawBatch: vi.fn(),
  deposit: vi.fn(),
  requestWithdraw: vi.fn(),
  withdraw: vi.fn(),
}));

vi.mock("viem-erc20/actions", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  approve: vi.fn(),
}));

const bridge = await import("@vetro-protocol/bridge/actions");
const earn = await import("@vetro-protocol/earn/actions");
const gateway = await import("@vetro-protocol/gateway/actions");
const erc20 = await import("viem-erc20/actions");

const address = "0x0000000000000000000000000000000000000001";
const token = "0x0000000000000000000000000000000000000002";
const account = "0x0000000000000000000000000000000000000003";
const peggedToken = "0x0000000000000000000000000000000000000004";
const vaultAddress = "0x0000000000000000000000000000000000000005";

const walletClient = { chain: { id: 1 } };

type LooseTxStep = {
  next?: (ctx: never, data: never) => string;
  send: (ctx: never, data: never) => Promise<unknown>;
  skip?: (ctx: never, data: never) => boolean;
};

const txStep = function (step: { kind: string }) {
  if (step.kind !== "tx") {
    throw new Error("The step is not a tx step");
  }
  return step as unknown as LooseTxStep;
};

const depositInput = {
  address,
  amountIn: 1_000_000n,
  approveAmount: 1_000_000n,
  minPeggedTokenOut: 990_000n,
  receiver: account,
  slippage: 1,
  stake: { approve10x: false, peggedToken, vaultAddress },
  tokenIn: token,
};

const redeemInput = {
  address,
  approveAmount: 2_000n,
  minAmountOut: 1_900n,
  peggedToken,
  peggedTokenIn: 2_000n,
  receiver: account,
  slippage: 1,
  tokenOut: token,
};

beforeEach(function () {
  vi.mocked(bridge.send).mockResolvedValue("0xb");
  vi.mocked(gateway.deposit).mockResolvedValue("0xd");
  vi.mocked(gateway.redeem).mockResolvedValue("0xr");
  vi.mocked(erc20.approve).mockResolvedValue("0xa");
  vi.mocked(earn.claimWithdraw).mockResolvedValue("0xk");
  vi.mocked(earn.claimWithdrawBatch).mockResolvedValue("0xc");
  vi.mocked(earn.deposit).mockResolvedValue("0xs");
  vi.mocked(earn.cancelWithdraw).mockResolvedValue("0xx");
  vi.mocked(earn.requestWithdraw).mockResolvedValue("0xq");
  vi.mocked(earn.withdraw).mockResolvedValue("0xw");
});

describe("the min-out that a step sends", function () {
  it("sends the min-out of the deposit before, not the one of the input", async function () {
    const { send } = txStep(gatewayDepositFlow.steps.deposit);
    await send(
      { input: depositInput, walletClient } as never,
      { minPeggedTokenOut: 891_000n } as never,
    );
    expect(gateway.deposit).toHaveBeenCalledExactlyOnceWith(walletClient, {
      address,
      amountIn: 1_000_000n,
      minPeggedTokenOut: 891_000n,
      receiver: account,
      tokenIn: token,
    });
  });

  it("sends the min-out of the redeem before, not the one of the input", async function () {
    const { send } = txStep(gatewayRedeemFlow.steps.redeem);
    await send(
      { input: redeemInput, walletClient } as never,
      { minAmountOut: 1_485n } as never,
    );
    expect(gateway.redeem).toHaveBeenCalledExactlyOnceWith(walletClient, {
      address,
      minAmountOut: 1_485n,
      peggedTokenIn: 2_000n,
      receiver: account,
      tokenOut: token,
    });
  });
});

describe("the redeem approval", function () {
  const { skip } = txStep(gatewayRedeemFlow.steps.approve);

  it.each<["instant" | "queued", bigint, boolean]>([
    ["queued", 0n, true],
    ["instant", 0n, false],
    ["instant", 2_000n, true],
  ])(
    "skips a %s redeem with an allowance of %s: %s",
    function (mode, allowance, expected) {
      expect(
        skip!({ input: redeemInput } as never, { allowance, mode } as never),
      ).toBe(expected);
    },
  );
});

describe("the stake approval", function () {
  const { send, skip } = txStep(gatewayDepositFlow.steps["stake-approve"]);

  it.each<[bigint, boolean]>([
    [499n, false],
    [500n, true],
  ])(
    "skips with an allowance of %s for 500 assets: %s",
    function (allowance, expected) {
      expect(
        skip!(
          { input: depositInput } as never,
          { allowance, assets: 500n } as never,
        ),
      ).toBe(expected);
    },
  );

  it.each<[boolean, bigint]>([
    [false, 500n],
    [true, 5_000n],
  ])(
    "approves the vault with approve10x %s for %s",
    async function (approve10x, amount) {
      await send(
        {
          input: {
            ...depositInput,
            stake: { ...depositInput.stake, approve10x },
          },
          walletClient,
        } as never,
        { allowance: 0n, assets: 500n } as never,
      );
      expect(erc20.approve).toHaveBeenCalledExactlyOnceWith(walletClient, {
        address: peggedToken,
        amount,
        spender: vaultAddress,
      });
    },
  );
});

const earnDepositInput = {
  address: vaultAddress,
  approveAmount: 5_000n,
  assets: 500n,
  peggedToken,
  receiver: account,
};

describe("the earn deposit approval", function () {
  const { send, skip } = txStep(earnDepositFlow.steps["stake-approve"]);

  it.each<[bigint, boolean]>([
    [499n, false],
    [500n, true],
  ])(
    "skips with an allowance of %s for 500 assets: %s",
    function (allowance, expected) {
      expect(
        skip!({ input: earnDepositInput } as never, { allowance } as never),
      ).toBe(expected);
    },
  );

  it("approves the approve amount of the input for the vault", async function () {
    await send(
      { input: earnDepositInput, walletClient } as never,
      { allowance: 0n } as never,
    );
    expect(erc20.approve).toHaveBeenCalledExactlyOnceWith(walletClient, {
      address: peggedToken,
      amount: 5_000n,
      spender: vaultAddress,
    });
  });
});

describe("the earn stake", function () {
  it("deposits the assets of the input for the receiver", async function () {
    await txStep(earnDepositFlow.steps.stake).send(
      { input: earnDepositInput, walletClient } as never,
      undefined as never,
    );
    expect(earn.deposit).toHaveBeenCalledExactlyOnceWith(walletClient, {
      address: vaultAddress,
      assets: 500n,
      receiver: account,
    });
  });
});

describe("the earn claim loop", function () {
  const otherVault = "0x0000000000000000000000000000000000000006";
  const claimInput = {
    receiver: account,
    withdrawals: [
      { address: vaultAddress, requestIds: [1n, 2n] },
      { address: otherVault, requestIds: [7n] },
    ],
  };
  const { next, send } = txStep(earnClaimAllFlow.steps.claim);

  it.each<[number, string, bigint[]]>([
    [0, vaultAddress, [1n, 2n]],
    [1, otherVault, [7n]],
  ])(
    "claims the withdrawal of visit %s",
    async function (visit, claimedAddress, requestIds) {
      await send(
        { input: claimInput, visit, walletClient } as never,
        undefined as never,
      );
      expect(earn.claimWithdrawBatch).toHaveBeenCalledExactlyOnceWith(
        walletClient,
        { address: claimedAddress, receiver: account, requestIds },
      );
    },
  );

  it.each<[number, string]>([
    [0, "claim"],
    [1, "done"],
  ])("goes from visit %s to %s", function (visit, expected) {
    expect(
      next!({ input: claimInput, visit } as never, undefined as never),
    ).toBe(expected);
  });
});

describe("the earn withdrawal steps", function () {
  const owner = "0x0000000000000000000000000000000000000007";
  const withdrawInput = (mode: "instant" | "queued") =>
    ({
      address: vaultAddress,
      assets: 300n,
      mode,
      owner,
      receiver: account,
    }) as const;

  const claimInput = {
    address: vaultAddress,
    mode: "claim",
    receiver: account,
    requestId: 2n,
  } as const;

  it.each<[string, object, boolean, string]>([
    ["instant", withdrawInput("instant"), true, "withdraw"],
    ["queued", withdrawInput("queued"), false, "cooldown"],
    ["claim", claimInput, true, "claim"],
  ])(
    "skips the request of a %s withdraw: %s, and goes to %s",
    function (_, input, skipped, nextStep) {
      const { next, skip } = txStep(earnWithdrawFlow.steps.request);
      const ctx = { input } as never;
      expect(skip!(ctx, undefined as never)).toBe(skipped);
      expect(next!(ctx, undefined as never)).toBe(nextStep);
    },
  );

  it("validates a withdraw input and a claim input", function () {
    expect([
      earnWithdrawFlow.validate(withdrawInput("queued")),
      earnWithdrawFlow.validate({ ...withdrawInput("queued"), assets: 0n }),
      earnWithdrawFlow.validate(claimInput),
      earnWithdrawFlow.validate({
        ...claimInput,
        // @ts-expect-error A claim input needs a bigint request id.
        requestId: undefined,
      }),
    ]).toEqual([
      undefined,
      "Assets must be greater than 0",
      undefined,
      "Request ID must be a bigint",
    ]);
  });

  it.each(["request", "withdraw"] as const)(
    "does not send the %s of a claim input",
    function (stepId) {
      expect(() =>
        txStep(earnWithdrawFlow.steps[stepId]).send(
          { input: claimInput, walletClient } as never,
          undefined as never,
        ),
      ).toThrow("A claim of a request starts at the claim step");
      expect(earn.requestWithdraw).not.toHaveBeenCalled();
      expect(earn.withdraw).not.toHaveBeenCalled();
    },
  );

  it("requests the withdrawal of the assets of the owner", async function () {
    await txStep(earnWithdrawFlow.steps.request).send(
      { input: withdrawInput("queued"), walletClient } as never,
      undefined as never,
    );
    expect(earn.requestWithdraw).toHaveBeenCalledExactlyOnceWith(walletClient, {
      address: vaultAddress,
      assets: 300n,
      owner,
    });
  });

  it("withdraws the assets of the owner to the receiver", async function () {
    await txStep(earnWithdrawFlow.steps.withdraw).send(
      { input: withdrawInput("instant"), walletClient } as never,
      undefined as never,
    );
    expect(earn.withdraw).toHaveBeenCalledExactlyOnceWith(walletClient, {
      address: vaultAddress,
      assets: 300n,
      owner,
      receiver: account,
    });
  });

  it("claims the request id of the claim before to the receiver", async function () {
    await txStep(earnWithdrawFlow.steps.claim).send(
      { input: claimInput, walletClient } as never,
      { requestId: 8n } as never,
    );
    expect(earn.claimWithdraw).toHaveBeenCalledExactlyOnceWith(walletClient, {
      address: vaultAddress,
      receiver: account,
      requestId: 8n,
    });
  });

  it("cancels the request id of the input", async function () {
    await txStep(earnCancelWithdrawFlow.steps.cancel).send(
      {
        input: { address: vaultAddress, requestId: 9n },
        walletClient,
      } as never,
      undefined as never,
    );
    expect(earn.cancelWithdraw).toHaveBeenCalledExactlyOnceWith(walletClient, {
      address: vaultAddress,
      requestId: 9n,
    });
  });
});

describe("the bridge steps", function () {
  const oft = "0x0000000000000000000000000000000000000007";
  const bridgeInput = {
    address: oft,
    amount: 1_000n,
    amountSent: 995n,
    approveAmount: 10_000n,
    destinationChainId: 43111,
    minAmount: 990n,
    recipient: account,
    token,
  } as const;

  it.each<[boolean, boolean]>([
    [false, true],
    [true, false],
  ])(
    "skips the approval when the before says that it needs approval %s: %s",
    function (needsApproval, expected) {
      const { skip } = txStep(bridgeSendFlow.steps.approve);
      expect(
        skip!({ input: bridgeInput } as never, { needsApproval } as never),
      ).toBe(expected);
    },
  );

  it("approves the amount of the before for the OFT", async function () {
    await txStep(bridgeSendFlow.steps.approve).send(
      { input: bridgeInput, walletClient } as never,
      { approveAmount: 995n, needsApproval: true } as never,
    );
    expect(erc20.approve).toHaveBeenCalledExactlyOnceWith(walletClient, {
      address: token,
      amount: 995n,
      spender: oft,
    });
  });

  it("sends the fee and the min-out of the before, not the min-out of the input", async function () {
    const fee = { lzTokenFee: 0n, nativeFee: 100n };
    await txStep(bridgeSendFlow.steps.send).send(
      { input: bridgeInput, walletClient } as never,
      { fee, minAmount: 985n } as never,
    );
    expect(bridge.send).toHaveBeenCalledExactlyOnceWith(walletClient, {
      address: oft,
      amount: 1_000n,
      destinationChainId: 43111,
      fee,
      minAmount: 985n,
      recipient: account,
    });
  });

  it("validates the approve amount", function () {
    expect([
      bridgeSendFlow.validate(bridgeInput),
      bridgeSendFlow.validate({ ...bridgeInput, approveAmount: 999n }),
      bridgeSendFlow.validate({ ...bridgeInput, minAmount: 1_001n }),
    ]).toEqual([
      undefined,
      "Approve amount must be greater than or equal to amount",
      "Min amount must be less than or equal to amount",
    ]);
  });
});
