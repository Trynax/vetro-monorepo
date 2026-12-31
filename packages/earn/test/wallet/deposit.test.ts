import { type Address, type WalletClient, zeroAddress } from "viem";
import { writeContract } from "viem/actions";
import { sepolia } from "viem/chains";
import { describe, expect, it, vi } from "vitest";

import { stakingVaultAbi } from "../../src/abi/stakingVaultAbi.ts";
import { deposit, validateDeposit } from "../../src/actions/wallet/deposit.ts";
import { stakingVaultAddresses } from "../../src/stakingVaultAddresses.ts";

vi.mock("viem/actions", () => ({
  writeContract: vi.fn(),
}));

const mockWalletClient = {
  account: {
    address: "0x1111111111111111111111111111111111111111" as Address,
  },
  chain: sepolia,
} as unknown as WalletClient;

const params = {
  address: stakingVaultAddresses[0],
  assets: 1000n,
  receiver: "0x2222222222222222222222222222222222222222" as Address,
};

describe("validateDeposit", function () {
  it("returns undefined for valid params", function () {
    expect(validateDeposit(params)).toBeUndefined();
  });

  it.each([
    [{ address: "0xinvalid" as Address }, "Invalid StakingVault address"],
    [{ address: zeroAddress }, "Invalid StakingVault address"],
    [{ receiver: "0xinvalid" as Address }, "Invalid receiver address"],
    [{ receiver: zeroAddress }, "Receiver address cannot be zero address"],
    [{ assets: 1000 as unknown as bigint }, "Assets must be a bigint"],
    [{ assets: 0n }, "Assets must be greater than 0"],
    [{ assets: -1n }, "Assets must be greater than 0"],
  ])("returns the reason for %o", function (change, reason) {
    expect(validateDeposit({ ...params, ...change })).toBe(reason);
  });
});

describe("deposit", function () {
  it("rejects when the client has no account", async function () {
    await expect(
      deposit({ chain: sepolia } as unknown as WalletClient, params),
    ).rejects.toThrow("Client must have an account");
    expect(writeContract).not.toHaveBeenCalled();
  });

  it("rejects when the client has no chain", async function () {
    await expect(
      deposit(
        { account: mockWalletClient.account } as unknown as WalletClient,
        params,
      ),
    ).rejects.toThrow("Chain is not defined on wallet client");
    expect(writeContract).not.toHaveBeenCalled();
  });

  it("rejects with the validation reason", async function () {
    await expect(
      deposit(mockWalletClient, { ...params, receiver: zeroAddress }),
    ).rejects.toThrow("Receiver address cannot be zero address");
    expect(writeContract).not.toHaveBeenCalled();
  });

  it("calls writeContract one time and returns the hash", async function () {
    const hash = `0x${"ab".repeat(32)}` as const;
    vi.mocked(writeContract).mockResolvedValue(hash);

    await expect(deposit(mockWalletClient, params)).resolves.toBe(hash);

    expect(writeContract).toHaveBeenCalledExactlyOnceWith(mockWalletClient, {
      abi: stakingVaultAbi,
      account: mockWalletClient.account,
      address: params.address,
      args: [1000n, params.receiver],
      chain: sepolia,
      functionName: "deposit",
    });
  });

  it("rejects with the error of writeContract", async function () {
    const error = new Error("execution reverted");
    vi.mocked(writeContract).mockRejectedValue(error);

    await expect(deposit(mockWalletClient, params)).rejects.toBe(error);
  });
});
