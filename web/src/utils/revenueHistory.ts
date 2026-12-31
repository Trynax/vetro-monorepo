import type { RevenueHistory } from "types";

type Revenue = RevenueHistory["total"];

const getFeeRevenue = (revenue: Revenue) =>
  BigInt(revenue.mintFees) + BigInt(revenue.redeemFees);

const getStrategyYield = (revenue: Revenue) =>
  BigInt(revenue.strategyProfit) - BigInt(revenue.strategyLosses);

export const getProtocolRevenue = (revenue: Revenue) =>
  getStrategyYield(revenue) + getFeeRevenue(revenue);

export const toRevenueHistorySeries = ({
  toUsd,
  weeks,
}: {
  toUsd: (amount: bigint) => number;
  weeks: RevenueHistory["weeks"];
}) => ({
  fees: weeks.map((week) => ({
    x: week.timestamp,
    y: toUsd(getFeeRevenue(week)),
  })),
  strategyYield: weeks.map((week) => ({
    x: week.timestamp,
    y: toUsd(getStrategyYield(week)),
  })),
});
