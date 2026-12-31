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
import type { TrackedStep } from "flows/meta";
import { useEthereumClient } from "hooks/useEthereumClient";
import { useEthereumWalletClient } from "hooks/useEthereumWalletClient";
import { useMaxDeposit } from "hooks/useMaxDeposit";
import { useMaxMint } from "hooks/useMaxMint";
import { useMintFee } from "hooks/useMintFee";
import { usePreviewDeposit } from "hooks/usePreviewDeposit";
import { useStartFlow } from "hooks/useStartFlow";
import { useSwapMintFees } from "hooks/useSwapMintFees";
import { useTokenConfig } from "hooks/useTokenConfig";
import { useTotalMintFees } from "hooks/useTotalMintFees";
import type { TFunction } from "i18next";
import { mainnet } from "networks/mainnet";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { TokenWithGateway } from "types";
import { applyBps } from "utils/bigint";
import { formatFiatNumberRoundDown } from "utils/format";
import { getInputError } from "utils/inputError";
import { applySlippage } from "utils/slippage";
import { formatAmount } from "utils/token";
import { type Address, parseUnits } from "viem";
import { useAccount } from "wagmi";

import { Form } from "./form";
import { OutputLabel } from "./outputLabel";
import { RedeemQueueSection } from "./redeemQueueSection";
import { SlippageSettings } from "./slippageSettings";
import { StakeSection } from "./stakeSection";
import { SubmitButton } from "./submitButton";
import { getStakeActivityText, getSwapActivity } from "./swapActivity";
import { SwapFees } from "./swapFees";
import { TreasuryReserves } from "./treasuryReserves";
import { useStakeAfterSwap } from "./useStakeAfterSwap";
import { isSwapEntry } from "./useSwapInProgress";

type Props = {
  amountBigInt: bigint;
  approve10x: boolean;
  approveAmount: bigint | undefined;
  fromInputValue: string;
  fromToken: TokenWithGateway;
  onInputChange: (value: string) => void;
  onMaxClick: (maxValue: string) => void;
  onReset: VoidFunction;
  onSlippageChange: (slippage: number) => void;
  onToggle: VoidFunction;
  onToggleApprove10x: VoidFunction;
  onTokenChange: (token: TokenWithGateway) => void;
  slippage: number;
  toToken: TokenWithGateway;
  whitelistedTokens: TokenWithGateway[];
};

const getActiveMaxDeposit = (
  depositActive: boolean | undefined,
  maxDeposit: bigint | undefined,
) => (depositActive ? maxDeposit : undefined);

const getTrackedSteps = function ({
  fromAmount,
  fromToken,
  stake,
  t,
  toAmount,
  toToken,
}: {
  fromAmount: string;
  fromToken: TokenWithGateway;
  stake: boolean;
  t: TFunction;
  toAmount: string;
  toToken: TokenWithGateway;
}): [TrackedStep, ...TrackedStep[]] {
  const { activity, toast } = getSwapActivity({
    fromAmount,
    fromToken,
    t,
    toAmount,
    toToken,
  });
  if (!stake) {
    return [{ activity, stepId: "deposit", toast }];
  }
  return [
    { activity, stepId: "deposit" },
    {
      activity: {
        page: "earn",
        text: getStakeActivityText({ amount: toAmount, t, token: toToken }),
        title: `${t("nav.earn")} · ${t("pages.earn.stake.deposit")}`,
      },
      stepId: "stake",
      toast: {
        description: t("pages.earn.stake.deposit-toast-description"),
        title: t("pages.earn.stake.deposit-toast-title"),
      },
    },
  ];
};

const toStakeInput = ({
  approve10x,
  peggedToken,
  stake,
}: {
  approve10x: boolean;
  peggedToken: Address;
  stake: { stakingVaultAddress: Address } | undefined;
}) =>
  stake && { approve10x, peggedToken, vaultAddress: stake.stakingVaultAddress };

export function Deposit({
  amountBigInt,
  approve10x,
  approveAmount,
  fromInputValue,
  fromToken,
  onInputChange,
  onMaxClick,
  onReset,
  onSlippageChange,
  onToggle,
  onToggleApprove10x,
  onTokenChange,
  slippage,
  toToken,
  whitelistedTokens,
}: Props) {
  const { t } = useTranslation();
  const { address: account } = useAccount();
  const { data: walletClient } = useEthereumWalletClient();
  const publicClient = useEthereumClient();
  const { mutate: runFlow } = useStartFlow("gateway.deposit");

  const { data: fromTokenBalance } = useTokenBalance({
    address: fromToken.address,
    chainId: mainnet.id,
  });

  const { data: nativeBalanceData } = useNativeBalance(mainnet.id);

  const maxDepositQuery = useMaxDeposit({
    gatewayAddress: fromToken.gatewayAddress,
    tokenIn: fromToken.address,
  });
  const { data: maxDeposit } = maxDepositQuery;

  const { data: needsApproval, isError: isNeedsApprovalError } =
    useNeedsApproval({
      amount: amountBigInt,
      spender: fromToken.gatewayAddress,
      token: fromToken,
    });

  const { data: maxMint, isError: isMaxMintError } = useMaxMint({
    gatewayAddress: fromToken.gatewayAddress,
  });

  const { data: tokenConfig, isError: isTokenConfigError } = useTokenConfig({
    gatewayAddress: fromToken.gatewayAddress,
    token: fromToken.address,
  });

  const { data: depositPreview, isError: isDepositPreviewError } =
    usePreviewDeposit({
      amountIn: amountBigInt,
      gatewayAddress: fromToken.gatewayAddress,
      tokenIn: fromToken.address,
    });

  const unitDepositPreview = usePreviewDeposit({
    amountIn: parseUnits("1", fromToken.decimals),
    gatewayAddress: fromToken.gatewayAddress,
    tokenIn: fromToken.address,
  });

  const outputValue = formatAmount({
    amount: depositPreview,
    decimals: toToken.decimals,
    isError: isDepositPreviewError,
  });

  const minPeggedTokenOut =
    depositPreview === undefined
      ? undefined
      : applySlippage({ preview: depositPreview, slippage });

  const stakeAfterSwap = useStakeAfterSwap({
    approve10x,
    depositPreview,
    peggedToken: toToken,
  });

  const nativeBalance = nativeBalanceData?.value;

  const inputError = getInputError({
    amount: amountBigInt,
    depositPreview,
    maxDeposit: getActiveMaxDeposit(tokenConfig?.depositActive, maxDeposit),
    maxMint,
    nativeBalance,
    tokenBalance: fromTokenBalance,
  });

  // This is measured in ETH - paid to the network for operating
  const networkFee = useSwapMintFees({
    amount: amountBigInt,
    approveAmount,
    fromToken,
    minPeggedTokenOut,
    stake: stakeAfterSwap.feeStake,
  });

  // This is measured in {token} units - paid to the Vetro contracts
  const protocolFeeQueryData = useMintFee({
    gatewayAddress: fromToken.gatewayAddress,
    select: (fee) => applyBps(amountBigInt, fee),
    token: fromToken.address,
  });

  // Total fees converted to USD (network + protocol)
  const totalMintFeesQueryData = useTotalMintFees({
    amount: amountBigInt,
    approveAmount,
    fromToken,
    minPeggedTokenOut,
    stake: stakeAfterSwap.feeStake,
  });

  const balancesLoaded =
    nativeBalance !== undefined && fromTokenBalance !== undefined;

  const isLoading = () =>
    depositPreview === undefined ||
    needsApproval === undefined ||
    tokenConfig === undefined ||
    maxDepositQuery.isLoading ||
    (maxMint === undefined && !isMaxMintError) ||
    stakeAfterSwap.isLoading;

  const isAllowanceError = () =>
    isNeedsApprovalError || stakeAfterSwap.isAllowanceError;

  const isMaxDepositError = () =>
    maxDepositQuery.isError && maxDepositQuery.data === undefined;

  const hasFormError = () => Boolean(inputError) || isMaxDepositError();

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (
      hasFormError() ||
      needsApproval === undefined ||
      !tokenConfig?.depositActive ||
      depositPreview === undefined ||
      minPeggedTokenOut === undefined ||
      !account ||
      !walletClient ||
      !publicClient
    ) {
      return;
    }
    const stake = stakeAfterSwap.stakeStart;
    const tracked = getTrackedSteps({
      fromAmount: fromInputValue,
      fromToken,
      stake: Boolean(stake),
      t,
      toAmount: outputValue,
      toToken,
    });
    runFlow({
      input: {
        address: fromToken.gatewayAddress,
        amountIn: amountBigInt,
        approveAmount: approveAmount ?? amountBigInt,
        minPeggedTokenOut,
        receiver: account,
        slippage,
        stake: toStakeInput({
          approve10x,
          peggedToken: toToken.address,
          stake,
        }),
        tokenIn: fromToken.address,
      },
      meta: {
        fromAmount: fromInputValue,
        fromToken,
        outputAmount: depositPreview,
        outputValue,
        stake,
        startedWithApproval: needsApproval,
        toToken,
        tracked,
        type: "gateway.deposit",
      },
      onEvents(emitter) {
        emitter.on("deposit-transaction-succeeded", onReset);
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
          <TokenDropdown
            onChange={onTokenChange}
            tokens={whitelistedTokens}
            value={fromToken}
          />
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
                value={depositPreview}
              />
            }
            label={t("pages.swap.form.you-will-receive-estimated")}
            tokenSelector={<TokenSelectorReadOnly {...toToken} />}
            value={outputValue}
          />
        }
      >
        <SubmitButton
          actionText={t(
            stakeAfterSwap.enabled
              ? "pages.swap.form.swap-and-stake"
              : "pages.swap.form.swap",
          )}
          inputError={inputError}
          isActive={tokenConfig?.depositActive}
          isActiveError={isTokenConfigError}
          isAllowanceError={isAllowanceError()}
          isLoading={isLoading()}
          isMaxDepositError={isMaxDepositError()}
          isPreviewError={isDepositPreviewError}
        />
      </Form>
      <FormSection show={amountBigInt !== 0n}>
        <StakeSection {...stakeAfterSwap.toggle} peggedToken={toToken} />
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
              oracleToken={fromToken.address}
              stakeTarget={stakeAfterSwap.stakeTarget}
              toToken={toToken}
              unitPreview={unitDepositPreview}
            />
          }
          protocolFee={protocolFeeQueryData}
          sectionClassName="max-md:px-4 md:px-2"
          totalFees={totalMintFeesQueryData}
        />
      </FormSection>
      <RedeemQueueSection
        peggedToken={toToken}
        showTopBorder={amountBigInt !== 0n}
        whitelistedTokens={whitelistedTokens}
      />
    </>
  );
}
