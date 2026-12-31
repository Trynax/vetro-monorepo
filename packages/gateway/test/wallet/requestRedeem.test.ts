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
import { getWithdrawalDelayEnabled } from "../../src/actions/public/getWithdrawalDelayEnabled.ts";
import {
  checkRequestRedeem,
  encodeRequestRedeem,
  requestRedeem,
  validateRequestRedeem,
} from "../../src/actions/wallet/requestRedeem.ts";

vi.mock("../../src/actions/public/getWithdrawalDelayEnabled.ts", () => ({
  getWithdrawalDelayEnabled: vi.fn(),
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
  peggedTokenAmount: 1000n,
};

const hash = `0x${"ab".repeat(32)}` as const;

describe("validateRequestRedeem", function () {
  it("returns undefined for valid params", function () {
    expect(validateRequestRedeem(params)).toBeUndefined();
  });

  it.each([
    [{ address: "0xinvalid" as Address }, "Invalid gateway address"],
    [{ address: zeroAddress }, "Gateway address cannot be zero address"],
    [
      { peggedTokenAmount: 1000 as unknown as bigint },
      "Amount must be a bigint",
    ],
    [{ peggedTokenAmount: 0n }, "Amount must be greater than 0"],
  ])("returns the reason for %o", function (change, reason) {
    expect(validateRequestRedeem({ ...params, ...change })).toBe(reason);
  });
});

describe("checkRequestRedeem", function () {
  it("returns the validation reason and reads nothing", async function () {
    await expect(
      checkRequestRedeem(client, { ...params, peggedTokenAmount: 0n }),
    ).resolves.toBe("Amount must be greater than 0");
    expect(getWithdrawalDelayEnabled).not.toHaveBeenCalled();
  });

  it("reads the withdrawal delay flag of the gateway", async function () {
    vi.mocked(getWithdrawalDelayEnabled).mockResolvedValue(true);

    await expect(checkRequestRedeem(client, params)).resolves.toBeUndefined();

    expect(getWithdrawalDelayEnabled).toHaveBeenCalledExactlyOnceWith(client, {
      address: params.address,
    });
  });

  it("returns the reason when the withdrawal delay is not enabled", async function () {
    vi.mocked(getWithdrawalDelayEnabled).mockResolvedValue(false);

    await expect(checkRequestRedeem(client, params)).resolves.toBe(
      "Withdrawal delay is not enabled",
    );
  });
});

describe("requestRedeem", function () {
  it("rejects when the client has no account", async function () {
    await expect(
      requestRedeem({ chain: sepolia } as unknown as Client, params),
    ).rejects.toThrow("Client must have an account");
    expect(writeContract).not.toHaveBeenCalled();
  });

  it("rejects when the client has no chain", async function () {
    await expect(
      requestRedeem({ account } as unknown as Client, params),
    ).rejects.toThrow("Chain is not defined on wallet client");
    expect(writeContract).not.toHaveBeenCalled();
  });

  it("rejects with the validation reason", async function () {
    await expect(
      requestRedeem(client, { ...params, peggedTokenAmount: 0n }),
    ).rejects.toThrow("Amount must be greater than 0");
    expect(writeContract).not.toHaveBeenCalled();
  });

  it("calls writeContract one time and returns the hash", async function () {
    vi.mocked(writeContract).mockResolvedValue(hash);

    await expect(requestRedeem(client, params)).resolves.toBe(hash);

    expect(writeContract).toHaveBeenCalledExactlyOnceWith(client, {
      abi: gatewayAbi,
      account,
      address: params.address,
      args: [1000n],
      chain: sepolia,
      functionName: "requestRedeem",
    });
  });

  it("rejects with the error of writeContract", async function () {
    const error = new Error("execution reverted");
    vi.mocked(writeContract).mockRejectedValue(error);

    await expect(requestRedeem(client, params)).rejects.toBe(error);
  });
});

describe("encodeRequestRedeem", function () {
  it("encodes the requestRedeem call", function () {
    const data = encodeRequestRedeem({ peggedTokenAmount: 1000n });
    expect(decodeFunctionData({ abi: gatewayAbi, data })).toEqual({
      args: [1000n],
      functionName: "requestRedeem",
    });
  });
});
