import { gateways } from "@vetro-protocol/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as graphql from "../src/graphql.ts";
import { getRevenueHistory } from "../src/revenue-history.ts";

vi.mock("../src/graphql.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof graphql>()),
  runQuery: vi.fn(),
}));

const [vusdGateway] = gateways;
const url = "https://subgraph.example/v1";

const weekSeconds = 604800;
// 2026-12-07 00:00:00 UTC, a Monday
const monday = 1_796_601_600;
// Wednesday of that week, in the current partial week
const indexedTimestamp = monday + 2 * 86400 + 3600;

const revenue = {
  mintFees: "1000000000000000",
  redeemFees: "7000000000000000",
  strategyLosses: "2000000000000000000",
  strategyProfit: "5000000000000000000",
};

const zeroRevenue = {
  mintFees: "0",
  redeemFees: "0",
  strategyLosses: "0",
  strategyProfit: "0",
};

const total = {
  mintFees: "11",
  redeemFees: "33",
  strategyLosses: "44",
  strategyProfit: "55",
};

const fetchHistory = (period = "3m") =>
  getRevenueHistory({
    gatewayAddress: vusdGateway.address,
    period,
    subgraph: { url },
  });

function mockResponse({
  revenueTotal = total as typeof total | null,
  startedAt = monday - 100 * weekSeconds,
  weeks = [] as { weekStart: number }[],
} = {}) {
  vi.mocked(graphql.runQuery).mockResolvedValue({
    _meta: { block: { timestamp: indexedTimestamp } },
    gatewayState: { startedAt: startedAt.toString() },
    revenueTotal,
    revenueWeeks: weeks.map((week) => ({
      ...revenue,
      weekStart: week.weekStart.toString(),
    })),
  });
}

describe("revenue-history/getRevenueHistory", function () {
  beforeEach(function () {
    vi.mocked(graphql.runQuery).mockReset();
    // Three weeks after the indexed block, so the weeks cannot come from the
    // clock
    vi.useFakeTimers();
    vi.setSystemTime((monday + 3 * weekSeconds) * 1000);
  });

  afterEach(function () {
    vi.useRealTimers();
  });

  it.each([
    ["3m", 13],
    ["6m", 26],
    ["1y", 52],
  ])(
    "returns %s as %i weeks that end at the week of the indexed block, with the all-time total",
    async function (period, weekCount) {
      mockResponse();

      const result = await fetchHistory(period);

      expect(result.weeks).toHaveLength(weekCount);
      expect(result.weeks.at(-1)!.timestamp).toBe(monday * 1000);
      expect(result.weeks[0].timestamp).toBe(
        (monday - (weekCount - 1) * weekSeconds) * 1000,
      );
      expect(vi.mocked(graphql.runQuery).mock.calls[0][0].variables).toEqual({
        first: weekCount,
        gateway: vusdGateway.address.toLowerCase(),
        gatewayBytes: vusdGateway.address.toLowerCase(),
      });
      expect(result.total).toEqual(total);
    },
  );

  it("fills the weeks with no events with zero", async function () {
    mockResponse({
      weeks: [{ weekStart: monday }, { weekStart: monday - 2 * weekSeconds }],
    });

    const { weeks } = await fetchHistory();

    expect(weeks.at(-1)).toEqual({ timestamp: monday * 1000, ...revenue });
    expect(weeks.at(-2)).toEqual({
      timestamp: (monday - weekSeconds) * 1000,
      ...zeroRevenue,
    });
    expect(weeks.at(-3)).toEqual({
      timestamp: (monday - 2 * weekSeconds) * 1000,
      ...revenue,
    });
  });

  it("starts at the first week of the gateway", async function () {
    // A Friday, three weeks before the indexed week
    mockResponse({ startedAt: monday - 3 * weekSeconds + 4 * 86400 });

    const { weeks } = await fetchHistory("1y");

    expect(weeks.map((week) => week.timestamp)).toEqual(
      [3, 2, 1, 0].map((offset) => (monday - offset * weekSeconds) * 1000),
    );
  });

  it("returns a zero total when the gateway has no revenue yet", async function () {
    mockResponse({ revenueTotal: null });

    expect((await fetchHistory()).total).toEqual(zeroRevenue);
  });

  const validResponse = {
    _meta: { block: { timestamp: indexedTimestamp } },
    gatewayState: { startedAt: monday.toString() },
    revenueTotal: total,
    revenueWeeks: [],
  };

  it.each([
    ["the gateway is not indexed", { gatewayState: null }, "not indexed"],
    [
      "the subgraph block timestamp is missing",
      { _meta: { block: { timestamp: null } } },
      "Missing subgraph block timestamp",
    ],
    [
      "the gateway start is missing",
      { gatewayState: {} },
      "Missing revenue week timestamp",
    ],
    [
      "a week has no start",
      { revenueWeeks: [{ ...revenue, weekStart: null }] },
      "Missing revenue week timestamp",
    ],
    [
      "a revenue field is missing",
      { revenueTotal: { ...total, strategyProfit: undefined } },
      "Missing revenue field strategyProfit",
    ],
  ])("throws when %s", async function (_, change, message) {
    vi.mocked(graphql.runQuery).mockResolvedValue({
      ...validResponse,
      ...change,
    });

    await expect(fetchHistory()).rejects.toThrow(message);
  });
});
