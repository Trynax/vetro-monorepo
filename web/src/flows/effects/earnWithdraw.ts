import { findWithdrawRequest } from "flows/earnWithdraw";
import type { EarnWithdrawEntry } from "flows/meta";
import { mainnet } from "networks/mainnet";
import { canInstantWithdrawQueryKey } from "pages/earn/hooks/useCanInstantWithdraw";
import { exitTicketsQueryKey } from "pages/earn/hooks/useExitTickets";
import type { ExitTicket } from "pages/earn/types";
import { isAddressEqual } from "viem";

import {
  type FlowListenerParams,
  onAttemptSent,
  onFlowSettled,
} from "./shared";
import {
  applyInstantWithdraw,
  invalidateStake,
  removeFromStake,
} from "./stake";

export const earnWithdrawListeners = function ({
  emitter,
  entry: { flow, meta, resumed },
  queryClient,
  removeClosedWithdrawals,
}: FlowListenerParams<EarnWithdrawEntry>) {
  const { account, input } = flow.getSnapshot();
  const stakingVaultAddress = input.address;
  const params = {
    account,
    peggedToken: meta.peggedToken.address,
    queryClient,
    stakingVaultAddress,
  };
  // A waiting flow resumes after a reload, and the user claims it days later.
  let claimSigned = false;
  const keepsPatches = () => !resumed || claimSigned;

  emitter.on("withdraw-transaction-succeeded", function () {
    if (!resumed && input.mode !== "claim") {
      applyInstantWithdraw({ ...params, assets: input.assets });
    }
  });
  emitter.on("request-transaction-succeeded", function (receipt) {
    if (resumed || input.mode === "claim") {
      return;
    }
    removeFromStake({ ...params, assets: input.assets });
    const event = findWithdrawRequest({ input, logs: receipt.logs });
    if (!event) {
      return;
    }
    const ticket: ExitTicket = {
      assets: event.args.assets.toString(),
      cancelTxHash: null,
      claimableAt: event.args.claimableAt.toString(),
      claimTxHash: null,
      owner: event.args.owner,
      requestId: event.args.requestId.toString(),
      requestTxHash: receipt.transactionHash,
      shares: event.args.shares.toString(),
      stakingVaultAddress,
    };
    queryClient.setQueryData(
      exitTicketsQueryKey(account),
      (old: ExitTicket[] | undefined) => [ticket, ...(old ?? [])],
    );
  });
  emitter.on("user-signed-claim", function () {
    claimSigned = true;
  });
  emitter.on("claim-transaction-succeeded", function (receipt) {
    const requestId = flow.getSnapshot().results.claim?.requestId;
    if (requestId === undefined) {
      return;
    }
    removeClosedWithdrawals({
      account,
      address: stakingVaultAddress,
      requestIds: [requestId],
    });
    if (!keepsPatches()) {
      return;
    }
    queryClient.setQueryData(
      exitTicketsQueryKey(account),
      (old: ExitTicket[] | undefined) =>
        old?.map((ticket) =>
          isAddressEqual(ticket.stakingVaultAddress, stakingVaultAddress) &&
          ticket.requestId === requestId.toString()
            ? { ...ticket, claimTxHash: receipt.transactionHash }
            : ticket,
        ),
    );
  });
  onFlowSettled(emitter, function () {
    // The form never refetches the mode by itself (staleTime: Infinity), and
    // a changed mode pauses the flow.
    queryClient.invalidateQueries({
      queryKey: canInstantWithdrawQueryKey({
        account,
        chainId: mainnet.id,
        stakingVaultAddress,
      }),
    });
  });
  emitter.on("flow-abandoned", () =>
    invalidateStake({ ...params, resumed: false }),
  );
  onAttemptSent(emitter, function () {
    invalidateStake({ ...params, resumed });
    // The API indexes the exit tickets later than the chain, so a refetch now
    // could undo the patch. A resumed flow keeps no patch unless it signed the
    // claim in this page.
    if (!keepsPatches()) {
      queryClient.invalidateQueries({
        queryKey: exitTicketsQueryKey(account),
      });
    }
  });
};
