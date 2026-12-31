import type { FlowSnapshot } from "@vetro-protocol/tx-flow";
import { describe, expect, it, vi } from "vitest";

import type { FlowEntry, FlowMeta } from "../../../../src/flows/meta";
import { isStakeInProgress } from "../../../../src/pages/earn/hooks/useStakeInProgress";

vi.mock("../../../../src/stores/flowStore", () => ({}));

const vault = "0x0000000000000000000000000000000000000001";
const otherVault = "0x0000000000000000000000000000000000000002";

const createEntry = ({
  address = vault,
  status = "running",
  stepId = "request",
  type,
}: {
  address?: `0x${string}`;
  status?: FlowSnapshot["status"];
  stepId?: string;
  type: FlowMeta["type"];
}) =>
  ({
    flow: {
      getSnapshot: () => ({
        current: `${stepId}#0`,
        input: { address },
        path: [{ key: `${stepId}#0`, state: { status: "idle" }, stepId }],
        status,
      }),
    },
    meta: { type },
  }) as unknown as FlowEntry;

describe("isStakeInProgress", function () {
  it.each<FlowMeta["type"]>(["earn.deposit", "earn.withdraw"])(
    "is true for a running %s of the staking vault",
    function (type) {
      expect(isStakeInProgress(vault)(createEntry({ type }))).toBe(true);
    },
  );

  it.each<[FlowSnapshot["status"], string]>([
    ["paused", "request"],
    ["waiting", "cooldown"],
    ["running", "claim"],
  ])(
    "is false for a withdrawal of the staking vault that is %s at %s",
    function (status, stepId) {
      expect(
        isStakeInProgress(vault)(
          createEntry({ status, stepId, type: "earn.withdraw" }),
        ),
      ).toBe(false);
    },
  );

  it("is false for a running flow of another staking vault", function () {
    expect(
      isStakeInProgress(vault)(
        createEntry({ address: otherVault, type: "earn.deposit" }),
      ),
    ).toBe(false);
  });

  it.each<FlowMeta["type"]>(["earn.cancel-withdraw", "gateway.deposit"])(
    "is false for a running %s",
    function (type) {
      expect(isStakeInProgress(vault)(createEntry({ type }))).toBe(false);
    },
  );
});
