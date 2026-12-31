import type { FlowSnapshot } from "@vetro-protocol/tx-flow";
import { describe, expect, it, vi } from "vitest";

import { isSwapInProgress } from "../../../src/components/swapForm/useSwapInProgress";
import type { FlowEntry, FlowMeta } from "../../../src/flows/meta";

vi.mock("../../../src/stores/flowStore", () => ({}));

const createEntry = ({
  meta,
  status,
}: {
  meta: Partial<FlowMeta>;
  status: FlowSnapshot["status"];
}) =>
  ({
    flow: { getSnapshot: () => ({ status }) },
    meta,
  }) as unknown as FlowEntry;

const deposit = { type: "gateway.deposit" } as const;

describe("isSwapInProgress", function () {
  it.each<Partial<FlowMeta>>([
    deposit,
    { type: "gateway.request-redeem" },
    { source: "form", type: "gateway.redeem" },
  ])("is true for a running swap of %j", function (meta) {
    expect(isSwapInProgress(createEntry({ meta, status: "running" }))).toBe(
      true,
    );
  });

  it("is false for a paused swap", function () {
    expect(
      isSwapInProgress(createEntry({ meta: deposit, status: "paused" })),
    ).toBe(false);
  });

  it("is false for a running claim from the redeem queue", function () {
    expect(
      isSwapInProgress(
        createEntry({
          meta: { source: "queue", type: "gateway.redeem" },
          status: "running",
        }),
      ),
    ).toBe(false);
  });
});
