import {
  type Change,
  type Command,
  type FlowSnapshot,
  type RunningFlow,
  type TxStepState,
  type WalletClient,
} from "@vetro-protocol/tx-flow";
import { EventEmitter } from "events";
import type { Client } from "viem";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { FlowEntry, FlowForm, FlowMeta } from "../../src/flows/meta";
import { selectActiveFlows } from "../../src/flows/rules";

type FakeFlow = RunningFlow & {
  crash: (error: Error) => void;
  dispose: () => void;
  push: (snapshot: FlowSnapshot, change: Change) => void;
  sent: Command[];
};

const created = vi.hoisted(function () {
  const items = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => items.set(key, value),
    },
  });
  return {
    factory: undefined as
      ((flowId: string, initial?: FlowSnapshot) => FakeFlow) | undefined,
    flows: [] as FakeFlow[],
    storage: items,
  };
});

vi.mock("../../../packages/tx-flow/src/engine.ts", () => ({
  engine: {
    resume(_definition: unknown, { snapshot }: { snapshot: FlowSnapshot }) {
      const flow = created.factory!(snapshot.flowId, snapshot);
      created.flows.push(flow);
      return flow;
    },
    start(_definition: unknown, { flowId }: { flowId: string }) {
      const flow = created.factory!(flowId);
      created.flows.push(flow);
      return flow;
    },
  },
}));

vi.mock("../../src/flows/effects", () => ({ listenToFlow: vi.fn() }));

const chainReads = vi.hoisted(() => ({
  getActiveRequestIds: vi.fn(),
  getBlockNumber: vi.fn(),
}));

vi.mock("viem/actions", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getBlockNumber: chainReads.getBlockNumber,
}));

vi.mock("@vetro-protocol/earn/actions", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getActiveRequestIds: chainReads.getActiveRequestIds,
}));

let listenToFlow: typeof import("../../src/flows/effects").listenToFlow;
let store: typeof import("../../src/stores/flowStore");

const account = "0x0000000000000000000000000000000000000001";
const otherAccount = "0x0000000000000000000000000000000000000002";
const gatewayAddress = "0x0000000000000000000000000000000000000003";
const otherGatewayAddress = "0x0000000000000000000000000000000000000004";

const createSnapshot = function ({
  flowId,
  owner = account,
  state = { status: "idle" },
  status = "running",
}: {
  flowId: string;
  owner?: `0x${string}`;
  state?: TxStepState;
  status?: FlowSnapshot["status"];
}): FlowSnapshot {
  const base = {
    account: owner,
    chainId: 1,
    flowId,
    input: { address: gatewayAddress },
    path: [
      {
        key: "cancel#0" as const,
        kind: "tx" as const,
        state,
        stepId: "cancel",
      },
    ],
    results: {},
    type: "gateway.cancel-redeem-request",
  };
  if (status === "succeeded") {
    return { ...base, status };
  }
  if (status === "paused") {
    return { ...base, current: "cancel#0", retry: "resend", status };
  }
  return { ...base, current: "cancel#0", status };
};

function createFakeFlow(flowId: string, initial?: FlowSnapshot): FakeFlow {
  let snapshot = initial ?? createSnapshot({ flowId });
  const emitter = new EventEmitter();
  const plain = (listener: unknown) => listener as (...args: unknown[]) => void;
  const sent: Command[] = [];
  const flow: FakeFlow = {
    can: () => true,
    crash: (error) => emitter.emit("unexpected-error", error),
    dispose: vi.fn(() => emitter.emit("flow-disposed")),
    getSnapshot: () => snapshot,
    off(event, listener) {
      emitter.off(String(event), plain(listener));
      return flow;
    },
    on(event, listener) {
      emitter.on(String(event), plain(listener));
      return flow;
    },
    push(next, change) {
      snapshot = next;
      emitter.emit("change", next, change);
    },
    send(command) {
      sent.push(command);
      if (command.type === "abandon") {
        const previous = snapshot.status;
        flow.push(createSnapshot({ flowId, status: "abandoned" }), {
          from: previous,
          kind: "flow",
          to: "abandoned",
        });
      }
      return true;
    },
    sent,
  };
  return flow;
}

created.factory = createFakeFlow;

const meta = {
  label: { text: "Cancel 1 VUSD", title: "Swap · Cancel" },
  peggedToken: {},
  redeemableAmount: 1n,
  type: "gateway.cancel-redeem-request",
} as unknown as FlowMeta;

const start = (open?: boolean) =>
  store.startFlow({
    input: {} as never,
    meta,
    open,
    publicClient: {} as Client,
    type: "gateway.cancel-redeem-request",
    walletClient: { chain: { id: 1 } } as WalletClient,
  }).flowId;

const startReplacing = (replaces: (entry: FlowEntry) => boolean) =>
  store.startFlow({
    input: {} as never,
    meta,
    publicClient: {} as Client,
    replaces,
    type: "gateway.cancel-redeem-request",
    walletClient: {
      account: { address: account },
      chain: { id: 1 },
    } as unknown as WalletClient,
  }).flowId;

const startSuperseding = (supersedes: (entry: FlowEntry) => boolean) =>
  store.startFlow({
    input: {} as never,
    meta,
    publicClient: {} as Client,
    supersedes,
    type: "gateway.cancel-redeem-request",
    walletClient: {
      account: { address: account },
      chain: { id: 1 },
    } as unknown as WalletClient,
  }).flowId;

const lastFlow = () => created.flows.at(-1)!;

const pause = function (flow: FakeFlow, state: TxStepState) {
  const { flowId } = flow.getSnapshot();
  flow.push(createSnapshot({ flowId, state, status: "paused" }), {
    from: "running",
    kind: "flow",
    to: "paused",
  });
};

const succeed = function (flow: FakeFlow) {
  const { flowId } = flow.getSnapshot();
  flow.push(createSnapshot({ flowId, status: "succeeded" }), {
    from: "running",
    kind: "flow",
    to: "succeeded",
  });
};

const sign = function (flow: FakeFlow) {
  const { flowId } = flow.getSnapshot();
  flow.push(createSnapshot({ flowId, state: { status: "signing" } }), {
    from: "preparing",
    key: "cancel#0",
    kind: "step",
    stepId: "cancel",
    to: "signing",
  });
};

const pendingState: TxStepState = {
  hash: `0x${"a".repeat(64)}`,
  history: [],
  since: 1,
  status: "pending",
};

const reload = async function () {
  vi.resetModules();
  store = await import("../../src/stores/flowStore");
};

const clientsOf = (address: `0x${string}`, chainId = 1) => ({
  publicClient: {} as Client,
  walletClient: {
    account: { address },
    chain: { id: chainId },
  } as WalletClient,
});

const walletsOf = function (address: `0x${string}`, chainId = 1) {
  const { walletClient } = clientsOf(address, chainId);
  return { [chainId]: walletClient };
};

beforeEach(async function () {
  vi.resetModules();
  created.flows.length = 0;
  created.storage.clear();
  ({ listenToFlow } = await import("../../src/flows/effects"));
  store = await import("../../src/stores/flowStore");
});

describe("flowStore", function () {
  it("adds an entry and opens it on start", function () {
    const flowId = start();
    const { entries, openFlowId } = store.getFlowState();
    expect(entries.map((entry) => entry.flowId)).toEqual([flowId]);
    expect(entries[0]!.meta).toBe(meta);
    expect(openFlowId).toBe(flowId);
  });

  it("does not open the drawer when open is false", function () {
    const flowId = start(false);
    expect(store.getFlowState().openFlowId).toBeUndefined();
    expect(store.getFlowState().entries[0]!.flowId).toBe(flowId);
  });

  it("adds the flow listeners one time to a started flow", function () {
    start();
    expect(listenToFlow).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ entry: store.getFlowState().entries[0] }),
    );
  });

  it("keeps a running flow when its drawer closes", function () {
    const flowId = start();
    store.closeFlow(lastFlow().getSnapshot().flowId);
    expect(store.getFlowState().openFlowId).toBeUndefined();
    expect(store.getFlowState().entries.map((entry) => entry.flowId)).toEqual([
      flowId,
    ]);
    expect(lastFlow().sent).toEqual([]);
  });

  it("abandons and removes a paused flow with no sent transaction when its drawer closes", async function () {
    start();
    pause(lastFlow(), { error: new Error("no"), status: "rejected" });
    store.closeFlow(lastFlow().getSnapshot().flowId);
    expect(lastFlow().sent).toEqual([{ type: "abandon" }]);
    expect(store.getFlowState().entries).toEqual([]);
  });

  it("keeps a paused flow with on-chain progress when its drawer closes", function () {
    const flowId = start();
    pause(lastFlow(), {
      error: new Error("lost"),
      hash: pendingState.hash,
      status: "lost",
    });
    store.closeFlow(flowId);
    expect(lastFlow().sent).toEqual([]);
    expect(store.getFlowState().entries.map((entry) => entry.flowId)).toEqual([
      flowId,
    ]);
  });

  it("abandons a paused flow whose only transaction reverted when its drawer closes", function () {
    const flowId = start();
    pause(lastFlow(), {
      hash: pendingState.hash,
      receipt: {} as never,
      status: "reverted",
    });
    store.closeFlow(flowId);
    expect(lastFlow().sent).toEqual([{ type: "abandon" }]);
    expect(store.getFlowState().entries).toEqual([]);
  });

  it("ignores a close for a flow that is not open", function () {
    const first = start(false);
    pause(lastFlow(), { error: new Error("no"), status: "rejected" });
    store.closeFlow(first);
    expect(lastFlow().sent).toEqual([]);
    expect(store.getFlowState().entries).toHaveLength(1);
  });

  it("dismisses a flow that waits for the wallet, with no error toast", async function () {
    const flowId = start(false);
    const flow = lastFlow();
    flow.push(createSnapshot({ flowId, state: { status: "signing" } }), {
      from: "preparing",
      key: "cancel#0",
      kind: "step",
      stepId: "cancel",
      to: "signing",
    });
    store.dismissFlow(flowId);
    expect(flow.dispose).toHaveBeenCalledOnce();
    expect(store.getFlowState().entries).toEqual([]);
  });

  it("dismisses a pending flow at once, before its transaction is slow", function () {
    const flowId = start(false);
    const flow = lastFlow();
    flow.push(
      createSnapshot({ flowId, state: { ...pendingState, since: Date.now() } }),
      {
        from: "signing",
        key: "cancel#0",
        kind: "step",
        stepId: "cancel",
        to: "pending",
      },
    );
    store.dismissFlow(flowId);
    expect(flow.dispose).toHaveBeenCalledOnce();
    expect(store.getFlowState().entries).toEqual([]);
  });

  it("removes a flow whose definition failed and shows an error toast", async function () {
    const flowId = start();
    lastFlow().crash(new Error("next bug"));
    await vi.waitFor(() => expect(store.getFlowState().entries).toEqual([]));
    expect(store.getFlowState().openFlowId).toBeUndefined();
    expect(store.getFlowState().toasts).toMatchObject([{ variant: "error" }]);
    expect(flowId).toBeTypeOf("string");
  });

  it("applies the close rules to the open flow when another flow opens", function () {
    start();
    const first = lastFlow();
    pause(first, { error: new Error("no"), status: "rejected" });
    const second = start();
    expect(first.sent).toEqual([{ type: "abandon" }]);
    expect(store.getFlowState().entries.map((entry) => entry.flowId)).toEqual([
      second,
    ]);
    expect(store.getFlowState().openFlowId).toBe(second);
  });

  it("removes a succeeded flow when another flow takes the open position", async function () {
    const first = start();
    succeed(lastFlow());
    const second = start(false);
    store.openFlow(second);
    expect(
      store.getFlowState().entries.map((entry) => entry.flowId),
    ).not.toContain(first);
  });

  it("abandons a paused flow on dismiss", function () {
    start(false);
    pause(lastFlow(), {
      hash: pendingState.hash,
      receipt: {} as never,
      status: "reverted",
    });
    store.dismissFlow(lastFlow().getSnapshot().flowId);
    expect(lastFlow().sent).toEqual([{ type: "abandon" }]);
    expect(store.getFlowState().entries).toEqual([]);
  });

  it("dismisses a running flow that has not sent a transaction", function () {
    start(false);
    store.dismissFlow(lastFlow().getSnapshot().flowId);
    expect(lastFlow().sent).toEqual([{ type: "abandon" }]);
    expect(store.getFlowState().entries).toEqual([]);
  });

  it("removes a flow that succeeds while its drawer is closed", function () {
    start();
    store.closeFlow(lastFlow().getSnapshot().flowId);
    succeed(lastFlow());
    expect(store.getFlowState().entries).toEqual([]);
    expect(lastFlow().dispose).toHaveBeenCalledOnce();
  });

  it("keeps a flow that succeeds while its drawer is open until the user closes it", function () {
    const flowId = start();
    succeed(lastFlow());
    expect(store.getFlowState().entries.map((entry) => entry.flowId)).toEqual([
      flowId,
    ]);
    store.closeFlow(flowId);
    expect(store.getFlowState().entries).toEqual([]);
  });

  it("opens the drawer of a closed flow when the wallet asks to sign", function () {
    const flowId = start();
    store.closeFlow(flowId);
    sign(lastFlow());
    expect(store.getFlowState().openFlowId).toBe(flowId);
  });

  it("keeps the open drawer when another flow asks to sign", function () {
    start(false);
    const background = lastFlow();
    const open = start();
    sign(background);
    expect(store.getFlowState().openFlowId).toBe(open);
    expect(background.sent).toEqual([]);
  });

  it("abandons a paused flow that the new flow replaces", function () {
    start(false);
    const paused = lastFlow();
    pause(paused, { error: new Error("no"), status: "rejected" });
    const flowId = startReplacing(() => true);
    expect(paused.sent).toEqual([{ type: "abandon" }]);
    expect(store.getFlowState().entries.map((entry) => entry.flowId)).toEqual([
      flowId,
    ]);
  });

  it("keeps a paused flow with on-chain progress that the new flow replaces", function () {
    const first = start(false);
    const paused = lastFlow();
    pause(paused, {
      error: new Error("lost"),
      hash: pendingState.hash,
      status: "lost",
    });
    const flowId = startReplacing(() => true);
    expect(paused.sent).toEqual([]);
    expect(store.getFlowState().entries.map((entry) => entry.flowId)).toEqual([
      first,
      flowId,
    ]);
  });

  it("keeps a running flow that the new flow replaces", function () {
    const running = start(false);
    const flowId = startReplacing(() => true);
    expect(created.flows[0]!.sent).toEqual([]);
    expect(store.getFlowState().entries.map((entry) => entry.flowId)).toEqual([
      running,
      flowId,
    ]);
  });

  it("abandons a paused flow with on-chain progress that the new flow supersedes", function () {
    start(false);
    const paused = lastFlow();
    pause(paused, {
      error: new Error("lost"),
      hash: pendingState.hash,
      status: "lost",
    });
    const flowId = startSuperseding(() => true);
    expect(paused.sent).toEqual([{ type: "abandon" }]);
    expect(store.getFlowState().entries.map((entry) => entry.flowId)).toEqual([
      flowId,
    ]);
  });

  it("keeps a paused flow whose lost transaction the new flow supersedes", function () {
    const first = start(false);
    const paused = lastFlow();
    paused.push(
      {
        ...createSnapshot({
          flowId: first,
          state: {
            error: new Error("lost"),
            hash: pendingState.hash,
            status: "lost",
          },
          status: "paused",
        }),
        retry: "recheck",
      } as FlowSnapshot,
      { from: "running", kind: "flow", to: "paused" },
    );
    const flowId = startSuperseding(() => true);
    expect(paused.sent).toEqual([]);
    expect(store.getFlowState().entries.map((entry) => entry.flowId)).toEqual([
      first,
      flowId,
    ]);
  });

  it("keeps a running flow that the new flow supersedes", function () {
    const running = start(false);
    const flowId = startSuperseding(() => true);
    expect(created.flows[0]!.sent).toEqual([]);
    expect(store.getFlowState().entries.map((entry) => entry.flowId)).toEqual([
      running,
      flowId,
    ]);
  });

  it("keeps a paused flow with on-chain progress that the new flow does not supersede", function () {
    const first = start(false);
    const paused = lastFlow();
    pause(paused, {
      error: new Error("lost"),
      hash: pendingState.hash,
      status: "lost",
    });
    const flowId = startSuperseding(() => false);
    expect(paused.sent).toEqual([]);
    expect(store.getFlowState().entries.map((entry) => entry.flowId)).toEqual([
      first,
      flowId,
    ]);
  });

  it("keeps a paused flow that the new flow does not replace", function () {
    const first = start(false);
    const paused = lastFlow();
    pause(paused, { error: new Error("no"), status: "rejected" });
    const flowId = startReplacing(() => false);
    expect(paused.sent).toEqual([]);
    expect(store.getFlowState().entries.map((entry) => entry.flowId)).toEqual([
      first,
      flowId,
    ]);
  });

  it.each<"continue" | "retry">(["continue", "retry"])(
    "sends %s to the flow",
    function (type) {
      const flowId = start();
      expect(store.sendFlowCommand(flowId, { type })).toBe(true);
      expect(lastFlow().sent).toEqual([{ type }]);
      expect(store.sendFlowCommand("unknown", { type })).toBe(false);
    },
  );

  it("selects the active flows of the account, oldest first", function () {
    start(false);
    const first = lastFlow();
    start(false);
    const second = lastFlow();
    start(false);
    const other = lastFlow();
    other.push(
      createSnapshot({
        flowId: other.getSnapshot().flowId,
        owner: otherAccount,
      }),
      {
        from: "idle",
        key: "cancel#0",
        kind: "step",
        stepId: "cancel",
        to: "preparing",
      },
    );
    pause(second, pendingState);
    const { entries } = store.getFlowState();

    expect(
      selectActiveFlows({ account, entries }).map((entry) => entry.flow),
    ).toEqual([first, second]);
    expect(
      selectActiveFlows({ account: otherAccount, entries }).map(
        (entry) => entry.flow,
      ),
    ).toEqual([other]);
    expect(selectActiveFlows({ account: undefined, entries })).toEqual([]);
  });

  it("adds and dismisses flow toasts", function () {
    store.showFlowToast({ description: "Done", title: "Redeem cancelled" });
    const [toast] = store.getFlowState().toasts;
    expect(toast).toMatchObject({
      description: "Done",
      title: "Redeem cancelled",
    });
    store.dismissToast(toast!.id);
    expect(store.getFlowState().toasts).toEqual([]);
  });
});

const formOf = (address: `0x${string}`) =>
  ({
    peggedToken: { gatewayAddress: address },
    redeemableAmount: 1n,
    type: "gateway.cancel-redeem-request",
  }) as FlowForm;

describe("removeClosedWithdrawals", function () {
  const startWithdraw = function ({
    requestId,
    status = "waiting",
  }: {
    requestId: bigint;
    status?: "paused" | "running" | "waiting";
  }) {
    const flowId = store.startFlow({
      input: {} as never,
      meta: { type: "earn.withdraw" } as unknown as FlowMeta,
      open: false,
      publicClient: {} as Client,
      type: "earn.withdraw",
      walletClient: { chain: { id: 1 } } as WalletClient,
    }).flowId;
    const flow = lastFlow();
    flow.push(
      {
        ...createSnapshot({ flowId }),
        current: "cooldown#0",
        results: { cooldown: { claimableAt: 1n, requestId } },
        status,
      } as FlowSnapshot,
      { from: "running", kind: "flow", to: status },
    );
    return { flow, flowId };
  };

  it("abandons and removes only the waiting and paused withdrawals of the requests", function () {
    const closed = startWithdraw({ requestId: 1n });
    const paused = startWithdraw({ requestId: 1n, status: "paused" });
    const open = startWithdraw({ requestId: 2n });
    const running = startWithdraw({ requestId: 1n, status: "running" });

    store.removeClosedWithdrawals({
      account,
      address: gatewayAddress,
      requestIds: [1n],
    });

    expect(closed.flow.sent).toEqual([{ type: "abandon" }]);
    expect(paused.flow.sent).toEqual([{ type: "abandon" }]);
    expect(store.getFlowState().entries.map(({ flowId }) => flowId)).toEqual([
      open.flowId,
      running.flowId,
    ]);
  });

  const startOther = function ({
    input,
    path = [],
    retry = "resend",
    status,
    type,
  }: {
    input: object;
    path?: object[];
    retry?: "recheck" | "resend";
    status: "paused" | "running";
    type: "earn.cancel-withdraw" | "earn.claim-all";
  }) {
    const flowId = store.startFlow({
      input: {} as never,
      meta: { type } as unknown as FlowMeta,
      open: false,
      publicClient: {} as Client,
      type,
      walletClient: { chain: { id: 1 } } as WalletClient,
    }).flowId;
    const flow = lastFlow();
    flow.push(
      {
        ...createSnapshot({ flowId }),
        input,
        path,
        retry,
        status,
      } as FlowSnapshot,
      { from: "running", kind: "flow", to: status },
    );
    return { flow, flowId };
  };

  const claimAllInput = {
    withdrawals: [
      { address: otherGatewayAddress, requestIds: [5n] },
      { address: gatewayAddress, requestIds: [1n, 6n] },
    ],
  };
  const claimVisit = (n: number, status: string) => ({
    key: `claim#${n}`,
    kind: "tx",
    state: { status },
    stepId: "claim",
  });

  it("abandons and removes the paused claims of all and the paused cancels of the requests", function () {
    const cancel = startOther({
      input: { address: gatewayAddress, requestId: 1n },
      status: "paused",
      type: "earn.cancel-withdraw",
    });
    const claimAll = startOther({
      input: claimAllInput,
      path: [claimVisit(0, "succeeded"), claimVisit(1, "failed")],
      status: "paused",
      type: "earn.claim-all",
    });
    const runningCancel = startOther({
      input: { address: gatewayAddress, requestId: 1n },
      status: "running",
      type: "earn.cancel-withdraw",
    });
    const runningClaimAll = startOther({
      input: claimAllInput,
      status: "running",
      type: "earn.claim-all",
    });
    const otherCancel = startOther({
      input: { address: gatewayAddress, requestId: 2n },
      status: "paused",
      type: "earn.cancel-withdraw",
    });

    store.removeClosedWithdrawals({
      account,
      address: gatewayAddress,
      requestIds: [1n],
    });

    expect([cancel.flow.sent, claimAll.flow.sent]).toEqual([
      [{ type: "abandon" }],
      [{ type: "abandon" }],
    ]);
    expect(store.getFlowState().entries.map(({ flowId }) => flowId)).toEqual([
      runningCancel.flowId,
      runningClaimAll.flowId,
      otherCancel.flowId,
    ]);
  });

  it("keeps a paused claim of all whose closed request it already claimed", function () {
    const { flowId } = startOther({
      input: claimAllInput,
      path: [claimVisit(0, "succeeded"), claimVisit(1, "failed")],
      status: "paused",
      type: "earn.claim-all",
    });

    store.removeClosedWithdrawals({
      account,
      address: otherGatewayAddress,
      requestIds: [5n],
    });

    expect(store.getFlowState().entries.map((entry) => entry.flowId)).toEqual([
      flowId,
    ]);
  });

  const cancelOf = (requestId: bigint) => ({
    input: { address: gatewayAddress, requestId },
    status: "paused" as const,
    type: "earn.cancel-withdraw" as const,
  });

  it("keeps a paused flow whose lost transaction can still be found", function () {
    const { flow, flowId } = startOther({
      ...cancelOf(1n),
      retry: "recheck",
    });

    store.removeClosedWithdrawals({
      account,
      address: gatewayAddress,
      requestIds: [1n],
    });

    expect(flow.sent).toEqual([]);
    expect(store.getFlowState().entries.map((entry) => entry.flowId)).toEqual([
      flowId,
    ]);
  });

  it("keeps the open flow of a closed request until its drawer closes", function () {
    const { flow, flowId } = startOther(cancelOf(1n));
    store.openFlow(flowId);

    store.removeClosedWithdrawals({
      account,
      address: gatewayAddress,
      requestIds: [1n],
    });

    expect(flow.sent).toEqual([]);
    expect(store.getFlowState().openFlowId).toBe(flowId);
  });

  it("closes the delete form of a closed request and removes its flow", function () {
    const form = {
      peggedToken: {},
      ticket: { requestId: "1", stakingVaultAddress: gatewayAddress },
      type: "earn.cancel-withdraw",
    } as unknown as FlowForm;
    startOther(cancelOf(1n));
    store.openForm({ account, form });
    expect(store.getFlowState().openFlowId).toBeDefined();

    store.removeClosedWithdrawals({
      account,
      address: gatewayAddress,
      requestIds: [1n],
    });

    expect(store.getFlowState()).toMatchObject({
      entries: [],
      form: undefined,
      openFlowId: undefined,
    });
  });

  it("keeps the delete form of another request open", function () {
    const form = {
      peggedToken: {},
      ticket: { requestId: "2", stakingVaultAddress: gatewayAddress },
      type: "earn.cancel-withdraw",
    } as unknown as FlowForm;
    store.openForm({ account, form });

    store.removeClosedWithdrawals({
      account,
      address: gatewayAddress,
      requestIds: [1n],
    });

    expect(store.getFlowState().form).toBe(form);
  });

  it("keeps the waiting withdrawals of another staking vault", function () {
    const { flowId } = startWithdraw({ requestId: 1n });

    store.removeClosedWithdrawals({
      account,
      address: otherGatewayAddress,
      requestIds: [1n],
    });

    expect(store.getFlowState().entries.map((entry) => entry.flowId)).toEqual([
      flowId,
    ]);
  });
});

describe("flowStore with a form", function () {
  it("keeps the form open when the flow of the form starts", function () {
    const form = formOf(gatewayAddress);
    store.openForm({ account, form });
    expect(store.getFlowState().openFlowId).toBeUndefined();
    const flowId = start();
    expect(store.getFlowState()).toMatchObject({ form, openFlowId: flowId });
  });

  it("opens the form with the running flow of its gateway", function () {
    const flowId = start(false);
    store.openForm({ account, form: formOf(otherGatewayAddress) });
    expect(store.getFlowState().openFlowId).toBeUndefined();
    store.closeOpenFlow();
    store.openForm({ account, form: formOf(gatewayAddress) });
    expect(store.getFlowState().openFlowId).toBe(flowId);
  });

  it("closes the form and applies the close rules to its flow", function () {
    store.openForm({ account, form: formOf(gatewayAddress) });
    start();
    pause(lastFlow(), { error: new Error("no"), status: "rejected" });
    store.closeOpenFlow();
    expect(lastFlow().sent).toEqual([{ type: "abandon" }]);
    expect(store.getFlowState()).toMatchObject({
      entries: [],
      form: undefined,
      openFlowId: undefined,
    });
  });

  it("closes the form when another flow opens", function () {
    const flowId = start(false);
    store.openForm({ account, form: formOf(otherGatewayAddress) });
    store.openFlow(flowId);
    expect(store.getFlowState()).toMatchObject({
      form: undefined,
      openFlowId: flowId,
    });
  });
});

describe("flowStore in a second tab", function () {
  it("does not resume a flow that the first tab runs", async function () {
    const flowId = start(false);
    const firstTab = store;
    await vi.waitFor(async function () {
      const { held = [] } = await globalThis.navigator.locks.query();
      expect(held.map((lock) => lock.name)).toContain(
        `vetro:tx-flows:${flowId}`,
      );
    });
    await reload();
    await store.restoreFlows(walletsOf(account));
    expect(store.getFlowState().entries).toEqual([]);
    expect(firstTab.getFlowState().entries).toHaveLength(1);
  });
});

describe("flowStore after a reload", function () {
  // A reload ends the page, and with it the locks of its flows. In the test,
  // the store of the first page stays in memory, so it runs with no locks.
  beforeEach(function () {
    vi.stubGlobal("navigator", {});
  });

  afterEach(function () {
    vi.unstubAllGlobals();
  });

  it("adds the flow listeners to a resumed flow", async function () {
    start(false);
    pause(lastFlow(), { error: new Error("no"), status: "rejected" });
    await reload();
    vi.mocked(listenToFlow).mockClear();

    await store.restoreFlows(walletsOf(account));
    expect(listenToFlow).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ entry: store.getFlowState().entries[0] }),
    );
  });

  it("resumes a saved flow when the wallet is on another chain", async function () {
    const flowId = start(false);
    await reload();
    await store.restoreFlows(walletsOf(account, 43111));
    expect(store.getFlowState().entries.map((entry) => entry.flowId)).toEqual([
      flowId,
    ]);
  });

  const saveFlow = function ({
    path = [],
    snapshot,
    type,
  }: {
    path?: object[];
    snapshot: object;
    type: "earn.cancel-withdraw" | "earn.claim-all" | "earn.withdraw";
  }) {
    const { flowId } = store.startFlow({
      input: {} as never,
      meta: { type } as unknown as FlowMeta,
      open: false,
      publicClient: {} as Client,
      type,
      walletClient: { chain: { id: 1 } } as WalletClient,
    });
    const next = {
      ...createSnapshot({ flowId }),
      path,
      ...snapshot,
    } as FlowSnapshot;
    lastFlow().push(next, {
      from: "running",
      kind: "flow",
      to: next.status,
    });
    return flowId;
  };

  const requestVisit = (blockNumber: bigint) => ({
    key: "request#0",
    kind: "tx",
    state: { receipt: { blockNumber }, status: "succeeded" },
    stepId: "request",
  });

  const saveWaitingWithdraw = (requestId = 1n, path: object[] = []) =>
    saveFlow({
      path,
      snapshot: {
        current: "cooldown#0",
        results: { cooldown: { claimableAt: 1n, requestId } },
        status: "waiting",
      },
      type: "earn.withdraw",
    });

  const mockChain = function ({
    active,
    blockNumber = 100n,
  }: {
    active: () => Promise<bigint[]>;
    blockNumber?: bigint;
  }) {
    chainReads.getBlockNumber.mockReset().mockResolvedValue(blockNumber);
    chainReads.getActiveRequestIds.mockReset().mockImplementation(active);
  };

  const flowIds = () =>
    store.getFlowState().entries.map((entry) => entry.flowId);

  const readAddresses = () =>
    chainReads.getActiveRequestIds.mock.calls.map(
      ([, params]) => params.address,
    );

  it.each<[string, () => Promise<bigint[]>, boolean]>([
    [
      "removes a restored waiting withdrawal whose request is closed",
      () => Promise.resolve([2n]),
      true,
    ],
    [
      "keeps a restored waiting withdrawal whose request is open",
      () => Promise.resolve([1n, 2n]),
      false,
    ],
    [
      "keeps a restored waiting withdrawal when the chain read fails",
      () => Promise.reject(new Error("rpc")),
      false,
    ],
  ])("%s", async function (_, active, removed) {
    const flowId = saveWaitingWithdraw();
    await reload();
    mockChain({ active });

    await store.restoreFlows(walletsOf(account));

    const [[client]] = chainReads.getBlockNumber.mock.calls;
    expect(client.chain.id).toBe(1);
    expect(chainReads.getBlockNumber).toHaveBeenCalledExactlyOnceWith(client, {
      cacheTime: 0,
    });
    expect(chainReads.getActiveRequestIds).toHaveBeenCalledExactlyOnceWith(
      client,
      { account, address: gatewayAddress, blockNumber: 100n },
    );
    expect(flowIds()).toEqual(removed ? [] : [flowId]);
  });

  it.each<[bigint, boolean]>([
    [101n, false],
    [100n, true],
  ])(
    "removes a waiting withdrawal whose request block is %s only when the read saw that block (%s)",
    async function (requestBlock, removed) {
      const flowId = saveWaitingWithdraw(1n, [requestVisit(requestBlock)]);
      await reload();
      mockChain({ active: () => Promise.resolve([]) });

      await store.restoreFlows(walletsOf(account));

      expect(flowIds()).toEqual(removed ? [] : [flowId]);
    },
  );

  it("reads each staking vault one time for its flows", async function () {
    saveWaitingWithdraw(1n);
    saveWaitingWithdraw(2n);
    await reload();
    mockChain({ active: () => Promise.resolve([]) });

    await store.restoreFlows(walletsOf(account));

    expect(readAddresses()).toEqual([gatewayAddress]);
    expect(flowIds()).toEqual([]);
  });

  it("reads each chain of a vault with the client of that chain", async function () {
    const waitingOn = (chainId: number) =>
      saveFlow({
        snapshot: {
          chainId,
          current: "cooldown#0",
          results: { cooldown: { claimableAt: 1n, requestId: 1n } },
          status: "waiting",
        },
        type: "earn.withdraw",
      });
    waitingOn(1);
    waitingOn(43111);
    await reload();
    mockChain({ active: () => Promise.resolve([]) });

    await store.restoreFlows(walletsOf(account));

    expect(
      chainReads.getActiveRequestIds.mock.calls.map(
        ([client]) => client.chain.id,
      ),
    ).toEqual([1, 43111]);
    expect(flowIds()).toEqual([]);
  });

  it("reads only the vaults that a paused claim of all did not claim yet", async function () {
    saveFlow({
      path: [
        {
          key: "claim#0",
          kind: "tx",
          state: { status: "succeeded" },
          stepId: "claim",
        },
        {
          key: "claim#1",
          kind: "tx",
          state: { status: "failed" },
          stepId: "claim",
        },
      ],
      snapshot: {
        current: "claim#1",
        input: {
          withdrawals: [
            { address: otherGatewayAddress, requestIds: [5n] },
            { address: gatewayAddress, requestIds: [1n] },
          ],
        },
        retry: "resend",
        status: "paused",
      },
      type: "earn.claim-all",
    });
    await reload();
    mockChain({ active: () => Promise.resolve([]) });

    await store.restoreFlows(walletsOf(account));

    expect(readAddresses()).toEqual([gatewayAddress]);
    expect(flowIds()).toEqual([]);
  });

  it("removes a paused delete of a closed request", async function () {
    saveFlow({
      snapshot: {
        current: "cancel#0",
        input: { address: gatewayAddress, requestId: 1n },
        retry: "resend",
        status: "paused",
      },
      type: "earn.cancel-withdraw",
    });
    await reload();
    mockChain({ active: () => Promise.resolve([]) });

    await store.restoreFlows(walletsOf(account));

    expect(flowIds()).toEqual([]);
  });

  it("does not read for a paused flow with a lost transaction", async function () {
    const flowId = saveFlow({
      snapshot: {
        current: "cancel#0",
        input: { address: gatewayAddress, requestId: 1n },
        retry: "recheck",
        status: "paused",
      },
      type: "earn.cancel-withdraw",
    });
    await reload();
    mockChain({ active: () => Promise.resolve([]) });

    await store.restoreFlows(walletsOf(account));

    expect(chainReads.getActiveRequestIds).not.toHaveBeenCalled();
    expect(flowIds()).toEqual([flowId]);
  });

  it("keeps the open flow of a closed request", async function () {
    const flowId = saveWaitingWithdraw();
    store.openFlow(flowId);
    mockChain({ active: () => Promise.resolve([]) });

    await store.restoreFlows(walletsOf(account));

    expect(readAddresses()).toEqual([gatewayAddress]);
    expect(flowIds()).toEqual([flowId]);
  });

  it("keeps all flows of a request that a flow saw mined after the read block", async function () {
    const waiting = saveWaitingWithdraw(1n, [requestVisit(101n)]);
    const cancel = saveFlow({
      snapshot: {
        current: "cancel#0",
        input: { address: gatewayAddress, requestId: 1n },
        retry: "resend",
        status: "paused",
      },
      type: "earn.cancel-withdraw",
    });
    await reload();
    mockChain({ active: () => Promise.resolve([]) });

    await store.restoreFlows(walletsOf(account));

    expect(flowIds()).toEqual([waiting, cancel]);
  });

  it("does not save a flow that was removed", async function () {
    start(false);
    succeed(lastFlow());
    expect(store.getFlowState().entries).toEqual([]);
    await reload();
    await store.restoreFlows(walletsOf(account));
    expect(store.getFlowState().entries).toEqual([]);
  });
});
