import {
  type Address,
  type Client,
  decodeFunctionData,
  padHex,
  zeroAddress,
} from "viem";
import { writeContract } from "viem/actions";
import { bsc, hemi } from "viem/chains";
import { describe, expect, it, vi } from "vitest";

import { oftAbi } from "../../src/abi/oftAbi.ts";
import { quoteOft } from "../../src/actions/public/quoteOft.ts";
import {
  checkSend,
  encodeSend,
  send,
  validateSend,
} from "../../src/actions/wallet/send.ts";

vi.mock("../../src/actions/public/quoteOft.ts", () => ({
  quoteOft: vi.fn(),
}));
vi.mock("viem/actions", () => ({
  writeContract: vi.fn(),
}));

const account = {
  address: "0x1111111111111111111111111111111111111111" as Address,
  type: "json-rpc" as const,
};

const client = { account, chain: bsc } as unknown as Client;

const params = {
  address: "0x3333333333333333333333333333333333333333" as Address,
  amount: 1000n,
  destinationChainId: hemi.id,
  minAmount: 990n,
  recipient: "0x2222222222222222222222222222222222222222" as Address,
};

const fee = { lzTokenFee: 0n, nativeFee: 7_000_000n };

const sendParam = {
  amountLD: 1000n,
  composeMsg: "0x",
  dstEid: 30329,
  extraOptions: "0x",
  minAmountLD: 990n,
  oftCmd: "0x",
  to: padHex(params.recipient, { size: 32 }),
};

const hash = `0x${"ab".repeat(32)}` as const;

describe("validateSend", function () {
  it("returns undefined for valid params", function () {
    expect(validateSend(params)).toBeUndefined();
  });

  it.each([
    [{ address: "0xinvalid" as Address }, "OFT address is invalid"],
    [{ address: zeroAddress }, "OFT address is invalid"],
    [{ recipient: "0xinvalid" as Address }, "Recipient address is invalid"],
    [{ recipient: zeroAddress }, "Recipient address is invalid"],
    [{ amount: 1000 as unknown as bigint }, "Amount must be a bigint"],
    [{ amount: 0n }, "Amount must be greater than 0"],
    [{ minAmount: 990 as unknown as bigint }, "Min amount must be a bigint"],
    [{ minAmount: 0n }, "Min amount must be greater than 0"],
    [{ minAmount: 1001n }, "Min amount must be less than or equal to amount"],
    [{ destinationChainId: 999_999 }, "Unsupported destination chain"],
  ])("returns the reason for %o", function (change, reason) {
    expect(validateSend({ ...params, ...change })).toBe(reason);
  });
});

describe("checkSend", function () {
  it("returns the validation reason and reads nothing", async function () {
    await expect(checkSend(client, { ...params, amount: 0n })).resolves.toBe(
      "Amount must be greater than 0",
    );
    expect(quoteOft).not.toHaveBeenCalled();
  });

  it("returns the reason when the client has no chain", async function () {
    await expect(
      checkSend({ account } as unknown as Client, params),
    ).resolves.toBe("Chain is not defined on client");
    expect(quoteOft).not.toHaveBeenCalled();
  });

  it("returns the reason when the destination chain is the chain of the client", async function () {
    await expect(
      checkSend(client, { ...params, destinationChainId: bsc.id }),
    ).resolves.toBe("Destination chain must be different from source chain");
    expect(quoteOft).not.toHaveBeenCalled();
  });

  it("returns the reason when the received amount is below the min amount", async function () {
    vi.mocked(quoteOft).mockResolvedValue({
      amountReceived: 989n,
      amountSent: 1000n,
    });

    await expect(checkSend(client, params)).resolves.toBe(
      "Received amount is below the min amount",
    );
  });

  it("quotes the OFT and returns undefined when the send can go", async function () {
    vi.mocked(quoteOft).mockResolvedValue({
      amountReceived: 990n,
      amountSent: 1000n,
    });

    await expect(checkSend(client, params)).resolves.toBeUndefined();

    expect(quoteOft).toHaveBeenCalledExactlyOnceWith(client, {
      address: params.address,
      amount: 1000n,
      destinationChainId: hemi.id,
    });
  });
});

describe("send", function () {
  it("rejects when the client has no account", async function () {
    await expect(
      send({ chain: bsc } as unknown as Client, { ...params, fee }),
    ).rejects.toThrow("Client must have an account");
    expect(writeContract).not.toHaveBeenCalled();
  });

  it("rejects when the client has no chain", async function () {
    await expect(
      send({ account } as unknown as Client, { ...params, fee }),
    ).rejects.toThrow("Chain is not defined on wallet client");
    expect(writeContract).not.toHaveBeenCalled();
  });

  it("rejects with the validation reason", async function () {
    await expect(
      send(client, { ...params, fee, minAmount: 0n }),
    ).rejects.toThrow("Min amount must be greater than 0");
    expect(writeContract).not.toHaveBeenCalled();
  });

  it("rejects when the destination chain is the chain of the client", async function () {
    await expect(
      send(client, { ...params, destinationChainId: bsc.id, fee }),
    ).rejects.toThrow("Destination chain must be different from source chain");
    expect(writeContract).not.toHaveBeenCalled();
  });

  it("rejects when the native fee is not a bigint", async function () {
    await expect(
      send(client, {
        ...params,
        fee: { lzTokenFee: 0n, nativeFee: 7 as unknown as bigint },
      }),
    ).rejects.toThrow("Fee must have a bigint native fee");
    expect(writeContract).not.toHaveBeenCalled();
  });

  it("rejects when the fee has a LayerZero token fee", async function () {
    await expect(
      send(client, { ...params, fee: { lzTokenFee: 1n, nativeFee: 7n } }),
    ).rejects.toThrow("LayerZero token fee is not supported");
    expect(writeContract).not.toHaveBeenCalled();
  });

  it("calls writeContract one time with the fee as value and returns the hash", async function () {
    vi.mocked(writeContract).mockResolvedValue(hash);

    await expect(send(client, { ...params, fee })).resolves.toBe(hash);

    expect(writeContract).toHaveBeenCalledExactlyOnceWith(client, {
      abi: oftAbi,
      account,
      address: params.address,
      args: [sendParam, fee, account.address],
      chain: bsc,
      functionName: "send",
      value: 7_000_000n,
    });
  });

  it("rejects with the error of writeContract", async function () {
    const error = new Error("execution reverted");
    vi.mocked(writeContract).mockRejectedValue(error);

    await expect(send(client, { ...params, fee })).rejects.toBe(error);
  });
});

describe("encodeSend", function () {
  it("encodes the send call", function () {
    const data = encodeSend({
      ...params,
      fee,
      refundAddress: account.address,
    });
    expect(decodeFunctionData({ abi: oftAbi, data })).toEqual({
      args: [sendParam, fee, account.address],
      functionName: "send",
    });
  });
});
