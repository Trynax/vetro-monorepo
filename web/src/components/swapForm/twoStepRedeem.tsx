import { useNativeBalance } from "@hemilabs/react-hooks/useNativeBalance";
import { useNeedsApproval } from "@hemilabs/react-hooks/useNeedsApproval";
import { useTokenBalance } from "@hemilabs/react-hooks/useTokenBalance";
import { ApproveSection } from "components/approveSection";
import { Button } from "components/base/button";
import { FormSection, FormSectionItem } from "components/feesContainer";
import { SetMaxErc20Balance } from "components/setMaxErc20Balance";
import { TokenDropdown } from "components/tokenDropdown";
import { TokenSelectorReadOnly } from "components/tokenSelectorReadOnly";
import { useEthereumClient } from "hooks/useEthereumClient";
import { useEthereumWalletClient } from "hooks/useEthereumWalletClient";
import { usePreviewRedeem } from "hooks/usePreviewRedeem";
import { useStartFlow } from "hooks/useStartFlow";
import { useSwapRequestRedeemFees } from "hooks/useSwapRequestRedeemFees";
import { useTotalRequestRedeemFees } from "hooks/useTotalRequestRedeemFees";
import { useWithdrawalDelay } from "hooks/useWithdrawalDelay";
import { mainnet } from "networks/mainnet";
import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TokenWithGateway } from "types";
import { formatNumber } from "utils/format";
import { getInputError } from "utils/inputError";
import { getTokenListParams } from "utils/tokenList";
import { isAddressEqual } from "viem";
import { useAccount } from "wagmi";

import { Form } from "./form";
import { RedeemQueueSection } from "./redeemQueueSection";
import { RedeemTutorialModal } from "./redeemTutorialModal";
import { SubmitButton } from "./submitButton";
import { SwapFees } from "./swapFees";
import { TreasuryReserves } from "./treasuryReserves";
import { isSwapEntry } from "./useSwapInProgress";

type Props = {
  amountBigInt: bigint;
  approve10x: boolean;
  approveAmount: bigint | undefined;
  fromInputValue: string;
  fromToken: TokenWithGateway;
  onFromTokenChange: (token: TokenWithGateway) => void;
  onInputChange: (value: string) => void;
  onMaxClick: (maxValue: string) => void;
  onReset: VoidFunction;
  onToggle: VoidFunction;
  onToggleApprove10x: VoidFunction;
  onTokenChange: (token: TokenWithGateway) => void;
  peggedTokens: TokenWithGateway[];
  toToken: TokenWithGateway;
  whitelistedTokens: TokenWithGateway[];
};

export function TwoStepRedeem({
  amountBigInt,
  approve10x,
  approveAmount,
  fromInputValue,
  fromToken,
  onFromTokenChange,
  onInputChange,
  onMaxClick,
  onReset,
  onToggle,
  onToggleApprove10x,
  peggedTokens,
  toToken,
  whitelistedTokens,
}: Props) {
  const { t } = useTranslation();

  const [isTutorialOpen, setIsTutorialOpen] = useState(false);
  const { address: account } = useAccount();
  const { data: walletClient } = useEthereumWalletClient();
  const publicClient = useEthereumClient();
  const { mutate: runFlow } = useStartFlow("gateway.request-redeem");

  const { data: seconds } = useWithdrawalDelay({
    gatewayAddress: fromToken.gatewayAddress,
    select: (data) => Number(data),
  });
  const { data: fromTokenBalance } = useTokenBalance({
    address: fromToken.address,
    chainId: mainnet.id,
  });

  const { data: nativeBalanceData } = useNativeBalance(mainnet.id);
  const nativeBalance = nativeBalanceData?.value;

  const { data: needsApproval, isError: isNeedsApprovalError } =
    useNeedsApproval({
      amount: amountBigInt,
      spender: fromToken.gatewayAddress,
      token: fromToken,
    });

  const { data: redeemPreview, isError: isPreviewError } = usePreviewRedeem({
    gatewayAddress: fromToken.gatewayAddress,
    peggedTokenIn: amountBigInt,
    tokenOut: toToken.address,
  });

  const inputError = getInputError({
    amount: amountBigInt,
    nativeBalance,
    tokenBalance: fromTokenBalance,
  });

  const isLoading = () =>
    redeemPreview === undefined || needsApproval === undefined;

  const networkFee = useSwapRequestRedeemFees({
    amount: amountBigInt,
    approveAmount,
    fromToken,
  });

  const totalFeesQueryData = useTotalRequestRedeemFees({
    amount: amountBigInt,
    approveAmount,
    fromToken,
  });

  const balancesLoaded =
    nativeBalance !== undefined && fromTokenBalance !== undefined;

  const whitelistedTokensForPeggedToken = whitelistedTokens.filter((wt) =>
    isAddressEqual(wt.gatewayAddress, fromToken.gatewayAddress),
  );

  const tokenListParams = getTokenListParams(whitelistedTokensForPeggedToken);

  const redeemableForText = t(
    "pages.swap.form.redeemable-for",
    tokenListParams,
  );

  const queueInfoText = t("pages.swap.form.queue-info", {
    ...tokenListParams,
    peggedToken: fromToken.symbol,
    seconds,
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (
      inputError ||
      needsApproval === undefined ||
      redeemPreview === undefined ||
      !account ||
      !walletClient ||
      !publicClient
    ) {
      return;
    }
    const activity = {
      page: "swap" as const,
      text: t("pages.swap.activity.request-redeem-text", {
        amount: fromInputValue,
        symbol: fromToken.symbol,
      }),
      title: t("nav.swap"),
    };
    const toast = {
      description: t("pages.swap.toast.redeem-queued-description"),
      title: t("pages.swap.toast.redeem-queued-title", {
        amount: formatNumber(fromInputValue),
        symbol: fromToken.symbol,
      }),
    };
    runFlow({
      input: {
        address: fromToken.gatewayAddress,
        approveAmount: approveAmount ?? amountBigInt,
        peggedToken: fromToken.address,
        peggedTokenAmount: amountBigInt,
      },
      meta: {
        fromAmount: fromInputValue,
        fromToken,
        startedWithApproval: needsApproval,
        subtitle: redeemableForText,
        tracked: [{ activity, stepId: "request", toast }],
        type: "gateway.request-redeem",
      },
      onEvents(emitter) {
        emitter.on("request-transaction-succeeded", () =>
          document
            .getElementById("redeem-queue")
            ?.scrollIntoView({ behavior: "smooth" }),
        );
        emitter.on("flow-succeeded", onReset);
      },
      publicClient,
      replaces: isSwapEntry,
      walletClient,
    });
  }

  return (
    <>
      <Form
        amountBigInt={amountBigInt}
        errorKey={balancesLoaded ? inputError : undefined}
        fromInputValue={fromInputValue}
        fromToken={fromToken}
        fromTokenSelector={
          peggedTokens.length > 1 ? (
            <TokenDropdown
              onChange={onFromTokenChange}
              tokens={peggedTokens}
              value={fromToken}
            />
          ) : (
            <TokenSelectorReadOnly
              logoURI={fromToken.logoURI}
              symbol={fromToken.symbol}
            />
          )
        }
        maxButton={
          <SetMaxErc20Balance onClick={onMaxClick} token={fromToken} />
        }
        onInputChange={onInputChange}
        onSubmit={handleSubmit}
        onToggle={onToggle}
        toSection={
          <div className="flex h-32 items-center justify-center rounded-lg bg-gray-50 px-12">
            <p className="text-b-medium text-center text-gray-600">
              {queueInfoText}
            </p>
          </div>
        }
      >
        <SubmitButton
          actionText={t("pages.swap.form.send-to-queue")}
          inputError={inputError}
          // First step of the two-step redeeming is always active
          isActive
          isAllowanceError={isNeedsApprovalError}
          isLoading={isLoading()}
          isPreviewError={isPreviewError}
        />
        <div className="border-t border-gray-200 px-2 py-3 *:w-full">
          <Button
            onClick={() => setIsTutorialOpen(true)}
            type="button"
            variant="tertiary"
          >
            {t("pages.swap.tutorial.learn-button", {
              symbol: fromToken.symbol,
            })}
          </Button>
        </div>
      </Form>
      <FormSection show={amountBigInt !== 0n}>
        <FormSectionItem>
          <ApproveSection active={approve10x} onToggle={onToggleApprove10x} />
        </FormSectionItem>
        <FormSectionItem>
          <TreasuryReserves gatewayAddress={fromToken.gatewayAddress} />
        </FormSectionItem>
        <SwapFees
          fromToken={fromToken}
          networkFee={networkFee}
          sectionClassName="max-md:px-4 md:px-2"
          totalFees={totalFeesQueryData}
        />
      </FormSection>
      <RedeemQueueSection
        peggedToken={fromToken}
        showTopBorder={amountBigInt !== 0n}
        whitelistedTokens={whitelistedTokens}
      />
      {isTutorialOpen && (
        <RedeemTutorialModal
          onClose={() => setIsTutorialOpen(false)}
          peggedToken={fromToken}
          whitelistedTokens={whitelistedTokensForPeggedToken}
        />
      )}
    </>
  );
}
