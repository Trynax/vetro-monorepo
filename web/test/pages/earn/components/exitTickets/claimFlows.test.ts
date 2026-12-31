import type { FlowEntry } from "flows/meta";
import {
  isClaimOf,
  isClaimRunning,
} from "pages/earn/components/exitTickets/claimFlows";
import { describe, expect, it } from "vitest";

const svusd = "0x0000000000000000000000000000000000000001";
const svetbtc = "0x0000000000000000000000000000000000000002";

const claimEntry = (
  withdrawals: { address: `0x${string}`; requestIds: bigint[] }[],
) =>
  ({
    flow: { getSnapshot: () => ({ input: { withdrawals } }) },
    meta: { type: "earn.claim-all" },
  }) as unknown as FlowEntry;

const entry = claimEntry([
  { address: svusd, requestIds: [1n] },
  { address: svetbtc, requestIds: [2n, 3n] },
]);

describe("isClaimOf", function () {
  it("matches a claim flow that shares one request", function () {
    expect(isClaimOf([{ address: svetbtc, requestIds: [3n] }])(entry)).toBe(
      true,
    );
  });

  it("does not match a claim flow of the same request id in another vault", function () {
    expect(isClaimOf([{ address: svusd, requestIds: [2n] }])(entry)).toBe(
      false,
    );
  });

  it("does not match a flow of another type", function () {
    const other = {
      ...entry,
      meta: { type: "earn.deposit" },
    } as unknown as FlowEntry;
    expect(isClaimOf([{ address: svusd, requestIds: [1n] }])(other)).toBe(
      false,
    );
  });
});

const withdrawEntry = ({
  status = "running",
  stepId,
}: {
  status?: string;
  stepId: string;
}) =>
  ({
    flow: {
      getSnapshot: () => ({
        current: `${stepId}#0`,
        input: { address: svusd, mode: "claim", requestId: 4n },
        path: [{ key: `${stepId}#0`, state: { status: "idle" }, stepId }],
        results: {},
        status,
      }),
    },
    meta: { type: "earn.withdraw" },
  }) as unknown as FlowEntry;

describe("the claim of one ticket", function () {
  it.each<[string, boolean]>([
    ["claim", true],
    ["cooldown", false],
  ])(
    "matches a withdraw flow of the request at the %s step: %s",
    function (stepId, expected) {
      const withdrawal = withdrawEntry({ stepId });
      expect(
        isClaimOf([{ address: svusd, requestIds: [4n] }])(withdrawal),
      ).toBe(expected);
      expect(isClaimRunning(withdrawal)).toBe(expected);
    },
  );

  it("does not match a withdraw flow of another request", function () {
    expect(
      isClaimOf([{ address: svusd, requestIds: [5n] }])(
        withdrawEntry({ stepId: "claim" }),
      ),
    ).toBe(false);
  });

  it("does not run a paused claim", function () {
    expect(
      isClaimRunning(withdrawEntry({ status: "paused", stepId: "claim" })),
    ).toBe(false);
  });
});
