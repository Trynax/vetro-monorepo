import {
  type Address,
  type Block,
  type Client,
  decodeFunctionData,
  zeroAddress,
} from "viem";
import { getBlock, writeContract } from "viem/actions";
import { sepolia } from "viem/chains";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { stakingVaultAbi } from "../../src/abi/stakingVaultAbi.ts";
import { getRequestDetails } from "../../src/actions/public/getRequestDetails.ts";
import {
  checkClaimWithdraw,
  claimWithdraw,
  encodeClaimWithdraw,
  validateClaimWithdraw,
} from "../../src/actions/wallet/claimWithdraw.ts";

vi.mock("../../src/actions/public/getRequestDetails.ts", () => ({
  getRequestDetails: vi.fn(),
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
  receiver: "0x2222222222222222222222222222222222222222" as Address,
  requestId: 7n,
};

const checkParams = { ...params, account: account.address };

const hash = `0x${"ab".repeat(32)}` as const;

const mockReads = function ({
  assets = 1000n,
  claimableAt = 1000n,
  owner = account.address,
  timestamp = 1000n,
}: {
  assets?: bigint;
  claimableAt?: bigint;
  owner?: Address;
  timestamp?: bigint;
}) {
  vi.mocked(getRequestDetails).mockResolvedValue({
    assets,
    claimableAt,
    owner,
  });
  vi.mocked(getBlock).mockResolvedValue({ timestamp } as Block);
};

describe("validateClaimWithdraw", function () {
  it("returns undefined for valid params", function () {
    expect(validateClaimWithdraw(params)).toBeUndefined();
  });

  it.each([
    [{ address: "0xinvalid" as Address }, "Invalid StakingVault address"],
    [{ address: zeroAddress }, "Invalid StakingVault address"],
    [{ receiver: "0xinvalid" as Address }, "Invalid receiver address"],
    [{ receiver: zeroAddress }, "Receiver address cannot be zero address"],
    [{ requestId: 7 as unknown as bigint }, "Request ID must be a bigint"],
  ])("returns the reason for %o", function (change, reason) {
    expect(validateClaimWithdraw({ ...params, ...change })).toBe(reason);
  });
});

describe("checkClaimWithdraw", function () {
  beforeEach(function () {
    vi.useFakeTimers({ now: 0 });
  });

  afterEach(function () {
    vi.useRealTimers();
  });

  it("returns the validation reason and reads nothing", async function () {
    await expect(
      checkClaimWithdraw(client, { ...checkParams, receiver: zeroAddress }),
    ).resolves.toBe("Receiver address cannot be zero address");
    expect(getRequestDetails).not.toHaveBeenCalled();
    expect(getBlock).not.toHaveBeenCalled();
  });

  it("reads the withdraw request and the latest block", async function () {
    mockReads({});

    await expect(
      checkClaimWithdraw(client, checkParams),
    ).resolves.toBeUndefined();

    expect(getRequestDetails).toHaveBeenCalledExactlyOnceWith(client, {
      address: params.address,
      requestId: 7n,
    });
    expect(getBlock).toHaveBeenCalledExactlyOnceWith(client);
  });

  it("returns the reason when the request does not exist", async function () {
    mockReads({ assets: 0n, claimableAt: 0n, owner: zeroAddress });

    await expect(checkClaimWithdraw(client, checkParams)).resolves.toBe(
      "No open withdraw request",
    );
  });

  it("returns the reason when the account is not the owner", async function () {
    mockReads({ owner: "0x4444444444444444444444444444444444444444" });

    await expect(checkClaimWithdraw(client, checkParams)).resolves.toBe(
      "Account is not the owner of the withdraw request",
    );
  });

  it("returns the reason when the request is not claimable yet", async function () {
    mockReads({ claimableAt: 1001n, timestamp: 1000n });

    await expect(checkClaimWithdraw(client, checkParams)).resolves.toBe(
      "Withdraw request is not claimable yet",
    );
  });

  it("returns undefined when the local clock reaches claimableAt before the latest block", async function () {
    vi.setSystemTime(1001_000);
    mockReads({ claimableAt: 1001n, timestamp: 1000n });

    await expect(
      checkClaimWithdraw(client, checkParams),
    ).resolves.toBeUndefined();
  });
});

describe("claimWithdraw", function () {
  it("rejects when the client has no account", async function () {
    await expect(
      claimWithdraw({ chain: sepolia } as unknown as Client, params),
    ).rejects.toThrow("Client must have an account");
    expect(writeContract).not.toHaveBeenCalled();
  });

  it("rejects when the client has no chain", async function () {
    await expect(
      claimWithdraw({ account } as unknown as Client, params),
    ).rejects.toThrow("Chain is not defined on wallet client");
    expect(writeContract).not.toHaveBeenCalled();
  });

  it("rejects with the validation reason", async function () {
    await expect(
      claimWithdraw(client, { ...params, receiver: zeroAddress }),
    ).rejects.toThrow("Receiver address cannot be zero address");
    expect(writeContract).not.toHaveBeenCalled();
  });

  it("calls writeContract one time and returns the hash", async function () {
    vi.mocked(writeContract).mockResolvedValue(hash);

    await expect(claimWithdraw(client, params)).resolves.toBe(hash);

    expect(writeContract).toHaveBeenCalledExactlyOnceWith(client, {
      abi: stakingVaultAbi,
      account,
      address: params.address,
      args: [7n, params.receiver],
      chain: sepolia,
      functionName: "claimWithdraw",
    });
  });

  it("rejects with the error of writeContract", async function () {
    const error = new Error("execution reverted");
    vi.mocked(writeContract).mockRejectedValue(error);

    await expect(claimWithdraw(client, params)).rejects.toBe(error);
  });
});

describe("encodeClaimWithdraw", function () {
  it("encodes the claimWithdraw call", function () {
    const data = encodeClaimWithdraw({
      receiver: params.receiver,
      requestId: 7n,
    });
    expect(decodeFunctionData({ abi: stakingVaultAbi, data })).toEqual({
      args: [7n, params.receiver],
      functionName: "claimWithdraw",
    });
  });
});
