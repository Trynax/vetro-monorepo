import type { FlowSnapshot } from "@vetro-protocol/tx-flow";
import { getSlowAt } from "flows/status";

import { useNowTickingPast } from "./useNowTickingPast";

export const useSlowClock = (snapshot: FlowSnapshot | undefined) =>
  useNowTickingPast(snapshot ? [snapshot] : undefined, function (item) {
    const slowAt = getSlowAt(item);
    return slowAt === undefined ? undefined : Math.ceil(slowAt / 1000);
  }) * 1000;
