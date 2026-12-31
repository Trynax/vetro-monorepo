import { type Address } from "viem";
import { mainnet } from "viem/chains";

import * as graphql from "./graphql.ts";

const morphoApiUrl = "https://api.morpho.org/graphql";

const chainId = mainnet.id;

export async function getLoanAssetAddress({ marketId }: { marketId: string }) {
  const query = `
    query ($chainId: Int!, $marketId: String!) {
      marketById(marketId: $marketId, chainId: $chainId) {
        loanAsset {
          address
        }
      }
    }`;
  const variables = {
    chainId,
    marketId,
  };
  try {
    const response = await graphql.runQuery<{
      marketById?: {
        loanAsset?: {
          address?: Address;
        } | null;
      } | null;
    }>({ query, url: morphoApiUrl, variables });
    const address = response?.marketById?.loanAsset?.address;
    if (!address) {
      throw new graphql.UpstreamGraphQLError(
        "Morpho response is missing the market loan asset address",
      );
    }
    return address;
  } catch (error) {
    if (
      error instanceof graphql.UpstreamGraphQLError &&
      error.status.includes("NOT_FOUND")
    ) {
      return null;
    }
    throw error;
  }
}

export async function getHistoricalBorrowApy({
  interval,
  marketId,
  startTimestamp,
}: {
  interval: string;
  marketId: string;
  startTimestamp: number;
}) {
  const query = `
    query ($chainId: Int!, $marketId: String!, $options: TimeseriesOptions) {
      marketById(marketId: $marketId, chainId: $chainId) {
        historicalState {
          borrowApy(options: $options) {
            x
            y
          }
        }
      }
    }`;
  const variables = {
    chainId,
    marketId,
    options: {
      interval,
      startTimestamp,
    },
  };
  const { marketById } = await graphql.runQuery<{
    marketById: {
      historicalState: {
        borrowApy: {
          x: number;
          y: number;
        }[];
      };
    };
  }>({ query, url: morphoApiUrl, variables });
  return marketById.historicalState.borrowApy;
}

export async function getCollateralAssets({ marketId }: { marketId: string }) {
  const query = `
    query ($chainId: Int!, $marketId: String!) {
      marketById(marketId: $marketId, chainId: $chainId) {
        state {
          collateralAssets
        }
      }
    }`;
  const variables = {
    chainId,
    marketId,
  };
  const { marketById } = await graphql.runQuery<{
    marketById: {
      state: {
        collateralAssets: number;
      };
    };
  }>({ query, url: morphoApiUrl, variables });
  return marketById.state.collateralAssets;
}

export async function getVaultNetApys(addresses: Address[]) {
  const query = `
    query ($addresses: [String!], $chainIds: [Int!]) {
      vaultV2s(where: { address_in: $addresses, chainId_in: $chainIds }) {
        items {
          address
          netApyExcludingRewards
        }
      }
      vaults(where: { address_in: $addresses, chainId_in: $chainIds }) {
        items {
          address
          state {
            netApyExcludingRewards
          }
        }
      }
    }`;
  const variables = {
    addresses,
    chainIds: [chainId],
  };
  const { vaults, vaultV2s } = await graphql.runQuery<{
    vaults: {
      items: {
        address: Address;
        state: { netApyExcludingRewards: number | null } | null;
      }[];
    };
    vaultV2s: {
      items: { address: Address; netApyExcludingRewards: number | null }[];
    };
  }>({ query, url: morphoApiUrl, variables });
  return [
    ...vaultV2s.items,
    ...vaults.items.map(({ address, state }) => ({
      address,
      netApyExcludingRewards: state?.netApyExcludingRewards ?? null,
    })),
  ].flatMap(({ address, netApyExcludingRewards }) =>
    netApyExcludingRewards === null
      ? []
      : [{ address, apy: netApyExcludingRewards * 100 }],
  );
}
