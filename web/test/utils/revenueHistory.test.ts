import { describe, expect, it } from "vitest";

import {
  getProtocolRevenue,
  toRevenueHistorySeries,
} from "../../src/utils/revenueHistory";

const week = {
  mintFees: "3000000000000000000",
  redeemFees: "4000000000000000000",
  strategyLosses: "20000000000000000000",
  strategyProfit: "50000000000000000000",
  timestamp: 1_796_601_600_000,
};

describe("utils/revenueHistory", function () {
  describe("getProtocolRevenue", function () {
    it("adds the fees to the profit minus the losses", function () {
      // 50 - 20 + 3 + 4
      expect(getProtocolRevenue(week)).toBe(37_000_000_000_000_000_000n);
    });

    it("returns a negative revenue when the losses are larger", function () {
      expect(
        getProtocolRevenue({ ...week, strategyLosses: "60000000000000000000" }),
      ).toBe(-3_000_000_000_000_000_000n);
    });
  });

  describe("toRevenueHistorySeries", function () {
    // 1 pegged token = 2 USD
    const toUsd = (amount: bigint) => Number(amount / 10n ** 18n) * 2;

    it("converts each week to USD, with a negative yield and positive fees for a week with larger losses", function () {
      const lossWeek = {
        ...week,
        strategyLosses: "60000000000000000000",
        timestamp: week.timestamp + 604_800_000,
      };
      const series = toRevenueHistorySeries({
        toUsd,
        weeks: [week, lossWeek],
      });

      expect(series).toEqual({
        fees: [
          { x: week.timestamp, y: 14 },
          { x: lossWeek.timestamp, y: 14 },
        ],
        strategyYield: [
          { x: week.timestamp, y: 60 },
          { x: lossWeek.timestamp, y: -20 },
        ],
      });

      expect(series.strategyYield[1].y + series.fees[1].y).toBe(
        toUsd(getProtocolRevenue(lossWeek)),
      );
    });
  });
});
