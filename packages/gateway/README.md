# @vetro-protocol/gateway

Vetro Protocol gateway actions for viem clients. Mints pegged tokens (VUSD, vetBTC) from whitelisted underlying assets and handles redemptions back out.

## Installation

```sh
pnpm add @vetro-protocol/gateway viem
```

The example below also uses `viem-erc20` for the allowance and the approval. Install it if you need these steps.

## Overview

- Two gateways ship by default — the VUSD gateway and the vetBTC gateway — exported as `gateways` (with `address` + `pegBaseSymbol`) and `gatewayAddresses` (just the addresses).
- `deposit` mints the pegged token: it calls `deposit(tokenIn, amountIn, minPeggedTokenOut, receiver)` on the gateway.
- Redemptions follow the gateway's two-step flow: `requestRedeem` opens a request, `redeem` finalises the request once the optional withdrawal delay has elapsed (or immediately if the caller is on the instant-redeem whitelist), and `cancelRedeemRequest` aborts an open request.
- Each wallet action validates its params, sends one transaction and returns the hash. The caller does the allowance check and the approval, the on-chain checks with `checkDeposit`, `checkRedeem`, `checkRequestRedeem` and `checkCancelRedeemRequest`, and the wait for the receipt. A flow runner such as `@vetro-protocol/tx-flow` can do these steps.
- Read actions cover everything a UI needs to drive these flows: previews, fee getters, request lookup, treasury / pegged-token addresses, and withdrawal-delay configuration.

## Usage

```ts
import { gateways } from "@vetro-protocol/gateway";
import { deposit, previewDeposit } from "@vetro-protocol/gateway/actions";
import { createPublicClient, createWalletClient, custom, http } from "viem";
import { waitForTransactionReceipt } from "viem/actions";
import { mainnet } from "viem/chains";
import { allowance, approve } from "viem-erc20/actions";

const publicClient = createPublicClient({ chain: mainnet, transport: http() });
const walletClient = createWalletClient({
  account: "0x...",
  chain: mainnet,
  transport: custom(window.ethereum),
});

const vusdGateway = gateways[0]; // VUSD gateway
const tokenIn = "0x..."; // USDC address
const amountIn = 1_000_000n; // 1 USDC (6 decimals)

// 1. Quote how much VUSD the deposit mints, and keep a 0.5% slippage.
const expectedOut = await previewDeposit(publicClient, {
  address: vusdGateway.address,
  amountIn,
  tokenIn,
});
const minPeggedTokenOut = (expectedOut * 995n) / 1000n;

// 2. Approve the gateway when the allowance is not enough.
const current = await allowance(publicClient, {
  address: tokenIn,
  owner: walletClient.account.address,
  spender: vusdGateway.address,
});
if (current < amountIn) {
  const approveHash = await approve(walletClient, {
    address: tokenIn,
    amount: amountIn,
    spender: vusdGateway.address,
  });
  await waitForTransactionReceipt(publicClient, { hash: approveHash });
}

// 3. Deposit, then wait for the receipt.
const hash = await deposit(walletClient, {
  address: vusdGateway.address,
  amountIn,
  minPeggedTokenOut,
  receiver: walletClient.account.address,
  tokenIn,
});
const receipt = await waitForTransactionReceipt(publicClient, { hash });
```

The same actions are also available via `.extend()` factories (`gatewayPublicActions()`, `gatewayWalletActions()`) for callers who prefer viem's extension pattern.

## API

- Public actions (reads), exported from `/actions`. In every one, `address` is the gateway, except in `getGateway`:
  - `getGateway(client, { address })` — the gateway set on a pegged token. `address` is the pegged token.
  - `getMaxDeposit(client, { address, tokenIn })` — maximum deposit for `tokenIn`, bounded by the remaining deposit cap, vault capacity, and mint limit.
  - `getMaxMint(client, { address })` — maximum amount of pegged token that can still be minted.
  - `getMaxWithdraw(client, { address, tokenOut })` — maximum amount of `tokenOut` that can be withdrawn.
  - `getMintFee(client, { address, token })` / `getRedeemFee(client, { address, token })` — current fee for `token`.
  - `getPeggedToken(client, { address })` — pegged-token address minted by the gateway.
  - `getRedeemRequest(client, { address, user })` — `user`'s open redeem request, as the tuple `[amountLocked, claimableAt]`.
  - `getTreasury(client, { address })` — treasury address backing the gateway.
  - `getWithdrawalDelay(client, { address })` / `getWithdrawalDelayEnabled(client, { address })` — delay configuration.
  - `isInstantRedeemWhitelisted(client, { account, address })` — whether `account` can bypass the delay.
  - `previewDeposit(client, { address, amountIn, tokenIn })` — expected pegged-token output for a deposit.
  - `previewRedeem(client, { address, peggedTokenIn, tokenOut })` — expected underlying output for a redeem.
  - `previewWithdraw(client, { address, amountOut, tokenOut })` — pegged-token input required to withdraw an exact `amountOut` of the underlying (inverse of `previewRedeem`, with `redeemFee` applied on-chain).
- Wallet actions (writes), exported from `/actions`. Each one validates its params, throws with the reason when they are not valid or when the client has no account or chain, sends one transaction with `writeContract` and returns the hash:
  - `deposit(client, { address, amountIn, minPeggedTokenOut, receiver, tokenIn })`
  - `redeem(client, { address, minAmountOut, peggedTokenIn, receiver, tokenOut })`
  - `requestRedeem(client, { address, peggedTokenAmount })`
  - `cancelRedeemRequest(client, { address })`
- Validators, exported from `/actions`: `validateDeposit(params)`, `validateRedeem(params)`, `validateRequestRedeem(params)`, `validateCancelRedeemRequest(params)`. Each one takes the params of its action and returns the reason string, or `undefined` when the params are valid.
- On-chain checks, exported from `/actions`. Each one takes a public client and the params of its action. It runs the validator of the action first, and reads the chain only when the params are valid. It returns the reason string, or `undefined` when the action can be sent:
  - `checkDeposit(client, params)` — the Treasury's `depositActive` flag for `tokenIn`, `amountIn` against `getMaxDeposit`, and `previewDeposit` against `getMaxMint`.
  - `checkRedeem(client, { account, ...params })` — the Treasury's `withdrawActive` flag for `tokenOut`, and `minAmountOut` against `getMaxWithdraw`. It also checks that `account` can redeem `peggedTokenIn`, as the gateway does: with `withdrawalDelayEnabled` on and `account` not on the instant-redeem whitelist, `account` needs a claimable redeem request for at least `peggedTokenIn`. The request is claimable when `claimableAt` is at or before the later of the latest block's timestamp and the local clock, because the redeem is included in a later block. It also takes `account`, because the action reads it from the wallet client.
  - `checkRequestRedeem(client, params)` — the gateway's `withdrawalDelayEnabled` flag. The gateway accepts a request only when the delay is enabled.
  - `checkCancelRedeemRequest(client, { account, address })` — `account` has an open redeem request (`getRedeemRequest`). It also takes `account`, because the action reads it from the wallet client.
- Calldata encoders, exported from `/actions`: each returns the calldata of one write without sending anything, so a caller can sign and broadcast it elsewhere, or batch it into a multicall. They do not approve anything.
  - `encodeCancelRedeemRequest()` — `cancelRedeemRequest()`.
  - `encodeDeposit({ amountIn, minPeggedTokenOut, receiver, tokenIn })` — `deposit(tokenIn, amountIn, minPeggedTokenOut, receiver)`.
  - `encodeRedeem({ minAmountOut, peggedTokenIn, receiver, tokenOut })` — `redeem(tokenOut, peggedTokenIn, minAmountOut, receiver)`.
  - `encodeRequestRedeem({ peggedTokenAmount })` — `requestRedeem(peggedTokenAmount)`.
- `gatewayPublicActions()` / `gatewayWalletActions()` — viem extension factories that wire the same actions onto a client via `.extend()`.
- `gatewayAbi` — the minimal ABI subset used by the package.
- Constants: `gateways`, `gatewayAddresses`.
- Types: `Gateway` and `CancelRedeemRequestParams`. The `./actions` subpath also exports `DepositParams`, `RedeemParams` and `RequestRedeemParams`.
