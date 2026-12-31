import { QueryClient } from "@tanstack/react-query";
import { treasuryAddressOptions } from "hooks/useTreasuryAddress";
import { mainnet } from "networks/mainnet";
import type { Address, Client } from "viem";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchIsSanctioned } from "../../src/fetchers/fetchIsSanctioned";

const mocks = vi.hoisted(() => ({
  gatewayAddresses: [
    "0x0000000000000000000000000000000000000101" as Address,
    "0x0000000000000000000000000000000000000102" as Address,
  ],
  getTreasury: vi.fn(),
  isSanctioned: vi.fn(),
}));

vi.mock("@vetro-protocol/gateway", () => ({
  gatewayAddresses: mocks.gatewayAddresses,
}));

vi.mock("@vetro-protocol/gateway/actions", () => ({
  getTreasury: mocks.getTreasury,
}));

vi.mock("@vetro-protocol/treasury/actions", () => ({
  isSanctioned: mocks.isSanctioned,
}));

const address = "0x0000000000000000000000000000000000000020" as Address;
const treasuryOne = "0x0000000000000000000000000000000000000201" as Address;
const treasuryTwo = "0x0000000000000000000000000000000000000202" as Address;

// @ts-expect-error - We only create an empty client for testing purposes
const client: Client = {};

describe("fetchIsSanctioned", function () {
  let queryClient: QueryClient;

  beforeEach(function () {
    vi.resetAllMocks();
    queryClient = new QueryClient({
      defaultOptions: { queries: { gcTime: Infinity, retry: false } },
    });
    mocks.getTreasury
      .mockResolvedValueOnce(treasuryOne)
      .mockResolvedValueOnce(treasuryTwo);
  });

  afterEach(function () {
    queryClient.clear();
  });

  it("checks each gateway's treasury for the requested account", async function () {
    mocks.isSanctioned.mockResolvedValue(false);

    await expect(
      fetchIsSanctioned({ address, client, queryClient }),
    ).resolves.toBe(false);
    expect(mocks.getTreasury).toHaveBeenCalledTimes(2);
    expect(mocks.getTreasury).toHaveBeenNthCalledWith(1, client, {
      address: mocks.gatewayAddresses[0],
    });
    expect(mocks.getTreasury).toHaveBeenNthCalledWith(2, client, {
      address: mocks.gatewayAddresses[1],
    });
    expect(mocks.isSanctioned).toHaveBeenCalledTimes(2);
    expect(mocks.isSanctioned).toHaveBeenNthCalledWith(1, client, {
      account: address,
      address: treasuryOne,
    });
    expect(mocks.isSanctioned).toHaveBeenNthCalledWith(2, client, {
      account: address,
      address: treasuryTwo,
    });
  });

  it("blocks despite another gateway's treasury read failing", async function () {
    mocks.getTreasury
      .mockReset()
      .mockRejectedValueOnce(new Error("RPC failure"))
      .mockResolvedValueOnce(treasuryTwo);
    mocks.isSanctioned.mockResolvedValue(true);

    await expect(
      fetchIsSanctioned({ address, client, queryClient }),
    ).resolves.toBe(true);
  });

  it.each([0, 1])(
    "blocks when sanctions read %i rejects and the other treasury returns true",
    async function (failedReadIndex) {
      if (failedReadIndex === 0) {
        mocks.isSanctioned
          .mockRejectedValueOnce(new Error("RPC failure"))
          .mockResolvedValueOnce(true);
      } else {
        mocks.isSanctioned
          .mockResolvedValueOnce(true)
          .mockRejectedValueOnce(new Error("RPC failure"));
      }

      await expect(
        fetchIsSanctioned({ address, client, queryClient }),
      ).resolves.toBe(true);
    },
  );

  it.each(["treasury", "sanctions"])(
    "rejects when a %s read fails and no treasury flags the account",
    async function (failedRead) {
      const error = new Error("RPC failure");
      mocks.isSanctioned.mockResolvedValue(false);
      if (failedRead === "treasury") {
        mocks.getTreasury
          .mockReset()
          .mockResolvedValueOnce(treasuryOne)
          .mockRejectedValueOnce(error);
      } else {
        mocks.isSanctioned
          .mockResolvedValueOnce(false)
          .mockRejectedValueOnce(error);
      }

      await expect(
        fetchIsSanctioned({ address, client, queryClient }),
      ).rejects.toBe(error);
    },
  );

  it("rejects when every sanctions read fails", async function () {
    const error = new Error("RPC failure");
    mocks.isSanctioned.mockRejectedValue(error);

    await expect(
      fetchIsSanctioned({ address, client, queryClient }),
    ).rejects.toBe(error);
  });

  it("reuses the shared mainnet treasury cache while refreshing sanctions", async function () {
    await Promise.all(
      mocks.gatewayAddresses.map((gatewayAddress) =>
        queryClient.ensureQueryData(
          treasuryAddressOptions({
            chainId: mainnet.id,
            client,
            gatewayAddress,
          }),
        ),
      ),
    );
    mocks.isSanctioned.mockResolvedValue(false);

    await expect(
      fetchIsSanctioned({ address, client, queryClient }),
    ).resolves.toBe(false);
    mocks.isSanctioned.mockResolvedValue(true);
    await expect(
      fetchIsSanctioned({ address, client, queryClient }),
    ).resolves.toBe(true);

    expect(mocks.getTreasury).toHaveBeenCalledTimes(2);
    expect(mocks.isSanctioned).toHaveBeenCalledTimes(4);
    expect(mocks.isSanctioned).toHaveBeenNthCalledWith(3, client, {
      account: address,
      address: treasuryOne,
    });
    expect(mocks.isSanctioned).toHaveBeenNthCalledWith(4, client, {
      account: address,
      address: treasuryTwo,
    });
  });

  it("retries a failed treasury lookup without refetching a cached treasury", async function () {
    const error = new Error("RPC failure");
    mocks.getTreasury
      .mockReset()
      .mockResolvedValueOnce(treasuryOne)
      .mockRejectedValueOnce(error);
    mocks.isSanctioned.mockResolvedValue(false);

    await expect(
      fetchIsSanctioned({ address, client, queryClient }),
    ).rejects.toBe(error);

    mocks.getTreasury.mockResolvedValueOnce(treasuryTwo);

    await expect(
      fetchIsSanctioned({ address, client, queryClient }),
    ).resolves.toBe(false);
    expect(mocks.getTreasury).toHaveBeenCalledTimes(3);
    expect(mocks.getTreasury).toHaveBeenNthCalledWith(3, client, {
      address: mocks.gatewayAddresses[1],
    });
    expect(mocks.isSanctioned).toHaveBeenCalledTimes(3);
  });
});
