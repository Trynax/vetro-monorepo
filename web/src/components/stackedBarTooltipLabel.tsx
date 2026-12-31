import type { ChartPoint } from "components/chartContainer";
import { useTranslation } from "react-i18next";
import { xAxisStyle } from "utils/chartTheme";
import { formatUsd } from "utils/currency";
import { VictoryLabel } from "victory";

export const tooltipFlyoutWidth = 150;
const tooltipSwatchSize = 8;
const tooltipFontSize = 11;
const tooltipLineHeight = 1.6;
const tooltipLineSpacing = tooltipFontSize * tooltipLineHeight;
export const tooltipFlyoutHeight = (lines: number) =>
  (lines + 2) * tooltipLineSpacing + 16;

export function describeStackedBar({
  formatTitle,
  points,
  totalLabel,
}: {
  formatTitle: (x: number) => string;
  points: ChartPoint[];
  totalLabel: string;
}) {
  const total = points.reduce((sum, point) => sum + point.y, 0);
  return [
    formatTitle(points[0].x),
    ...points.map((point) => `${point.childName}  ${formatUsd(point.y)}`),
    `${totalLabel}  ${formatUsd(total)}`,
  ].join(", ");
}

export function StackedBarTooltipLabel(props: {
  activePoints?: {
    style?: {
      data?: { fill?: string | ((args: { datum: { y: number } }) => string) };
    };
    y: number;
  }[];
  datum?: { x?: number };
  flyoutWidth?: number;
  formatTitle: (x: number) => string;
  text?: string[] | string;
  x?: number;
  y?: number;
}) {
  const { t } = useTranslation();
  const {
    activePoints = [],
    datum,
    flyoutWidth = tooltipFlyoutWidth,
    formatTitle,
    text,
    x = 0,
    y = 0,
  } = props;
  const lines = Array.isArray(text) ? text : [text ?? ""];
  const swatchX = x - flyoutWidth / 2 + 12;
  const firstRowY = y - ((lines.length + 1) / 2) * tooltipLineSpacing;
  const total = activePoints.reduce((sum, point) => sum + point.y, 0);

  return (
    <g>
      <text
        dominantBaseline="middle"
        style={{
          fill: xAxisStyle.tickLabels.fill,
          fontSize: tooltipFontSize,
        }}
        textAnchor="start"
        x={swatchX}
        y={firstRowY}
      >
        {datum?.x === undefined ? "" : formatTitle(datum.x)}
      </text>
      {lines.map(function (_, index) {
        const point = activePoints[index];
        const fill = point?.style?.data?.fill;
        return (
          <rect
            fill={typeof fill === "function" ? fill({ datum: point }) : fill}
            height={tooltipSwatchSize}
            key={index}
            rx={2}
            width={tooltipSwatchSize}
            x={swatchX}
            y={
              firstRowY +
              (index + 1) * tooltipLineSpacing -
              tooltipSwatchSize / 2
            }
          />
        );
      })}
      <VictoryLabel
        {...props}
        dx={-flyoutWidth / 2 + 12 + tooltipSwatchSize + 6}
        lineHeight={tooltipLineHeight}
        textAnchor="start"
      />
      <text
        dominantBaseline="middle"
        style={{ fontSize: tooltipFontSize, fontWeight: 600 }}
        textAnchor="start"
        x={swatchX}
        y={firstRowY + (lines.length + 1) * tooltipLineSpacing}
      >
        {`${t("common.charts.total-label")}  ${formatUsd(total)}`}
      </text>
    </g>
  );
}
