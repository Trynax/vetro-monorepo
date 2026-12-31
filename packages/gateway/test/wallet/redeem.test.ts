import { getTokenConfig } from "@vetro-protocol/treasury/actions";
import {
  type Address,
  type Client,
  decodeFunctionData,
  zeroAddress,
} from "viem";
import { getBlock, writeContract } from "viem/actions";
import { sepolia } from "viem/chains";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { gatewayAbi } from "../../src/abi/gatewayAbi.ts";
import { getMaxWithdraw } from "../../src/actions/public/getMaxWithdraw.ts";
import { getRedeemRequest } from "../../src/actions/public/getRedeemRequest.ts";
import { getTreasury } from "../../src/actions/public/getTreasury.ts";
import { getWithdrawalDelayEnabled } from "../../src/actions/public/getWithdrawalDelayEnabled.ts";
import { isInstantRedeemWhitelisted } from "../../src/actions/public/isInstantRedeemWhitelisted.ts";
import {
  checkRedeem,
  encodeRedeem,
  redeem,
  validateRedeem,
} from "../../src/actions/wallet/redeem.ts";

vi.mock("@vetro-protocol/treasury/actions", () => ({
  getTokenConfig: vi.fn(),
}));
vi.mock("../../src/actions/public/getTreasury.ts", () => ({
  getTreasury: vi.fn(),
}));
vi.mock("../../src/actions/public/getMaxWithdraw.ts", () => ({
  getMaxWithdraw: vi.fn(),
}));
vi.mock("../../src/actions/public/getRedeemRequest.ts", () => ({
  getRedeemRequest: vi.fn(),
}));
vi.mock("../../src/actions/public/getWithdrawalDelayEnabled.ts", () => ({
  getWithdrawalDelayEnabled: vi.fn(),
}));
vi.mock("../../src/actions/public/isInstantRedeemWhitelisted.ts", () => ({
  isInstantRedeemWhitelisted: vi.fn(),
}));
vi.mock("viem/actions", () => ({
  getBlock: vi.fn(),
  writeContract: vi.fn(),
}));

const account = {
  address: "0x1111111111111111111111111111111111111111" as Address,
  type: "json-rpc" as const,
};

const client = { account, chain: sepolia } as unknown as Client;

const params = {
  address: "0x3333333333333333333333333333333333333333" as Address,
  minAmountOut: 990n,
  peggedTokenIn: 1000n,
  receiver: "0x4444444444444444444444444444444444444444" as Address,
  tokenOut: "0x2222222222222222222222222222222222222222" as Address,
};

const hash = `0x${"ab".repeat(32)}` as const;
const treasury = "0x5555555555555555555555555555555555555555" as Address;

const checkParams = { ...params, account: account.address };

const mockReads = function ({
  amountLocked = 0n,
  claimableAt = 0n,
  delayEnabled = false,
  maxWithdraw,
  timestamp = 1000n,
  whitelisted = false,
  withdrawActive,
}: {
  amountLocked?: bigint;
  claimableAt?: bigint;
  delayEnabled?: boolean;
  maxWithdraw: bigint;
  timestamp?: bigint;
  whitelisted?: boolean;
  withdrawActive: boolean;
}) {
  vi.mocked(getRedeemRequest).mockResolvedValue([amountLocked, claimableAt]);
  vi.mocked(getWithdrawalDelayEnabled).mockResolvedValue(delayEnabled);
  vi.mocked(isInstantRedeemWhitelisted).mockResolvedValue(whitelisted);
  vi.mocked(getBlock).mockResolvedValue({ timestamp } as Awaited<
    ReturnType<typeof getBlock>
  >);
  vi.mocked(getTreasury).mockResolvedValue(treasury);
  vi.mocked(getTokenConfig).mockResolvedValue({
    decimals: 18,
    depositActive: true,
    oracle: zeroAddress,
    stalePeriod: 0n,
    vault: zeroAddress,
    withdrawActive,
  });
  vi.mocked(getMaxWithdraw).mockResolvedValue(maxWithdraw);
};

describe("validateRedeem", function () {
  it("returns undefined for valid params", function () {
    expect(validateRedeem(params)).toBeUndefined();
  });

  it.each([
    [{ address: "0xinvalid" as Address }, "Invalid gateway address"],
    [{ address: zeroAddress }, "Gateway address cannot be zero address"],
    [{ tokenOut: "0xinvalid" as Address }, "Invalid token address"],
    [{ tokenOut: zeroAddress }, "Token address cannot be zero address"],
    [{ receiver: "0xinvalid" as Address }, "Invalid receiver address"],
    [{ receiver: zeroAddress }, "Receiver address cannot be zero address"],
    [{ peggedTokenIn: 1000 as unknown as bigint }, "Amount must be a bigint"],
    [{ peggedTokenIn: 0n }, "Amount must be greater than 0"],
    [
      { minAmountOut: 1 as unknown as bigint },
      "Minimum output must be a bigint",
    ],
    [{ minAmountOut: -1n }, "Minimum output cannot be negative"],
  ])("returns the reason for %o", function (change, reason) {
    expect(validateRedeem({ ...params, ...change })).toBe(reason);
  });
});

describe("checkRedeem", function () {
  beforeEach(function () {
    vi.useFakeTimers({ now: 0 });
  });

  afterEach(function () {
    vi.useRealTimers();
  });

  it("returns the validation reason and reads nothing", async function () {
    await expect(
      checkRedeem(client, { ...checkParams, peggedTokenIn: 0n }),
    ).resolves.toBe("Amount must be greater than 0");
    expect(getTreasury).not.toHaveBeenCalled();
    expect(getMaxWithdraw).not.toHaveBeenCalled();
    expect(getRedeemRequest).not.toHaveBeenCalled();
  });

  it("reads the token config and the max withdraw of tokenOut", async function () {
    mockReads({ maxWithdraw: 990n, withdrawActive: true });

    await expect(checkRedeem(client, checkParams)).resolves.toBeUndefined();

    expect(getTreasury).toHaveBeenCalledExactlyOnceWith(client, {
      address: params.address,
    });
    expect(getTokenConfig).toHaveBeenCalledExactlyOnceWith(client, {
      address: treasury,
      token: params.tokenOut,
    });
    expect(getMaxWithdraw).toHaveBeenCalledExactlyOnceWith(client, {
      address: params.address,
      tokenOut: params.tokenOut,
    });
    expect(getRedeemRequest).toHaveBeenCalledExactlyOnceWith(client, {
      address: params.address,
      user: account.address,
    });
    expect(isInstantRedeemWhitelisted).toHaveBeenCalledExactlyOnceWith(client, {
      account: account.address,
      address: params.address,
    });
  });

  it("returns the reason when withdrawals are not active", async function () {
    mockReads({ maxWithdraw: 990n, withdrawActive: false });

    await expect(checkRedeem(client, checkParams)).resolves.toBe(
      "Withdrawals are not active for this token",
    );
  });

  it("returns the reason when the min output is more than the max withdraw", async function () {
    mockReads({ maxWithdraw: 989n, withdrawActive: true });

    await expect(checkRedeem(client, checkParams)).resolves.toBe(
      "Not enough balance in treasury",
    );
  });

  it("returns undefined when the account is on the instant-redeem whitelist", async function () {
    mockReads({
      delayEnabled: true,
      maxWithdraw: 990n,
      whitelisted: true,
      withdrawActive: true,
    });

    await expect(checkRedeem(client, checkParams)).resolves.toBeUndefined();
  });

  it("returns the reason when the delay is on and there is no request", async function () {
    mockReads({ delayEnabled: true, maxWithdraw: 990n, withdrawActive: true });

    await expect(checkRedeem(client, checkParams)).resolves.toBe(
      "Instant redeem is not allowed",
    );
  });

  it("returns the reason when the request is not claimable yet", async function () {
    mockReads({
      amountLocked: 1000n,
      claimableAt: 1001n,
      delayEnabled: true,
      maxWithdraw: 990n,
      timestamp: 1000n,
      withdrawActive: true,
    });

    await expect(checkRedeem(client, checkParams)).resolves.toBe(
      "Redeem request is not claimable yet",
    );
  });

  it("returns undefined when the local clock reaches claimableAt before the latest block", async function () {
    vi.setSystemTime(1001_000);
    mockReads({
      amountLocked: 1000n,
      claimableAt: 1001n,
      delayEnabled: true,
      maxWithdraw: 990n,
      timestamp: 1000n,
      withdrawActive: true,
    });

    await expect(checkRedeem(client, checkParams)).resolves.toBeUndefined();
  });

  it("returns undefined when the request is claimable and covers the amount", async function () {
    mockReads({
      amountLocked: 1000n,
      claimableAt: 1000n,
      delayEnabled: true,
      maxWithdraw: 990n,
      timestamp: 1000n,
      withdrawActive: true,
    });

    await expect(checkRedeem(client, checkParams)).resolves.toBeUndefined();
  });

  it("returns the reason when the amount is more than the locked amount", async function () {
    mockReads({
      amountLocked: 999n,
      claimableAt: 1000n,
      delayEnabled: true,
      maxWithdraw: 990n,
      timestamp: 1000n,
      withdrawActive: true,
    });

    await expect(checkRedeem(client, checkParams)).resolves.toBe(
      "Amount is more than the locked amount",
    );
  });
});

describe("redeem", function () {
  it("rejects when the client has no account", async function () {
    await expect(
      redeem({ chain: sepolia } as unknown as Client, params),
    ).rejects.toThrow("Client must have an account");
    expect(writeContract).not.toHaveBeenCalled();
  });

  it("rejects when the client has no chain", async function () {
    await expect(
      redeem({ account } as unknown as Client, params),
    ).rejects.toThrow("Chain is not defined on wallet client");
    expect(writeContract).not.toHaveBeenCalled();
  });

  it("rejects with the validation reason", async function () {
    await expect(
      redeem(client, { ...params, receiver: zeroAddress }),
    ).rejects.toThrow("Receiver address cannot be zero address");
    expect(writeContract).not.toHaveBeenCalled();
  });

  it("calls writeContract one time and returns the hash", async function () {
    vi.mocked(writeContract).mockResolvedValue(hash);

    await expect(redeem(client, params)).resolves.toBe(hash);

    expect(writeContract).toHaveBeenCalledExactlyOnceWith(client, {
      abi: gatewayAbi,
      account,
      address: params.address,
      args: [params.tokenOut, 1000n, 990n, params.receiver],
      chain: sepolia,
      functionName: "redeem",
    });
  });

  it("rejects with the error of writeContract", async function () {
    const error = new Error("execution reverted");
    vi.mocked(writeContract).mockRejectedValue(error);

    await expect(redeem(client, params)).rejects.toBe(error);
  });
});

describe("encodeRedeem", function () {
  it("encodes the redeem call", function () {
    const data = encodeRedeem({
      minAmountOut: 990n,
      peggedTokenIn: 1000n,
      receiver: params.receiver,
      tokenOut: params.tokenOut,
    });
    expect(decodeFunctionData({ abi: gatewayAbi, data })).toEqual({
      args: [params.tokenOut, 1000n, 990n, params.receiver],
      functionName: "redeem",
    });
  });
});
