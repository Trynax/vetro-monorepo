import { getTokenConfig } from "@vetro-protocol/treasury/actions";
import {
  type Address,
  type Client,
  decodeFunctionData,
  zeroAddress,
} from "viem";
import { writeContract } from "viem/actions";
import { sepolia } from "viem/chains";
import { describe, expect, it, vi } from "vitest";

import { gatewayAbi } from "../../src/abi/gatewayAbi.ts";
import { getMaxDeposit } from "../../src/actions/public/getMaxDeposit.ts";
import { getMaxMint } from "../../src/actions/public/getMaxMint.ts";
import { getTreasury } from "../../src/actions/public/getTreasury.ts";
import { previewDeposit } from "../../src/actions/public/previewDeposit.ts";
import {
  checkDeposit,
  deposit,
  encodeDeposit,
  validateDeposit,
} from "../../src/actions/wallet/deposit.ts";

vi.mock("@vetro-protocol/treasury/actions", () => ({
  getTokenConfig: vi.fn(),
}));
vi.mock("../../src/actions/public/getMaxDeposit.ts", () => ({
  getMaxDeposit: vi.fn(),
}));
vi.mock("../../src/actions/public/getMaxMint.ts", () => ({
  getMaxMint: vi.fn(),
}));
vi.mock("../../src/actions/public/getTreasury.ts", () => ({
  getTreasury: vi.fn(),
}));
vi.mock("../../src/actions/public/previewDeposit.ts", () => ({
  previewDeposit: vi.fn(),
}));
vi.mock("viem/actions", () => ({
  writeContract: vi.fn(),
}));

const account = {
  address: "0x1111111111111111111111111111111111111111" as Address,
  type: "json-rpc" as const,
};

const client = { account, chain: sepolia } as unknown as Client;

const params = {
  address: "0x3333333333333333333333333333333333333333" as Address,
  amountIn: 1000n,
  minPeggedTokenOut: 990n,
  receiver: "0x4444444444444444444444444444444444444444" as Address,
  tokenIn: "0x2222222222222222222222222222222222222222" as Address,
};

const hash = `0x${"ab".repeat(32)}` as const;
const treasury = "0x5555555555555555555555555555555555555555" as Address;

const mockReads = function ({
  depositActive = true,
  maxDeposit = 1000n,
  maxMint = 995n,
  peggedTokenOut = 995n,
}: {
  depositActive?: boolean;
  maxDeposit?: bigint;
  maxMint?: bigint;
  peggedTokenOut?: bigint;
}) {
  vi.mocked(getMaxDeposit).mockResolvedValue(maxDeposit);
  vi.mocked(getMaxMint).mockResolvedValue(maxMint);
  vi.mocked(previewDeposit).mockResolvedValue(peggedTokenOut);
  vi.mocked(getTreasury).mockResolvedValue(treasury);
  vi.mocked(getTokenConfig).mockResolvedValue({
    decimals: 18,
    depositActive,
    oracle: zeroAddress,
    stalePeriod: 0n,
    vault: zeroAddress,
    withdrawActive: true,
  });
};

describe("validateDeposit", function () {
  it("returns undefined for valid params", function () {
    expect(validateDeposit(params)).toBeUndefined();
  });

  it("accepts a minimum output of 0", function () {
    expect(
      validateDeposit({ ...params, minPeggedTokenOut: 0n }),
    ).toBeUndefined();
  });

  it.each([
    [{ address: "0xinvalid" as Address }, "Invalid gateway address"],
    [{ address: zeroAddress }, "Gateway address cannot be zero address"],
    [{ tokenIn: "0xinvalid" as Address }, "Invalid token address"],
    [{ tokenIn: zeroAddress }, "Token address cannot be zero address"],
    [{ receiver: "0xinvalid" as Address }, "Invalid receiver address"],
    [{ receiver: zeroAddress }, "Receiver address cannot be zero address"],
    [{ amountIn: 1000 as unknown as bigint }, "Amount must be a bigint"],
    [{ amountIn: 0n }, "Amount must be greater than 0"],
    [
      { minPeggedTokenOut: 1 as unknown as bigint },
      "Minimum output must be a bigint",
    ],
    [{ minPeggedTokenOut: -1n }, "Minimum output cannot be negative"],
  ])("returns the reason for %o", function (change, reason) {
    expect(validateDeposit({ ...params, ...change })).toBe(reason);
  });
});

describe("checkDeposit", function () {
  it("returns the validation reason and reads nothing", async function () {
    await expect(
      checkDeposit(client, { ...params, amountIn: 0n }),
    ).resolves.toBe("Amount must be greater than 0");
    expect(getTreasury).not.toHaveBeenCalled();
    expect(getTokenConfig).not.toHaveBeenCalled();
    expect(getMaxDeposit).not.toHaveBeenCalled();
    expect(getMaxMint).not.toHaveBeenCalled();
    expect(previewDeposit).not.toHaveBeenCalled();
  });

  it("reads the token config, the max deposit, the max mint and the preview", async function () {
    mockReads({});

    await expect(checkDeposit(client, params)).resolves.toBeUndefined();

    expect(getTreasury).toHaveBeenCalledExactlyOnceWith(client, {
      address: params.address,
    });
    expect(getTokenConfig).toHaveBeenCalledExactlyOnceWith(client, {
      address: treasury,
      token: params.tokenIn,
    });
    expect(getMaxDeposit).toHaveBeenCalledExactlyOnceWith(client, {
      address: params.address,
      tokenIn: params.tokenIn,
    });
    expect(getMaxMint).toHaveBeenCalledExactlyOnceWith(client, {
      address: params.address,
    });
    expect(previewDeposit).toHaveBeenCalledExactlyOnceWith(client, {
      address: params.address,
      amountIn: params.amountIn,
      tokenIn: params.tokenIn,
    });
  });

  it("returns the reason when deposits are not active", async function () {
    mockReads({ depositActive: false });

    await expect(checkDeposit(client, params)).resolves.toBe(
      "Deposits are not active for this token",
    );
  });

  it("returns the reason when the amount is more than the max deposit", async function () {
    mockReads({ maxDeposit: params.amountIn - 1n });

    await expect(checkDeposit(client, params)).resolves.toBe(
      "Amount exceeds the maximum deposit for this token",
    );
  });

  it("accepts an amount equal to the max deposit", async function () {
    mockReads({ maxDeposit: params.amountIn });

    await expect(checkDeposit(client, params)).resolves.toBeUndefined();
  });

  it("returns the reason when the preview is more than the max mint", async function () {
    mockReads({ maxMint: 994n, peggedTokenOut: 995n });

    await expect(checkDeposit(client, params)).resolves.toBe(
      "Mint limit exceeded",
    );
  });
});

describe("deposit", function () {
  it("rejects when the client has no account", async function () {
    await expect(
      deposit({ chain: sepolia } as unknown as Client, params),
    ).rejects.toThrow("Client must have an account");
    expect(writeContract).not.toHaveBeenCalled();
  });

  it("rejects when the client has no chain", async function () {
    await expect(
      deposit({ account } as unknown as Client, params),
    ).rejects.toThrow("Chain is not defined on wallet client");
    expect(writeContract).not.toHaveBeenCalled();
  });

  it("rejects with the validation reason", async function () {
    await expect(deposit(client, { ...params, amountIn: 0n })).rejects.toThrow(
      "Amount must be greater than 0",
    );
    expect(writeContract).not.toHaveBeenCalled();
  });

  it("calls writeContract one time and returns the hash", async function () {
    vi.mocked(writeContract).mockResolvedValue(hash);

    await expect(deposit(client, params)).resolves.toBe(hash);

    expect(writeContract).toHaveBeenCalledExactlyOnceWith(client, {
      abi: gatewayAbi,
      account,
      address: params.address,
      args: [params.tokenIn, 1000n, 990n, params.receiver],
      chain: sepolia,
      functionName: "deposit",
    });
  });

  it("rejects with the error of writeContract", async function () {
    const error = new Error("User rejected the request");
    vi.mocked(writeContract).mockRejectedValue(error);

    await expect(deposit(client, params)).rejects.toBe(error);
  });
});

describe("encodeDeposit", function () {
  it("encodes the deposit call", function () {
    const data = encodeDeposit({
      amountIn: 1000n,
      minPeggedTokenOut: 990n,
      receiver: params.receiver,
      tokenIn: params.tokenIn,
    });
    expect(decodeFunctionData({ abi: gatewayAbi, data })).toEqual({
      args: [params.tokenIn, 1000n, 990n, params.receiver],
      functionName: "deposit",
    });
  });
});
