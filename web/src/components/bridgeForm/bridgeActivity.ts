import type { TFunction } from "i18next";

export const getBridgeActivityText = ({
  amount,
  symbol,
  t,
}: {
  amount: string;
  symbol: string;
  t: TFunction;
}) =>
  t("pages.bridge.activity.bridge-text", {
    amount,
    count: Number(amount),
    symbol,
  });
