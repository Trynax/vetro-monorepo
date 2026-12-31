# Transaction flows

A flow runs a sequence of transactions with `@vetro-protocol/tx-flow`. Read the package README for the step API (`before`, `skip`, `send`, `next`, gates).

This guide assumes that the package write actions exist. Each one returns the hash, and a `check*` action reads the on-chain flags.

## Files to add or change

`gateway.deposit` (approve → mint → optional stake) is the reference.

| #   | File                                                        | What                                                                                                                                                               |
| --- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | `src/flows/<name>.ts`                                       | The definition: `defineFlow` with the steps and a unique `type`. Approve steps use `approveStep.ts`.                                                               |
| 2   | `src/flows/meta.ts`                                         | The meta type (UI data for the drawer), the `Entry` type, the unions.                                                                                              |
| 3   | `src/flows/definitions.ts`                                  | Add the definition to `definitions`. `withGeoRestriction` wraps each one.                                                                                          |
| 4   | `src/flows/effects/<name>.ts`, `src/flows/effects/index.ts` | Cache updates and query invalidations. Add the listeners to `listenersByType`.                                                                                     |
| 5   | A drawer or modal, `src/components/flows/flowHost.tsx`      | The UI of the running flow. Add an `isEntryOf` branch in `HostedFlow`, or in `HostedEarnFlow` for an Earn flow. Its status function goes in `src/flows/status.ts`. |
| 6   | The form                                                    | Start the flow with `useStartFlow(type)`.                                                                                                                          |
| 7   | Tests                                                       | `test/flows/quotes.test.ts` for the `before` hooks, `e2e/flows.spec.ts` for close, reopen, reload and Retry.                                                       |

## 1. Definition (`src/flows/gatewayDeposit.ts`)

```ts
type Ctx = StepContext<GatewayDepositInput>; // a typed `before` gives its data type to `send`

export const gatewayDepositFlow = defineFlow({
  initial: "approve",
  steps: {
    approve: {
      ...approveTokenIn,
      before: checkAndReadAllowance, // (ctx: Ctx) => checkDeposit, then the allowance
      next: "deposit",
    },
    deposit: {
      before: quoteDeposit, // (ctx: Ctx) => checkDeposit, then { minPeggedTokenOut, preview }
      kind: "tx",
      next: ({ input }) => (input.stake ? "stake-approve" : "done"),
      send: ({ input, walletClient }, { minPeggedTokenOut }) =>
        deposit(walletClient, {
          address: input.address,
          amountIn: input.amountIn,
          minPeggedTokenOut,
          receiver: input.receiver,
          tokenIn: input.tokenIn,
        }),
    },
    // "stake-approve", "stake"
  },
  type: "gateway.deposit",
  validate,
});
```

A step can run more than one time. Its `next` returns its own id, and the context gives the number of the run in `visit` (from 0). A retry keeps the same `visit`. `earn.claim-all` (`src/flows/earnClaimAll.ts`) claims one staking vault in each run of its `claim` step:

```ts
claim: {
  before: assertCanClaim,
  kind: "tx",
  next: ({ input, visit }) =>
    visit + 1 < input.withdrawals.length ? "claim" : "done",
  send: ({ input, visit, walletClient }) =>
    claimWithdrawBatch(walletClient, {
      receiver: input.receiver,
      ...getWithdrawal(input, visit),
    }),
},
```

Each run emits the events of the step again. The effects find the visit of a receipt with `findReceiptVisitNumber`, and the status functions read the number of each visit with `getVisitNumber` (both in `src/flows/status.ts`).

A step with a min-out quotes again on a resend (`resendCount > 0`). Its `before` returns the new `preview` next to the min-out, and `undefined` on the first attempt, which uses the quote of the form. The drawer shows the received amount once the step succeeded (`getReceivedOutput` in `src/flows/status.ts`), else `snapshot.results.<step>.preview`, else the amount in the meta. So the drawer always shows the quote that the transaction used.

## 2. Meta (`src/flows/meta.ts`)

```ts
type DepositMeta = {
  fromToken: TokenWithGateway;
  tracked: TrackedSteps;
  type: "gateway.deposit";
  // ...
};
export type DepositEntry = Entry<typeof gatewayDepositFlow, DepositMeta>;
// Add DepositMeta to FlowMeta and DepositEntry to FlowEntry.
```

`tracked` lists the steps that go to the activity list, with an optional toast. Their texts need translation keys. The first item is also the row of the flow in the wallet drawer. For `earn.withdraw`, the row shows the item of the current step.

## 4. Effects (`src/flows/effects/deposit.ts`)

The store adds the listeners to each flow that it starts or resumes after a reload. The event names come from the step ids.

```ts
export const depositListeners = function ({
  emitter,
  ...params
}: FlowListenerParams<DepositEntry>) {
  // setQueryData after the mint transaction
  emitter.on("deposit-transaction-succeeded", (receipt) =>
    applyMint({ ...params, receipt }),
  );
  // invalidateQueries when the flow succeeds, pauses or is abandoned
  onFlowSettled(emitter, () => invalidateMint(params));
};
```

## 6. Start (`src/components/swapForm/deposit.tsx`)

```ts
const { mutate: runFlow } = useStartFlow("gateway.deposit");

runFlow({
  input, // the input of the definition
  meta: { /* DepositMeta */ type: "gateway.deposit" },
  onEvents: (emitter) => emitter.on("deposit-transaction-succeeded", onReset),
  publicClient,
  replaces: isSwapEntry, // abandons a paused swap flow of the account that has no on-chain progress
  walletClient,
});
```

The mutation resolves when the flow succeeds or reaches a gate. It rejects when the flow pauses, is abandoned or is removed. The store opens the drawer, and the drawer retries with `useFlowCommand()`.

A Swap flow also goes in `isSwapEntry` (`src/components/swapForm/useSwapInProgress.ts`). A running Swap flow blocks the Swap form.

An Earn form flow goes in `isEarnEntry` (`src/pages/earn/hooks/useStakeInProgress.ts`). A running flow of a staking vault blocks the stake form of that staking vault. A claim does not block it.

## A flow that a form opens first

The claim and the cancel of the redeem queue, and the delete of an exit ticket, open their UI before the flow exists. Such a flow also changes:

- `FlowForm` in `src/flows/meta.ts`.
- `OpenForm` in `src/components/flows/flowHost.tsx`.
- `openForm` (`src/stores/flowStore.ts`), called from the row that opens it.
- `findFormFlow` in `src/flows/rules.ts`, which binds the form to a running flow. It also binds a paused `earn.cancel-withdraw` flow, so the delete form shows Retry and does not start a second cancel.

## A flow with a gate

`earn.withdraw` (`src/flows/earnWithdraw.ts`) is the reference. The input holds the mode that the form saw (`instant` or `queued`), and the `before` of the `request` and `withdraw` steps reads it on-chain again. A changed mode pauses the flow, so a click on "Withdraw" never becomes a cooldown request.

```text
request (skipped unless queued) ─┬─ instant → withdraw
                                 ├─ queued  → cooldown (gate) → claim
                                 └─ claim   → claim
```

- The gate `before` reads its data from `ctx.receipts`. Find an event by the contract, the owner and the amount of the input: the receipt of a smart wallet can hold other events.
- At the gate, the flow is `waiting`. It is not active: the counter and `replaces` do not see it. The wallet drawer shows it as a row (`useWaitingFlows`), and the row updates when the claimable time passes.
- The UI sends `continue` with `useFlowCommand("continue")` only when the claimable time has passed on the local clock. The `before` of the next step checks the request again. There is no way back to the gate: an early `continue` pauses the flow.
- With no saved flow (another device, a dismissed flow), the UI starts at a later step: `startFlow({ from: "claim", input })`. The input then has the `claim` mode and holds what the gate gives. The input type is a union on `mode`: an input with the `claim` mode needs a `requestId`. The type does not bind `from` to `mode`. A claim input that starts at `request` skips to `claim`, and a queued input that starts at `claim` pauses.
- `hasOnChainProgress` counts only the visits after the last completed gate. A close abandons a claim that the user rejected, and the ticket can start the claim again.
- A waiting or paused flow whose request was closed outside of it can never continue: an `earn.withdraw` of the request, an `earn.claim-all` whose vaults that are not claimed yet include the request, or an `earn.cancel-withdraw` of the request. `removeClosedWithdrawals` removes these flows, with three exceptions:
  - A running flow is kept, because it can be the flow that closed the request.
  - A paused flow with a lost transaction (`retry: "recheck"`) is kept, because its Retry can find the transaction.
  - The open flow is kept until its drawer closes, so it can show its error. An open delete form of a closed request closes. A close keeps a flow with on-chain progress, such as a paused `earn.claim-all` with a claimed vault. The next restore removes it.
- Two places call `removeClosedWithdrawals`: the effects of the flows that close a request, and `restoreFlows`. After the restore, on any page, `restoreFlows` reads `getActiveRequestIds` one time for each chain and staking vault of the flows that it can remove. It uses the public client of the chain of the flow, and it reads at a block number that it gets with no cache. It removes the flows of the requests that are not active. If a flow holds the request receipt in a later block than the read, it keeps all the flows of that request. Only the flow that sent the request has its receipt: a cancel or a claim-all flow alone has no such guard. If the read fails, or the app has no client for the chain, it removes nothing.
- The removal abandons the flow. So the effects of `earn.withdraw`, `earn.cancel-withdraw` and `earn.claim-all` refetch the caches that the API indexes (exit tickets, cost basis) only on `flow-paused`, `flow-succeeded` and `flow-waiting` (`onAttemptSent`): a refetch could undo the patch of the flow that closed the request. They refetch the chain reads (balances, staked balance, withdraw mode) also on `flow-abandoned`, because an abandoned flow can have sent a transaction. If a user abandons a resumed flow whose transaction was sent with no known hash, the API caches stay old until their next refetch (the exit tickets poll, the cost basis on focus or mount).
