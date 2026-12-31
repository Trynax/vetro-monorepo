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
import { getRedeemRequest } from "../../src/actions/public/getRedeemRequest.ts";
import {
  cancelRedeemRequest,
  checkCancelRedeemRequest,
  encodeCancelRedeemRequest,
  validateCancelRedeemRequest,
} from "../../src/actions/wallet/cancelRedeemRequest.ts";

vi.mock("../../src/actions/public/getRedeemRequest.ts", () => ({
  getRedeemRequest: vi.fn(),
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
};

const hash = `0x${"ab".repeat(32)}` as const;

describe("validateCancelRedeemRequest", function () {
  it("returns undefined for valid params", function () {
    expect(validateCancelRedeemRequest(params)).toBeUndefined();
  });

  it.each([
    ["0xinvalid" as Address, "Invalid gateway address"],
    [zeroAddress, "Gateway address cannot be zero address"],
  ])("returns the reason for %s", function (address, reason) {
    expect(validateCancelRedeemRequest({ address })).toBe(reason);
  });
});

describe("checkCancelRedeemRequest", function () {
  it("returns the validation reason and reads nothing", async function () {
    await expect(
      checkCancelRedeemRequest(client, {
        account: account.address,
        address: zeroAddress,
      }),
    ).resolves.toBe("Gateway address cannot be zero address");
    expect(getRedeemRequest).not.toHaveBeenCalled();
  });

  it("reads the redeem request of the account", async function () {
    vi.mocked(getRedeemRequest).mockResolvedValue([1000n, 1_700_000_000n]);

    await expect(
      checkCancelRedeemRequest(client, { ...params, account: account.address }),
    ).resolves.toBeUndefined();

    expect(getRedeemRequest).toHaveBeenCalledExactlyOnceWith(client, {
      address: params.address,
      user: account.address,
    });
  });

  it("returns the reason when the account has no redeem request", async function () {
    vi.mocked(getRedeemRequest).mockResolvedValue([0n, 0n]);

    await expect(
      checkCancelRedeemRequest(client, { ...params, account: account.address }),
    ).resolves.toBe("No active redeem request");
  });
});

describe("cancelRedeemRequest", function () {
  it("rejects when the client has no account", async function () {
    await expect(
      cancelRedeemRequest({ chain: sepolia } as unknown as Client, params),
    ).rejects.toThrow("Client must have an account");
    expect(writeContract).not.toHaveBeenCalled();
  });

  it("rejects when the client has no chain", async function () {
    await expect(
      cancelRedeemRequest({ account } as unknown as Client, params),
    ).rejects.toThrow("Chain is not defined on wallet client");
    expect(writeContract).not.toHaveBeenCalled();
  });

  it("rejects with the validation reason", async function () {
    await expect(
      cancelRedeemRequest(client, { address: zeroAddress }),
    ).rejects.toThrow("Gateway address cannot be zero address");
    expect(writeContract).not.toHaveBeenCalled();
  });

  it("calls writeContract one time and returns the hash", async function () {
    vi.mocked(writeContract).mockResolvedValue(hash);

    await expect(cancelRedeemRequest(client, params)).resolves.toBe(hash);

    expect(writeContract).toHaveBeenCalledExactlyOnceWith(client, {
      abi: gatewayAbi,
      account,
      address: params.address,
      chain: sepolia,
      functionName: "cancelRedeemRequest",
    });
  });

  it("rejects with the error of writeContract", async function () {
    const error = new Error("execution reverted");
    vi.mocked(writeContract).mockRejectedValue(error);

    await expect(cancelRedeemRequest(client, params)).rejects.toBe(error);
  });
});

describe("encodeCancelRedeemRequest", function () {
  it("encodes the cancelRedeemRequest call", function () {
    const data = encodeCancelRedeemRequest();
    expect(decodeFunctionData({ abi: gatewayAbi, data })).toEqual({
      args: undefined,
      functionName: "cancelRedeemRequest",
    });
  });
});
