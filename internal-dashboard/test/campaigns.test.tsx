import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CampaignsBadge } from "../src/components/dex/campaignsBadge";
import { CampaignsList } from "../src/components/dex/campaignsList";
import { type PoolCampaign, type TrackedPool } from "../src/lib/types";

const query = vi.hoisted(function () {
  const campaigns: PoolCampaign[] = [];
  return {
    data: { campaigns, unavailableSources: [] },
    dataUpdatedAt: 1_000_000,
    error: new Error("Campaign sources failed"),
    isError: true,
  };
});

vi.mock("../src/hooks/usePoolCampaigns", () => ({
  usePoolCampaigns: () => query,
}));

const campaign: PoolCampaign = {
  aprPercent: 3,
  dailyRewardsUsd: 10,
  endTimestamp: 100_000,
  id: "campaign",
  name: "Existing campaign",
  rewardTokenSymbol: "VUSD",
  source: "merkl",
  tvlUsd: 1000,
  url: "https://example.com/campaign",
};

const pool: TrackedPool = {
  address: "0x1111111111111111111111111111111111111111",
  baseApy: undefined,
  chainId: 1,
  coins: [],
  dex: "curve",
  feesUsd24h: undefined,
  gaugeAddress: undefined,
  id: "pool",
  isRangeView: false,
  lpTokenAddress: undefined,
  name: "Pool",
  poolType: undefined,
  rangeLabel: undefined,
  rewards: [],
  tvlUsd: undefined,
  url: "https://example.com/pool",
  volumeUsd24h: undefined,
};

describe("campaigns after a failed refetch", function () {
  beforeEach(function () {
    query.data.campaigns = [];
  });

  it("does not claim there are no campaigns when stale data is empty", function () {
    const list = renderToStaticMarkup(<CampaignsList pool={pool} />);
    const badge = renderToStaticMarkup(<CampaignsBadge poolId={pool.id} />);

    expect(list).toContain("Merkl and StakeDAO campaign data.");
    expect(list).not.toContain("No reward campaigns");
    expect(badge).toContain("Merkl and StakeDAO couldn");
  });

  it("keeps stale campaigns and shows both sources as unavailable", function () {
    query.data.campaigns = [campaign];

    const list = renderToStaticMarkup(<CampaignsList pool={pool} />);
    const badge = renderToStaticMarkup(<CampaignsBadge poolId={pool.id} />);

    expect(list).toContain("Existing campaign");
    expect(list).toContain("Merkl and StakeDAO campaign data.");
    expect(badge).toContain("Merkl");
    expect(badge).toContain("Merkl and StakeDAO couldn");
    expect(badge).toContain(">1<");
  });
});
