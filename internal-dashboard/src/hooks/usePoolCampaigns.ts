import { queryOptions, useQuery } from "@tanstack/react-query";

import { fetchPoolCampaigns } from "../fetchers/fetchPoolCampaigns";
import { type PoolCampaignData } from "../lib/types";

const poolCampaignsOptions = () =>
  queryOptions({
    queryFn: ({ client: queryClient }) => fetchPoolCampaigns(queryClient),
    queryKey: ["pool-campaigns"],
    refetchInterval: 60 * 1000,
    staleTime: 60 * 1000,
  });

const selectCampaignPoolIds = (data: PoolCampaignData) =>
  Object.keys(data.campaigns).filter(
    (poolId) => data.campaigns[poolId].length > 0,
  );

export const usePoolCampaigns = ({ poolId }: { poolId: string }) =>
  useQuery({
    ...poolCampaignsOptions(),
    select: (data) => ({
      campaigns: data.campaigns[poolId] ?? [],
      unavailableSources: data.unavailableSources,
    }),
  });

export const useCampaignPoolIds = () =>
  useQuery({ ...poolCampaignsOptions(), select: selectCampaignPoolIds });
