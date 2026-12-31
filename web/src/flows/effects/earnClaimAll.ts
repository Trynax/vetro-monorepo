import { tokenBalanceQueryKey } from "@hemilabs/react-hooks/useTokenBalance";
import type { EarnClaimAllEntry } from "flows/meta";
import { findReceiptVisitNumber } from "flows/status";
import { stakedBalanceQueryKey } from "hooks/useStakedBalance";
import i18next from "i18next";
import { mainnet } from "networks/mainnet";
import { exitTicketsQueryKey } from "pages/earn/hooks/useExitTickets";
import type { ExitTicket } from "pages/earn/types";
import { isAddressEqual } from "viem";

import {
  type FlowListenerParams,
  onAttemptSent,
  onFlowSettled,
} from "./shared";

export const earnClaimAllListeners = function ({
  emitter,
  entry: { flow, meta, resumed },
  queryClient,
  removeClosedWithdrawals,
  showToast,
}: FlowListenerParams<EarnClaimAllEntry>) {
  const { account, input } = flow.getSnapshot();

  emitter.on("claim-transaction-succeeded", function (receipt) {
    const visitNumber = findReceiptVisitNumber({
      receipt,
      snapshot: flow.getSnapshot(),
      stepId: "claim",
    });
    const withdrawal =
      visitNumber === undefined ? undefined : input.withdrawals[visitNumber];
    if (!withdrawal) {
      return;
    }
    removeClosedWithdrawals({ account, ...withdrawal });
    if (resumed) {
      return;
    }
    const requestIds = withdrawal.requestIds.map(String);
    queryClient.setQueryData(
      exitTicketsQueryKey(account),
      (old: ExitTicket[] | undefined) =>
        old?.map((ticket) =>
          isAddressEqual(ticket.stakingVaultAddress, withdrawal.address) &&
          requestIds.includes(ticket.requestId)
            ? { ...ticket, claimTxHash: receipt.transactionHash }
            : ticket,
        ),
    );
  });
  emitter.on("flow-succeeded", () =>
    showToast({
      description: i18next.t(
        "pages.earn.exit-tickets.withdraw-all-toast-description",
      ),
      title: i18next.t("pages.earn.exit-tickets.withdraw-all-toast-title"),
    }),
  );
  onFlowSettled(emitter, async function () {
    meta.vaults.forEach(({ peggedToken }) =>
      queryClient.invalidateQueries({
        queryKey: tokenBalanceQueryKey(peggedToken, account),
      }),
    );
    // The staked balance reads the shares balance with ensureQueryData, so the
    // shares refetch before the staked balance is invalidated.
    await Promise.all(
      meta.vaults.map(({ stakingVaultAddress }) =>
        queryClient.refetchQueries({
          queryKey: tokenBalanceQueryKey(
            { address: stakingVaultAddress, chainId: mainnet.id },
            account,
          ),
        }),
      ),
    );
    meta.vaults.forEach(({ stakingVaultAddress }) =>
      queryClient.invalidateQueries({
        queryKey: stakedBalanceQueryKey({
          account,
          chainId: mainnet.id,
          stakingVaultAddress,
        }),
      }),
    );
  });
  onAttemptSent(emitter, function () {
    // The API indexes the exit tickets later than the chain, so a refetch now
    // could bring back the claimed tickets. A resumed flow has no patch to keep.
    if (resumed) {
      queryClient.invalidateQueries({
        queryKey: exitTicketsQueryKey(account),
      });
    }
  });
};
