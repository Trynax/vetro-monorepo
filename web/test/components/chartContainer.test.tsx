import {
  VictoryBar,
  VictoryChart,
  VictoryLine,
  VictoryStack,
  VictoryTooltip,
} from "victory";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { Drawer } from "../../src/components/base/drawer";
import { ChartContainer } from "../../src/components/chartContainer";

import { moveMouseAway } from "./mouse";
import { waitForOpen } from "./transitions";

const lineData = [
  { x: 1, y: 10 },
  { x: 2, y: 20 },
  { x: 3, y: 30 },
];

const labelLine = ({ datum }: { datum: { x: number; y: number } }) =>
  `Day ${datum.x}: ${datum.y}`;

const LineChart = ({ titleId = "line-title" }: { titleId?: string }) => (
  <VictoryChart
    containerComponent={
      <ChartContainer
        labelComponent={<VictoryTooltip />}
        labelledBy={titleId}
        labels={labelLine}
      />
    }
    height={200}
    width={400}
  >
    <VictoryLine data={lineData} />
  </VictoryChart>
);

describe("ChartContainer", function () {
  beforeEach(async function () {
    await moveMouseAway();
  });

  it("names each slider after its chart title", async function () {
    const screen = await render(
      <>
        <span id="tvl-title">Historic TVL</span>
        <LineChart titleId="tvl-title" />
        <span id="apy-title">APY</span>
        <LineChart titleId="apy-title" />
      </>,
    );

    const tvlSlider = screen.getByRole("slider", { name: "Historic TVL" });
    await expect.element(tvlSlider).toBeInTheDocument();
    await expect
      .element(tvlSlider)
      .toHaveAccessibleDescription(
        "Chart. Use the arrow keys to read the values.",
      );
    await expect
      .element(screen.getByRole("slider", { name: "APY" }))
      .toBeInTheDocument();
  });

  it("shows the tooltip of the point that the arrow keys select", async function () {
    const screen = await render(<LineChart />);
    const slider = screen.getByRole("slider");

    await userEvent.tab();
    await expect.element(slider).toHaveFocus();
    await expect.element(slider).toHaveAttribute("aria-valuetext", "Day 3: 30");
    expect(screen.container.textContent).not.toContain("Day 3: 30");

    await userEvent.keyboard("{ArrowLeft}");
    await expect.element(slider).toHaveAttribute("aria-valuenow", "1");
    await expect.element(slider).toHaveAttribute("aria-valuetext", "Day 2: 20");
    await expect.element(screen.getByText("Day 2: 20")).toBeVisible();

    await userEvent.keyboard("{Home}");
    await expect.element(screen.getByText("Day 1: 10")).toBeVisible();

    await userEvent.keyboard("{ArrowLeft}");
    await expect.element(slider).toHaveAttribute("aria-valuenow", "0");

    await userEvent.keyboard("{End}");
    await expect.element(screen.getByText("Day 3: 30")).toBeVisible();
  });

  it("reads the hovered point and moves on from it with the arrow keys", async function () {
    const screen = await render(<LineChart />);
    const slider = screen.getByRole("slider");
    await slider.hover();
    await expect.element(screen.getByText("Day 2: 20")).toBeVisible();
    await expect.element(slider).toHaveAttribute("aria-valuetext", "Day 2: 20");

    await userEvent.tab();
    await userEvent.keyboard("{ArrowLeft}");

    await expect.element(slider).toHaveAttribute("aria-valuetext", "Day 1: 10");
    await expect.element(screen.getByText("Day 1: 10")).toBeVisible();
  });

  it("hides the tooltip on Escape and on blur", async function () {
    const screen = await render(
      <>
        <LineChart />
        <button type="button">After</button>
      </>,
    );

    await userEvent.tab();
    await userEvent.keyboard("{ArrowLeft}");
    await expect.element(screen.getByText("Day 2: 20")).toBeVisible();

    await userEvent.keyboard("{Escape}");
    await expect.element(screen.getByText("Day 2: 20")).not.toBeInTheDocument();

    await userEvent.keyboard("{ArrowLeft}");
    await expect.element(screen.getByText("Day 2: 20")).toBeVisible();

    await userEvent.tab();
    await expect
      .element(screen.getByRole("button", { name: "After" }))
      .toHaveFocus();
    await expect.element(screen.getByText("Day 2: 20")).not.toBeInTheDocument();
  });

  it("hides the hover tooltip on Escape without focus", async function () {
    const screen = await render(<LineChart />);
    await screen.getByRole("slider").hover();
    await expect.element(screen.getByText("Day 2: 20")).toBeVisible();

    await userEvent.keyboard("{Escape}");

    await expect.element(screen.getByText("Day 2: 20")).not.toBeInTheDocument();

    await screen.getByRole("slider").hover({ position: { x: 60, y: 100 } });
    await expect.element(screen.getByText("Day 1: 10")).toBeVisible();
  });

  it("keeps the hover tooltip hidden after Escape until the next arrow key", async function () {
    const screen = await render(<LineChart />);
    await screen.getByRole("slider").hover();
    await expect.element(screen.getByText("Day 2: 20")).toBeVisible();

    await userEvent.tab();
    await userEvent.keyboard("{Home}");
    await expect.element(screen.getByText("Day 1: 10")).toBeVisible();

    await userEvent.keyboard("{Escape}");

    await expect.element(screen.getByText("Day 1: 10")).not.toBeInTheDocument();
    await expect.element(screen.getByText("Day 2: 20")).not.toBeInTheDocument();

    await userEvent.keyboard("{End}");
    await expect.element(screen.getByText("Day 3: 30")).toBeVisible();
  });

  it("closes the tooltip on Escape without closing the drawer around it", async function () {
    const screen = await render(
      <Drawer onClose={vi.fn()} title="Settings">
        <LineChart />
      </Drawer>,
    );
    const drawer = screen.getByRole("dialog", { name: "Settings" });
    await waitForOpen(drawer);
    await screen.getByRole("slider").hover();
    await expect.element(screen.getByText("Day 2: 20")).toBeVisible();

    await userEvent.keyboard("{Escape}");

    await expect.element(screen.getByText("Day 2: 20")).not.toBeInTheDocument();
    await new Promise(requestAnimationFrame);
    await expect.element(drawer).toHaveAttribute("data-state", "open");
  });

  it("selects every stacked bar at the same x together", async function () {
    const screen = await render(
      <VictoryChart
        containerComponent={
          <ChartContainer
            describe={(points) =>
              points.map((point) => `${point.childName} ${point.y}`).join("|")
            }
            labelComponent={<VictoryTooltip />}
            labelledBy="bar-title"
            labels={({ datum }: { datum: { childName: string; y: number } }) =>
              `${datum.childName} ${datum.y}`
            }
            voronoiDimension="x"
          />
        }
        height={200}
        width={400}
      >
        <VictoryStack>
          <VictoryBar
            data={[
              { x: 1, y: 5 },
              { x: 2, y: 6 },
            ]}
            name="fees"
          />
          <VictoryBar
            data={[
              { x: 1, y: 7 },
              { x: 2, y: 8 },
            ]}
            name="yield"
          />
        </VictoryStack>
      </VictoryChart>,
    );
    const slider = screen.getByRole("slider");

    await userEvent.tab();
    await userEvent.keyboard("{Home}");

    await expect.element(slider).toHaveAttribute("aria-valuemax", "1");
    await expect
      .element(slider)
      .toHaveAttribute("aria-valuetext", "fees 5|yield 7");
    await expect.element(screen.getByText("fees 5")).toBeVisible();
    await expect.element(screen.getByText("yield 7")).toBeVisible();
  });
});
