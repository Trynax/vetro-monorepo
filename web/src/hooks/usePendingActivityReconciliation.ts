import { type Query, useQueries } from "@tanstack/react-query";
import { mainnet } from "networks/mainnet";
import { config } from "providers/web3Provider";
import { useMemo } from "react";
import { updateActivity, useActivities } from "stores/activityStore";
import { SECONDS_PER_DAY, unixNowTimestamp } from "utils/date";
import {
  createPendingActivityStatus,
  getPendingActivitiesToReconcile,
  shouldStopPendingActivityPolling,
} from "utils/reconcilePendingActivity";
import { useAccount } from "wagmi";
import { getPublicClient } from "wagmi/actions";

const pendingActivityPollInterval = 10_000;
const pendingActivityMaxAge = SECONDS_PER_DAY;

export function usePendingActivityReconciliation() {
  const { address } = useAccount();
  const activities = useActivities(address);

  const pendingActivities = useMemo(
    () => getPendingActivitiesToReconcile({ activities }),
    [activities],
  );

  useQueries({
    queries: pendingActivities.map((activity) => ({
      enabled: Boolean(address),
      queryFn: async function reconcileActivity() {
        const publicClient = getPublicClient(config, {
          chainId: activity.chainId ?? mainnet.id,
        });
        const status = await createPendingActivityStatus(publicClient!)(
          activity,
        );

        if (status) {
          updateActivity({
            address: address!,
            txHash: activity.txHash,
            updates: { status },
          });
        }

        return status ?? null;
      },
      queryKey: ["pending-activity-reconciliation", address, activity.txHash],
      refetchInterval: (query: Query) =>
        shouldStopPendingActivityPolling({
          activity,
          data: query.state.data,
          error: query.state.error,
          maxAge: pendingActivityMaxAge,
          now: unixNowTimestamp(),
        })
          ? false
          : pendingActivityPollInterval,
      refetchIntervalInBackground: true,
      refetchOnReconnect: false,
      refetchOnWindowFocus: false,
      retry: false,
    })),
  });
}
