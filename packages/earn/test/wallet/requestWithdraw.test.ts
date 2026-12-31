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
import { getCooldownEnabled } from "../../src/actions/public/getCooldownEnabled.ts";
import {
  checkRequestWithdraw,
  encodeRequestWithdraw,
  requestWithdraw,
  validateRequestWithdraw,
} from "../../src/actions/wallet/requestWithdraw.ts";

vi.mock("../../src/actions/public/getCooldownEnabled.ts", () => ({
  getCooldownEnabled: vi.fn(),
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
  assets: 1000n,
  owner: "0x2222222222222222222222222222222222222222" as Address,
};

const hash = `0x${"ab".repeat(32)}` as const;

describe("validateRequestWithdraw", function () {
  it("returns undefined for valid params", function () {
    expect(validateRequestWithdraw(params)).toBeUndefined();
  });

  it.each([
    [{ address: "0xinvalid" as Address }, "Invalid StakingVault address"],
    [{ address: zeroAddress }, "Invalid StakingVault address"],
    [{ owner: "0xinvalid" as Address }, "Invalid owner address"],
    [{ owner: zeroAddress }, "Owner address cannot be zero address"],
    [{ assets: 1000 as unknown as bigint }, "Assets must be a bigint"],
    [{ assets: 0n }, "Assets must be greater than 0"],
    [{ assets: -1n }, "Assets must be greater than 0"],
  ])("returns the reason for %o", function (change, reason) {
    expect(validateRequestWithdraw({ ...params, ...change })).toBe(reason);
  });
});

describe("checkRequestWithdraw", function () {
  it("returns the validation reason and reads nothing", async function () {
    await expect(
      checkRequestWithdraw(client, { ...params, assets: 0n }),
    ).resolves.toBe("Assets must be greater than 0");
    expect(getCooldownEnabled).not.toHaveBeenCalled();
  });

  it("reads the cooldown flag of the staking vault", async function () {
    vi.mocked(getCooldownEnabled).mockResolvedValue(true);

    await expect(checkRequestWithdraw(client, params)).resolves.toBeUndefined();

    expect(getCooldownEnabled).toHaveBeenCalledExactlyOnceWith(client, {
      address: params.address,
    });
  });

  it("returns the reason when the cooldown is not enabled", async function () {
    vi.mocked(getCooldownEnabled).mockResolvedValue(false);

    await expect(checkRequestWithdraw(client, params)).resolves.toBe(
      "Cooldown is not enabled",
    );
  });
});

describe("requestWithdraw", function () {
  it("rejects when the client has no account", async function () {
    await expect(
      requestWithdraw({ chain: sepolia } as unknown as Client, params),
    ).rejects.toThrow("Client must have an account");
    expect(writeContract).not.toHaveBeenCalled();
  });

  it("rejects when the client has no chain", async function () {
    await expect(
      requestWithdraw({ account } as unknown as Client, params),
    ).rejects.toThrow("Chain is not defined on wallet client");
    expect(writeContract).not.toHaveBeenCalled();
  });

  it("rejects with the validation reason", async function () {
    await expect(
      requestWithdraw(client, { ...params, owner: zeroAddress }),
    ).rejects.toThrow("Owner address cannot be zero address");
    expect(writeContract).not.toHaveBeenCalled();
  });

  it("calls writeContract one time and returns the hash", async function () {
    vi.mocked(writeContract).mockResolvedValue(hash);

    await expect(requestWithdraw(client, params)).resolves.toBe(hash);

    expect(writeContract).toHaveBeenCalledExactlyOnceWith(client, {
      abi: stakingVaultAbi,
      account,
      address: params.address,
      args: [1000n, params.owner],
      chain: sepolia,
      functionName: "requestWithdraw",
    });
  });

  it("rejects with the error of writeContract", async function () {
    const error = new Error("execution reverted");
    vi.mocked(writeContract).mockRejectedValue(error);

    await expect(requestWithdraw(client, params)).rejects.toBe(error);
  });
});

describe("encodeRequestWithdraw", function () {
  it("encodes the requestWithdraw call", function () {
    const data = encodeRequestWithdraw({ assets: 1000n, owner: params.owner });
    expect(decodeFunctionData({ abi: stakingVaultAbi, data })).toEqual({
      args: [1000n, params.owner],
      functionName: "requestWithdraw",
    });
  });
});
