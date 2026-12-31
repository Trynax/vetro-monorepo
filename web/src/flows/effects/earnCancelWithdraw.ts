import type { EarnCancelWithdrawEntry } from "flows/meta";
import { exitTicketsQueryKey } from "pages/earn/hooks/useExitTickets";
import type { ExitTicket } from "pages/earn/types";
import { isAddressEqual } from "viem";

import { type FlowListenerParams, onAttemptSent } from "./shared";
import { addToStake, invalidateStake } from "./stake";

export const earnCancelWithdrawListeners = function ({
  emitter,
  entry: { flow, meta, resumed },
  queryClient,
  removeClosedWithdrawals,
}: FlowListenerParams<EarnCancelWithdrawEntry>) {
  const { account, input } = flow.getSnapshot();
  const stakingVaultAddress = input.address;

  emitter.on("cancel-transaction-succeeded", function () {
    removeClosedWithdrawals({
      account,
      address: stakingVaultAddress,
      requestIds: [input.requestId],
    });
    if (resumed) {
      return;
    }
    queryClient.setQueryData(
      exitTicketsQueryKey(account),
      (old: ExitTicket[] | undefined) =>
        old?.filter(
          (ticket) =>
            !isAddressEqual(ticket.stakingVaultAddress, stakingVaultAddress) ||
            ticket.requestId !== input.requestId.toString(),
        ),
    );
    addToStake({
      account,
      assets: BigInt(meta.ticket.assets),
      queryClient,
      stakingVaultAddress,
    });
  });
  const params = {
    account,
    peggedToken: meta.peggedToken.address,
    queryClient,
    stakingVaultAddress,
  };
  emitter.on("flow-abandoned", () =>
    invalidateStake({ ...params, resumed: false }),
  );
  onAttemptSent(emitter, function () {
    invalidateStake({ ...params, resumed });
    // The API indexes the exit tickets later than the chain, so a refetch now
    // could bring back the deleted ticket. A resumed flow has no patch to keep.
    if (resumed) {
      queryClient.invalidateQueries({
        queryKey: exitTicketsQueryKey(account),
      });
    }
  });
};
