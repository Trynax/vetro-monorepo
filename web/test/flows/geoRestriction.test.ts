import { beforeEach, describe, expect, it, vi } from "vitest";

import { definitions } from "../../src/flows/definitions";
import { withGeoRestriction } from "../../src/flows/geoRestriction";
import { isGeoRestricted } from "../../src/utils/geoRestriction";

vi.mock("../../src/utils/geoRestriction", () => ({
  isGeoRestricted: vi.fn(),
}));

const createDefinition = () => ({
  steps: {
    send: { before: vi.fn().mockResolvedValue({ quote: 1n }), kind: "tx" },
    sign: {
      before: undefined as ((ctx: never) => unknown) | undefined,
      kind: "sign",
    },
    wait: { before: vi.fn(), kind: "gate" },
  },
  type: "test",
});

const context = {} as never;

beforeEach(function () {
  vi.mocked(isGeoRestricted).mockReturnValue(false);
});

describe("withGeoRestriction", function () {
  it("fails a send step before its own before runs when the region is restricted", async function () {
    vi.mocked(isGeoRestricted).mockReturnValue(true);
    const definition = createDefinition();
    const { steps } = withGeoRestriction(definition);

    await expect(steps.send.before(context)).rejects.toThrow(
      "Wallet actions are restricted in this region",
    );
    expect(definition.steps.send.before).not.toHaveBeenCalled();
  });

  it("fails a sign step with no before when the region is restricted", async function () {
    vi.mocked(isGeoRestricted).mockReturnValue(true);
    const { steps } = withGeoRestriction(createDefinition());

    await expect(steps.sign.before?.(context)).rejects.toThrow(
      "Wallet actions are restricted in this region",
    );
  });

  it("returns the data of the step's before when the region is not restricted", async function () {
    const definition = createDefinition();
    const { steps } = withGeoRestriction(definition);

    await expect(steps.send.before(context)).resolves.toEqual({ quote: 1n });
    expect(definition.steps.send.before).toHaveBeenCalledExactlyOnceWith(
      context,
    );
  });

  it("keeps a gate step, which sends nothing", function () {
    const definition = createDefinition();
    expect(withGeoRestriction(definition).steps.wait).toBe(
      definition.steps.wait,
    );
  });
});

describe("the flow definitions", function () {
  const steps = definitions.flatMap(({ steps: byId, type }) =>
    Object.entries(byId)
      .filter(([, step]) => step.kind !== "gate")
      .map(([id, step]) => [`${type} ${id}`, step.before] as const),
  );

  it.each(steps)(
    "fail the %s step when the region is restricted",
    async function (_, before) {
      vi.mocked(isGeoRestricted).mockReturnValue(true);
      await expect(
        (before as (ctx: never) => Promise<unknown>)(context),
      ).rejects.toThrow("Wallet actions are restricted in this region");
    },
  );
});
