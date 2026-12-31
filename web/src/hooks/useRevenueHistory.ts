import { queryOptions, useQuery } from "@tanstack/react-query";
import fetch from "fetch-plus-plus";
import type { RevenueHistory } from "types";
import type { RevenueChartPeriod } from "utils/chartPeriods";
import type { Address } from "viem";

const apiUrl = import.meta.env.VITE_VETRO_API_URL!;

const revenueHistoryOptions = ({
  gatewayAddress,
  period,
}: {
  gatewayAddress: Address | undefined;
  period: RevenueChartPeriod;
}) =>
  queryOptions({
    enabled: URL.canParse(apiUrl) && gatewayAddress !== undefined,
    queryFn: () =>
      fetch(
        `${apiUrl}/analytics/revenue-history/${gatewayAddress}/${period}`,
      ) as Promise<RevenueHistory>,
    queryKey: ["analytics-revenue-history", gatewayAddress, period],
    staleTime: 5 * 60 * 1000,
  });

export const useRevenueHistory = ({
  gatewayAddress,
  period,
}: {
  gatewayAddress: Address | undefined;
  period: RevenueChartPeriod;
}) => useQuery(revenueHistoryOptions({ gatewayAddress, period }));
