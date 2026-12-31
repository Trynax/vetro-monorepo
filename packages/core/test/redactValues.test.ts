import { describe, expect, it } from "vitest";

import { redactValues } from "../src/index.ts";

describe("redactValues", function () {
  it("redacts nested keys and values while preserving cycles and non-plain objects", function () {
    const address = "0x1234567890abcdef1234567890abcdef12345678";
    const date = new Date("2024-01-01T00:00:00Z");
    const input: Record<string, unknown> = {
      [address]: [address, { message: `Account ${address}` }],
      date,
    };
    input.self = input;

    const result = redactValues(input) as Record<string, unknown>;

    expect(result["[address]"]).toEqual([
      "[address]",
      { message: "Account [address]" },
    ]);
    expect(result.date).toBe(date);
    expect(result.self).toBe(result);
    expect(input[address]).toEqual([
      address,
      { message: `Account ${address}` },
    ]);
  });
});
