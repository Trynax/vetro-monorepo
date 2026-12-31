import { isCoveredByOverlay } from "hooks/useOverlay";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import {
  VictoryVoronoiContainer,
  type VictoryVoronoiContainerProps,
  VoronoiHelpers,
} from "victory";

export type ChartPoint = {
  _voronoiX: number;
  _voronoiY: number;
  _x: number;
  childName?: string;
  x: number;
  y: number;
};

type Props = VictoryVoronoiContainerProps & {
  activePoints?: ChartPoint[];
  describe?: (points: ChartPoint[]) => string;
  labelledBy: string;
  scale?: { x: (value: number) => number; y: { range: () => number[] } };
};

function getPointGroups(props: Omit<Props, "labelledBy">) {
  const groups = new Map<string, ChartPoint[]>();
  for (const point of VoronoiHelpers.getDatasets(props) as ChartPoint[]) {
    const key = `${point._voronoiX}:${point._voronoiY}`;
    groups.set(key, [...(groups.get(key) ?? []), point]);
  }
  return [...groups.values()].sort((a, b) => a[0]._voronoiX - b[0]._voronoiX);
}

function getSelectedIndex({
  groups,
  hovered = [],
  keyboardIndex,
}: {
  groups: ChartPoint[][];
  hovered: ChartPoint[] | undefined;
  keyboardIndex: number | undefined;
}) {
  const lastIndex = Math.max(groups.length - 1, 0);
  const hoveredIndex = groups.findIndex(
    ([point]) =>
      point._voronoiX === hovered[0]?._voronoiX &&
      point._voronoiY === hovered[0]?._voronoiY,
  );
  const index = keyboardIndex ?? (hoveredIndex >= 0 ? hoveredIndex : lastIndex);
  return Math.min(index, lastIndex);
}

function getNextIndex({
  index,
  key,
  lastIndex,
}: {
  index: number;
  key: string;
  lastIndex: number;
}) {
  switch (key) {
    case "ArrowDown":
    case "ArrowLeft":
      return Math.max(index - 1, 0);
    case "ArrowRight":
    case "ArrowUp":
      return Math.min(index + 1, lastIndex);
    case "End":
      return lastIndex;
    case "Home":
      return 0;
    default:
      return null;
  }
}

export function ChartContainer({ describe, labelledBy, ...props }: Props) {
  const { t } = useTranslation();
  const hintId = useId();
  const [isDismissed, setIsDismissed] = useState(false);
  const [keyboardIndex, setKeyboardIndex] = useState<number>();
  const ref = useRef<HTMLDivElement>(null);
  const groups = getPointGroups(props);
  const lastIndex = Math.max(groups.length - 1, 0);
  const selectedIndex = getSelectedIndex({
    groups,
    hovered: props.activePoints,
    keyboardIndex,
  });
  const selectedPoints = groups[selectedIndex] ?? [];
  const isKeyboardActive =
    keyboardIndex !== undefined && selectedPoints.length > 0;
  const isTooltipVisible =
    !isDismissed && (isKeyboardActive || Boolean(props.activePoints?.length));

  useEffect(
    function () {
      if (!isTooltipVisible) {
        return undefined;
      }
      // Same as Tooltip: Escape closes the hover tooltip too, and is stopped so
      // that it does not also close the overlay around the chart.
      function onKeyUp(event: KeyboardEvent) {
        if (event.key !== "Escape") {
          return;
        }
        if (!isCoveredByOverlay(ref.current)) {
          event.stopPropagation();
        }
        setIsDismissed(true);
        setKeyboardIndex(undefined);
      }
      window.addEventListener("keyup", onKeyUp, true);
      return () => window.removeEventListener("keyup", onKeyUp, true);
    },
    [isTooltipVisible],
  );

  const describePoints =
    describe ??
    ((points: ChartPoint[]) =>
      points.map((datum) => props.labels?.({ datum })).join(", "));

  const onKeyDown = function (event: ReactKeyboardEvent) {
    const nextIndex = getNextIndex({
      index: selectedIndex,
      key: event.key,
      lastIndex,
    });
    if (nextIndex === null) {
      return;
    }
    event.preventDefault();
    setIsDismissed(false);
    setKeyboardIndex(nextIndex);
  };

  const onPointerMove = function () {
    setIsDismissed(false);
    setKeyboardIndex(undefined);
  };

  const getMousePosition = function (points: ChartPoint[]) {
    const yRange = props.scale?.y.range() ?? [0, 0];
    return {
      x: props.scale?.x(points[0]._x) ?? 0,
      y: (yRange[0] + yRange[1]) / 2,
    };
  };

  return (
    <div
      aria-describedby={hintId}
      aria-labelledby={labelledBy}
      aria-valuemax={lastIndex}
      aria-valuemin={0}
      aria-valuenow={selectedIndex}
      aria-valuetext={
        selectedPoints.length > 0 ? describePoints(selectedPoints) : undefined
      }
      className="size-full rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
      onBlur={() => setKeyboardIndex(undefined)}
      onKeyDown={onKeyDown}
      onPointerMove={onPointerMove}
      ref={ref}
      role="slider"
      tabIndex={0}
    >
      <span hidden id={hintId}>
        {t("common.charts.keyboard-hint")}
      </span>
      <VictoryVoronoiContainer
        {...props}
        {...(isKeyboardActive && {
          activePoints: selectedPoints,
          mousePosition: getMousePosition(selectedPoints),
        })}
        {...(isDismissed && { activePoints: [] })}
      />
    </div>
  );
}

ChartContainer.role = VictoryVoronoiContainer.role;
ChartContainer.defaultEvents = VictoryVoronoiContainer.defaultEvents;
