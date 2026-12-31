import { isGeoRestricted } from "utils/geoRestriction";

type Step = { before?: (ctx: never) => unknown; kind: string };

export const withGeoRestriction = function <
  Definition extends { steps: Record<string, Step> },
>(definition: Definition) {
  const steps = Object.fromEntries(
    Object.entries(definition.steps).map(([id, step]) => [
      id,
      step.kind === "gate"
        ? step
        : {
            ...step,
            async before(ctx: never) {
              if (isGeoRestricted()) {
                throw new Error("Wallet actions are restricted in this region");
              }
              return step.before?.(ctx);
            },
          },
    ]),
  );
  return { ...definition, steps } as Definition;
};
