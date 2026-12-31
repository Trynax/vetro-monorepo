import { useNativeBalance } from "@hemilabs/react-hooks/useNativeBalance";
import { useNeedsApproval } from "@hemilabs/react-hooks/useNeedsApproval";
import { useTokenBalance } from "@hemilabs/react-hooks/useTokenBalance";
import { ApproveSection } from "components/approveSection";
import { RenderFiatValue } from "components/base/fiatValue";
import { FormSection, FormSectionItem } from "components/feesContainer";
import { SetMaxErc20Balance } from "components/setMaxErc20Balance";
import { TokenDropdown } from "components/tokenDropdown";
import { TokenInput } from "components/tokenInput";
import { TokenBalance } from "components/tokenInput/tokenBalance";
import { TokenSelectorReadOnly } from "components/tokenSelectorReadOnly";
import { useEthereumClient } from "hooks/useEthereumClient";
import { useEthereumWalletClient } from "hooks/useEthereumWalletClient";
import { useMaxWithdraw } from "hooks/useMaxWithdraw";
import { usePreviewRedeem } from "hooks/usePreviewRedeem";
import { useRedeemFee } from "hooks/useRedeemFee";
import { useStartFlow } from "hooks/useStartFlow";
import { useSwapRedeemFees } from "hooks/useSwapRedeemFees";
import { useTokenConfig } from "hooks/useTokenConfig";
import { useTotalRedeemFees } from "hooks/useTotalRedeemFees";
import { mainnet } from "networks/mainnet";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { TokenWithGateway } from "types";
import { applyBps } from "utils/bigint";
import { formatFiatNumberRoundDown } from "utils/format";
import { getInputError } from "utils/inputError";
import { applySlippage } from "utils/slippage";
import { formatAmount } from "utils/token";
import { isAddressEqual, parseUnits } from "viem";
import { useAccount } from "wagmi";

import { Form } from "./form";
import { OutputLabel } from "./outputLabel";
import { RedeemQueueSection } from "./redeemQueueSection";
import { SlippageSettings } from "./slippageSettings";
import { SubmitButton } from "./submitButton";
import { getSwapActivity } from "./swapActivity";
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
  onSlippageChange: (slippage: number) => void;
  onToggle: VoidFunction;
  onToggleApprove10x: VoidFunction;
  onTokenChange: (token: TokenWithGateway) => void;
  peggedTokens: TokenWithGateway[];
  slippage: number;
  toToken: TokenWithGateway;
  whitelistedTokens: TokenWithGateway[];
};

export function OneStepRedeem({
  amountBigInt,
  approve10x,
  approveAmount,
  fromInputValue,
  fromToken,
  onFromTokenChange,
  onInputChange,
  onMaxClick,
  onReset,
  onSlippageChange,
  onToggle,
  onToggleApprove10x,
  onTokenChange,
  peggedTokens,
  slippage,
  toToken,
  whitelistedTokens,
}: Props) {
  const { t } = useTranslation();
  const { address: account } = useAccount();
  const { data: walletClient } = useEthereumWalletClient();
  const publicClient = useEthereumClient();
  const { mutate: runFlow } = useStartFlow("gateway.redeem");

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

  const { data: maxWithdraw, isError: isMaxWithdrawError } = useMaxWithdraw({
    gatewayAddress: fromToken.gatewayAddress,
    tokenOut: toToken.address,
  });

  const { data: tokenConfig, isError: isTokenConfigError } = useTokenConfig({
    gatewayAddress: fromToken.gatewayAddress,
    token: toToken.address,
  });

  const { data: redeemPreview, isError: isPreviewError } = usePreviewRedeem({
    gatewayAddress: fromToken.gatewayAddress,
    peggedTokenIn: amountBigInt,
    tokenOut: toToken.address,
  });

  const unitRedeemPreview = usePreviewRedeem({
    gatewayAddress: fromToken.gatewayAddress,
    peggedTokenIn: parseUnits("1", fromToken.decimals),
    tokenOut: toToken.address,
  });

  const outputValue = formatAmount({
    amount: redeemPreview,
    decimals: toToken.decimals,
    isError: isPreviewError,
  });

  const minAmountOut =
    redeemPreview === undefined
      ? undefined
      : applySlippage({ preview: redeemPreview, slippage });

  const inputError = getInputError({
    amount: amountBigInt,
    maxWithdraw,
    nativeBalance,
    redeemPreview,
    tokenBalance: fromTokenBalance,
  });

  const networkFee = useSwapRedeemFees({
    amount: amountBigInt,
    approveAmount,
    fromToken,
    minAmountOut,
    tokenOut: toToken.address,
  });

  const protocolFeeQueryData = useRedeemFee({
    gatewayAddress: fromToken.gatewayAddress,
    select: (fee) => applyBps(amountBigInt, fee),
    token: toToken.address,
  });

  const totalRedeemFeesQueryData = useTotalRedeemFees({
    amount: amountBigInt,
    approveAmount,
    fromToken,
    minAmountOut,
    tokenOut: toToken.address,
  });

  const balancesLoaded =
    nativeBalance !== undefined && fromTokenBalance !== undefined;

  const isLoading = () =>
    redeemPreview === undefined ||
    needsApproval === undefined ||
    tokenConfig === undefined ||
    (maxWithdraw === undefined && !isMaxWithdrawError);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (
      inputError ||
      needsApproval === undefined ||
      !tokenConfig?.withdrawActive ||
      redeemPreview === undefined ||
      minAmountOut === undefined ||
      !account ||
      !walletClient ||
      !publicClient
    ) {
      return;
    }
    const { activity, toast } = getSwapActivity({
      fromAmount: fromInputValue,
      fromToken,
      t,
      toAmount: outputValue,
      toToken,
    });
    runFlow({
      input: {
        address: fromToken.gatewayAddress,
        approveAmount: approveAmount ?? amountBigInt,
        minAmountOut,
        peggedToken: fromToken.address,
        peggedTokenIn: amountBigInt,
        receiver: account,
        slippage,
        tokenOut: toToken.address,
      },
      meta: {
        fromAmount: fromInputValue,
        fromToken,
        outputAmount: redeemPreview,
        outputValue,
        source: "form",
        startedWithApproval: needsApproval,
        toToken,
        tracked: [{ activity, stepId: "redeem", toast }],
        type: "gateway.redeem",
      },
      onEvents(emitter) {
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
        slippageControl={
          <SlippageSettings onChange={onSlippageChange} slippage={slippage} />
        }
        toSection={
          <TokenInput
            balance={<TokenBalance token={toToken} />}
            disabled
            fiatValue={
              <RenderFiatValue
                customFormatter={formatFiatNumberRoundDown}
                token={toToken}
                value={redeemPreview}
              />
            }
            label={t("pages.swap.form.you-will-receive-estimated")}
            tokenSelector={
              <TokenDropdown
                onChange={onTokenChange}
                tokens={whitelistedTokens.filter((whitelistedToken) =>
                  isAddressEqual(
                    whitelistedToken.gatewayAddress,
                    fromToken.gatewayAddress,
                  ),
                )}
                value={toToken}
              />
            }
            value={outputValue}
          />
        }
      >
        <SubmitButton
          actionText={t("pages.swap.form.redeem")}
          inputError={inputError}
          isActive={tokenConfig?.withdrawActive}
          isActiveError={isTokenConfigError}
          isAllowanceError={isNeedsApprovalError}
          isLoading={isLoading()}
          isPreviewError={isPreviewError}
        />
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
          outputLabel={
            <OutputLabel
              fromToken={fromToken}
              oracleToken={toToken.address}
              toToken={toToken}
              unitPreview={unitRedeemPreview}
            />
          }
          protocolFee={protocolFeeQueryData}
          sectionClassName="max-md:px-4 md:px-2"
          totalFees={totalRedeemFeesQueryData}
        />
      </FormSection>
      <RedeemQueueSection
        peggedToken={fromToken}
        showTopBorder={amountBigInt !== 0n}
        whitelistedTokens={whitelistedTokens}
      />
    </>
  );
}
