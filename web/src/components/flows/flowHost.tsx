import { Toaster } from "components/base/toast";
import { CancelRedeemModal } from "components/swapForm/cancelRedeemModal";
import { ClaimRedeemFlowDrawer } from "components/swapForm/redeemQueue";
import { type FlowEntry, type FlowForm, isEntryOf } from "flows/meta";
import { DeleteTicketModal } from "pages/earn/components/exitTickets/deleteTicketModal";
import { useCallback, useEffect } from "react";
import {
  closeFlow,
  closeOpenFlow,
  dismissToast,
  getWalletClients,
  restoreFlows,
  useFlowEntry,
  useFlowToasts,
  useOpenFlowId,
  useOpenForm,
} from "stores/flowStore";
import { useAccount, useWalletClient } from "wagmi";

import { BridgeSendFlowDrawer } from "./bridgeSendFlowDrawer";
import { EarnClaimAllFlowDrawer } from "./earnClaimAllFlowDrawer";
import { EarnDepositFlowDrawer } from "./earnDepositFlowDrawer";
import { EarnWithdrawFlowDrawer } from "./earnWithdrawFlowDrawer";
import { SwapDepositFlowDrawer } from "./swapDepositFlowDrawer";
import { SwapRedeemFlowDrawer } from "./swapRedeemFlowDrawer";
import { SwapRequestRedeemFlowDrawer } from "./swapRequestRedeemFlowDrawer";

type HostedEntryProps = {
  entry: FlowEntry;
  flowId: string;
  onClose: VoidFunction;
};

function HostedEarnFlow({ entry, flowId, onClose }: HostedEntryProps) {
  if (isEntryOf(entry, "earn.deposit")) {
    return <EarnDepositFlowDrawer entry={entry} />;
  }
  if (isEntryOf(entry, "earn.withdraw")) {
    return <EarnWithdrawFlowDrawer entry={entry} />;
  }
  if (isEntryOf(entry, "earn.claim-all")) {
    return <EarnClaimAllFlowDrawer entry={entry} />;
  }
  if (isEntryOf(entry, "earn.cancel-withdraw")) {
    return (
      <DeleteTicketModal
        flowId={flowId}
        onClose={onClose}
        peggedToken={entry.meta.peggedToken}
        ticket={entry.meta.ticket}
      />
    );
  }
  return null;
}

function HostedFlow({ flowId }: { flowId: string }) {
  const entry = useFlowEntry(flowId);
  const onClose = useCallback(() => closeFlow(flowId), [flowId]);
  if (!entry) {
    return null;
  }
  if (entry.meta.type.startsWith("earn.")) {
    return <HostedEarnFlow entry={entry} flowId={flowId} onClose={onClose} />;
  }
  if (isEntryOf(entry, "bridge.send")) {
    return <BridgeSendFlowDrawer entry={entry} />;
  }
  if (isEntryOf(entry, "gateway.cancel-redeem-request")) {
    return (
      <CancelRedeemModal
        flowId={flowId}
        onClose={onClose}
        peggedToken={entry.meta.peggedToken}
        redeemableAmount={entry.meta.redeemableAmount}
      />
    );
  }
  if (isEntryOf(entry, "gateway.deposit")) {
    return <SwapDepositFlowDrawer entry={entry} />;
  }
  if (isEntryOf(entry, "gateway.redeem")) {
    return entry.meta.source === "queue" ? (
      <ClaimRedeemFlowDrawer
        amountLocked={entry.meta.amountLocked ?? 0n}
        flowId={flowId}
        onClose={onClose}
        peggedToken={entry.meta.fromToken}
        whitelistedTokens={[entry.meta.toToken]}
      />
    ) : (
      <SwapRedeemFlowDrawer entry={entry} />
    );
  }
  return isEntryOf(entry, "gateway.request-redeem") ? (
    <SwapRequestRedeemFlowDrawer entry={entry} />
  ) : null;
}

function OpenForm({
  flowId,
  form,
}: {
  flowId: string | undefined;
  form: FlowForm;
}) {
  if (form.type === "earn.cancel-withdraw") {
    return (
      <DeleteTicketModal
        flowId={flowId}
        onClose={closeOpenFlow}
        peggedToken={form.peggedToken}
        ticket={form.ticket}
      />
    );
  }
  if (form.type === "gateway.cancel-redeem-request") {
    return (
      <CancelRedeemModal
        flowId={flowId}
        onClose={closeOpenFlow}
        peggedToken={form.peggedToken}
        redeemableAmount={form.redeemableAmount}
      />
    );
  }
  return (
    <ClaimRedeemFlowDrawer
      amountLocked={form.amountLocked}
      flowId={flowId}
      onClose={closeOpenFlow}
      peggedToken={form.peggedToken}
      whitelistedTokens={form.whitelistedTokens}
    />
  );
}

export function FlowHost() {
  const flowId = useOpenFlowId();
  const form = useOpenForm();
  const toasts = useFlowToasts();
  const { address } = useAccount();
  // The wallet client of the current chain: a wallet on any chain of the app
  // restores its flows.
  const { data: walletClient } = useWalletClient();

  useEffect(
    function resumeSavedFlows() {
      if (walletClient) {
        void getWalletClients().then(restoreFlows);
      }
    },
    [walletClient],
  );

  useEffect(
    function closeFlowOnAccountChange() {
      closeOpenFlow();
    },
    [address],
  );

  return (
    <>
      {form ? (
        <OpenForm flowId={flowId} form={form} />
      ) : (
        flowId && <HostedFlow flowId={flowId} key={flowId} />
      )}
      <Toaster onClose={dismissToast} toasts={toasts} />
    </>
  );
}
