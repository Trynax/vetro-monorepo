import { type Address } from "viem";

import { type Subgraph } from "./env.ts";
import { runQuery, UpstreamGraphQLError } from "./graphql.ts";

const weekSeconds = 7 * 86400;
// 1970-01-05 00:00:00 UTC, the first Monday after the Unix epoch
const mondayOffset = 4 * 86400;

const periodToWeeks: Record<string, number> = {
  "1y": 52,
  "3m": 13,
  "6m": 26,
};

export const validPeriods = Object.keys(periodToWeeks);

const revenueFields = [
  "mintFees",
  "redeemFees",
  "strategyLosses",
  "strategyProfit",
] as const;

type Revenue = Record<(typeof revenueFields)[number], string>;

type RevenueWeek = Revenue & { weekStart: string };

type Response = {
  _meta: { block: { timestamp: number } };
  gatewayState: { startedAt: string } | null;
  revenueTotal: Revenue | null;
  revenueWeeks: RevenueWeek[];
};

const zeroRevenue = () =>
  Object.fromEntries(revenueFields.map((field) => [field, "0"])) as Revenue;

function toRevenue(row: Revenue) {
  const missingField = revenueFields.find(
    (field) => typeof row[field] !== "string",
  );
  if (missingField) {
    throw new UpstreamGraphQLError(`Missing revenue field ${missingField}`);
  }
  return Object.fromEntries(
    revenueFields.map((field) => [field, row[field]]),
  ) as Revenue;
}

const getWeekStart = (timestamp: number) =>
  timestamp - ((timestamp - mondayOffset) % weekSeconds);

export async function getRevenueHistory({
  gatewayAddress,
  period,
  subgraph,
}: {
  gatewayAddress: Address;
  period: string;
  subgraph: Subgraph;
}) {
  const weekCount = periodToWeeks[period];
  const fields = revenueFields.join(" ");

  const query = `
    query ($gateway: ID!, $gatewayBytes: Bytes!, $first: Int!) {
      _meta { block { timestamp } }
      gatewayState(id: $gateway) { startedAt }
      revenueTotal(id: $gateway) { ${fields} }
      revenueWeeks(
        first: $first
        orderBy: weekStart
        orderDirection: desc
        where: { gateway: $gatewayBytes }
      ) { weekStart ${fields} }
    }`;
  const gateway = gatewayAddress.toLowerCase();
  const data = await runQuery<Response>({
    ...subgraph,
    query,
    variables: { first: weekCount, gateway, gatewayBytes: gateway },
  });

  const indexedTimestamp = data._meta?.block?.timestamp;
  if (!Number.isFinite(indexedTimestamp)) {
    throw new UpstreamGraphQLError("Missing subgraph block timestamp");
  }
  if (data.gatewayState === null) {
    throw new UpstreamGraphQLError(`Gateway ${gatewayAddress} not indexed`);
  }

  if (
    typeof data.gatewayState.startedAt !== "string" ||
    data.revenueWeeks.some((row) => typeof row.weekStart !== "string")
  ) {
    throw new UpstreamGraphQLError("Missing revenue week timestamp");
  }

  const startedAt = Number(data.gatewayState.startedAt);

  const currentWeek = getWeekStart(indexedTimestamp);
  const firstWeek = Math.max(
    getWeekStart(startedAt),
    currentWeek - (weekCount - 1) * weekSeconds,
  );
  const rowsByWeek = new Map(
    data.revenueWeeks.map((row) => [Number(row.weekStart), row]),
  );

  const weeks = [];
  for (let week = firstWeek; week <= currentWeek; week += weekSeconds) {
    const row = rowsByWeek.get(week);
    weeks.push({
      timestamp: week * 1000,
      ...(row ? toRevenue(row) : zeroRevenue()),
    });
  }

  return {
    total: data.revenueTotal ? toRevenue(data.revenueTotal) : zeroRevenue(),
    weeks,
  };
}
