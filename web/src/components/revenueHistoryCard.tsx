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
} from "components/stackedBarTooltipLabel";
import { useElementWidth } from "hooks/useElementWidth";
import { usePrices } from "hooks/usePrices";
import { useRevenueHistory } from "hooks/useRevenueHistory";
import { useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import Skeleton from "react-loading-skeleton";
import type { TokenWithGateway } from "types";
import {
  periodLabelKeys,
  type RevenueChartPeriod,
  revenueChartPeriods,
} from "utils/chartPeriods";
import {
  chartHeight,
  chartPadding,
  getBarDomainPadding,
  tooltipProps,
  xAxisStyle,
  yAxisStyle,
} from "utils/chartTheme";
import {
  formatTokenAmountUsd,
  formatUsd,
  tokenAmountToUsd,
} from "utils/currency";
import { formatMediumDate, formatShortDate } from "utils/date";
import {
  getProtocolRevenue,
  toRevenueHistorySeries,
} from "utils/revenueHistory";
import { isUsdPriceMissing } from "utils/token";
import {
  VictoryAxis,
  VictoryBar,
  VictoryChart,
  VictoryStack,
  VictoryTooltip,
} from "victory";

type Series = {
  color: string;
  data: ReturnType<typeof toRevenueHistorySeries>["fees"];
  key: string;
  label: string;
}[];

const seriesConfig = [
  {
    color: "var(--color-emerald-400)",
    key: "strategyYield",
    labelKey: "pages.analytics.revenue-history-strategy-yield",
    swatchClass: "bg-emerald-400",
  },
  {
    color: "var(--color-blue-500)",
    key: "fees",
    labelKey: "pages.analytics.revenue-history-fees",
    swatchClass: "bg-blue-500",
  },
] as const;

const negativeColor = "var(--color-rose-500)";

const tooltipFlyoutWidth = 210;

function RevenueHistoryChart({
  chartWidth,
  series,
  titleId,
}: {
  chartWidth: number;
  series: Series;
  titleId: string;
}) {
  const { i18n, t } = useTranslation();
  const formatTitle = (x: number) =>
    t("pages.analytics.revenue-history-week-of", {
      date: formatMediumDate(x / 1000, i18n.language, "UTC"),
    });
  const isAllZero = series.every((item) =>
    item.data.every((datum) => datum.y === 0),
  );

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
                <StackedBarTooltipLabel
                  flyoutWidth={tooltipFlyoutWidth}
                  formatTitle={formatTitle}
                />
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
      domain={isAllZero ? { y: [0, 1] } : undefined}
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
        offsetY={chartPadding.bottom}
        style={xAxisStyle}
        tickCount={4}
        tickFormat={(tick: number) =>
          formatShortDate(tick / 1000, i18n.language, "UTC")
        }
      />
      <VictoryAxis dependentAxis style={yAxisStyle} tickFormat={formatUsd} />
      <VictoryStack>
        {series.map((item) => (
          <VictoryBar
            data={item.data}
            key={item.key}
            name={item.label}
            style={{
              data: {
                fill: ({ datum }) => (datum.y < 0 ? negativeColor : item.color),
              },
            }}
          />
        ))}
      </VictoryStack>
    </VictoryChart>
  );
}

type Props = {
  peggedToken: TokenWithGateway | undefined;
  peggedTokenError?: boolean;
};

export function RevenueHistoryCard({
  peggedToken,
  peggedTokenError = false,
}: Props) {
  const { t } = useTranslation();
  const [period, setPeriod] = useState<RevenueChartPeriod>("1y");
  const titleId = useId();
  const [chartContainerRef, chartWidth] = useElementWidth();
  const {
    data: prices,
    isError: isPricesError,
    refetch: refetchPrices,
  } = usePrices();
  const {
    data: history,
    isError: isHistoryError,
    refetch: refetchHistory,
  } = useRevenueHistory({
    gatewayAddress: peggedToken?.gatewayAddress,
    period,
  });

  const isPriceMissing = isUsdPriceMissing({ prices, token: peggedToken });

  const isError =
    peggedTokenError ||
    (isHistoryError && !history) ||
    (isPricesError && !prices) ||
    isPriceMissing;

  const series = useMemo(
    function () {
      if (!history || !peggedToken || !prices) {
        return undefined;
      }
      const usdSeries = toRevenueHistorySeries({
        toUsd: (amount) =>
          tokenAmountToUsd({ amount, prices, token: peggedToken }),
        weeks: history.weeks,
      });
      return seriesConfig.map(({ color, key, labelKey }) => ({
        color,
        data: usdSeries[key],
        key,
        label: t(labelKey),
      }));
    },
    [history, peggedToken, prices, t],
  );

  const reloadChart = function () {
    if (isHistoryError) refetchHistory();
    if (isPricesError) refetchPrices();
  };

  const renderValue = function () {
    if (isError) return "-";
    if (!history || !peggedToken || !prices) {
      return <Skeleton height={28} width={120} />;
    }
    return formatTokenAmountUsd({
      amount: getProtocolRevenue(history.total),
      prices,
      token: peggedToken,
    });
  };

  const renderChart = function () {
    if (peggedTokenError || isPriceMissing) {
      return (
        <div className="flex h-full items-center justify-center">
          <span className="text-gray-500">-</span>
        </div>
      );
    }
    if (series !== undefined) {
      return (
        <RevenueHistoryChart
          chartWidth={chartWidth}
          series={series}
          titleId={titleId}
        />
      );
    }
    return (
      <ChartPlaceholder
        chartWidth={chartWidth}
        isError={isError}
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
            {t("pages.analytics.revenue-history-label")}
          </span>
          <ClockRevertedIcon className="text-blue-500" />
        </div>
        <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
          <div className="flex flex-col gap-1">
            <h3 className="text-gray-900">{renderValue()}</h3>
            <span className="text-caption text-gray-500">
              {t("pages.analytics.revenue-history-total-label")}
            </span>
          </div>
          <SegmentedControl
            onChange={setPeriod}
            options={revenueChartPeriods.map((p) => ({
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
      <div className="text-caption mt-4 flex flex-wrap items-center justify-between gap-3 text-gray-500">
        <ul className="flex flex-wrap items-center gap-4">
          {seriesConfig.map(({ key, labelKey, swatchClass }) => (
            <li className="flex items-center gap-1.5" key={key}>
              <span className={`size-2 rounded-xs ${swatchClass}`} />
              {t(labelKey)}
            </li>
          ))}
        </ul>
        <span>{t("pages.analytics.revenue-history-footnote")}</span>
      </div>
    </div>
  );
}
