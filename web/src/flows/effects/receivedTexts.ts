import { getBridgeActivityText } from "components/bridgeForm/bridgeActivity";
import {
  getClaimActivityText,
  getStakeActivityText,
  getSwapActivity,
} from "components/swapForm/swapActivity";
import { findOftSent } from "flows/bridgeSend";
import { type EarnClaimVault, type FlowEntry, isEntryOf } from "flows/meta";
import {
  findReceiptVisitNumber,
  findVisit,
  getVisitNumber,
} from "flows/status";
import i18next from "i18next";
import type { TokenWithGateway } from "types";
import { getReceivedAmount } from "utils/receipt";
import { formatAmount } from "utils/token";
import { type Address, formatUnits, type TransactionReceipt } from "viem";

const formatReceived = function ({
  receipt,
  receiver,
  token,
}: {
  receipt: TransactionReceipt;
  receiver: Address;
  token: TokenWithGateway;
}) {
  const amount = getReceivedAmount({
    account: receiver,
    logs: receipt.logs,
    token: token.address,
  });
  return amount === undefined ? undefined : formatUnits(amount, token.decimals);
};

const getDepositTexts = function ({
  entry,
  receipt,
  stepId,
}: {
  entry: Extract<FlowEntry, { meta: { type: "gateway.deposit" } }>;
  receipt: TransactionReceipt;
  stepId: string;
}) {
  const { input, results } = entry.flow.getSnapshot();
  const { fromAmount, fromToken, toToken } = entry.meta;
  if (stepId === "stake") {
    const assets = results.stake?.assets;
    return assets === undefined
      ? undefined
      : {
          text: getStakeActivityText({
            amount: formatUnits(assets, toToken.decimals),
            t: i18next.t,
            token: toToken,
          }),
        };
  }
  const toAmount =
    stepId === "deposit"
      ? formatReceived({ receipt, receiver: input.receiver, token: toToken })
      : undefined;
  if (toAmount === undefined) {
    return undefined;
  }
  const { activity, toast } = getSwapActivity({
    fromAmount,
    fromToken,
    t: i18next.t,
    toAmount,
    toToken,
  });
  return { text: activity.text, toast };
};

const getRedeemTexts = function ({
  entry,
  receipt,
}: {
  entry: Extract<FlowEntry, { meta: { type: "gateway.redeem" } }>;
  receipt: TransactionReceipt;
}) {
  const { input } = entry.flow.getSnapshot();
  const { fromAmount, fromToken, source, toToken } = entry.meta;
  const toAmount = formatReceived({
    receipt,
    receiver: input.receiver,
    token: toToken,
  });
  if (toAmount === undefined) {
    return undefined;
  }
  const amounts = { fromAmount, fromToken, t: i18next.t, toAmount, toToken };
  if (source === "queue") {
    return { text: getClaimActivityText(amounts) };
  }
  const { activity, toast } = getSwapActivity(amounts);
  return { text: activity.text, toast };
};

const getBridgeTexts = function ({
  entry,
  receipt,
}: {
  entry: Extract<FlowEntry, { meta: { type: "bridge.send" } }>;
  receipt: TransactionReceipt;
}) {
  const { account, input } = entry.flow.getSnapshot();
  const { decimals, symbol } = entry.meta.fromToken;
  const sent = findOftSent({
    account,
    address: input.address,
    logs: receipt.logs,
  });
  return (
    sent && {
      text: getBridgeActivityText({
        amount: formatUnits(sent.args.amountReceivedLD, decimals),
        symbol,
        t: i18next.t,
      }),
      toast: undefined,
    }
  );
};

const getClaimText = ({ amount, peggedToken }: EarnClaimVault) =>
  i18next.t("pages.earn.activity.claim-withdraw-text", {
    amount: formatAmount({
      amount,
      decimals: peggedToken.decimals,
      isError: false,
    }),
    symbol: peggedToken.symbol,
  });

export const getPendingText = function ({
  entry,
  stepId,
}: {
  entry: FlowEntry;
  stepId: string;
}) {
  if (!isEntryOf(entry, "earn.claim-all") || stepId !== "claim") {
    return undefined;
  }
  const visit = findVisit(entry.flow.getSnapshot(), stepId);
  const vault = visit && entry.meta.vaults[getVisitNumber(visit)];
  return vault && getClaimText(vault);
};

// The texts of a tracked step are saved with the preview of the form. A Retry
// can quote again, so a swap or bridge step builds them again from what it
// received.
export const getReceivedTexts = function ({
  entry,
  receipt,
  stepId,
}: {
  entry: FlowEntry;
  receipt: TransactionReceipt;
  stepId: string;
}) {
  if (isEntryOf(entry, "gateway.deposit")) {
    return getDepositTexts({ entry, receipt, stepId });
  }
  if (isEntryOf(entry, "gateway.redeem") && stepId === "redeem") {
    return getRedeemTexts({ entry, receipt });
  }
  if (isEntryOf(entry, "bridge.send") && stepId === "send") {
    return getBridgeTexts({ entry, receipt });
  }
  if (isEntryOf(entry, "earn.claim-all") && stepId === "claim") {
    const visitNumber = findReceiptVisitNumber({
      receipt,
      snapshot: entry.flow.getSnapshot(),
      stepId,
    });
    const vault =
      visitNumber === undefined ? undefined : entry.meta.vaults[visitNumber];
    return vault && { text: getClaimText(vault) };
  }
  return undefined;
};
