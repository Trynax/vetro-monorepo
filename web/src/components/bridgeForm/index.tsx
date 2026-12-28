import { useDebounce } from "@hemilabs/react-hooks/useDebounce";
import { useNativeBalance } from "@hemilabs/react-hooks/useNativeBalance";
import { useNeedsApproval } from "@hemilabs/react-hooks/useNeedsApproval";
import { useTokenBalance } from "@hemilabs/react-hooks/useTokenBalance";
import { ApproveSection } from "components/approveSection";
import { FormSection, FormSectionItem } from "components/feesContainer";
import { SetMaxErc20Balance } from "components/setMaxErc20Balance";
import { TokenInput } from "components/tokenInput";
import { TokenBalance } from "components/tokenInput/tokenBalance";
import { TokenSelectorModal } from "components/tokenSelectorModal";
import { useBridgeLayerZeroFee } from "hooks/useBridgeLayerZeroFee";
import { useBridgeNetworkFee } from "hooks/useBridgeNetworkFee";
import { useQuoteOft } from "hooks/useQuoteOft";
import { useStartFlow } from "hooks/useStartFlow";
import { useTotalBridgeSendFees } from "hooks/useTotalBridgeSendFees";
import { getChainById } from "networks";
import { type FormEvent, useReducer } from "react";
import { useTranslation } from "react-i18next";
import type { BridgeableToken } from "types";
import {
  getBridgeInputError,
  getFeeQuoteAmount,
  pickCounterpartToken,
} from "utils/bridge";
import { knownBridgeableTokens } from "utils/bridgeableTokens";
import { formatFiatNumberRoundDown } from "utils/format";
import { getNativeToken } from "utils/nativeToken";
import { formatAmount, parseTokenUnits } from "utils/token";
import { useAccount, usePublicClient, useWalletClient } from "wagmi";

import { getBridgeActivityText } from "./bridgeActivity";
import { BridgeFees } from "./bridgeFees";
import { BridgeSubmitButton } from "./bridgeSubmitButton";
import { BridgeTokenFiatValue } from "./bridgeTokenFiatValue";
import { Form } from "./form";
import { bridgeFormReducer } from "./reducer";
import { isBridgeEntry, useBridgeInProgress } from "./useBridgeInProgress";

function getInitialState(tokens: BridgeableToken[]) {
  const fromToken = tokens[0];
  return {
    approve10x: false,
    fromInputValue: "0",
    fromToken,
    toToken: pickCounterpartToken({ token: fromToken, tokens }),
  };
}

export function BridgeForm() {
  const { t } = useTranslation();
  const { address: account } = useAccount();
  const [state, dispatch] = useReducer(
    bridgeFormReducer,
    knownBridgeableTokens,
    getInitialState,
  );
  const { approve10x, fromInputValue, fromToken, toToken } = state;

  const publicClient = usePublicClient({ chainId: fromToken.chainId });
  const { data: walletClient } = useWalletClient({
    assertChainId: false,
    chainId: fromToken.chainId,
  });
  const { mutate: runFlow } = useStartFlow("bridge.send");
  const isBridgeInProgress = useBridgeInProgress();

  const debouncedInputValue = useDebounce(fromInputValue);
  const amountBigInt = parseTokenUnits(debouncedInputValue, fromToken);

  const oftAddress = fromToken.oftAdapterAddress ?? fromToken.address;

  const {
    data: oftQuote,
    isError: isOftQuoteError,
    status: oftQuoteStatus,
  } = useQuoteOft({
    amount: amountBigInt,
    destinationChainId: toToken.chainId,
    oftAddress,
    sourceChainId: fromToken.chainId,
  });
  const amountReceived = oftQuote?.amountReceived;

  const toAmountDisplay = formatAmount({
    amount: amountReceived,
    decimals: fromToken.decimals,
    isError: isOftQuoteError,
  });
  const approveAmount = approve10x ? amountBigInt * 10n : undefined;
  const feeQuoteAmount = getFeeQuoteAmount({
    amount: amountBigInt,
    amountReceived,
  });

  const { data: fromTokenBalance } = useTokenBalance({
    address: fromToken.address,
    chainId: fromToken.chainId,
  });
  const { data: nativeBalanceData } = useNativeBalance(fromToken.chainId);
  const nativeBalance = nativeBalanceData?.value;

  const { data: needsApproval } = useNeedsApproval({
    amount: oftQuote?.amountSent ?? amountBigInt,
    spender: oftAddress,
    token: { address: fromToken.address, chainId: fromToken.chainId },
  });

  const { data: nativeFeeUsd, isError: isLayerZeroFeeError } =
    useBridgeLayerZeroFee({
      amount: feeQuoteAmount,
      destinationChainId: toToken.chainId,
      oftAddress,
      sourceChainId: fromToken.chainId,
    });

  const { data: networkFeeUsd, isError: isNetworkFeeError } =
    useBridgeNetworkFee({
      amount: feeQuoteAmount,
      approveAmount,
      destinationChainId: toToken.chainId,
      sourceToken: fromToken,
    });

  const { data: totalFeeUsd, isError: isTotalFeeError } =
    useTotalBridgeSendFees({
      amount: feeQuoteAmount,
      approveAmount,
      destinationChainId: toToken.chainId,
      sourceToken: fromToken,
    });

  const layerZeroFee = {
    data: nativeFeeUsd,
    isError: isLayerZeroFeeError,
  };

  const networkFee = {
    data: networkFeeUsd,
    isError: isNetworkFeeError,
  };

  const total = {
    data: totalFeeUsd,
    isError: isTotalFeeError,
  };

  const balancesLoaded = [fromTokenBalance, nativeBalance].every(
    (value) => value !== undefined,
  );
  const dataReady =
    balancesLoaded &&
    [needsApproval, oftQuote].every((value) => value !== undefined);

  const inputError = getBridgeInputError({
    amount: amountBigInt,
    amountReceived,
    fromTokenBalance,
    nativeBalance,
  });

  const fromChain = getChainById(fromToken.chainId);
  const toChain = getChainById(toToken.chainId);

  const fromTokens = knownBridgeableTokens.filter(
    (token) =>
      token.chainId !== fromToken.chainId || token.symbol !== fromToken.symbol,
  );

  const toTokens = knownBridgeableTokens.filter(
    (token) =>
      token.symbol === fromToken.symbol && token.chainId !== toToken.chainId,
  );

  function handleFromTokenChange(token: BridgeableToken) {
    dispatch({
      payload: { token, tokens: knownBridgeableTokens },
      type: "SET_FROM_TOKEN",
    });
  }

  function handleToTokenChange(token: BridgeableToken) {
    dispatch({
      payload: { token, tokens: knownBridgeableTokens },
      type: "SET_TO_TOKEN",
    });
  }

  function handleInputChange(value: string) {
    dispatch({ payload: value, type: "SET_FROM_INPUT_VALUE" });
  }

  function handleMaxClick(maxValue: string) {
    dispatch({ payload: maxValue, type: "SET_FROM_INPUT_VALUE" });
  }

  function handleToggle() {
    dispatch({ type: "TOGGLE_TOKENS" });
  }

  function handleToggleApprove10x() {
    dispatch({ type: "TOGGLE_APPROVE_10X" });
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (
      inputError ||
      !account ||
      !dataReady ||
      !oftQuote ||
      !walletClient ||
      !publicClient
    ) {
      return;
    }
    runFlow({
      input: {
        address: oftAddress,
        amount: amountBigInt,
        amountSent: oftQuote.amountSent,
        approveAmount,
        destinationChainId: toToken.chainId,
        minAmount: oftQuote.amountReceived,
        recipient: account,
        token: fromToken.address,
      },
      meta: {
        fromAmount: fromInputValue,
        fromToken,
        startedWithApproval: !!fromToken.oftAdapterAddress && !!needsApproval,
        toAmount: toAmountDisplay,
        toToken,
        tracked: [
          {
            activity: {
              page: "bridge",
              text: getBridgeActivityText({
                amount: toAmountDisplay,
                symbol: fromToken.symbol,
                t,
              }),
              title: `${t("nav.bridge")} · ${t(
                "pages.bridge.activity.bridge-title",
                { fromChain: fromChain.name, toChain: toChain.name },
              )}`,
            },
            stepId: "send",
            toast: {
              description: t("pages.bridge.toast.bridge-description"),
              title: t("pages.bridge.toast.bridge-title"),
            },
          },
        ],
        type: "bridge.send",
      },
      onEvents(emitter) {
        emitter.on("send-transaction-succeeded", () =>
          dispatch({ payload: "0", type: "SET_FROM_INPUT_VALUE" }),
        );
      },
      publicClient,
      replaces: isBridgeEntry,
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
          <TokenSelectorModal
            onChange={handleFromTokenChange}
            showChainLogo
            tokens={fromTokens}
            triggerLabel={t("pages.bridge.select-from-chain")}
            value={fromToken}
          />
        }
        maxButton={
          <SetMaxErc20Balance onClick={handleMaxClick} token={fromToken} />
        }
        onInputChange={handleInputChange}
        onSubmit={handleSubmit}
        onToggle={handleToggle}
        toSection={
          <TokenInput
            balance={<TokenBalance token={toToken} />}
            disabled
            fiatValue={
              <BridgeTokenFiatValue
                customFormatter={formatFiatNumberRoundDown}
                queryStatus={oftQuoteStatus}
                token={toToken}
                value={amountReceived}
              />
            }
            label={t("pages.bridge.form.you-will-receive")}
            tokenSelector={
              <TokenSelectorModal
                onChange={handleToTokenChange}
                showChainLogo
                tokens={toTokens}
                triggerLabel={t("pages.bridge.select-to-chain")}
                value={toToken}
              />
            }
            value={toAmountDisplay}
          />
        }
      >
        <BridgeSubmitButton
          inputError={inputError}
          isLoadingData={!!account && !dataReady}
          isPending={isBridgeInProgress}
          isPreviewError={isTotalFeeError}
        />
      </Form>
      <FormSection show={amountBigInt !== 0n && amountReceived !== 0n}>
        <FormSectionItem>
          <ApproveSection
            active={approve10x}
            onToggle={handleToggleApprove10x}
          />
        </FormSectionItem>
        <BridgeFees
          layerZeroFee={layerZeroFee}
          nativeToken={getNativeToken(fromChain)}
          networkFee={networkFee}
          sectionClassName="max-md:px-4 md:px-2"
          total={total}
        />
      </FormSection>
    </>
  );
}
