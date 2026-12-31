import { describe, expect, it, vi } from "vitest";

import * as graphql from "../src/graphql.ts";
import { getLoanAssetAddress } from "../src/morpho.ts";

vi.mock("../src/graphql.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/graphql.ts")>()),
  runQuery: vi.fn(),
}));

describe("morpho/getLoanAssetAddress", function () {
  it.each([
    undefined,
    {},
    { marketById: null },
    { marketById: {} },
    { marketById: { loanAsset: null } },
    { marketById: { loanAsset: {} } },
  ])("rejects a malformed Morpho response: %j", async function (response) {
    vi.mocked(graphql.runQuery).mockResolvedValue(response);

    await expect(
      getLoanAssetAddress({ marketId: `0x${"1".repeat(64)}` }),
    ).rejects.toBeInstanceOf(graphql.UpstreamGraphQLError);
  });

  it("returns null for a Morpho NOT_FOUND status", async function () {
    vi.mocked(graphql.runQuery).mockRejectedValue(
      new graphql.UpstreamGraphQLError(
        "No results matching given parameters",
        "NOT_FOUND",
      ),
    );

    await expect(
      getLoanAssetAddress({ marketId: `0x${"1".repeat(64)}` }),
    ).resolves.toBeNull();
  });

  it("rethrows a Morpho outage", async function () {
    const error = new graphql.UpstreamGraphQLError("Bad Gateway");
    vi.mocked(graphql.runQuery).mockRejectedValue(error);

    await expect(
      getLoanAssetAddress({ marketId: `0x${"1".repeat(64)}` }),
    ).rejects.toBe(error);
  });
});
