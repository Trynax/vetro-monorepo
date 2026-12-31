import { type Address, type Client, zeroAddress, zeroHash } from "viem";
import { readContract } from "viem/actions";
import { hemi } from "viem/chains";
import { describe, expect, it, vi } from "vitest";

import { quoteOft } from "../../src/actions/public/quoteOft.ts";

vi.mock("viem/actions", () => ({
  readContract: vi.fn(),
}));

const validParameters = {
  address: "0x1234567890123456789012345678901234567890" as Address,
  amount: 1_000_000_000_000_000_001n,
  destinationChainId: hemi.id,
};

// @ts-expect-error - We only create an empty client for testing purposes
const client: Client = {};

describe("quoteOft", function () {
  it("should throw an error if client is not defined", async function () {
    await expect(
      // @ts-expect-error - Testing invalid input
      quoteOft(undefined, validParameters),
    ).rejects.toThrow("Client is not defined");
    expect(readContract).not.toHaveBeenCalled();
  });

  it("should throw an error if parameters are not provided", async function () {
    // @ts-expect-error - Testing invalid input
    await expect(quoteOft(client, undefined)).rejects.toThrow(
      "Parameters are required",
    );
    expect(readContract).not.toHaveBeenCalled();
  });

  it("should throw an error if address is zero address", async function () {
    const parameters = { ...validParameters, address: zeroAddress };
    await expect(quoteOft(client, parameters)).rejects.toThrow(
      "OFT address is invalid",
    );
    expect(readContract).not.toHaveBeenCalled();
  });

  it("should throw an error if amount is not a bigint", async function () {
    const parameters = { ...validParameters, amount: 1000 };
    // @ts-expect-error - Testing invalid input
    await expect(quoteOft(client, parameters)).rejects.toThrow(
      "Amount must be a bigint",
    );
    expect(readContract).not.toHaveBeenCalled();
  });

  it("should throw an error if amount is zero", async function () {
    const parameters = { ...validParameters, amount: 0n };
    await expect(quoteOft(client, parameters)).rejects.toThrow(
      "Amount must be greater than 0",
    );
    expect(readContract).not.toHaveBeenCalled();
  });

  it("should throw an error if destinationChainId has no LayerZero EID", async function () {
    const parameters = { ...validParameters, destinationChainId: 999_999 };
    await expect(quoteOft(client, parameters)).rejects.toThrow(
      "No LayerZero EID registered for chainId 999999",
    );
    expect(readContract).not.toHaveBeenCalled();
  });

  it("should quote with a zero min-out and return the sent and received amounts", async function () {
    vi.mocked(readContract).mockResolvedValueOnce([
      { maxAmountLD: 10n ** 30n, minAmountLD: 0n },
      [],
      { amountReceivedLD: 999_000_000_000_000_000n, amountSentLD: 10n ** 18n },
    ]);

    const result = await quoteOft(client, validParameters);

    expect(readContract).toHaveBeenCalledWith(client, {
      abi: expect.anything(),
      address: validParameters.address,
      args: [
        {
          amountLD: validParameters.amount,
          composeMsg: "0x",
          dstEid: 30329,
          extraOptions: "0x",
          minAmountLD: 0n,
          oftCmd: "0x",
          to: zeroHash,
        },
      ],
      functionName: "quoteOFT",
    });
    expect(result).toEqual({
      amountReceived: 999_000_000_000_000_000n,
      amountSent: 10n ** 18n,
    });
  });
});
