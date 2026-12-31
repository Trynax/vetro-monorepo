import {
  type Address,
  type Client,
  decodeFunctionData,
  zeroAddress,
} from "viem";
import { writeContract } from "viem/actions";
import { sepolia } from "viem/chains";
import { describe, expect, it, vi } from "vitest";

import { stakingVaultAbi } from "../../src/abi/stakingVaultAbi.ts";
import { getRequestDetails } from "../../src/actions/public/getRequestDetails.ts";
import {
  cancelWithdraw,
  checkCancelWithdraw,
  encodeCancelWithdraw,
  validateCancelWithdraw,
} from "../../src/actions/wallet/cancelWithdraw.ts";

vi.mock("../../src/actions/public/getRequestDetails.ts", () => ({
  getRequestDetails: vi.fn(),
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
  requestId: 7n,
};

const checkParams = { ...params, account: account.address };

const hash = `0x${"ab".repeat(32)}` as const;

describe("validateCancelWithdraw", function () {
  it("returns undefined for valid params", function () {
    expect(validateCancelWithdraw(params)).toBeUndefined();
  });

  it.each([
    [{ address: "0xinvalid" as Address }, "Invalid StakingVault address"],
    [{ address: zeroAddress }, "Invalid StakingVault address"],
    [{ requestId: 7 as unknown as bigint }, "Request ID must be a bigint"],
  ])("returns the reason for %o", function (change, reason) {
    expect(validateCancelWithdraw({ ...params, ...change })).toBe(reason);
  });
});

describe("checkCancelWithdraw", function () {
  it("returns the validation reason and reads nothing", async function () {
    await expect(
      checkCancelWithdraw(client, { ...checkParams, address: zeroAddress }),
    ).resolves.toBe("Invalid StakingVault address");
    expect(getRequestDetails).not.toHaveBeenCalled();
  });

  it("reads the withdraw request", async function () {
    vi.mocked(getRequestDetails).mockResolvedValue({
      assets: 1000n,
      claimableAt: 1_700_000_000n,
      owner: account.address,
    });

    await expect(
      checkCancelWithdraw(client, checkParams),
    ).resolves.toBeUndefined();

    expect(getRequestDetails).toHaveBeenCalledExactlyOnceWith(client, params);
  });

  it("returns the reason when the request does not exist", async function () {
    vi.mocked(getRequestDetails).mockResolvedValue({
      assets: 0n,
      claimableAt: 0n,
      owner: zeroAddress,
    });

    await expect(checkCancelWithdraw(client, checkParams)).resolves.toBe(
      "No open withdraw request",
    );
  });

  it("returns the reason when the account is not the owner", async function () {
    vi.mocked(getRequestDetails).mockResolvedValue({
      assets: 1000n,
      claimableAt: 1_700_000_000n,
      owner: "0x4444444444444444444444444444444444444444",
    });

    await expect(checkCancelWithdraw(client, checkParams)).resolves.toBe(
      "Account is not the owner of the withdraw request",
    );
  });
});

describe("cancelWithdraw", function () {
  it("rejects when the client has no account", async function () {
    await expect(
      cancelWithdraw({ chain: sepolia } as unknown as Client, params),
    ).rejects.toThrow("Client must have an account");
    expect(writeContract).not.toHaveBeenCalled();
  });

  it("rejects when the client has no chain", async function () {
    await expect(
      cancelWithdraw({ account } as unknown as Client, params),
    ).rejects.toThrow("Chain is not defined on wallet client");
    expect(writeContract).not.toHaveBeenCalled();
  });

  it("rejects with the validation reason", async function () {
    await expect(
      cancelWithdraw(client, { ...params, address: zeroAddress }),
    ).rejects.toThrow("Invalid StakingVault address");
    expect(writeContract).not.toHaveBeenCalled();
  });

  it("calls writeContract one time and returns the hash", async function () {
    vi.mocked(writeContract).mockResolvedValue(hash);

    await expect(cancelWithdraw(client, params)).resolves.toBe(hash);

    expect(writeContract).toHaveBeenCalledExactlyOnceWith(client, {
      abi: stakingVaultAbi,
      account,
      address: params.address,
      args: [7n],
      chain: sepolia,
      functionName: "cancelWithdraw",
    });
  });

  it("rejects with the error of writeContract", async function () {
    const error = new Error("execution reverted");
    vi.mocked(writeContract).mockRejectedValue(error);

    await expect(cancelWithdraw(client, params)).rejects.toBe(error);
  });
});

describe("encodeCancelWithdraw", function () {
  it("encodes the cancelWithdraw call", function () {
    const data = encodeCancelWithdraw({ requestId: 7n });
    expect(decodeFunctionData({ abi: stakingVaultAbi, data })).toEqual({
      args: [7n],
      functionName: "cancelWithdraw",
    });
  });
});
