# @vetro-protocol/earn

Vetro Protocol staking-vault actions for viem clients. Wraps the `sVUSD` and `sVetBTC` ERC-4626 vaults with their deposit, cooldown, and withdraw flows.

## Installation

```sh
pnpm add @vetro-protocol/earn viem
```

The example below also uses `viem-erc20` for the allowance and the approval. Install it if you need these steps.

## Overview

- Targets the two whitelisted staking vaults — `sVUSD` and `sVetBTC` — exported as `sVusdAddress`, `sVetBtcAddress`, and the combined `stakingVaultAddresses` list.
- `deposit` stakes the pegged token. The caller approves the pegged token first.
- `withdraw` withdraws the pegged token at once. The vault accepts it only when the cooldown is disabled or the owner is on the instant-withdraw whitelist.
- Withdrawals with a cooldown have more steps: `requestRedeem` / `requestWithdraw` opens a withdraw request, `claimWithdraw` / `claimWithdrawBatch` claims it when the cooldown ends, and `cancelWithdraw` cancels an open request and puts the funds back to staked.
- Read actions return the vault state and the withdraw requests of an account.

## Usage

```ts
import { sVusdAddress } from "@vetro-protocol/earn";
import { deposit } from "@vetro-protocol/earn/actions";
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

const vusd = "0x..."; // the pegged token of sVUSD
const assets = 1_000_000_000_000_000_000n; // 1 VUSD (18 decimals)

// 1. Approve the staking vault when the allowance is not enough.
const current = await allowance(publicClient, {
  address: vusd,
  owner: walletClient.account.address,
  spender: sVusdAddress,
});
if (current < assets) {
  const approveHash = await approve(walletClient, {
    address: vusd,
    amount: assets,
    spender: sVusdAddress,
  });
  await waitForTransactionReceipt(publicClient, { hash: approveHash });
}

// 2. Stake, then wait for the receipt.
const hash = await deposit(walletClient, {
  address: sVusdAddress,
  assets,
  receiver: walletClient.account.address,
});
await waitForTransactionReceipt(publicClient, { hash });
```

The same actions are also available via `.extend()` factories (`earnPublicActions()`, `earnWalletActions()`) for callers who prefer viem's extension pattern.

## API

- Public actions (reads), exported from `/actions`. `address` is the staking vault, except in `getPeriodFinish` and `getRewardRate`, where it is the vault's yield distributor:
  - `getActiveRequestIds(client, { account, address, blockNumber? })` — open withdraw request IDs for `account`. Pass `blockNumber` to read at that block. Without it, the action reads the latest block.
  - `getClaimableRequests(client, { account, address })` — the claimable requests of `account`, as the tuple `[requestIds, assets]` of two parallel arrays.
  - `getCooldownDuration(client, { address })` — cooldown length in seconds.
  - `getCooldownEnabled(client, { address })` — whether the cooldown is enforced.
  - `getInstantWithdrawWhitelist(client, { account, address })` — whether `account` is allowed to bypass the cooldown.
  - `getPendingRequests(client, { account, address })` — the pending requests of `account`, as the tuple `[requestIds, assets, claimableAt]` of three parallel arrays.
  - `getPeriodFinish(client, { address })` — timestamp, in seconds, at which the current yield drip ends.
  - `getRequestDetails(client, { address, requestId })` — details for a specific request ID.
  - `getRewardRate(client, { address })` — WAD-scaled amount of yield dripped per second into the vault.
  - `getTotalAssetsInCooldown(client, { address })` — assets locked across all pending requests.
  - `getYieldDistributor(client, { address })` — address of the vault's yield distributor.
- Wallet actions (writes), exported from `/actions`. In every one, `address` is the staking vault. Each one returns the transaction hash, and throws when its params are not valid or when the client has no account or chain:
  - `deposit(client, { address, assets, receiver })`.
  - `withdraw(client, { address, assets, owner, receiver })`.
  - `requestRedeem(client, { address, owner, shares })`.
  - `requestWithdraw(client, { address, assets, owner })`.
  - `claimWithdraw(client, { address, receiver, requestId })`.
  - `claimWithdrawBatch(client, { address, receiver, requestIds })`.
  - `cancelWithdraw(client, { address, requestId })`.
- Validators, exported from `/actions`: `validateDeposit(params)`, `validateWithdraw(params)`, `validateRequestRedeem(params)`, `validateRequestWithdraw(params)`, `validateClaimWithdraw(params)`, `validateClaimWithdrawBatch(params)`, `validateCancelWithdraw(params)`. Each one returns the reason the params are not valid, or `undefined`.
- On-chain checks, exported from `/actions`. Each one returns the reason the action would fail, or `undefined`:
  - `checkWithdraw(client, params)` — with `cooldownEnabled` on, `owner` must be on the instant-withdraw whitelist.
  - `checkRequestRedeem(client, params)` / `checkRequestWithdraw(client, params)` — the vault accepts a request only when `cooldownEnabled` is on.
  - `checkClaimWithdraw(client, { account, ...params })` — the request is open, `account` is its owner, and the cooldown has ended.
  - `checkClaimWithdrawBatch(client, { account, ...params })` — the same checks for each request ID. It returns the first reason.
  - `checkCancelWithdraw(client, { account, ...params })` — the request is open and `account` is its owner.
- Calldata encoders, exported from `/actions`: each returns the calldata of one write without sending it.
  - `encodeCancelWithdraw({ requestId })` — `cancelWithdraw(requestId)`.
  - `encodeClaimWithdraw({ receiver, requestId })` — `claimWithdraw(requestId, receiver)`.
  - `encodeClaimWithdrawBatch({ receiver, requestIds })` — `claimWithdrawBatch(requestIds, receiver)`.
  - `encodeDeposit({ assets, receiver })` — `deposit(assets, receiver)`.
  - `encodeRedeem({ owner, receiver, shares })` — `redeem(shares, receiver, owner)`.
  - `encodeRequestRedeem({ owner, shares })` — `requestRedeem(shares, owner)`.
  - `encodeRequestWithdraw({ assets, owner })` — `requestWithdraw(assets, owner)`.
  - `encodeWithdraw({ assets, owner, receiver })` — `withdraw(assets, receiver, owner)`.
- `earnPublicActions()` / `earnWalletActions()` — viem extension factories that wire the same actions onto a client via `.extend()`.
- `stakingVaultAbi` — the minimal ABI subset used by the package.
- Constants: `sVusdAddress`, `sVetBtcAddress`, `stakingVaultAddresses`.
- Types: `CooldownRequest`. The `./actions` subpath also exports the params type of each wallet action, such as `DepositParams` and `WithdrawParams`.
