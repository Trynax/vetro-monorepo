import type { Token } from "@vetro-protocol/core";
import {
  formatAmount,
  getTokenPrice,
  isUsdPriceMissing,
  parseTokenUnits,
} from "utils/token";
import { parseUnits as viemParseUnits } from "viem";
import { describe, expect, it } from "vitest";

describe("utils/token", function () {
  describe("formatAmount", function () {
    const decimals = 18;

    it('returns "0" when amount is defined as zero', function () {
      const result = formatAmount({
        amount: BigInt(0),
        decimals,
        isError: false,
      });

      expect(result).toBe("0");
    });

    it("formats amount with correct decimals when provided", function () {
      const result = formatAmount({
        amount: BigInt(1000000000000000000), // 1 token
        decimals,
        isError: false,
      });

      expect(result).toBe("1");
    });

    it("returns the formatted value if amount is defined, even on error", function () {
      const result = formatAmount({
        amount: BigInt(1000000000000000000),
        decimals,
        isError: true,
      });

      expect(result).toBe("1");
    });

    it("returns '...' when the amount is undefined and there's no error (loading state)", function () {
      const result = formatAmount({
        amount: undefined,
        decimals,
        isError: false,
      });

      expect(result).toBe("...");
    });

    it("formats amount with different decimal precision (6 decimals)", function () {
      const result = formatAmount({
        amount: BigInt(1000000), // 1 token with 6 decimals
        decimals: 6,
        isError: false,
      });

      expect(result).toBe("1");
    });

    it('returns "-" when amount is undefined and isError is true', function () {
      const result = formatAmount({
        amount: undefined,
        decimals,
        isError: true,
      });

      expect(result).toBe("-");
    });

    it("formats large amounts (1000 tokens) correctly", function () {
      const result = formatAmount({
        amount: BigInt("1000000000000000000000"), // 1000 tokens
        decimals,
        isError: false,
      });

      expect(result).toBe("1000");
    });

    it("formats smallest unit with full decimal precision", function () {
      const result = formatAmount({
        amount: BigInt(1), // smallest unit
        decimals,
        isError: false,
      });

      expect(result).toBe("0.000000000000000001");
    });

    it("appends symbol when amount is defined", function () {
      const result = formatAmount({
        amount: BigInt(1000000000000000000),
        decimals,
        isError: false,
        symbol: "ETH",
      });

      expect(result).toBe("1 ETH");
    });

    it("appends symbol when amount is zero", function () {
      const result = formatAmount({
        amount: 0n,
        decimals,
        isError: false,
        symbol: "ETH",
      });

      expect(result).toBe("0 ETH");
    });

    it('returns "..." without symbol when loading', function () {
      const result = formatAmount({
        amount: undefined,
        decimals,
        isError: false,
        symbol: "ETH",
      });

      expect(result).toBe("...");
    });

    it('returns "-" without symbol when error', function () {
      const result = formatAmount({
        amount: undefined,
        decimals,
        isError: true,
        symbol: "ETH",
      });

      expect(result).toBe("-");
    });
  });

  describe("getTokenPrice", function () {
    const baseToken = {
      address: "0x123",
      chainId: 1,
      decimals: 18,
      logoURI: "",
      name: "Test Token",
      symbol: "TOKEN",
    } as Token;

    it("should return the price based in the token symbol", function () {
      const token = { ...baseToken, symbol: "usdt" };
      const prices = { USDT: "0.99" };
      expect(getTokenPrice(token, prices)).toBe("0.99");
    });

    it("should return the price based in the token priceSymbol if defined", function () {
      const token = {
        ...baseToken,
        extensions: { priceSymbol: "usdt" },
        symbol: "usdt.e",
      };
      const prices = { USDT: "0.99" };
      expect(getTokenPrice(token, prices)).toBe("0.99");
    });
  });

  describe("isUsdPriceMissing", function () {
    const token = {
      address: "0x123",
      chainId: 1,
      decimals: 18,
      logoURI: "",
      name: "Test Token",
      symbol: "TOKEN",
    } as Token;

    it("returns false when the token has a positive price", function () {
      expect(isUsdPriceMissing({ prices: { TOKEN: "0.99" }, token })).toBe(
        false,
      );
    });

    it("returns true when the token has no price", function () {
      expect(isUsdPriceMissing({ prices: { OTHER: "1" }, token })).toBe(true);
    });

    it("returns true when the price is not a positive number", function () {
      for (const price of ["0", "-1", "NaN"]) {
        expect(isUsdPriceMissing({ prices: { TOKEN: price }, token })).toBe(
          true,
        );
      }
    });

    it("returns false while the prices or the token are not loaded", function () {
      expect(isUsdPriceMissing({ prices: undefined, token })).toBe(false);
      expect(isUsdPriceMissing({ prices: {}, token: undefined })).toBe(false);
    });
  });

  describe("parseTokenUnits", function () {
    // @ts-expect-error base token that will be extended per test
    const parseBaseToken: Token = {
      address: "0x0",
      chainId: 1,
      name: "TestToken",
      symbol: "TT",
    };
    it("should parse integer amounts correctly", function () {
      const token = { ...parseBaseToken, decimals: 6 };
      expect(parseTokenUnits("123", token)).toEqual(
        viemParseUnits("123", token.decimals),
      );
    });

    it("should parse decimal amounts correctly", function () {
      const token = { ...parseBaseToken, decimals: 6 };
      expect(parseTokenUnits("123.456789", token)).toEqual(
        viemParseUnits("123.456789", token.decimals),
      );
    });

    it("should truncate decimals exceeding token.decimals", function () {
      const token = { ...parseBaseToken, decimals: 4 };
      expect(parseTokenUnits("1.123456", token)).toEqual(
        viemParseUnits("1.1234", token.decimals),
      );
    });

    it("should handle no fraction part", function () {
      const token = { ...parseBaseToken, decimals: 2 };
      expect(parseTokenUnits("42", token)).toEqual(
        viemParseUnits("42", token.decimals),
      );
    });

    it("should handle zero amount", function () {
      const token = { ...parseBaseToken, decimals: 8 };
      expect(parseTokenUnits("0", token)).toEqual(
        viemParseUnits("0", token.decimals),
      );
    });

    it("should handle large integer amounts", function () {
      const token = { ...parseBaseToken, decimals: 18 };
      const largeAmount = "123456789012345678901234567890";
      expect(parseTokenUnits(largeAmount, token)).toEqual(
        viemParseUnits(largeAmount, token.decimals),
      );
    });

    it("should handle large decimal amounts", function () {
      const token = { ...parseBaseToken, decimals: 18 };
      const largeDecimalAmount = "12345678901234567890.123456789012345678";
      expect(parseTokenUnits(largeDecimalAmount, token)).toEqual(
        viemParseUnits(largeDecimalAmount, token.decimals),
      );
    });

    it("should handle large decimal amounts with many digits, truncating excess decimals", function () {
      const token = { ...parseBaseToken, decimals: 18 };
      // 30 digits in integer part, 30 in decimal part, but only 18 decimals should be kept
      const largeDecimalAmount =
        "123456789012345678901234567890.123456789012345678901234567890";
      const expected = viemParseUnits(
        "123456789012345678901234567890.123456789012345678",
        token.decimals,
      );
      expect(parseTokenUnits(largeDecimalAmount, token)).toEqual(expected);
    });

    it("returns 0n when the amount is undefined", function () {
      const token = { ...parseBaseToken, decimals: 6 };
      // @ts-expect-error testing invalid input
      expect(parseTokenUnits(undefined, token)).toEqual(0n);
    });

    it("returns 0n when the amount is an empty string", function () {
      const token = { ...parseBaseToken, decimals: 6 };
      expect(parseTokenUnits("", token)).toEqual(0n);
    });
  });
});
