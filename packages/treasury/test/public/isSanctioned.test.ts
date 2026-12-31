import { type Address, type Client, zeroAddress } from "viem";
import { readContract } from "viem/actions";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { treasuryAbi } from "../../src/abi/treasuryAbi.ts";
import { isSanctioned } from "../../src/actions/public/isSanctioned.ts";

vi.mock("viem/actions", () => ({
  readContract: vi.fn(),
}));

const validParameters = {
  account: "0x1111111111111111111111111111111111111111" as Address,
  address: "0x1234567890123456789012345678901234567890" as Address,
};

// @ts-expect-error - We only create an empty client for testing purposes
const client: Client = {};

describe("isSanctioned", function () {
  beforeEach(function () {
    vi.resetAllMocks();
  });

  it("rejects a missing client", async function () {
    await expect(
      // @ts-expect-error - Testing invalid input
      isSanctioned(undefined, validParameters),
    ).rejects.toThrow("Client is not defined");
    expect(readContract).not.toHaveBeenCalled();
  });

  it("rejects missing parameters", async function () {
    // @ts-expect-error - Testing invalid input
    await expect(isSanctioned(client, undefined)).rejects.toThrow(
      "Parameters are required",
    );
    expect(readContract).not.toHaveBeenCalled();
  });

  it.each([undefined, "invalid_address", zeroAddress])(
    "rejects an invalid treasury address: %s",
    async function (address) {
      await expect(
        // @ts-expect-error - Testing invalid input
        isSanctioned(client, { ...validParameters, address }),
      ).rejects.toThrow("Treasury address is invalid");
      expect(readContract).not.toHaveBeenCalled();
    },
  );

  it.each([undefined, "invalid_address", zeroAddress])(
    "rejects an invalid account: %s",
    async function (account) {
      await expect(
        // @ts-expect-error - Testing invalid input
        isSanctioned(client, { ...validParameters, account }),
      ).rejects.toThrow("Account is invalid");
      expect(readContract).not.toHaveBeenCalled();
    },
  );

  it.each([true, false])(
    "reads the treasury for the requested account and returns %s",
    async function (sanctioned) {
      vi.mocked(readContract).mockResolvedValueOnce(sanctioned);

      await expect(isSanctioned(client, validParameters)).resolves.toBe(
        sanctioned,
      );
      expect(readContract).toHaveBeenCalledExactlyOnceWith(client, {
        abi: treasuryAbi,
        address: validParameters.address,
        args: [validParameters.account],
        functionName: "isSanctioned",
      });
    },
  );

  it("propagates a failed read", async function () {
    const error = new Error("RPC failure");
    vi.mocked(readContract).mockRejectedValueOnce(error);

    await expect(isSanctioned(client, validParameters)).rejects.toBe(error);
  });
});
