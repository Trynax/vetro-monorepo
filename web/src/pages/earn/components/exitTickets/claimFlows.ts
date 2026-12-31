import { type FlowEntry, isEntryOf } from "flows/meta";
import { isWithdrawOf } from "flows/rules";
import { getCurrentStepId } from "flows/status";
import type { TFunction } from "i18next";
import type { TokenWithGateway } from "types";
import { type Address, isAddressEqual } from "viem";

import type { ExitTicket } from "../../types";

const isTicketClaim = (entry: FlowEntry) =>
  isEntryOf(entry, "earn.withdraw") &&
  getCurrentStepId(entry.flow.getSnapshot()) === "claim";

export const isBatchClaimRunning = (entry: FlowEntry) =>
  isEntryOf(entry, "earn.claim-all") &&
  entry.flow.getSnapshot().status === "running";

export const isClaimRunning = (entry: FlowEntry) =>
  isBatchClaimRunning(entry) ||
  (isTicketClaim(entry) && entry.flow.getSnapshot().status === "running");

export const isClaimOf = (
  withdrawals: { address: Address; requestIds: bigint[] }[],
) =>
  function (entry: FlowEntry) {
    if (isTicketClaim(entry)) {
      return withdrawals.some((withdrawal) => isWithdrawOf(withdrawal)(entry));
    }
    if (!isEntryOf(entry, "earn.claim-all")) {
      return false;
    }
    return entry.flow
      .getSnapshot()
      .input.withdrawals.some((claim) =>
        withdrawals.some(
          ({ address, requestIds }) =>
            isAddressEqual(address, claim.address) &&
            requestIds.some((requestId) =>
              claim.requestIds.includes(requestId),
            ),
        ),
      );
  };

export const isClaimOfTicket = (ticket: ExitTicket) =>
  isClaimOf([
    {
      address: ticket.stakingVaultAddress,
      requestIds: [BigInt(ticket.requestId)],
    },
  ]);

export const getClaimTrackedStep = ({
  amount,
  peggedToken,
  t,
}: {
  amount: string;
  peggedToken: TokenWithGateway;
  t: TFunction;
}) => ({
  activity: {
    page: "earn" as const,
    text: t("pages.earn.activity.claim-withdraw-text", {
      amount,
      symbol: peggedToken.symbol,
    }),
    title: `${t("nav.earn")} · ${t("pages.earn.exit-tickets.withdraw")}`,
  },
  stepId: "claim",
  toast: {
    description: t("pages.earn.exit-tickets.withdraw-toast-description"),
    title: t("pages.earn.exit-tickets.withdraw-toast-title"),
  },
});
