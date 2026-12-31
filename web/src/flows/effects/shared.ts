import { tokenBalanceQueryKey } from "@hemilabs/react-hooks/useTokenBalance";
import watchAsset from "@hemilabs/wallet-watch-asset";
import type { QueryClient } from "@tanstack/react-query";
import type {
  FlowEmitter,
  FlowEvents,
  RunningFlow,
} from "@vetro-protocol/tx-flow";
import type { ToastContent } from "components/base/toast";
import type { FlowEntry } from "flows/meta";
import { redeemRequestQueryKey } from "hooks/useGetRedeemRequest";
import { redeemRequestsQueryKey } from "hooks/useGetRedeemRequests";
import { mainnet } from "networks/mainnet";
import { config } from "providers/web3Provider";
import { type Address, isAddressEqual, type TransactionReceipt } from "viem";
import { getWalletClient } from "wagmi/actions";
import { getBalanceQueryKey } from "wagmi/query";

type ResultsOf<Entry extends FlowEntry> = Required<
  ReturnType<Entry["flow"]["getSnapshot"]>["results"]
>;

export type RemoveClosedWithdrawals = (params: {
  account: Address;
  address: Address;
  requestIds: bigint[];
}) => void;

export type FlowListenerParams<Entry extends FlowEntry> = {
  emitter: FlowEmitter<FlowEvents<ResultsOf<Entry>>>;
  entry: Entry;
  queryClient: QueryClient;
  removeClosedWithdrawals: RemoveClosedWithdrawals;
  showToast: (toast: ToastContent) => void;
};

export const addToBalance = (delta: bigint) => (old: bigint | undefined) =>
  old === undefined ? old : old + delta;

export const addToReserve =
  ({ delta, token }: { delta: bigint; token: Address }) =>
  (old: { amount: bigint; token: { address: Address } }[] | undefined) =>
    old?.map((reserve) =>
      isAddressEqual(reserve.token.address, token)
        ? { ...reserve, amount: reserve.amount + delta }
        : reserve,
    );

export const getRedeemRequestKeys = ({
  account,
  gatewayAddress,
  peggedToken,
}: {
  account: Address;
  gatewayAddress: Address;
  peggedToken: Address;
}) => ({
  peggedBalance: tokenBalanceQueryKey(
    { address: peggedToken, chainId: mainnet.id },
    account,
  ),
  request: redeemRequestQueryKey({
    address: account,
    chainId: mainnet.id,
    gatewayAddress,
  }),
  requests: redeemRequestsQueryKey({ address: account, chainId: mainnet.id }),
});

export const onFlowSettled = function (
  emitter: {
    on: (
      event:
        "flow-abandoned" | "flow-paused" | "flow-succeeded" | "flow-waiting",
      listener: () => void,
    ) => unknown;
  },
  listener: () => void,
) {
  emitter.on("flow-abandoned", listener);
  emitter.on("flow-paused", listener);
  emitter.on("flow-succeeded", listener);
  emitter.on("flow-waiting", listener);
};

export const onAttemptSent = function (
  emitter: {
    on: (
      event: "flow-paused" | "flow-succeeded" | "flow-waiting",
      listener: () => void,
    ) => unknown;
  },
  listener: () => void,
) {
  emitter.on("flow-paused", listener);
  emitter.on("flow-succeeded", listener);
  emitter.on("flow-waiting", listener);
};

export const trackNativeBalance = function ({
  entry,
  queryClient,
}: {
  entry: FlowEntry;
  queryClient: QueryClient;
}) {
  const { account, chainId } = entry.flow.getSnapshot();
  const queryKey = getBalanceQueryKey({ address: account, chainId });
  const subtractGas = (receipt: TransactionReceipt) =>
    queryClient.setQueryData(
      queryKey,
      (old: { value: bigint } | undefined) =>
        old && {
          ...old,
          value: old.value - receipt.effectiveGasPrice * receipt.gasUsed,
        },
    );
  const flow: RunningFlow = entry.flow;
  flow.on("change", function (snapshot, change) {
    if (change.kind === "flow") {
      if (change.to !== "running") {
        queryClient.invalidateQueries({ queryKey });
      }
      return;
    }
    if (
      change.kind !== "step" ||
      (change.to !== "succeeded" && change.to !== "reverted")
    ) {
      return;
    }
    if (entry.resumed) {
      queryClient.invalidateQueries({ queryKey });
      return;
    }
    const state = snapshot.path.find(
      (visit) => visit.key === change.key,
    )?.state;
    // A Safe, a relayer or a paymaster pays the gas of a smart account.
    if (
      state &&
      "receipt" in state &&
      isAddressEqual(state.receipt.from, account)
    ) {
      subtractGas(state.receipt);
    }
  });
};

export const watchToken = function ({
  account,
  token,
}: {
  account: Address;
  token: { address: Address; chainId: number; logoURI?: string };
}) {
  getWalletClient(config, { account, chainId: token.chainId })
    .then((walletClient) =>
      watchAsset(
        // @ts-expect-error the wallet client has a typed request, and it matches the Provider interface
        walletClient,
        account,
        token,
        localStorage,
      ),
    )
    .catch(() => undefined);
};
