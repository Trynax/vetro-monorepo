import { useNativeBalance } from "@hemilabs/react-hooks/useNativeBalance";
import { DEFAULT_SLIPPAGE } from "@vetro-protocol/core";
import { SectionHeader } from "components/base/sectionHeader";
import { useFlowNotices } from "components/flows/useFlowNotices";
import { isEntryOf, type RedeemEntry } from "flows/meta";
import { getClaimFlowStatus, getRedeemOutput } from "flows/status";
import { useAmount } from "hooks/useAmount";
import { useEthereumClient } from "hooks/useEthereumClient";
import { useEthereumWalletClient } from "hooks/useEthereumWalletClient";
import { useFlowCommand } from "hooks/useFlowCommand";
import {
  type RedeemRequest,
  useGetRedeemRequests,
} from "hooks/useGetRedeemRequests";
import { useMaxWithdraw } from "hooks/useMaxWithdraw";
import { usePreviewRedeem } from "hooks/usePreviewRedeem";
import { useRedeemFee } from "hooks/useRedeemFee";
import { useStartFlow } from "hooks/useStartFlow";
import { useSwapRedeemFees } from "hooks/useSwapRedeemFees";
import { useTotalRedeemFees } from "hooks/useTotalRedeemFees";
import { mainnet } from "networks/mainnet";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  isActive,
  openForm,
  useFlowEntry,
  useFlowSnapshot,
} from "stores/flowStore";
import type { TokenWithGateway } from "types";
import { applyBps } from "utils/bigint";
import { getInputError } from "utils/inputError";
import { applySlippage } from "utils/slippage";
import { formatAmount, parseTokenUnits } from "utils/token";
import { formatUnits, isAddressEqual, parseUnits } from "viem";
import { useAccount } from "wagmi";

import { ClaimRedeemDrawer } from "./claimRedeemDrawer";
import { RedeemQueueEmptyState } from "./redeemQueueEmptyState";
import { RedeemQueueTable } from "./redeemQueueTable";
import { SlippageSettings } from "./slippageSettings";
import { getClaimActivityText } from "./swapActivity";
import { type ClaimRedeemFlowStatus } from "./types";

type Props = {
  peggedToken: TokenWithGateway;
  whitelistedTokens: TokenWithGateway[];
};

type ClaimRedeemFlowDrawerProps = {
  amountLocked: bigint;
  flowId?: string;
  onClose: VoidFunction;
  peggedToken: TokenWithGateway;
  whitelistedTokens: TokenWithGateway[];
};

const getFormValues = ({
  bound,
  inputValue,
  selectedSlippage,
  selectedToken,
}: {
  bound: RedeemEntry | undefined;
  inputValue: string;
  selectedSlippage: number;
  selectedToken: TokenWithGateway;
}) => ({
  fromInputValue: bound?.meta.fromAmount ?? inputValue,
  slippage: bound?.flow.getSnapshot().input.slippage ?? selectedSlippage,
  toToken: bound?.meta.toToken ?? selectedToken,
});

const getBoundOutput = function (bound: RedeemEntry, decimals: number) {
  const amount =
    getRedeemOutput(bound.flow.getSnapshot()) ?? bound.meta.outputAmount;
  return {
    amount,
    value:
      amount === undefined
        ? bound.meta.outputValue
        : formatUnits(amount, decimals),
  };
};

export function ClaimRedeemFlowDrawer({
  amountLocked,
  flowId,
  onClose,
  peggedToken,
  whitelistedTokens,
}: ClaimRedeemFlowDrawerProps) {
  const { mutate: retry } = useFlowCommand();
  const { mutate: runFlow } = useStartFlow("gateway.redeem");
  const { t } = useTranslation();
  const { address: account } = useAccount();
  const { data: walletClient } = useEthereumWalletClient();
  const publicClient = useEthereumClient();
  const entry = useFlowEntry(flowId);
  const snapshot = useFlowSnapshot(flowId);
  const bound = entry && isEntryOf(entry, "gateway.redeem") ? entry : undefined;
  const { failureDescription, notice } = useFlowNotices(snapshot);

  const { data: nativeBalanceData } = useNativeBalance(mainnet.id);
  const nativeBalance = nativeBalanceData?.value;

  const drawerWhitelistedTokens = whitelistedTokens.filter((wl) =>
    isAddressEqual(wl.gatewayAddress, peggedToken.gatewayAddress),
  );
  const [selectedToken, setToToken] = useState<TokenWithGateway>(
    () => drawerWhitelistedTokens[0],
  );
  const [inputValue, onFromInputChange] = useAmount();
  const [selectedSlippage, setSlippage] = useState(DEFAULT_SLIPPAGE);

  const inputsDisabled = !!snapshot && isActive(snapshot);
  const { fromInputValue, slippage, toToken } = getFormValues({
    bound,
    inputValue,
    selectedSlippage,
    selectedToken,
  });
  const flowStatus: ClaimRedeemFlowStatus = snapshot
    ? getClaimFlowStatus(snapshot)
    : "idle";

  const amountBigInt = parseTokenUnits(fromInputValue, peggedToken);

  const { data: maxWithdraw, isError: isMaxWithdrawError } = useMaxWithdraw({
    gatewayAddress: peggedToken.gatewayAddress,
    tokenOut: toToken.address,
  });

  const { data: redeemPreview, isError: isPreviewError } = usePreviewRedeem({
    gatewayAddress: peggedToken.gatewayAddress,
    peggedTokenIn: amountBigInt,
    tokenOut: toToken.address,
  });

  const unitRedeemPreview = usePreviewRedeem({
    gatewayAddress: peggedToken.gatewayAddress,
    peggedTokenIn: parseUnits("1", peggedToken.decimals),
    tokenOut: toToken.address,
  });

  const boundOutput = bound && getBoundOutput(bound, toToken.decimals);
  const outputValue =
    boundOutput?.value ??
    formatAmount({
      amount: redeemPreview,
      decimals: toToken.decimals,
      isError: isPreviewError,
    });
  const outputBigInt = boundOutput ? boundOutput.amount : redeemPreview;

  const minAmountOut =
    redeemPreview === undefined
      ? undefined
      : applySlippage({ preview: redeemPreview, slippage });

  const inputError = inputsDisabled
    ? undefined
    : getInputError({
        amount: amountBigInt,
        maxWithdraw,
        nativeBalance,
        redeemPreview,
        tokenBalance: amountLocked,
      });

  const isLoading = () => maxWithdraw === undefined && !isMaxWithdrawError;

  const networkFee = useSwapRedeemFees({
    amount: amountBigInt,
    approveAmount: undefined,
    fromToken: peggedToken,
    minAmountOut,
    tokenOut: toToken.address,
  });

  const protocolFeeQueryData = useRedeemFee({
    gatewayAddress: peggedToken.gatewayAddress,
    select: (fee) => applyBps(amountBigInt, fee),
    token: toToken.address,
  });

  const totalRedeemFeesQueryData = useTotalRedeemFees({
    amount: amountBigInt,
    // no approval is needed when redeeming from the queue
    approveAmount: undefined,
    fromToken: peggedToken,
    minAmountOut,
    tokenOut: toToken.address,
  });

  const handleMaxClick = () =>
    onFromInputChange(formatUnits(amountLocked, peggedToken.decimals));

  const handleSubmit = function () {
    if (snapshot?.status === "running") {
      return;
    }
    if (flowId && snapshot?.status === "paused") {
      retry(flowId);
      return;
    }
    if (
      !account ||
      !walletClient ||
      !publicClient ||
      minAmountOut === undefined
    ) {
      return;
    }
    const activity = {
      page: "swap" as const,
      text: getClaimActivityText({
        fromAmount: fromInputValue,
        fromToken: peggedToken,
        t,
        toAmount: outputValue,
        toToken,
      }),
      title: `${t("nav.swap")} · ${t("pages.swap.redeem-queue.redeem")}`,
    };
    const toast = {
      description: t("pages.swap.redeem-queue.swap-confirmed-description", {
        symbol: toToken.symbol,
      }),
      title: t("pages.swap.redeem-queue.redeem-confirmed"),
    };
    runFlow({
      input: {
        address: peggedToken.gatewayAddress,
        approveAmount: amountBigInt,
        minAmountOut,
        peggedToken: peggedToken.address,
        peggedTokenIn: amountBigInt,
        receiver: account,
        slippage,
        tokenOut: toToken.address,
      },
      meta: {
        amountLocked,
        fromAmount: fromInputValue,
        fromToken: peggedToken,
        outputAmount: redeemPreview,
        outputValue,
        source: "queue",
        startedWithApproval: false,
        toToken,
        tracked: [{ activity, stepId: "redeem", toast }],
        type: "gateway.redeem",
      },
      publicClient,
      walletClient,
    });
  };

  return (
    <ClaimRedeemDrawer
      amountBigInt={amountBigInt}
      amountLocked={amountLocked}
      failureDescription={failureDescription}
      flowStatus={flowStatus}
      fromAmount={fromInputValue}
      fromToken={peggedToken}
      inputError={inputError}
      inputsDisabled={inputsDisabled}
      isLoading={isLoading()}
      isPreviewError={isPreviewError}
      networkFee={networkFee}
      notice={notice}
      onClose={onClose}
      onInputChange={onFromInputChange}
      onMaxClick={handleMaxClick}
      onSubmit={handleSubmit}
      onTokenChange={setToToken}
      oracleToken={toToken.address}
      outputBigInt={outputBigInt}
      outputValue={outputValue}
      protocolFee={protocolFeeQueryData}
      slippageControl={
        <SlippageSettings onChange={setSlippage} slippage={slippage} />
      }
      totalFees={totalRedeemFeesQueryData}
      toToken={toToken}
      unitPreview={unitRedeemPreview}
      whitelistedTokens={drawerWhitelistedTokens}
    />
  );
}

export function RedeemQueue({ peggedToken, whitelistedTokens }: Props) {
  const { t } = useTranslation();
  const { address: account } = useAccount();

  const { data: requests, isLoading } = useGetRedeemRequests();

  const rows = requests ?? [];

  const handleRedeem = (row: RedeemRequest) =>
    openForm({
      account,
      form: {
        amountLocked: row.amountLocked,
        peggedToken: row.peggedToken,
        type: "gateway.redeem",
        whitelistedTokens,
      },
    });

  const handleCancelRedeem = (row: RedeemRequest) =>
    openForm({
      account,
      form: {
        peggedToken: row.peggedToken,
        redeemableAmount: row.amountLocked,
        type: "gateway.cancel-redeem-request",
      },
    });

  return (
    <>
      <SectionHeader title={t("pages.swap.redeem-queue.title")} />
      <RedeemQueueTable
        data={rows}
        loading={isLoading}
        onCancelRedeem={handleCancelRedeem}
        onRedeem={handleRedeem}
        placeholder={<RedeemQueueEmptyState peggedToken={peggedToken} />}
      />
    </>
  );
}
