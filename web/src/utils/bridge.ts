import type { BridgeableToken } from "types";
import { getInputError } from "utils/inputError";

const isValidCounterpart = ({
  candidate,
  token,
}: {
  candidate: BridgeableToken;
  token: BridgeableToken;
}) => candidate.symbol === token.symbol && candidate.chainId !== token.chainId;

export const pickCounterpartToken = ({
  current,
  token,
  tokens,
}: {
  current?: BridgeableToken;
  token: BridgeableToken;
  tokens: BridgeableToken[];
}) =>
  current && isValidCounterpart({ candidate: current, token })
    ? current
    : tokens.find((candidate) => isValidCounterpart({ candidate, token }))!;

export function getBridgeInputError({
  amount,
  amountReceived,
  fromTokenBalance,
  nativeBalance,
}: {
  amount: bigint;
  amountReceived: bigint | undefined;
  fromTokenBalance: bigint | undefined;
  nativeBalance: bigint | undefined;
}) {
  if (amount > 0n && amountReceived === 0n) {
    return "amount-too-small-to-bridge" as const;
  }
  return getInputError({
    amount,
    nativeBalance,
    tokenBalance: fromTokenBalance,
  });
}

export const getFeeQuoteAmount = ({
  amount,
  amountReceived,
}: {
  amount: bigint;
  amountReceived: bigint | undefined;
}) => (amountReceived === 0n ? 0n : amount);
