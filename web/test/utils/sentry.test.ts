/* eslint camelcase: off -- Stored Sentry events use the SDK's wire format. */
import { type ErrorEvent } from "@sentry/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { beforeSend, isWalletExtensionError } from "../../src/utils/sentry";

vi.mock("../../src/utils/connectOrigins", () => ({
  connectOrigins: ["https://api.vetro.org", "https://api.example.com"],
}));

describe("beforeSend", function () {
  beforeEach(() =>
    vi.stubGlobal("location", { origin: "https://app.vetro.org" }),
  );
  afterEach(() => vi.unstubAllGlobals());

  it("cleans a stored browser error event", function () {
    const account = "0x00000a11CE00000000000000000000000000BeEF";
    const vault = "0x476310E34D2810f7d79C43A74E4D79405bd7a925";
    const marketId =
      "0x7d1306d23f9f1e419697b8275001db9ea74b3c75190a7db8f5d81fed2fb94561";
    const event: ErrorEvent = {
      breadcrumbs: [
        {
          category: "navigation",
          data: { from: "/en/earn", to: `/en/earn/variable-yield/${vault}` },
          timestamp: 1797595105.041,
        },
        {
          category: "fetch",
          data: {
            method: "GET",
            status_code: 200,
            url: `https://api.vetro.org/variable-stake/exit-tickets/${account}`,
          },
          level: "info",
          timestamp: 1797595105.043,
          type: "http",
        },
        {
          category: "fetch",
          data: {
            method: "GET",
            status_code: 200,
            url: `https://api.vetro.org/borrow/${marketId}/collateral-assets`,
          },
          level: "info",
          timestamp: 1797595105.044,
          type: "http",
        },
        {
          category: "fetch",
          data: {
            method: "HEAD",
            status_code: 200,
            url: "https://euc.li/example-user.eth",
          },
          level: "info",
          timestamp: 1797595105.045,
          type: "http",
        },
        {
          category: "fetch",
          data: { method: "GET", url: "https://ipfs.io/ipfs/avatar" },
          type: "http",
        },
      ],
      contexts: {
        culture: {
          calendar: "gregory",
          locale: "en-US",
          timezone: "America/New_York",
        },
        trace: {
          span_id: "a0d61e7b3ec5463c",
          trace_id: "73182dc631db4b43a619b3b81c821848",
        },
      },
      environment: "production",
      event_id: "c07a47bd64354ed58569e7ad1d6ae7ac",
      exception: {
        values: [
          {
            mechanism: {
              handled: false,
              type: "auto.browser.global_handlers.onunhandledrejection",
            },
            type: "EstimateGasExecutionError",
            value: `Execution reverted for an unknown reason.\n\nEstimate Gas Arguments:\n  from:  ${account}\n  to:    0xCBA2Ffa0AC52d7871a4221a871793Eb788013faB\n  data:  0xa9059cbb00000000000000000000000000000a11ce00000000000000000000000000beef00000000000000000000000000000000000000000000000014d1120d7b160000\n\nDetails: execution reverted\nVersion: viem@2.58.4`,
          },
        ],
      },
      level: "error",
      platform: "javascript",
      request: {
        headers: {
          Referer: "https://app.vetro.org/en/earn",
          "User-Agent": "Mozilla/5.0",
        },
        url: `https://app.vetro.org/en/earn/variable-yield/${vault}`,
      },
      tags: { "evm wallet": "MetaMask" },
      transaction: "/:lang",
      type: undefined,
    };

    expect(beforeSend(event, {})).toEqual({
      breadcrumbs: [
        {
          category: "navigation",
          data: { from: "/en/earn", to: "/en/earn/variable-yield/[address]" },
          timestamp: 1797595105.041,
        },
        {
          category: "fetch",
          data: {
            method: "GET",
            status_code: 200,
            url: "https://api.vetro.org/variable-stake/exit-tickets/[address]",
          },
          level: "info",
          timestamp: 1797595105.043,
          type: "http",
        },
        {
          category: "fetch",
          data: {
            method: "GET",
            status_code: 200,
            url: `https://api.vetro.org/borrow/${marketId}/collateral-assets`,
          },
          level: "info",
          timestamp: 1797595105.044,
          type: "http",
        },
      ],
      contexts: {
        trace: {
          span_id: "a0d61e7b3ec5463c",
          trace_id: "73182dc631db4b43a619b3b81c821848",
        },
      },
      environment: "production",
      event_id: "c07a47bd64354ed58569e7ad1d6ae7ac",
      exception: {
        values: [
          {
            mechanism: {
              handled: false,
              type: "auto.browser.global_handlers.onunhandledrejection",
            },
            type: "EstimateGasExecutionError",
            value:
              "Execution reverted for an unknown reason.\n\nEstimate Gas Arguments:\n  from:  [address]\n  to:    [address]\n  data:  0xa9059cbb[data]\n\nDetails: execution reverted\nVersion: viem@2.58.4",
          },
        ],
      },
      level: "error",
      platform: "javascript",
      request: {
        headers: {
          Referer: "https://app.vetro.org/en/earn",
          "User-Agent": "Mozilla/5.0",
        },
        url: "https://app.vetro.org/en/earn/variable-yield/[address]",
      },
      tags: { "evm wallet": "MetaMask" },
      transaction: "/:lang",
      type: undefined,
    });
  });

  it("redacts addresses throughout an error event and removes unlisted requests and culture", function () {
    const address = "0x1234567890abcdef1234567890abcdef12345678";
    const event = {
      breadcrumbs: [
        {
          category: "fetch",
          data: {
            method: "GET",
            url: `https://api.example.com/balance/${address}`,
          },
          message: `Account ${address}`,
        },
        {
          category: "fetch",
          data: { url: "https://euc.li/alice.eth" },
        },
        {
          category: "console",
          message: "Something happened",
        },
      ],
      contexts: {
        browser: { name: "Chrome" },
        culture: { timezone: "America/New_York" },
      },
      exception: {
        values: [{ type: "Error", value: `Failed for ${address}` }],
      },
      extra: { [address]: { accounts: [address] } },
      request: { url: `https://app.example.com/${address}` },
      tags: { account: address },
      type: undefined,
    };

    expect(beforeSend(event, {})).toEqual({
      breadcrumbs: [
        {
          category: "fetch",
          data: {
            method: "GET",
            url: "https://api.example.com/balance/[address]",
          },
          message: "Account [address]",
        },
        {
          category: "console",
          message: "Something happened",
        },
      ],
      contexts: { browser: { name: "Chrome" } },
      exception: {
        values: [{ type: "Error", value: "Failed for [address]" }],
      },
      extra: { "[address]": { accounts: ["[address]"] } },
      request: { url: "https://app.example.com/[address]" },
      tags: { account: "[address]" },
      type: undefined,
    });
  });

  it("keeps self and configured fetch and xhr requests, and drops other or invalid URLs", function () {
    const breadcrumbs = [
      { category: "fetch", data: { url: "/relative" } },
      { category: "xhr", data: { url: "https://app.vetro.org/same-origin" } },
      { category: "fetch", data: { url: "https://api.vetro.org/data" } },
      { category: "xhr", data: { url: "https://api.example.com/data" } },
      { category: "fetch", data: { url: "https://euc.li/alice.eth" } },
      { category: "xhr", data: { url: "https://ipfs.io/ipfs/avatar" } },
      { category: "fetch", data: { url: "https://api.vetro.org.evil.test/" } },
      { category: "xhr", data: { url: "http://[" } },
      { category: "fetch", data: {} },
      { category: "xhr", data: { url: "" } },
      { category: "console", message: "unrelated" },
    ];

    expect(
      beforeSend({ breadcrumbs, type: undefined }, {})?.breadcrumbs,
    ).toEqual([...breadcrumbs.slice(0, 4), breadcrumbs[10]]);
  });

  it("continues to discard wallet extension errors", function () {
    expect(
      beforeSend(
        { message: "error", type: undefined },
        { originalException: { code: 4900 } },
      ),
    ).toBeNull();
  });
});

describe("isWalletExtensionError", function () {
  it("should match an EIP-1193 disconnected error", function () {
    expect(
      isWalletExtensionError({ code: 4900, message: "Disconnected" }),
    ).toBe(true);
  });

  it("should match wallet rejections for missing accounts by message", function () {
    expect(
      isWalletExtensionError({
        code: 4001,
        message: "wallet must has at least one account",
      }),
    ).toBe(true);
    expect(
      isWalletExtensionError({
        code: 4001,
        message: "User rejected the request",
      }),
    ).toBe(false);
  });

  it("should match an invalidated extension context", function () {
    expect(
      isWalletExtensionError({
        code: -32603,
        message: "Extension context invalidated.",
      }),
    ).toBe(true);
    expect(
      isWalletExtensionError(new Error("Extension context invalidated.")),
    ).toBe(true);
    expect(isWalletExtensionError("Extension context invalidated.")).toBe(true);
  });

  it("should not match a generic internal RPC error", function () {
    expect(
      isWalletExtensionError({
        code: -32603,
        message: "Internal JSON-RPC error.",
      }),
    ).toBe(false);
  });

  it("should not match other errors or values", function () {
    expect(isWalletExtensionError(new Error("Something failed"))).toBe(false);
    expect(isWalletExtensionError({ code: "4900" })).toBe(false);
    expect(isWalletExtensionError(null)).toBe(false);
    expect(isWalletExtensionError(undefined)).toBe(false);
  });
});
