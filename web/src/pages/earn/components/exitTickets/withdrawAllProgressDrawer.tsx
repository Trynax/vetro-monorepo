import { useQueries } from "@tanstack/react-query";
import { DollarSign } from "components/base/dollarSign";
import { DrawerRetryFooter } from "components/base/drawer/drawerRetryFooter";
import { RenderFiatValue } from "components/base/fiatValue";
import { QueryResult } from "components/base/queryResult";
import { Spinner } from "components/base/spinner";
import { CheckCircleIcon } from "components/base/toast/checkCircleIcon";
import { TokenInteraction } from "components/base/tokenInteraction";
import {
  type Step,
  stepStatus,
  VerticalStepper,
} from "components/base/verticalStepper";
import { withFailureDescription } from "components/swapForm/swapProgressDrawer";
import { useEthereumClient } from "hooks/useEthereumClient";
import {
  useVaultPeggedToken,
  vaultPeggedTokenQueryOptions,
} from "hooks/useVaultPeggedToken";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import Skeleton from "react-loading-skeleton";
import type { TokenWithGateway } from "types";
import { formatFiatNumberRoundDown } from "utils/format";
import { formatAmount } from "utils/token";
import type { Address } from "viem";

export type VaultStatus = "claiming" | "completed" | "failed" | "pending";

type Vault = {
  amount: bigint;
  stakingVaultAddress: Address;
};

type Props = {
  failureDescription?: string;
  notice?: ReactNode;
  onRetry?: VoidFunction;
  statuses: Record<Address, VaultStatus>;
  vaults: Vault[];
};

const statusToStepStatus: Record<VaultStatus, Step["status"]> = {
  claiming: stepStatus.progress,
  completed: stepStatus.completed,
  failed: stepStatus.failed,
  pending: stepStatus.notReady,
};

const FailedIcon = () => (
  <div className="flex size-4 items-center justify-center rounded-full bg-red-500">
    <svg
      aria-hidden="true"
      className="size-2.5"
      fill="none"
      stroke="white"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={2.5}
      viewBox="0 0 12 12"
    >
      <path d="M3 3l6 6M9 3l-6 6" />
    </svg>
  </div>
);

const StatusIcon = ({ status }: { status: VaultStatus }) => (
  <div className="flex h-10 items-center">
    {status === "claiming" && <Spinner />}
    {status === "completed" && <CheckCircleIcon className="size-4" />}
    {status === "failed" && <FailedIcon />}
  </div>
);

type RowProps = {
  amount: bigint;
  peggedToken: TokenWithGateway;
  status: VaultStatus;
};

const Row = ({ amount, peggedToken, status }: RowProps) => (
  <div
    className={`flex items-start justify-between bg-gray-50 p-6 ${
      status === "pending" ? "opacity-40" : ""
    }`}
  >
    <TokenInteraction
      amount={formatAmount({
        amount,
        decimals: peggedToken.decimals,
        isError: false,
      })}
      detail={
        <>
          <DollarSign />
          <RenderFiatValue
            customFormatter={formatFiatNumberRoundDown}
            token={peggedToken}
            value={amount}
          />
        </>
      }
      token={peggedToken}
    />
    <StatusIcon status={status} />
  </div>
);

type VaultRowProps = {
  amount: bigint;
  stakingVaultAddress: Address;
  status: VaultStatus;
};

// Owns its vault's pegged-token query so the row can render its own loading and
// error states without blocking the rest of the flow.
function VaultRow({ amount, stakingVaultAddress, status }: VaultRowProps) {
  const peggedTokenQuery = useVaultPeggedToken(stakingVaultAddress);

  return (
    <QueryResult
      data={(token) => (
        <Row amount={amount} peggedToken={token} status={status} />
      )}
      error={
        <div className="flex items-center justify-between bg-gray-50 p-6">
          <span className="text-4xl leading-10 font-semibold text-gray-300">
            -
          </span>
          <StatusIcon status={status} />
        </div>
      }
      loading={
        <div className="flex items-center justify-between bg-gray-50 p-6">
          <Skeleton className="h-10 w-40" />
        </div>
      }
      query={peggedTokenQuery}
    />
  );
}

const StepperSkeleton = ({ count }: { count: number }) => (
  <div className="flex flex-col gap-5 py-4">
    {Array.from({ length: count }).map((_, index) => (
      <div className="flex gap-4" key={`step-skeleton-${index}`}>
        <Skeleton circle className="size-4" />
        <div className="flex flex-1 flex-col gap-1">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-3 w-48" />
        </div>
      </div>
    ))}
  </div>
);

// Resolves every vault's pegged token together (the stepper needs all symbols at
// once) and shows a skeleton until they load, then renders the actual stepper.
function VaultStepper({
  failureDescription,
  statuses,
  vaults,
}: Pick<Props, "failureDescription" | "statuses" | "vaults">) {
  const client = useEthereumClient();
  const { t } = useTranslation();

  const peggedTokenQueries = useQueries({
    queries: vaults.map((vault) =>
      vaultPeggedTokenQueryOptions({
        client,
        stakingVaultAddress: vault.stakingVaultAddress,
      }),
    ),
  });

  if (peggedTokenQueries.some((query) => query.isLoading)) {
    return <StepperSkeleton count={vaults.length} />;
  }

  const steps: Step[] = vaults.map((vault, index) => ({
    description: t(
      "pages.earn.exit-tickets.withdraw-all-progress.step-description",
    ),
    status: statusToStepStatus[statuses[vault.stakingVaultAddress]],
    title: t("pages.earn.exit-tickets.withdraw-all-progress.step-title", {
      symbol: peggedTokenQueries[index].data?.symbol ?? "",
    }),
  }));

  return (
    <VerticalStepper
      steps={withFailureDescription(steps, failureDescription)}
    />
  );
}

export function WithdrawAllProgressDrawer({
  failureDescription,
  notice,
  onRetry,
  statuses,
  vaults,
}: Props) {
  const { t } = useTranslation();

  return (
    <div className="flex h-full flex-col">
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div className="divide-y divide-gray-200 border-y border-gray-200">
          {vaults.map((vault) => (
            <VaultRow
              amount={vault.amount}
              key={vault.stakingVaultAddress}
              stakingVaultAddress={vault.stakingVaultAddress}
              status={statuses[vault.stakingVaultAddress]}
            />
          ))}
        </div>

        <div className="flex-1" />

        <div className="flex flex-col gap-2 px-6 pb-6">
          <p className="text-caption text-gray-500">
            {t("pages.earn.exit-tickets.withdraw-all-progress.progress-label")}
          </p>
          <div className="border-t border-gray-200">
            <VaultStepper
              failureDescription={failureDescription}
              statuses={statuses}
              vaults={vaults}
            />
          </div>
          {notice}
        </div>
      </div>

      <DrawerRetryFooter onRetry={onRetry} />
    </div>
  );
}
