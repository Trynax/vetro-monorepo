import { describe, expect, it } from "vitest";

import { redactAddresses } from "../src/index.ts";

describe("redactAddresses", function () {
  it("redacts repeated mixed-case addresses without changing surrounding text", function () {
    expect(
      redactAddresses(
        "from 0x1234567890aBcDeF1234567890abcdef12345678 to 0xabcdefabcdefabcdefabcdefabcdefabcdefabcd",
      ),
    ).toBe("from [address] to [address]");
  });

  it("redacts consecutive calldata-padded addresses and preserves the selector", function () {
    expect(
      redactAddresses(
        "0x123456780000000000000000000000001234567890abcdef1234567890abcdef12345678000000000000000000000000abcdefabcdefabcdefabcdefabcdefabcdefabcd",
      ),
    ).toBe("0x12345678[data]");
  });

  it("redacts calldata whose selector ends in zeros", function () {
    const word = `${"a".repeat(62)}00`;
    expect(
      redactAddresses(
        `0x12345600${word}000000000000000000000000001234567890abcdef1234567890abcdef123456`,
      ),
    ).toBe("0x12345600[data]");
  });

  it("redacts addresses before and after numeric arguments without leaking digits", function () {
    const padded =
      "0000000000000000000000001234567890abcdef1234567890abcdef12345600";
    const number = `${"0".repeat(62)}10`;
    expect(redactAddresses(`0x12345678${padded}${number}`)).toBe(
      "0x12345678[data]",
    );
    expect(redactAddresses(`0x12345678${number}${padded}`)).toBe(
      "0x12345678[data]",
    );
  });

  it("preserves a selector ending in zeros", function () {
    const padded = `0000000000000000000000001234567890abcdef1234567890abcdef12345678`;
    expect(redactAddresses(`0x12345600${padded}`)).toBe("0x12345600[data]");
  });

  it("redacts addresses in a percent-encoded comma-separated list", function () {
    expect(
      redactAddresses(
        "0x1234567890abcdef1234567890abcdef12345678%2C0xabcdefabcdefabcdefabcdefabcdefabcdefabcd",
      ),
    ).toBe("[address]%2C[address]");
  });

  it("redacts addresses followed by non-hex word characters and adjacent addresses", function () {
    const first = "0x1234567890abcdef1234567890abcdef12345678";
    const second = "0xabcdefabcdefabcdefabcdefabcdefabcdefabcd";
    expect(redactAddresses(`${first}g`)).toBe("[address]g");
    expect(redactAddresses(`${first}_suffix`)).toBe("[address]_suffix");
    expect(redactAddresses(`${first}${second}`)).toBe("[address][address]");
  });

  it("redacts unaligned padded data", function () {
    expect(
      redactAddresses(
        "0xabc0000000000000000000000001234567890abcdef1234567890abcdef12345678",
      ),
    ).toBe("0xabc00000[data]");
  });

  it("redacts selector-free data with consecutive padded addresses", function () {
    const first = "1234567890abcdef1234567890abcdef12345678";
    const second = "abcdefabcdefabcdefabcdefabcdefabcdefabcd";
    const padding = "0".repeat(24);

    expect(redactAddresses(`0x${padding}${first}${padding}${second}`)).toBe(
      "0x00000000[data]",
    );
    expect(
      redactAddresses(
        `0x${"0".repeat(64)}${padding}${first}${padding}${second}`,
      ),
    ).toBe("0x00000000[data]");
  });

  it("redacts padded addresses with leading zeros", function () {
    const address = "001234567890abcdef1234567890abcdef123456";
    expect(redactAddresses(`0x${"0".repeat(24)}${address}`)).toBe("[address]");
  });

  it("preserves a transaction hash", function () {
    const hash = `0x${"abcdef12".repeat(8)}`;
    expect(redactAddresses(hash)).toBe(hash);
  });

  it("leaves short hex strings unchanged", function () {
    expect(redactAddresses("0x12345678")).toBe("0x12345678");
  });

  it("redacts a standalone padded word", function () {
    expect(
      redactAddresses(
        "0x0000000000000000000000001234567890abcdef1234567890abcdef12345678",
      ),
    ).toBe("[address]");
  });

  it("redacts right-padded bytes20 values", function () {
    const address = "1234567890abcdef1234567890abcdef12345678";
    expect(redactAddresses(`0x${address}${"0".repeat(24)}`)).toBe("[address]");
  });

  it("redacts truncated and nested data without relying on alignment", function () {
    const address = "1234567890abcdef1234567890abcdef12345678";
    expect(redactAddresses(`0xabcdef01ff${address.slice(0, 38)}...`)).toBe(
      "0xabcdef01[data]...",
    );
    expect(redactAddresses(`0xabcdef01deadbeef${address}ab`)).toBe(
      "0xabcdef01[data]",
    );
  });

  it("redacts hex data at the length boundaries around addresses and hashes", function () {
    expect(redactAddresses(`0x${"a".repeat(39)}`)).toBe(`0x${"a".repeat(39)}`);
    expect(redactAddresses(`0x${"a".repeat(40)}`)).toBe("[address]");
    expect(redactAddresses(`0x${"a".repeat(41)}`)).toBe("0xaaaaaaaa[data]");
    expect(redactAddresses(`0x${"a".repeat(63)}`)).toBe("0xaaaaaaaa[data]");
    expect(redactAddresses(`0x${"a".repeat(64)}`)).toBe(`0x${"a".repeat(64)}`);
    expect(redactAddresses(`0x${"a".repeat(65)}`)).toBe("0xaaaaaaaa[data]");
  });
});
