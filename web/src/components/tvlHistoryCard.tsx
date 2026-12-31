import { useQueries } from "@tanstack/react-query";
import { SegmentedControl } from "components/base/segmentedControl";
import { ChartContainer } from "components/chartContainer";
import {
  BarChartSkeleton,
  ChartPlaceholder,
} from "components/chartPlaceholders";
import { ClockRevertedIcon } from "components/icons/clockRevertedIcon";
import {
  describeStackedBar,
  StackedBarTooltipLabel,
  tooltipFlyoutHeight,
  tooltipFlyoutWidth,
} from "components/stackedBarTooltipLabel";
import { useAnalyticsTvl } from "hooks/useAnalyticsTvl";
import { useElementWidth } from "hooks/useElementWidth";
import { useEthereumClient } from "hooks/useEthereumClient";
import { usePrices } from "hooks/usePrices";
import { tokenInfoOptions } from "hooks/useTokenInfo";
import { useTvlHistory } from "hooks/useTvlHistory";
import { useWhitelistedTokensByGateway } from "hooks/useWhitelistedTokensByGateway";
import { mainnet } from "networks/mainnet";
import { useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import Skeleton from "react-loading-skeleton";
import type { TokenWithGateway } from "types";
import {
  getHistoryOnlyTokenAddresses,
  toTvlHistorySeries,
} from "utils/allocations";
import {
  type ChartPeriod,
  chartPeriods,
  periodLabelKeys,
} from "utils/chartPeriods";
import {
  chartHeight,
  chartPadding,
  getBarDomainPadding,
  tooltipProps,
  xAxisStyle,
  yAxisStyle,
} from "utils/chartTheme";
import { formatTokenAmountUsd, formatUsd } from "utils/currency";
import { formatDate, formatShortDate } from "utils/date";
import {
  VictoryAxis,
  VictoryBar,
  VictoryChart,
  VictoryStack,
  VictoryTooltip,
} from "victory";

type Series = ReturnType<typeof toTvlHistorySeries>;

function TvlHistoryChart({
  chartWidth,
  series,
  titleId,
}: {
  chartWidth: number;
  series: Series;
  titleId: string;
}) {
  const { i18n, t } = useTranslation();
  const formatTitle = (x: number) => formatDate(x / 1000, i18n.language, "UTC");

  return (
    <VictoryChart
      containerComponent={
        <ChartContainer
          describe={(points) =>
            describeStackedBar({
              formatTitle,
              points,
              totalLabel: t("common.charts.total-label"),
            })
          }
          labelComponent={
            <VictoryTooltip
              {...tooltipProps}
              flyoutHeight={tooltipFlyoutHeight(series.length)}
              flyoutWidth={tooltipFlyoutWidth}
              labelComponent={
                <StackedBarTooltipLabel formatTitle={formatTitle} />
              }
            />
          }
          labelledBy={titleId}
          labels={({ datum }: { datum: { childName: string; y: number } }) =>
            `${datum.childName}  ${formatUsd(datum.y)}`
          }
          voronoiDimension="x"
        />
      }
      domainPadding={{
        x: getBarDomainPadding({
          barCount: series[0]?.data.length ?? 0,
          chartWidth,
        }),
      }}
      height={chartHeight}
      padding={chartPadding}
      width={chartWidth || undefined}
    >
      <VictoryAxis
        style={xAxisStyle}
        tickCount={4}
        tickFormat={(tick: number) =>
          formatShortDate(tick / 1000, i18n.language, "UTC")
        }
      />
      <VictoryAxis dependentAxis style={yAxisStyle} tickFormat={formatUsd} />
      <VictoryStack>
        {series.map((token) => (
          <VictoryBar
            data={token.data}
            key={token.address}
            name={token.symbol}
            style={{ data: { fill: token.color } }}
          />
        ))}
      </VictoryStack>
    </VictoryChart>
  );
}

function TvlHistoryValue({
  peggedToken,
  peggedTokenError,
}: {
  peggedToken: TokenWithGateway | undefined;
  peggedTokenError: boolean;
}) {
  const { data: prices, isError: isPricesError } = usePrices();
  const { data: tvl, isError: isTvlError } = useAnalyticsTvl(
    peggedToken?.gatewayAddress,
  );

  const renderValue = function () {
    if (peggedTokenError || isTvlError || isPricesError) return "-";
    if (!peggedToken || !tvl || !prices) {
      return <Skeleton height={28} width={120} />;
    }
    // The supply, not the sum of the bars: the bars include the surplus.
    return formatTokenAmountUsd({
      amount: tvl.minted,
      prices,
      token: peggedToken,
    });
  };

  return <h3 className="text-gray-900">{renderValue()}</h3>;
}

type TvlHistoryCardProps = {
  peggedToken: TokenWithGateway | undefined;
  peggedTokenError?: boolean;
};

export function TvlHistoryCard({
  peggedToken,
  peggedTokenError = false,
}: TvlHistoryCardProps) {
  const { t } = useTranslation();
  const [period, setPeriod] = useState<ChartPeriod>("3m");
  const titleId = useId();
  const [chartContainerRef, chartWidth] = useElementWidth();
  const client = useEthereumClient();
  const {
    data: whitelistedTokens,
    isError: isWhitelistedTokensError,
    refetch: refetchWhitelistedTokens,
  } = useWhitelistedTokensByGateway(peggedToken?.gatewayAddress);
  const {
    data: history,
    isError: isHistoryError,
    refetch: refetchHistory,
  } = useTvlHistory({
    gatewayAddress: peggedToken?.gatewayAddress,
    period,
  });

  const historyOnlyTokens = useQueries({
    combine: (results) => ({
      data: results.every((result) => result.data !== undefined)
        ? results.map((result) => result.data!)
        : undefined,
      isError: results.some((result) => result.isError),
      refetch: () =>
        results
          .filter((result) => result.isError)
          .forEach((result) => result.refetch()),
    }),
    queries:
      history && whitelistedTokens
        ? getHistoryOnlyTokenAddresses({ history, whitelistedTokens }).map(
            (address) =>
              tokenInfoOptions({ address, chainId: mainnet.id, client }),
          )
        : [],
  });

  const series = useMemo(
    () =>
      history && whitelistedTokens && historyOnlyTokens.data
        ? toTvlHistorySeries({
            history,
            tokens: [...whitelistedTokens, ...historyOnlyTokens.data],
          })
        : undefined,
    [history, historyOnlyTokens.data, whitelistedTokens],
  );

  const reloadChart = function () {
    if (isHistoryError) refetchHistory();
    if (isWhitelistedTokensError) refetchWhitelistedTokens();
    if (historyOnlyTokens.isError) historyOnlyTokens.refetch();
  };

  const renderChart = function () {
    if (peggedTokenError) {
      return (
        <div className="flex h-full items-center justify-center">
          <span className="text-gray-500">-</span>
        </div>
      );
    }
    if (series !== undefined) {
      return (
        <TvlHistoryChart
          chartWidth={chartWidth}
          series={series}
          titleId={titleId}
        />
      );
    }
    return (
      <ChartPlaceholder
        chartWidth={chartWidth}
        isError={
          isHistoryError ||
          isWhitelistedTokensError ||
          historyOnlyTokens.isError
        }
        onReload={reloadChart}
        period={period}
        skeleton={<BarChartSkeleton />}
      />
    );
  };

  return (
    <div className="-translate-y-px border-t border-blue-500 py-6">
      <div className="flex flex-col gap-3">
        <div className="flex w-full items-center justify-between">
          <span className="text-b-medium text-gray-900" id={titleId}>
            {t("pages.analytics.historic-tvl-label")}
          </span>
          <ClockRevertedIcon className="text-blue-500" />
        </div>
        <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
          <TvlHistoryValue
            peggedToken={peggedToken}
            peggedTokenError={peggedTokenError}
          />
          <SegmentedControl
            onChange={setPeriod}
            options={chartPeriods.map((p) => ({
              label: t(periodLabelKeys[p]),
              value: p,
            }))}
            size="xs"
            value={period}
            variant="pill"
          />
        </div>
      </div>
      <div
        className="relative mt-6 md:mt-8"
        ref={chartContainerRef}
        style={{ height: chartHeight }}
      >
        {renderChart()}
      </div>
    </div>
  );
}
