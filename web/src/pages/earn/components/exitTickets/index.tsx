import { useQueries } from "@tanstack/react-query";
import { stakingVaultAddresses } from "@vetro-protocol/earn";
import { Badge } from "components/base/badge";
import { FilterMenu } from "components/base/filterMenu";
import { SectionHeader } from "components/base/sectionHeader";
import { StatusBadge } from "components/base/statusBadge";
import { Table, type TableColumnDef } from "components/base/table";
import { Header } from "components/base/table/header";
import { GeoRestrictedButton } from "components/geoRestrictedButton";
import { RequireWalletConnected } from "components/requireWalletConnected";
import type { EarnClaimVault } from "flows/meta";
import { isRequestBusy } from "flows/rules";
import { useEthereumClient } from "hooks/useEthereumClient";
import { useEthereumWalletClient } from "hooks/useEthereumWalletClient";
import { useNowTickingPast } from "hooks/useNowTickingPast";
import { useStartFlow } from "hooks/useStartFlow";
import { vaultPeggedTokenQueryOptions } from "hooks/useVaultPeggedToken";
import type { TFunction } from "i18next";
import { TableCellsIcon } from "pages/earn/icons/tableCellsIcon";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useHasActiveFlow } from "stores/flowStore";
import { formatAmount } from "utils/token";
import type { Address } from "viem";
import { useAccount } from "wagmi";

import { useExitTickets } from "../../hooks/useExitTickets";
import type { ExitTicket } from "../../types";

import { ActionsCell } from "./actionsCell";
import { isBatchClaimRunning, isClaimOf, isClaimRunning } from "./claimFlows";
import { CooldownCell } from "./cooldownCell";
import { DateCreatedCell } from "./dateCreatedCell";
import { EmptyState } from "./emptyState";
import { getTicketStatus } from "./getTicketStatus";
import { TxsCell } from "./txsCell";
import { WithdrawalCell } from "./withdrawalCell";

const statusLabels = {
  cooldown: "pages.earn.exit-tickets.cooldown-in-progress",
  ready: "pages.earn.exit-tickets.ready-to-withdraw",
  withdrawn: "pages.earn.exit-tickets.withdrawn",
} as const;

type StatusCellProps = {
  ticket: ExitTicket;
};

function StatusCell({ ticket }: StatusCellProps) {
  const { t } = useTranslation();
  const now = useNowTickingPast([ticket], () =>
    ticket.cancelTxHash || ticket.claimTxHash
      ? undefined
      : Number(ticket.claimableAt),
  );
  const status = getTicketStatus({ now, ticket });

  if (status === "cancelled") {
    return null;
  }
  return <StatusBadge variant={status}>{t(statusLabels[status])}</StatusBadge>;
}

export const getColumns = ({
  isWithdrawingAll,
  t,
}: {
  isWithdrawingAll: boolean;
  t: TFunction;
}): TableColumnDef<ExitTicket>[] => [
  {
    cell: ({ row }) => <DateCreatedCell ticket={row.original} />,
    header: () => (
      <Header text={t("pages.earn.exit-tickets.col-date-created")} />
    ),
    id: "date-created",
    meta: { width: "136px" },
  },
  {
    cell: ({ row }) => <CooldownCell ticket={row.original} />,
    header: () => (
      <Header text={t("pages.earn.exit-tickets.col-cooldown-left")} />
    ),
    id: "cooldown-left",
    meta: { width: "136px" },
  },
  {
    cell: ({ row }) => <WithdrawalCell ticket={row.original} />,
    header: () => <Header text={t("pages.earn.exit-tickets.col-withdrawal")} />,
    id: "withdrawal",
    meta: { width: "136px" },
  },
  {
    cell: ({ row }) => <StatusCell ticket={row.original} />,
    header: () => <Header text={t("pages.earn.exit-tickets.col-status")} />,
    id: "status",
    meta: { width: "190px" },
  },
  {
    cell: ({ row }) => <TxsCell ticket={row.original} />,
    header: () => <Header text={t("pages.earn.exit-tickets.col-txs")} />,
    id: "txs",
    meta: { width: "132px" },
  },
  {
    cell: ({ row }) => (
      <ActionsCell
        disabled={isWithdrawingAll}
        key={row.original.requestId}
        ticket={row.original}
      />
    ),
    header: () => <Header text={t("pages.earn.exit-tickets.actions")} />,
    id: "actions",
    meta: { className: "justify-end", width: "150px" },
  },
];

// The empty-state CTA is not vault-specific; it just needs a vault to link to.
const stakingVaultAddress = stakingVaultAddresses[0];

type WithdrawAllButtonProps = {
  count: number;
  disabled: boolean;
  isWithdrawing: boolean;
  onWithdrawAll: VoidFunction;
};

function WithdrawAllButton({
  count,
  disabled,
  isWithdrawing,
  onWithdrawAll,
}: WithdrawAllButtonProps) {
  const { t } = useTranslation();

  return (
    <RequireWalletConnected size="xSmall">
      <GeoRestrictedButton
        disabled={disabled}
        onClick={onWithdrawAll}
        size="xSmall"
        variant="primary"
      >
        <span className="flex items-center gap-x-1">
          {isWithdrawing
            ? t("pages.earn.exit-tickets.withdrawing")
            : t("pages.earn.exit-tickets.withdraw-all")}
          {!isWithdrawing && count > 0 && <Badge variant="blue">{count}</Badge>}
        </span>
      </GeoRestrictedButton>
    </RequireWalletConnected>
  );
}

type VaultWithdrawal = {
  amount: bigint;
  requestIds: bigint[];
  stakingVaultAddress: Address;
};

// Group ready tickets by staking vault: one claim transaction per vault.
function groupByVault(readyTickets: ExitTicket[]) {
  const map = new Map<Address, VaultWithdrawal>();
  for (const ticket of readyTickets) {
    const entry = map.get(ticket.stakingVaultAddress) ?? {
      amount: 0n,
      requestIds: [],
      stakingVaultAddress: ticket.stakingVaultAddress,
    };
    entry.amount += BigInt(ticket.assets);
    entry.requestIds.push(BigInt(ticket.requestId));
    map.set(ticket.stakingVaultAddress, entry);
  }
  return [...map.values()];
}

export function ExitTickets() {
  const { address: account } = useAccount();
  const { data, isLoading } = useExitTickets();
  const { t } = useTranslation();
  const { data: walletClient } = useEthereumWalletClient();
  const publicClient = useEthereumClient();
  const { mutate: runFlow } = useStartFlow("earn.claim-all");
  const now = useNowTickingPast(data, (ticket) =>
    ticket.cancelTxHash || ticket.claimTxHash
      ? undefined
      : Number(ticket.claimableAt),
  );
  const [selectedFilters, setSelectedFilters] = useState([
    "completed",
    "pending",
  ]);
  const isWithdrawingAll = useHasActiveFlow(account, isBatchClaimRunning);
  const isWithdrawing = useHasActiveFlow(account, isClaimRunning);

  const readyTickets = useMemo(
    () =>
      (data ?? []).filter(
        (ticket) => getTicketStatus({ now, ticket }) === "ready",
      ),
    [data, now],
  );

  const withdrawals = useMemo(() => groupByVault(readyTickets), [readyTickets]);
  const claims = withdrawals.map(
    ({ requestIds, stakingVaultAddress: address }) => ({
      address,
      requestIds,
    }),
  );
  const isClaimBusy = useHasActiveFlow(account, isRequestBusy(claims));
  const peggedTokens = useQueries({
    queries: withdrawals.map(({ stakingVaultAddress: address }) =>
      vaultPeggedTokenQueryOptions({
        client: publicClient,
        stakingVaultAddress: address,
      }),
    ),
  });

  const filterOptions = useMemo(
    () => [
      {
        label: t("pages.earn.exit-tickets.pending-withdrawals"),
        value: "pending",
      },
      {
        label: t("pages.earn.exit-tickets.completed-withdrawals"),
        value: "completed",
      },
    ],
    [t],
  );

  const columns = useMemo(
    () => getColumns({ isWithdrawingAll, t }),
    [isWithdrawingAll, t],
  );

  const handleWithdrawAll = function () {
    const vaults = withdrawals.flatMap(function (
      { amount, stakingVaultAddress: address },
      index,
    ): EarnClaimVault[] {
      const peggedToken = peggedTokens[index]?.data;
      return peggedToken
        ? [{ amount, peggedToken, stakingVaultAddress: address }]
        : [];
    });
    const [first] = vaults;
    if (
      !account ||
      !first ||
      !walletClient ||
      !publicClient ||
      vaults.length !== withdrawals.length
    ) {
      return;
    }
    const activity = {
      page: "earn" as const,
      text: t("pages.earn.activity.claim-withdraw-text", {
        amount: formatAmount({
          amount: first.amount,
          decimals: first.peggedToken.decimals,
          isError: false,
        }),
        symbol: first.peggedToken.symbol,
      }),
      title: `${t("nav.earn")} · ${t("pages.earn.exit-tickets.withdraw-all")}`,
    };
    runFlow({
      input: { receiver: account, withdrawals: claims },
      meta: {
        tracked: [{ activity, stepId: "claim" }],
        type: "earn.claim-all",
        vaults,
      },
      publicClient,
      replaces: (entry) => entry.meta.type === "earn.claim-all",
      supersedes: isClaimOf(claims),
      walletClient,
    });
  };

  // Filter and sort data based on selected filters and ticket status
  const filteredData = useMemo(
    function () {
      if (!data) {
        return [];
      }
      return data
        .filter(function (ticket) {
          const status = getTicketStatus({ now, ticket });
          if (
            selectedFilters.includes("pending") &&
            (status === "cooldown" || status === "ready")
          ) {
            return true;
          }
          if (selectedFilters.includes("completed") && status === "withdrawn") {
            return true;
          }
          return false;
        })
        .sort(function (a, b) {
          // Ready tickets first, then most recent first
          const aReady =
            getTicketStatus({ now, ticket: a }) === "ready" ? 0 : 1;
          const bReady =
            getTicketStatus({ now, ticket: b }) === "ready" ? 0 : 1;
          if (aReady !== bReady) {
            return aReady - bReady;
          }
          return Number(b.claimableAt) - Number(a.claimableAt);
        });
    },
    [data, now, selectedFilters],
  );

  return (
    <div id="exit-tickets">
      {/* Title row */}
      <SectionHeader title={t("pages.earn.exit-tickets.title")}>
        <div className="flex items-center gap-3">
          <FilterMenu
            icon={<TableCellsIcon />}
            label={t("pages.earn.exit-tickets.view-settings")}
            onChange={setSelectedFilters}
            sections={[
              {
                label: t("pages.earn.exit-tickets.col-status"),
                options: filterOptions,
              },
            ]}
            selectedValues={selectedFilters}
          />
          <div className="h-3 w-0.5 rounded-full bg-gray-200" />
          <WithdrawAllButton
            count={readyTickets.length}
            disabled={
              readyTickets.length === 0 ||
              isWithdrawing ||
              isClaimBusy ||
              peggedTokens.some((query) => query.data === undefined)
            }
            isWithdrawing={isWithdrawingAll}
            onWithdrawAll={handleWithdrawAll}
          />
        </div>
      </SectionHeader>
      {/* Table */}
      <Table
        columns={columns}
        data={filteredData}
        getRowId={(ticket) =>
          `${ticket.stakingVaultAddress}-${ticket.requestId}`
        }
        loading={isLoading}
        maxBodyHeight="280px"
        placeholder={<EmptyState stakingVaultAddress={stakingVaultAddress} />}
        priorityColumnIdsOnSmall={["actions"]}
      />
    </div>
  );
}
