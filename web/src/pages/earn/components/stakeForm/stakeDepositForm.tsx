import { useAllowance } from "@hemilabs/react-hooks/useAllowance";
import { useNativeBalance } from "@hemilabs/react-hooks/useNativeBalance";
import { useTokenBalance } from "@hemilabs/react-hooks/useTokenBalance";
import type { Token } from "@vetro-protocol/core";
import { ApproveSection } from "components/approveSection";
import { RenderFiatValue } from "components/base/fiatValue";
import { CollapsibleSection } from "components/collapsibleSection";
import { NetworkFees } from "components/networkFees";
import { SetMaxErc20Balance } from "components/setMaxErc20Balance";
import { TokenInput } from "components/tokenInput";
import { TokenBalance } from "components/tokenInput/tokenBalance";
import { TokenSelectorReadOnly } from "components/tokenSelectorReadOnly";
import { useEthereumClient } from "hooks/useEthereumClient";
import { useEthereumWalletClient } from "hooks/useEthereumWalletClient";
import { useStartFlow } from "hooks/useStartFlow";
import type { TFunction } from "i18next";
import { mainnet } from "networks/mainnet";
import { StakeSubmitButton } from "pages/earn/components/earnForm/stakeSubmitButton";
import { isEarnEntry } from "pages/earn/hooks/useStakeInProgress";
import { useTotalDepositFees } from "pages/earn/hooks/useTotalDepositFees";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { TokenWithGateway } from "types";
import { type Address, parseUnits } from "viem";
import { useAccount } from "wagmi";

type Props = {
  approve10x: boolean;
  inputValue: string;
  isInProgress: boolean;
  onApprove10xToggle: VoidFunction;
  onInputChange: (value: string) => void;
  peggedToken: TokenWithGateway;
  shareToken: Token;
  stakingVaultAddress: Address;
};

function getStakeErrors({
  amount,
  nativeBalance,
  tokenBalance,
}: {
  amount: bigint;
  nativeBalance: bigint | undefined;
  tokenBalance: bigint | undefined;
}) {
  if (amount === 0n) {
    return "enter-amount";
  }
  if (tokenBalance !== undefined && amount > tokenBalance) {
    return "insufficient-balance";
  }
  if (nativeBalance !== undefined && nativeBalance === 0n) {
    return "insufficient-gas";
  }
  return undefined;
}

const getActionText = ({
  needsApproval,
  t,
}: {
  needsApproval: boolean;
  t: TFunction;
}) =>
  needsApproval
    ? t("pages.earn.stake.approve-and-deposit")
    : t("pages.earn.stake.deposit");

export function StakeDepositForm({
  approve10x,
  inputValue,
  isInProgress,
  onApprove10xToggle,
  onInputChange,
  peggedToken,
  shareToken,
  stakingVaultAddress,
}: Props) {
  const { address: account } = useAccount();
  const { t } = useTranslation();
  const { data: walletClient } = useEthereumWalletClient();
  const publicClient = useEthereumClient();
  const { mutate: runFlow } = useStartFlow("earn.deposit");

  const { data: peggedTokenBalance } = useTokenBalance({
    address: peggedToken.address,
    chainId: mainnet.id,
  });

  const { data: nativeBalanceData } = useNativeBalance(mainnet.id);
  const nativeBalance = nativeBalanceData?.value;

  const { data: currentAllowance } = useAllowance({
    owner: account,
    spender: stakingVaultAddress,
    token: peggedToken,
  });

  const amountBigInt = parseUnits(inputValue, peggedToken.decimals);

  const needsApproval =
    currentAllowance !== undefined && currentAllowance < amountBigInt;

  const approveAmount = approve10x ? amountBigInt * 10n : undefined;

  const depositFeesQuery = useTotalDepositFees({
    amount: amountBigInt,
    approveAmount,
    stakingVaultAddress,
    token: peggedToken,
  });

  const inputError = getStakeErrors({
    amount: amountBigInt,
    nativeBalance,
    tokenBalance: peggedTokenBalance,
  });

  const balancesLoaded =
    nativeBalance !== undefined && peggedTokenBalance !== undefined;

  function handleMaxClick(maxValue: string) {
    onInputChange(maxValue);
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (
      inputError ||
      isInProgress ||
      !account ||
      !walletClient ||
      !publicClient
    ) {
      return;
    }
    const activity = {
      page: "earn" as const,
      text: t("pages.earn.activity.deposit-text", {
        amount: inputValue,
        symbol: peggedToken.symbol,
      }),
      title: `${t("nav.earn")} · ${t("pages.earn.stake.deposit")}`,
    };
    const toast = {
      description: t("pages.earn.stake.deposit-toast-description"),
      title: t("pages.earn.stake.deposit-toast-title"),
    };
    runFlow({
      input: {
        address: stakingVaultAddress,
        approveAmount: approveAmount ?? amountBigInt,
        assets: amountBigInt,
        peggedToken: peggedToken.address,
        receiver: account,
      },
      meta: {
        amount: inputValue,
        needsApproval,
        peggedToken,
        shareToken,
        tracked: [{ activity, stepId: "stake", toast }],
        type: "earn.deposit",
      },
      onEvents: (emitter) =>
        emitter.on("stake-transaction-succeeded", () => onInputChange("0")),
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
            <TokenBalance
              label={t("pages.earn.stake.available-to-deposit")}
              token={peggedToken}
            />
          }
          errorKey={balancesLoaded ? inputError : undefined}
          fiatValue={
            <RenderFiatValue token={peggedToken} value={amountBigInt} />
          }
          label={t("pages.earn.stake.you-will-stake")}
          maxButton={
            <SetMaxErc20Balance onClick={handleMaxClick} token={peggedToken} />
          }
          onChange={onInputChange}
          tokenSelector={<TokenSelectorReadOnly {...peggedToken} />}
          value={inputValue}
        />
      </div>
      <div className="flex border-y border-gray-200 p-3 *:flex-1">
        <StakeSubmitButton
          actionText={getActionText({ needsApproval, t })}
          inputError={inputError}
          isLoading={!balancesLoaded}
          isPending={isInProgress}
          pendingText={t("pages.earn.stake.transaction-in-progress")}
        />
      </div>
      <CollapsibleSection show={amountBigInt !== 0n}>
        <div className="w-full border-b border-gray-200 px-2">
          <ApproveSection active={approve10x} onToggle={onApprove10xToggle} />
        </div>
        <div className="border-b border-gray-200">
          <NetworkFees
            label={t("pages.earn.stake.fees-label", {
              amount: inputValue,
              token: peggedToken.symbol,
            })}
            networkFee={depositFeesQuery}
            sectionClassName="px-2"
          />
        </div>
      </CollapsibleSection>
    </form>
  );
}
