import type { Address, Chain } from "viem";

export type MessagingFee = {
  lzTokenFee: bigint;
  nativeFee: bigint;
};

export type QuoteSendParams = {
  amount: bigint;
  destinationChainId: Chain["id"];
  minAmount: bigint;
  oftAddress: Address;
  recipient: Address;
};

export type QuoteOftParams = {
  address: Address;
  amount: bigint;
  destinationChainId: Chain["id"];
};
