import { type Address, type Client, zeroAddress } from "viem";
import { sepolia } from "viem/chains";
import { withdraw as erc4626Withdraw } from "viem-erc4626/actions";
import { describe, expect, it, vi } from "vitest";

import { getCooldownEnabled } from "../../src/actions/public/getCooldownEnabled.ts";
import { getInstantWithdrawWhitelist } from "../../src/actions/public/getInstantWithdrawWhitelist.ts";
import {
  checkWithdraw,
  validateWithdraw,
  withdraw,
} from "../../src/actions/wallet/withdraw.ts";

vi.mock("../../src/actions/public/getCooldownEnabled.ts", () => ({
  getCooldownEnabled: vi.fn(),
}));
vi.mock("../../src/actions/public/getInstantWithdrawWhitelist.ts", () => ({
  getInstantWithdrawWhitelist: vi.fn(),
}));
vi.mock("viem-erc4626/actions", () => ({
  withdraw: vi.fn(),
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
  receiver: "0x4444444444444444444444444444444444444444" as Address,
};

const hash = `0x${"ab".repeat(32)}` as const;

describe("validateWithdraw", function () {
  it("returns undefined for valid params", function () {
    expect(validateWithdraw(params)).toBeUndefined();
  });

  it.each([
    [{ address: "0xinvalid" as Address }, "Invalid StakingVault address"],
    [{ address: zeroAddress }, "Invalid StakingVault address"],
    [{ owner: "0xinvalid" as Address }, "Invalid owner address"],
    [{ owner: zeroAddress }, "Owner address cannot be zero address"],
    [{ receiver: "0xinvalid" as Address }, "Invalid receiver address"],
    [{ receiver: zeroAddress }, "Receiver address cannot be zero address"],
    [{ assets: 1000 as unknown as bigint }, "Assets must be a bigint"],
    [{ assets: 0n }, "Assets must be greater than 0"],
  ])("returns the reason for %o", function (change, reason) {
    expect(validateWithdraw({ ...params, ...change })).toBe(reason);
  });
});

describe("checkWithdraw", function () {
  it("returns the validation reason and reads nothing", async function () {
    await expect(
      checkWithdraw(client, { ...params, assets: 0n }),
    ).resolves.toBe("Assets must be greater than 0");
    expect(getCooldownEnabled).not.toHaveBeenCalled();
    expect(getInstantWithdrawWhitelist).not.toHaveBeenCalled();
  });

  it("reads the cooldown flag and the whitelist entry of the owner", async function () {
    vi.mocked(getCooldownEnabled).mockResolvedValue(false);
    vi.mocked(getInstantWithdrawWhitelist).mockResolvedValue(false);

    await expect(checkWithdraw(client, params)).resolves.toBeUndefined();

    expect(getCooldownEnabled).toHaveBeenCalledExactlyOnceWith(client, {
      address: params.address,
    });
    expect(getInstantWithdrawWhitelist).toHaveBeenCalledExactlyOnceWith(
      client,
      { account: params.owner, address: params.address },
    );
  });

  it("returns undefined when the owner is on the whitelist", async function () {
    vi.mocked(getCooldownEnabled).mockResolvedValue(true);
    vi.mocked(getInstantWithdrawWhitelist).mockResolvedValue(true);

    await expect(checkWithdraw(client, params)).resolves.toBeUndefined();
  });

  it("returns the reason when the cooldown is on and the owner is not on the whitelist", async function () {
    vi.mocked(getCooldownEnabled).mockResolvedValue(true);
    vi.mocked(getInstantWithdrawWhitelist).mockResolvedValue(false);

    await expect(checkWithdraw(client, params)).resolves.toBe(
      "Instant withdraw is not allowed",
    );
  });
});

describe("withdraw", function () {
  it("rejects when the client has no account", async function () {
    await expect(
      withdraw({ chain: sepolia } as unknown as Client, params),
    ).rejects.toThrow("Client must have an account");
    expect(erc4626Withdraw).not.toHaveBeenCalled();
  });

  it("rejects when the client has no chain", async function () {
    await expect(
      withdraw({ account } as unknown as Client, params),
    ).rejects.toThrow("Chain is not defined on wallet client");
    expect(erc4626Withdraw).not.toHaveBeenCalled();
  });

  it("rejects with the validation reason", async function () {
    await expect(
      withdraw(client, { ...params, receiver: zeroAddress }),
    ).rejects.toThrow("Receiver address cannot be zero address");
    expect(erc4626Withdraw).not.toHaveBeenCalled();
  });

  it("sends one withdraw transaction and returns the hash", async function () {
    vi.mocked(erc4626Withdraw).mockResolvedValue(hash);

    await expect(withdraw(client, params)).resolves.toBe(hash);

    expect(erc4626Withdraw).toHaveBeenCalledExactlyOnceWith(client, params);
  });

  it("rejects with the error of the transaction", async function () {
    const error = new Error("execution reverted");
    vi.mocked(erc4626Withdraw).mockRejectedValue(error);

    await expect(withdraw(client, params)).rejects.toBe(error);
  });
});
