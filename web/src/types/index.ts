import type { StrategySource, Token } from "@vetro-protocol/core";
import type { Address } from "viem";

export type NativeToken = Omit<Token, "address">;

export type TokenWithGateway = Token & { gatewayAddress: Address };

export type BridgeableToken = Token & {
  oftAdapterAddress?: Address;
};

// Raw response shape from GET /analytics/treasury.
export type TreasuryToken = {
  activeStrategies: {
    address: Address;
    apy?: number;
    name: string;
    source?: StrategySource;
    totalDebt: string;
  }[];
  latestPrice: string;
  priceDecimals: number;
  tokenAddress: Address;
  totalDebt: string;
  withdrawable: string;
};

// Raw response shape from GET /analytics/tvl-history.
type TvlHistoryToken = {
  price: string | null;
  tokenAddress: Address;
  unitPrice: string | null;
  withdrawable: string;
};

type Revenue = {
  mintFees: string;
  redeemFees: string;
  strategyLosses: string;
  strategyProfit: string;
};

export type RevenueHistory = {
  total: Revenue;
  weeks: (Revenue & { timestamp: number })[];
};

export type TvlHistoryEntry = {
  pegBaseUsdPrice: number | null;
  peggedTokenAddress: Address;
  timestamp: number;
  tokens: TvlHistoryToken[];
  totalSupply: string;
};
