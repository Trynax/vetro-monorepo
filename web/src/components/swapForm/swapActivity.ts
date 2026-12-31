import type { TFunction } from "i18next";
import type { TokenWithGateway } from "types";
import { formatNumber } from "utils/format";

type SwapAmounts = {
  fromAmount: string;
  fromToken: TokenWithGateway;
  t: TFunction;
  toAmount: string;
  toToken: TokenWithGateway;
};

export const getSwapActivity = ({
  fromAmount,
  fromToken,
  t,
  toAmount,
  toToken,
}: SwapAmounts) => ({
  activity: {
    page: "swap" as const,
    text: t("pages.swap.activity.swap-text", {
      fromAmount,
      fromSymbol: fromToken.symbol,
      toAmount,
      toSymbol: toToken.symbol,
    }),
    title: t("nav.swap"),
  },
  toast: {
    description: t("pages.swap.toast.swap-success-description", {
      fromAmount: formatNumber(fromAmount),
      fromSymbol: fromToken.symbol,
      toAmount: formatNumber(toAmount),
      toSymbol: toToken.symbol,
    }),
    title: t("pages.swap.toast.swap-success-title"),
  },
});

export const getClaimActivityText = ({
  fromAmount,
  fromToken,
  t,
  toAmount,
  toToken,
}: SwapAmounts) =>
  t("pages.swap.activity.claim-redeem-text", {
    fromAmount,
    fromSymbol: fromToken.symbol,
    toAmount,
    toSymbol: toToken.symbol,
  });

export const getStakeActivityText = ({
  amount,
  t,
  token,
}: {
  amount: string;
  t: TFunction;
  token: TokenWithGateway;
}) => t("pages.earn.activity.deposit-text", { amount, symbol: token.symbol });
