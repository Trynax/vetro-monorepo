import { useNativeBalance } from "@hemilabs/react-hooks/useNativeBalance";
import type { Token } from "@vetro-protocol/core";
import { RenderCryptoValue } from "components/base/cryptoValue";
import { RenderFiatValue } from "components/base/fiatValue";
import { CollapsibleSection } from "components/collapsibleSection";
import { NetworkFees } from "components/networkFees";
import { SetMaxStakedBalance } from "components/setMaxStakedBalance";
import { TokenInput } from "components/tokenInput";
import { Balance } from "components/tokenInput/balance";
import { TokenSelectorReadOnly } from "components/tokenSelectorReadOnly";
import { useEthereumClient } from "hooks/useEthereumClient";
import { useEthereumWalletClient } from "hooks/useEthereumWalletClient";
import { useStakedBalance } from "hooks/useStakedBalance";
import { useStartFlow } from "hooks/useStartFlow";
import type { TFunction } from "i18next";
import { mainnet } from "networks/mainnet";
import { StakeSubmitButton } from "pages/earn/components/earnForm/stakeSubmitButton";
import { getClaimTrackedStep } from "pages/earn/components/exitTickets/claimFlows";
import { useCanInstantWithdraw } from "pages/earn/hooks/useCanInstantWithdraw";
import { useCooldownDuration } from "pages/earn/hooks/useCooldownDuration";
import { isEarnEntry } from "pages/earn/hooks/useStakeInProgress";
import { useTotalWithdrawFees } from "pages/earn/hooks/useTotalWithdrawFees";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { TokenWithGateway } from "types";
import { type Address, parseUnits } from "viem";
import { useAccount } from "wagmi";

type Props = {
  inputValue: string;
  isInProgress: boolean;
  onInputChange: (value: string) => void;
  peggedToken: TokenWithGateway;
  shareToken: Token;
  stakingVaultAddress: Address;
};

function getWithdrawErrors({
  amount,
  nativeBalance,
  stakedBalance,
}: {
  amount: bigint;
  nativeBalance: bigint | undefined;
  stakedBalance: bigint | undefined;
}) {
  if (amount === 0n) {
    return "enter-amount";
  }
  if (stakedBalance !== undefined && amount > stakedBalance) {
    return "insufficient-balance";
  }
  if (nativeBalance !== undefined && nativeBalance === 0n) {
    return "insufficient-gas";
  }
  return undefined;
}

const getActionText = ({
  canInstantWithdraw,
  t,
}: {
  canInstantWithdraw: boolean | undefined;
  t: TFunction;
}) =>
  canInstantWithdraw
    ? t("pages.earn.stake.instant-withdraw")
    : t("pages.earn.stake.request-withdrawal");

export function StakeWithdrawForm({
  inputValue,
  isInProgress,
  onInputChange,
  peggedToken,
  shareToken,
  stakingVaultAddress,
}: Props) {
  const { address: account } = useAccount();
  const { data: canInstantWithdraw } = useCanInstantWithdraw({
    stakingVaultAddress,
  });
  const { data: cooldownDays } = useCooldownDuration(stakingVaultAddress);
  const { t } = useTranslation();
  const { data: walletClient } = useEthereumWalletClient();
  const publicClient = useEthereumClient();
  const { mutate: runWithdraw } = useStartFlow("earn.withdraw");

  const { data: stakedBalance, status: stakedBalanceStatus } =
    useStakedBalance(stakingVaultAddress);

  const { data: nativeBalanceData } = useNativeBalance(mainnet.id);
  const nativeBalance = nativeBalanceData?.value;

  const amountBigInt = parseUnits(inputValue, peggedToken.decimals);

  const withdrawFeesQuery = useTotalWithdrawFees({
    amount: amountBigInt,
    stakingVaultAddress,
  });

  const inputError = getWithdrawErrors({
    amount: amountBigInt,
    nativeBalance,
    stakedBalance,
  });

  const balancesLoaded =
    nativeBalance !== undefined && stakedBalance !== undefined;

  const isWithdrawPathLoading = canInstantWithdraw === undefined;

  function handleMaxClick(maxValue: string) {
    onInputChange(maxValue);
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (
      inputError ||
      isInProgress ||
      canInstantWithdraw === undefined ||
      !account ||
      !walletClient ||
      !publicClient
    ) {
      return;
    }
    const textParams = { amount: inputValue, symbol: peggedToken.symbol };
    const resetInput = () => onInputChange("0");
    runWithdraw({
      input: {
        address: stakingVaultAddress,
        assets: amountBigInt,
        mode: canInstantWithdraw ? "instant" : "queued",
        owner: account,
        receiver: account,
      },
      meta: {
        amount: inputValue,
        assets: amountBigInt,
        cooldownDays,
        peggedToken,
        shareToken,
        tracked: canInstantWithdraw
          ? [
              {
                activity: {
                  page: "earn",
                  text: t(
                    "pages.earn.activity.instant-withdraw-text",
                    textParams,
                  ),
                  title: `${t("nav.earn")} · ${t("pages.earn.stake.instant-withdraw")}`,
                },
                stepId: "withdraw",
                toast: {
                  description: t(
                    "pages.earn.stake.instant-withdraw-toast-description",
                  ),
                  title: t("pages.earn.stake.instant-withdraw-toast-title"),
                },
              },
            ]
          : [
              {
                activity: {
                  page: "earn",
                  text: t(
                    "pages.earn.activity.request-withdraw-text",
                    textParams,
                  ),
                  title: `${t("nav.earn")} · ${t("pages.earn.stake.withdraw")}`,
                },
                stepId: "request",
                toast: {
                  description: t(
                    "pages.earn.stake.withdraw-toast-description",
                    { count: cooldownDays },
                  ),
                  title: t("pages.earn.stake.withdraw-toast-title"),
                },
              },
              getClaimTrackedStep({ amount: inputValue, peggedToken, t }),
            ],
        type: "earn.withdraw",
      },
      onEvents(emitter) {
        emitter.on("request-transaction-succeeded", resetInput);
        emitter.on("withdraw-transaction-succeeded", resetInput);
      },
      publicClient,
      replaces: isEarnEntry(stakingVaultAddress),
      walletClient,
    });
  }

  return (
    <form className="flex flex-col bg-white" onSubmit={handleSubmit}>
      <div className="p-2">
        <TokenInput
          balance={
            <Balance
              label={t("pages.earn.stake.available-to-withdraw")}
              value={
                <RenderCryptoValue
                  status={stakedBalanceStatus}
                  token={peggedToken}
                  value={stakedBalance}
                />
              }
            />
          }
          disabled={isWithdrawPathLoading}
          errorKey={balancesLoaded ? inputError : undefined}
          fiatValue={
            <RenderFiatValue token={peggedToken} value={amountBigInt} />
          }
          label={t("pages.earn.stake.you-will-withdraw")}
          maxButton={
            <SetMaxStakedBalance
              decimals={peggedToken.decimals}
              disabled={isWithdrawPathLoading}
              onClick={handleMaxClick}
              stakingVaultAddress={stakingVaultAddress}
            />
          }
          onChange={onInputChange}
          tokenSelector={<TokenSelectorReadOnly {...peggedToken} />}
          value={inputValue}
        />
      </div>
      <div className="flex border-y border-gray-200 p-3 *:flex-1">
        <StakeSubmitButton
          actionText={getActionText({ canInstantWithdraw, t })}
          inputError={inputError}
          isLoading={!balancesLoaded || isWithdrawPathLoading}
          isPending={isInProgress}
          pendingText={t("pages.earn.stake.transaction-in-progress")}
        />
      </div>
      <CollapsibleSection show={amountBigInt !== 0n}>
        <div className="border-b border-gray-200">
          <NetworkFees
            label={t("pages.earn.stake.withdrawing-fees-label", {
              amount: inputValue,
              token: peggedToken.symbol,
            })}
            networkFee={withdrawFeesQuery}
            sectionClassName="px-2"
          />
        </div>
      </CollapsibleSection>
    </form>
  );
}
