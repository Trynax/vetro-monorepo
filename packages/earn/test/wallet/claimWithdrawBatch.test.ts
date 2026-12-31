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
  checkClaimWithdrawBatch,
  claimWithdrawBatch,
  encodeClaimWithdrawBatch,
  validateClaimWithdrawBatch,
} from "../../src/actions/wallet/claimWithdrawBatch.ts";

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
  requestIds: [7n, 9n],
};

const checkParams = { ...params, account: account.address };

const hash = `0x${"ab".repeat(32)}` as const;

const claimable = { assets: 1000n, claimableAt: 1000n, owner: account.address };

const mockReads = function (
  requests: { assets: bigint; claimableAt: bigint; owner: Address }[],
  timestamp = 1000n,
) {
  requests.forEach(function (request) {
    vi.mocked(getRequestDetails).mockResolvedValueOnce(request);
  });
  vi.mocked(getBlock).mockResolvedValue({ timestamp } as Block);
};

describe("validateClaimWithdrawBatch", function () {
  it("returns undefined for valid params", function () {
    expect(validateClaimWithdrawBatch(params)).toBeUndefined();
  });

  it.each([
    [{ address: "0xinvalid" as Address }, "Invalid StakingVault address"],
    [{ address: zeroAddress }, "Invalid StakingVault address"],
    [{ receiver: "0xinvalid" as Address }, "Invalid receiver address"],
    [{ receiver: zeroAddress }, "Receiver address cannot be zero address"],
    [{ requestIds: 7n as unknown as bigint[] }, "Request IDs must be an array"],
    [{ requestIds: [] }, "Request IDs array cannot be empty"],
    [
      { requestIds: [7n, 9 as unknown as bigint] },
      "All request IDs must be bigints",
    ],
  ])("returns the reason for %o", function (change, reason) {
    expect(validateClaimWithdrawBatch({ ...params, ...change })).toBe(reason);
  });
});

describe("checkClaimWithdrawBatch", function () {
  beforeEach(function () {
    vi.useFakeTimers({ now: 0 });
  });

  afterEach(function () {
    vi.useRealTimers();
  });

  it("returns the validation reason and reads nothing", async function () {
    await expect(
      checkClaimWithdrawBatch(client, { ...checkParams, requestIds: [] }),
    ).resolves.toBe("Request IDs array cannot be empty");
    expect(getRequestDetails).not.toHaveBeenCalled();
    expect(getBlock).not.toHaveBeenCalled();
  });

  it("reads each withdraw request and the latest block one time", async function () {
    mockReads([claimable, claimable]);

    await expect(
      checkClaimWithdrawBatch(client, checkParams),
    ).resolves.toBeUndefined();

    expect(getRequestDetails).toHaveBeenCalledTimes(2);
    expect(getRequestDetails).toHaveBeenNthCalledWith(1, client, {
      address: params.address,
      requestId: 7n,
    });
    expect(getRequestDetails).toHaveBeenNthCalledWith(2, client, {
      address: params.address,
      requestId: 9n,
    });
    expect(getBlock).toHaveBeenCalledExactlyOnceWith(client);
  });

  it("returns the reason when a request does not exist", async function () {
    mockReads([claimable, { assets: 0n, claimableAt: 0n, owner: zeroAddress }]);

    await expect(checkClaimWithdrawBatch(client, checkParams)).resolves.toBe(
      "No open withdraw request",
    );
  });

  it("returns the reason when the account is not the owner", async function () {
    mockReads([
      { ...claimable, owner: "0x4444444444444444444444444444444444444444" },
      claimable,
    ]);

    await expect(checkClaimWithdrawBatch(client, checkParams)).resolves.toBe(
      "Account is not the owner of the withdraw request",
    );
  });

  it("returns the reason of the second request when the first is claimable", async function () {
    mockReads([claimable, { ...claimable, claimableAt: 1001n }]);

    await expect(checkClaimWithdrawBatch(client, checkParams)).resolves.toBe(
      "Withdraw request is not claimable yet",
    );
  });

  it("returns the reason of the first request when both requests fail", async function () {
    mockReads([
      { ...claimable, claimableAt: 1001n },
      { ...claimable, owner: "0x4444444444444444444444444444444444444444" },
    ]);

    await expect(checkClaimWithdrawBatch(client, checkParams)).resolves.toBe(
      "Withdraw request is not claimable yet",
    );
  });

  it("returns undefined when the local clock reaches claimableAt before the latest block", async function () {
    vi.setSystemTime(1001_000);
    mockReads([claimable, { ...claimable, claimableAt: 1001n }]);

    await expect(
      checkClaimWithdrawBatch(client, checkParams),
    ).resolves.toBeUndefined();
  });
});

describe("claimWithdrawBatch", function () {
  it("rejects when the client has no account", async function () {
    await expect(
      claimWithdrawBatch({ chain: sepolia } as unknown as Client, params),
    ).rejects.toThrow("Client must have an account");
    expect(writeContract).not.toHaveBeenCalled();
  });

  it("rejects when the client has no chain", async function () {
    await expect(
      claimWithdrawBatch({ account } as unknown as Client, params),
    ).rejects.toThrow("Chain is not defined on wallet client");
    expect(writeContract).not.toHaveBeenCalled();
  });

  it("rejects with the validation reason", async function () {
    await expect(
      claimWithdrawBatch(client, { ...params, requestIds: [] }),
    ).rejects.toThrow("Request IDs array cannot be empty");
    expect(writeContract).not.toHaveBeenCalled();
  });

  it("calls writeContract one time and returns the hash", async function () {
    vi.mocked(writeContract).mockResolvedValue(hash);

    await expect(claimWithdrawBatch(client, params)).resolves.toBe(hash);

    expect(writeContract).toHaveBeenCalledExactlyOnceWith(client, {
      abi: stakingVaultAbi,
      account,
      address: params.address,
      args: [[7n, 9n], params.receiver],
      chain: sepolia,
      functionName: "claimWithdrawBatch",
    });
  });

  it("rejects with the error of writeContract", async function () {
    const error = new Error("execution reverted");
    vi.mocked(writeContract).mockRejectedValue(error);

    await expect(claimWithdrawBatch(client, params)).rejects.toBe(error);
  });
});

describe("encodeClaimWithdrawBatch", function () {
  it("encodes the claimWithdrawBatch call", function () {
    const data = encodeClaimWithdrawBatch({
      receiver: params.receiver,
      requestIds: [7n, 9n],
    });
    expect(decodeFunctionData({ abi: stakingVaultAbi, data })).toEqual({
      args: [[7n, 9n], params.receiver],
      functionName: "claimWithdrawBatch",
    });
  });
});
