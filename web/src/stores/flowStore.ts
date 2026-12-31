import { getActiveRequestIds } from "@vetro-protocol/earn/actions";
import {
  createFlowStore,
  type FlowDefinition,
  type FlowEmitter,
  type FlowEvents,
  type FlowSnapshot,
  type RunningFlow,
  type WalletClient,
} from "@vetro-protocol/tx-flow";
import type { ToastData } from "components/base/toast";
import { definitions } from "flows/definitions";
import { listenToFlow } from "flows/effects";
import type { FlowEntry, FlowForm, FlowMeta } from "flows/meta";
import {
  findFormFlow,
  type FlowUiAction,
  getOpenRequests,
  flowUiReducer,
  getRelease,
  initialFlowUiState,
  isFlowOfClosedRequest,
  isSettled,
  selectActiveFlows,
  selectRemovableFlows,
  selectWaitingFlows,
} from "flows/rules";
import i18next from "i18next";
import { allChains } from "networks";
import { queryClient } from "providers/queryClient";
import { config } from "providers/web3Provider";
import { useCallback, useSyncExternalStore } from "react";
import { type Address, type Client, isAddressEqual } from "viem";
import { getBlockNumber } from "viem/actions";
import { getPublicClient, getWalletClient } from "wagmi/actions";

const publicClients: Record<number, Client> = Object.fromEntries(
  allChains.flatMap(function (chain) {
    const client = getPublicClient(config, { chainId: chain.id });
    return client ? [[chain.id, client]] : [];
  }),
);

const clientsWith = (publicClient: Client, walletClient: WalletClient) => ({
  public: { ...publicClients, [walletClient.chain.id]: publicClient },
  wallet: { [walletClient.chain.id]: walletClient },
});

export const getWalletClients = async function () {
  const entries = await Promise.all(
    allChains.map(async function (chain) {
      try {
        const client = await getWalletClient(config, {
          assertChainId: false,
          chainId: chain.id,
        });
        return [[chain.id, client]];
      } catch {
        return [];
      }
    }),
  );
  return Object.fromEntries(entries.flat()) as Record<number, WalletClient>;
};

const getLocalStorage = function () {
  try {
    return globalThis.localStorage as Storage | undefined;
  } catch {
    return undefined;
  }
};

let state = initialFlowUiState;
let version = 0;
const listeners = new Set<() => void>();

const notify = function () {
  version++;
  listeners.forEach((listener) => listener());
};

const dispatch = function (action: FlowUiAction) {
  state = flowUiReducer(state, action);
  notify();
};

const subscribe = function (listener: () => void) {
  listeners.add(listener);
  return function () {
    listeners.delete(listener);
  };
};

export { isActive } from "flows/rules";

export const showFlowToast = (toast: Omit<ToastData, "id">) =>
  dispatch({ toast, type: "toast-shown" });

export const dismissToast = (id: number | string) =>
  dispatch({ id, type: "toast-dismissed" });

export type FlowType = (typeof definitions)[number]["type"];

type TypesOf<Type extends FlowType> =
  Extract<(typeof definitions)[number], { type: Type }> extends FlowDefinition<
    infer Input,
    infer Results,
    Type
  >
    ? { input: Input; results: Results }
    : never;

const flows = createFlowStore({
  definitions,
  key: "vetro:tx-flows",
  storage: getLocalStorage(),
});

flows.subscribe(notify);

const removeEntry = function (entry: FlowEntry) {
  dispatch({ flowId: entry.flowId, type: "flow-removed" });
  flows.remove(entry.flowId);
};

const getEntries = () => flows.list() as FlowEntry[];

const findEntry = (flowId: string | undefined) =>
  flowId === undefined
    ? undefined
    : (flows.get(flowId) as FlowEntry | undefined);

const release = function (entry: FlowEntry) {
  const kind = getRelease(entry.flow.getSnapshot());
  if (kind === "abandon") {
    entry.flow.send({ type: "abandon" });
  }
  if (kind !== "keep") {
    removeEntry(entry);
  }
};

export const closeOpenFlow = function () {
  const entry = findEntry(state.openFlowId);
  dispatch({ type: "close" });
  if (entry) {
    release(entry);
  }
};

const isCancelFormOf = function ({
  address,
  requestIds,
}: {
  address: Address;
  requestIds: bigint[];
}) {
  const { form } = state;
  return (
    form?.type === "earn.cancel-withdraw" &&
    isAddressEqual(form.ticket.stakingVaultAddress, address) &&
    requestIds.includes(BigInt(form.ticket.requestId))
  );
};

export const removeClosedWithdrawals = function ({
  account,
  address,
  requestIds,
}: {
  account: Address;
  address: Address;
  requestIds: bigint[];
}) {
  if (isCancelFormOf({ address, requestIds })) {
    closeOpenFlow();
  }
  selectRemovableFlows({ account, entries: getEntries() })
    .filter(
      (entry) =>
        entry.flowId !== state.openFlowId &&
        isFlowOfClosedRequest({ address, requestIds })(entry),
    )
    .forEach(function (entry) {
      entry.flow.send({ type: "abandon" });
      removeEntry(entry);
    });
};

flows.onFlow(function (stored) {
  // TypeScript cannot check that a meta and its flow belong together.
  const entry = stored as FlowEntry;
  listenToFlow({
    entry,
    queryClient,
    removeClosedWithdrawals,
    showToast: showFlowToast,
  });
  stored.flow.on("change", function (snapshot, change) {
    if (
      change.kind === "step" &&
      change.to === "signing" &&
      state.openFlowId === undefined
    ) {
      dispatch({ flowId: entry.flowId, form: undefined, type: "open" });
    }
    if (
      change.kind === "flow" &&
      isSettled(snapshot) &&
      state.openFlowId !== entry.flowId
    ) {
      removeEntry(entry);
    }
  });
  stored.flow.on("unexpected-error", function () {
    showFlowToast({
      title: i18next.t("pages.server-error.title"),
      variant: "error",
    });
    queueMicrotask(() => removeEntry(entry));
  });
});

const setOpen = function ({
  flowId,
  form,
}: {
  flowId: string | undefined;
  form: FlowForm | undefined;
}) {
  const previous = findEntry(state.openFlowId);
  dispatch({ flowId, form, type: "open" });
  if (previous && previous.flowId !== flowId) {
    release(previous);
  }
};

export type StartFlowParams<Type extends FlowType> = {
  from?: keyof TypesOf<Type>["results"] & string;
  input: TypesOf<Type>["input"];
  meta: FlowMeta;
  onEvents?: (
    emitter: FlowEmitter<FlowEvents<TypesOf<Type>["results"]>>,
  ) => void;
  open?: boolean;
  publicClient: Client;
  replaces?: (entry: FlowEntry) => boolean;
  supersedes?: (entry: FlowEntry) => boolean;
  type: Type;
  walletClient: WalletClient;
};

const abandonReplaced = function ({
  account,
  replaces = () => false,
  supersedes = () => false,
}: {
  account: Address | undefined;
  replaces?: (entry: FlowEntry) => boolean;
  supersedes?: (entry: FlowEntry) => boolean;
}) {
  selectActiveFlows({ account, entries: getEntries() })
    .filter(function (entry) {
      const snapshot = entry.flow.getSnapshot();
      return (
        (getRelease(snapshot) === "abandon" && replaces(entry)) ||
        (snapshot.status === "paused" &&
          snapshot.retry !== "recheck" &&
          supersedes(entry))
      );
    })
    .forEach(function (entry) {
      entry.flow.send({ type: "abandon" });
      removeEntry(entry);
    });
};

export const startFlow = function <Type extends FlowType>({
  from,
  input,
  meta,
  onEvents,
  open = true,
  publicClient,
  replaces,
  supersedes,
  type,
  walletClient,
}: StartFlowParams<Type>) {
  abandonReplaced({
    account: walletClient.account?.address,
    replaces,
    supersedes,
  });
  const { flow, flowId } = flows.start(type, {
    clients: clientsWith(publicClient, walletClient),
    from,
    input,
    meta,
  });
  onEvents?.(flow);
  if (open) {
    setOpen({
      flowId,
      form: state.form?.type === type ? state.form : undefined,
    });
  }
  return { flow, flowId };
};

type RequestCheck = {
  address: Address;
  chainId: number;
  requestBlock: bigint | undefined;
  requestId: bigint;
};

const getRequestBlock = function (snapshot: FlowSnapshot) {
  const request = snapshot.path.find(
    (visit) => visit.stepId === "request",
  )?.state;
  return request && "receipt" in request
    ? request.receipt.blockNumber
    : undefined;
};

const groupByVault = function (checks: RequestCheck[]) {
  const vaults = new Map<string, RequestCheck[]>();
  checks.forEach(function (check) {
    const key = `${check.chainId}:${check.address.toLowerCase()}`;
    vaults.set(key, [...(vaults.get(key) ?? []), check]);
  });
  return [...vaults.values()];
};

const readActiveRequestIds = async function ({
  account,
  address,
  client,
}: {
  account: Address;
  address: Address;
  client: Client;
}) {
  const blockNumber = await getBlockNumber(client, { cacheTime: 0 });
  const active = await getActiveRequestIds(client, {
    account,
    address,
    blockNumber,
  });
  return { active, blockNumber };
};

const removeFlowsOfClosedRequests = (account: Address) =>
  Promise.all(
    groupByVault(
      selectRemovableFlows({ account, entries: getEntries() }).flatMap(
        function (entry) {
          const snapshot = entry.flow.getSnapshot();
          const requestBlock = getRequestBlock(snapshot);
          return getOpenRequests(entry).flatMap(({ address, requestIds }) =>
            requestIds.map((requestId) => ({
              address,
              chainId: snapshot.chainId,
              requestBlock,
              requestId,
            })),
          );
        },
      ),
    ).map(async function (checks) {
      const [{ address, chainId }] = checks;
      const client = publicClients[chainId];
      if (!client) {
        return;
      }
      const read = await readActiveRequestIds({
        account,
        address,
        client,
      }).catch(() => undefined);
      if (!read) {
        return;
      }
      const isClosed = ({ requestBlock = 0n, requestId }: RequestCheck) =>
        requestBlock <= read.blockNumber && !read.active.includes(requestId);
      const closed = [
        ...new Set(checks.map(({ requestId }) => requestId)),
      ].filter((requestId) =>
        checks.filter((check) => check.requestId === requestId).every(isClosed),
      );
      if (closed.length > 0) {
        removeClosedWithdrawals({ account, address, requestIds: closed });
      }
    }),
  );

// The wallet can be on any chain of the app: the engine switches it for each
// step.
export const restoreFlows = async function (
  wallet: Record<number, WalletClient>,
) {
  await flows.restore({ public: publicClients, wallet });
  const account = Object.values(wallet)[0]?.account?.address;
  if (account) {
    await removeFlowsOfClosedRequests(account);
  }
};

export const openFlow = function (flowId: string) {
  if (findEntry(flowId)) {
    setOpen({ flowId, form: undefined });
  }
};

export const dismissFlow = function (flowId: string) {
  const entry = findEntry(flowId);
  if (!entry) {
    return;
  }
  entry.flow.send({ type: "abandon" });
  removeEntry(entry);
};

export const closeFlow = function (flowId: string) {
  if (state.openFlowId === flowId) {
    closeOpenFlow();
  }
};

export const sendFlowCommand = (
  flowId: string,
  command: { type: "continue" | "retry" },
) => findEntry(flowId)?.flow.send(command) ?? false;

export const getFlow = (flowId: string): RunningFlow | undefined =>
  findEntry(flowId)?.flow;

export const openForm = ({
  account,
  form,
}: {
  account: Address | undefined;
  form: FlowForm;
}) =>
  setOpen({
    flowId: findFormFlow({ account, entries: getEntries(), form }),
    form,
  });

export const getFlowState = () => ({ ...state, entries: getEntries() });

export const useFlowEntry = (flowId: string | undefined) =>
  useSyncExternalStore(
    subscribe,
    () => findEntry(flowId),
    () => undefined,
  );

export const useRunningFlowSnapshot = function <Input, Results>(
  flow: RunningFlow<Input, Results>,
) {
  const subscribeToFlow = useCallback(
    function (listener: () => void) {
      flow.on("change", listener);
      return function () {
        flow.off("change", listener);
      };
    },
    [flow],
  );
  return useSyncExternalStore(
    subscribeToFlow,
    () => flow.getSnapshot(),
    () => flow.getSnapshot(),
  );
};

export const useFlowSnapshot = (flowId: string | undefined) =>
  useSyncExternalStore(
    subscribe,
    () => findEntry(flowId)?.flow.getSnapshot(),
    () => undefined,
  );

const noToasts: ToastData[] = [];

export const useFlowToasts = () =>
  useSyncExternalStore(
    subscribe,
    () => state.toasts,
    () => noToasts,
  );

export const useOpenFlowId = () =>
  useSyncExternalStore(
    subscribe,
    () => state.openFlowId,
    () => undefined,
  );

export const useOpenForm = () =>
  useSyncExternalStore(
    subscribe,
    () => state.form,
    () => undefined,
  );

const noFlows: FlowEntry[] = [];
const selectors = { active: selectActiveFlows, waiting: selectWaitingFlows };
const flowsByKey = new Map<string, { flows: FlowEntry[]; version: number }>();

// useSyncExternalStore needs the same array until the store changes.
const getFlows = function ({
  account,
  kind,
}: {
  account: Address | undefined;
  kind: keyof typeof selectors;
}) {
  if (account === undefined) {
    return noFlows;
  }
  const key = `${kind}:${account.toLowerCase()}`;
  const cached = flowsByKey.get(key);
  if (cached?.version === version) {
    return cached.flows;
  }
  const selected = selectors[kind]({ account, entries: getEntries() });
  flowsByKey.set(key, { flows: selected, version });
  return selected;
};

export const useActiveFlows = (account: Address | undefined) =>
  useSyncExternalStore(
    subscribe,
    () => getFlows({ account, kind: "active" }),
    () => noFlows,
  );

export const useWaitingFlows = (account: Address | undefined) =>
  useSyncExternalStore(
    subscribe,
    () => getFlows({ account, kind: "waiting" }),
    () => noFlows,
  );

export const useHasActiveFlow = (
  account: Address | undefined,
  predicate: (entry: FlowEntry) => boolean,
) =>
  useSyncExternalStore(
    subscribe,
    () => selectActiveFlows({ account, entries: getEntries() }).some(predicate),
    () => false,
  );
