import type { FlowSnapshot } from "@vetro-protocol/tx-flow";
import { describe, expect, it, vi } from "vitest";

import { isBridgeInProgress } from "../../../src/components/bridgeForm/useBridgeInProgress";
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

const bridge = { type: "bridge.send" } as const;

describe("isBridgeInProgress", function () {
  it("is true for a running bridge", function () {
    expect(
      isBridgeInProgress(createEntry({ meta: bridge, status: "running" })),
    ).toBe(true);
  });

  it("is false for a paused bridge", function () {
    expect(
      isBridgeInProgress(createEntry({ meta: bridge, status: "paused" })),
    ).toBe(false);
  });

  it("is false for a running swap", function () {
    expect(
      isBridgeInProgress(
        createEntry({ meta: { type: "gateway.deposit" }, status: "running" }),
      ),
    ).toBe(false);
  });
});
