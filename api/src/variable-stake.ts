import * as Sentry from "@sentry/cloudflare";
import { createMainnetClient } from "@vetro-protocol/core";
import { stakingVaultAddresses } from "@vetro-protocol/earn";
import {
  getPeriodFinish,
  getRewardRate,
  getYieldDistributor,
} from "@vetro-protocol/earn/actions";
import { getPeggedToken } from "@vetro-protocol/gateway/actions";
import { type Address, checksumAddress, type Hash } from "viem";
import { mainnet } from "viem/chains";
import { convertToAssets, totalAssets } from "viem-erc4626/actions";

import { aprWadToApy } from "./apr-wad-to-apy.ts";
import { type Subgraph } from "./env.ts";
import * as graphql from "./graphql.ts";
import * as merkl from "./merkl.ts";
import { paginateSubgraphQuery } from "./paginate-subgraph-query.ts";
import { findStakingVaultForPeggedToken } from "./staking-vault.ts";
import { SECONDS_PER_YEAR } from "./utils/time.ts";

const WAD = 10n ** 18n;

/**
 * Query the subgraph for the user's staking positions across all known vaults
 * and return the cost basis (in pegged-token asset units) for each. The
 * subgraph stores `totalCostBasis` as a WAD-scaled sum of deposits, so this
 * scales it back down to asset units. Defaults to 0n when the user has no
 * position for a vault.
 */
export async function getCostBasis({
  address,
  subgraph,
}: {
  address: string;
  subgraph: Subgraph;
}) {
  const query = `
    query ($owner: Bytes!, $vaults: [Bytes!]!) {
      userStakingPositions(
        where: { owner: $owner, stakingVaultAddress_in: $vaults }
      ) {
        stakingVaultAddress
        totalCostBasis
      }
    }`;
  const variables = {
    owner: address.toLowerCase(),
    vaults: stakingVaultAddresses.map((v) => v.toLowerCase()),
  };
  const { userStakingPositions } = await graphql.runQuery<{
    userStakingPositions: {
      stakingVaultAddress: `0x${string}`;
      totalCostBasis: string;
    }[];
  }>({ ...subgraph, query, variables });
  if (!Array.isArray(userStakingPositions)) {
    throw new Error(
      `Invalid subgraph response for staking positions of ${address}`,
    );
  }
  // Pre-seed every known vault with "0" so the response shape is stable.
  const result = Object.fromEntries(
    stakingVaultAddresses.map((vault) => [vault, 0n]),
  );
  for (const position of userStakingPositions) {
    const totalCostBasis = BigInt(position.totalCostBasis);
    result[checksumAddress(position.stakingVaultAddress)] =
      totalCostBasis / WAD;
  }
  return result;
}

/**
 * Read a single staking vault's current forward-looking APY from chain: read the
 * `rewardRate` from the vault's `YieldDistributor` and annualize it over the vault's
 * `totalAssets()`. Yield is dripped into the vault's asset balance (raising the
 * ERC4626 share price), so the reward and staked asset are the same token and no
 * price conversion is needed. Returns 0 when the reads succeed but no drip is active
 * (period ended, zero rate, or empty vault). Throws if any on-chain read fails, so
 * callers decide how to surface that (omit the vault, or fall back to history).
 */
async function computeVaultApy({
  client,
  vaultAddress,
}: {
  client: ReturnType<typeof createMainnetClient>;
  vaultAddress: Address;
}) {
  const now = BigInt(Math.floor(Date.now() / 1000));
  const totalAssetsPromise = totalAssets(client, { address: vaultAddress });
  const distributorReadsPromise = getYieldDistributor(client, {
    address: vaultAddress,
  }).then((distributorAddress) =>
    Promise.all([
      getPeriodFinish(client, { address: distributorAddress }),
      getRewardRate(client, { address: distributorAddress }),
    ]),
  );
  const [[periodFinish, rewardRate], assets] = await Promise.all([
    distributorReadsPromise,
    totalAssetsPromise,
  ]);

  if (periodFinish >= now && rewardRate > 0n && assets > 0n) {
    // rewardRate is WAD-scaled reward per second. The WAD scale cancels the
    // rewardRate's own WAD scaling, so aprWad = (rewardRate * SECONDS_PER_YEAR) /
    // assets.
    return aprWadToApy((rewardRate * SECONDS_PER_YEAR) / assets);
  }
  return 0;
}

export async function getApyForVault({
  rpcUrl,
  vaultAddress,
}: {
  rpcUrl: string | undefined;
  vaultAddress: Address;
}) {
  const client = createMainnetClient(rpcUrl);
  const apy = await computeVaultApy({ client, vaultAddress });
  return { apy };
}

export async function getApyByVault({
  onDropped,
  readApy,
}: {
  onDropped?: () => void;
  readApy: (vaultAddress: Address) => Promise<{ apy: number }>;
}) {
  const results = await Promise.allSettled(
    stakingVaultAddresses.map(async function (stakingVaultAddress) {
      const data = await readApy(stakingVaultAddress);
      return { data, stakingVaultAddress };
    }),
  );
  const data = Object.fromEntries(
    results.flatMap((result) =>
      result.status === "fulfilled"
        ? [[result.value.stakingVaultAddress, result.value.data] as const]
        : [],
    ),
  ) as Record<Address, { apy: number }>;
  const dropped = results.filter(
    (result): result is PromiseRejectedResult => result.status === "rejected",
  );
  if (dropped.length > 0) {
    for (const result of dropped) {
      Sentry.captureException(result.reason);
      console.warn(`Failed to read a staking vault APY: ${result.reason}`);
    }
    onDropped?.();
  }
  if (Object.keys(data).length === 0) {
    throw new Error("Staking vault APYs are not available");
  }
  return data;
}

/**
 * Every configured vault gets an entry in the result, with an empty array if
 * the user has no rewards for that vault (including vaults whose Merkl
 * opportunity id is not configured).
 */
export async function getUserRewards({
  address,
  vaultOpportunities,
}: {
  address: Address;
  vaultOpportunities: Record<Address, string | undefined>;
}) {
  const vaultEntries = Object.entries(vaultOpportunities) as [
    Address,
    string | undefined,
  ][];

  // Only vaults with a configured opportunity id need a campaigns lookup; the
  // rest will still appear in the response with an empty rewards array.
  const vaultsWithOpportunity = vaultEntries.filter(
    ([, opportunityId]) => !!opportunityId,
  ) as [Address, string][];

  // Pre-seed every configured vault with an empty array so the response shape
  // is stable: callers can rely on every vault key being present even when a
  // user has no rewards for it.
  const rewardsByVault: Record<
    Address,
    Awaited<ReturnType<typeof merkl.getUserRewards>>[number]["rewards"]
  > = Object.fromEntries(
    vaultEntries.map(([vaultAddress]) => [vaultAddress, []]),
  );

  // Skip the external Merkl call when no vault has a configured opportunity:
  // there are no campaigns to map rewards to, so the response is the
  // pre-seeded empties.
  if (vaultsWithOpportunity.length === 0) {
    return rewardsByVault;
  }

  // Each vault maps to one Merkl opportunity, and each opportunity contains
  // multiple campaigns. Resolve the campaigns for every configured opportunity,
  // in parallel with the user's full reward list.
  const [campaignsPerVault, allUserRewards] = await Promise.all([
    Promise.all(
      vaultsWithOpportunity.map(async function ([vaultAddress, opportunityId]) {
        const { campaigns } = await merkl.getOpportunityCampaigns({
          opportunityId,
        });
        return [vaultAddress, campaigns.map((c) => c.campaignId)] as const;
      }),
    ),
    merkl.getUserRewards({ address, chainId: mainnet.id }),
  ]);

  // Reverse index: campaignId -> vault. Merkl rewards reference campaigns (not
  // opportunities/vaults) in their breakdowns, so this is what lets us attribute
  // each reward back to a vault below.
  const campaignIdToVault = Object.fromEntries(
    campaignsPerVault.flatMap(([vaultAddress, campaignIds]) =>
      campaignIds.map((campaignId) => [campaignId, vaultAddress] as const),
    ),
  ) as Record<string, Address>;

  // Bucket each reward into the vault(s) it belongs to. A reward's breakdowns
  // can list multiple campaigns; `seen` prevents pushing the same reward twice
  // into the same vault when several breakdowns map to it.
  for (const userRewards of allUserRewards) {
    for (const reward of userRewards.rewards) {
      const seen = new Set<Address>();
      for (const breakdown of reward.breakdowns) {
        const vaultAddress = campaignIdToVault[breakdown.campaignId];
        if (vaultAddress && !seen.has(vaultAddress)) {
          seen.add(vaultAddress);
          rewardsByVault[vaultAddress].push(reward);
        }
      }
    }
  }

  return rewardsByVault;
}

type ExitTicket = {
  assets: string;
  cancelTxHash: Hash | null;
  claimableAt: string;
  claimTxHash: Hash | null;
  owner: Address;
  requestId: string;
  requestTxHash: Hash;
  shares: string;
  stakingVaultAddress: Address;
};

/**
 * Query the subgraph. Get all exit tickets for the user, paging through the
 * results.
 */
export async function getUserExitTickets({
  address,
  subgraph,
}: {
  address: string;
  subgraph: Subgraph;
}) {
  const query = `
    query ($first: Int!, $owner: Bytes!, $skip: Int!) {
      exitTickets(
        first: $first,
        orderBy: claimableAt,
        skip: $skip,
        where: { owner: $owner }
      ) {
        assets
        cancelTxHash
        claimableAt
        claimTxHash
        owner
        requestId
        requestTxHash
        shares
        stakingVaultAddress
      }
    }`;
  const variables = {
    owner: address.toLowerCase(),
  };
  const exitTickets = await paginateSubgraphQuery<ExitTicket>({
    ...subgraph,
    field: "exitTickets",
    query,
    variables,
  });
  return exitTickets.map((ticket) => ({
    ...ticket,
    owner: checksumAddress(ticket.owner),
    stakingVaultAddress: checksumAddress(ticket.stakingVaultAddress),
  }));
}

/**
 * Reads the exit ticket queue summary of the given gateway's staking vault from
 * the subgraph and returns the number of open tickets and their combined value
 * in the vault's underlying asset (shares converted via the vault's exchange
 * rate).
 */
export async function getExitTicketQueueSize({
  gatewayAddress,
  rpcUrl,
  subgraph,
}: {
  gatewayAddress: Address;
  rpcUrl: string | undefined;
  subgraph: Subgraph;
}) {
  const client = createMainnetClient(rpcUrl);
  const peggedTokenAddress = await getPeggedToken(client, {
    address: gatewayAddress,
  });
  const stakingVaultAddress = await findStakingVaultForPeggedToken({
    client,
    peggedTokenAddress,
  });
  const query = `
    query ($id: ID!) {
      exitTicketQueueSummary(id: $id) {
        openTickets
        shares
      }
    }`;
  const variables = { id: stakingVaultAddress.toLowerCase() };
  const { exitTicketQueueSummary } = await graphql.runQuery<{
    exitTicketQueueSummary: { openTickets: number; shares: string } | null;
  }>({ ...subgraph, query, variables });
  if (!exitTicketQueueSummary) {
    return { assets: 0n, openTickets: 0 };
  }
  const assets = await convertToAssets(client, {
    address: stakingVaultAddress,
    shares: BigInt(exitTicketQueueSummary.shares),
  });
  return {
    assets,
    openTickets: exitTicketQueueSummary.openTickets,
  };
}
