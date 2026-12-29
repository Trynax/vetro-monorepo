# @vetro-protocol/bridge

LayerZero V2 OFT/OFTAdapter bridge actions for viem clients. Generic — works with any pair of tokens that have OFT contracts deployed on the supported chains.

## Installation

```sh
pnpm add @vetro-protocol/bridge viem
```

The example below also uses `viem-erc20` for the allowance and the approval. Install it if you need these steps.

## Overview

- Works with both pure OFT contracts and OFTAdapter contracts.
- `send` sends one OFT `send` transaction and returns the hash. The fee refund goes to the wallet account.
- The caller approves the token when `approvalRequired()` is `true`, and quotes the fee with `quoteSend` after any approval.
- `minAmount` is required. Amounts lose the dust below the shared decimals of the OFT: use `amountReceived` of `quoteOft` for what the recipient gets.
- Caller owns chain/contract addressing; the package only knows the `chainId → LayerZero EID` mapping (see the table below).

Supported chains (chainId → LayerZero EID):

| Chain            | chainId | EID   |
| ---------------- | ------- | ----- |
| Ethereum mainnet | 1       | 30101 |
| Optimism         | 10      | 30111 |
| BSC              | 56      | 30102 |
| Base             | 8453    | 30184 |
| Arbitrum         | 42161   | 30110 |
| Hemi             | 43111   | 30329 |

## Usage

```ts
import {
  approvalRequired,
  checkSend,
  quoteOft,
  quoteSend,
  send,
  token,
} from "@vetro-protocol/bridge/actions";
import { createPublicClient, createWalletClient, custom, http } from "viem";
import { waitForTransactionReceipt } from "viem/actions";
import { hemi, mainnet } from "viem/chains";
import { allowance, approve } from "viem-erc20/actions";

const publicClient = createPublicClient({ chain: mainnet, transport: http() });
const walletClient = createWalletClient({
  account: "0x...",
  chain: mainnet,
  transport: custom(window.ethereum),
});

const amount = 1_000_000_000_000_000_000n;
const destinationChainId = hemi.id;
const oftAddress = "0xFc8Acf5ef1E8839Ec94151740CfEd95D7E579Afb";
const recipient = walletClient.account.address;

// 1. Quote the amounts, and check the send.
const { amountReceived, amountSent } = await quoteOft(publicClient, {
  address: oftAddress,
  amount,
  destinationChainId,
});
const params = {
  address: oftAddress,
  amount,
  destinationChainId,
  minAmount: amountReceived,
  recipient,
};
const reason = await checkSend(publicClient, params);
if (reason) {
  throw new Error(reason);
}

// 2. Approve when the OFTAdapter needs an allowance.
if (await approvalRequired(publicClient, { oftAddress })) {
  const tokenAddress = await token(publicClient, { oftAddress });
  const current = await allowance(publicClient, {
    address: tokenAddress,
    owner: recipient,
    spender: oftAddress,
  });
  if (current < amountSent) {
    const approveHash = await approve(walletClient, {
      address: tokenAddress,
      amount: amountSent,
      spender: oftAddress,
    });
    await waitForTransactionReceipt(publicClient, { hash: approveHash });
  }
}

// 3. Quote the fee after any approval, then send.
const fee = await quoteSend(publicClient, {
  amount,
  destinationChainId,
  minAmount: amountReceived,
  oftAddress,
  recipient,
});
const hash = await send(walletClient, { ...params, fee });
const receipt = await waitForTransactionReceipt(publicClient, { hash });
```

The same actions are also available via `.extend()` factories (`bridgePublicActions()`, `bridgeWalletActions()`) for callers who prefer viem's extension pattern.

## Events

- `OFTSent(guid, dstEid, fromAddress, amountSentLD, amountReceivedLD)`: in the receipt of the send, on the source chain.

## API

- Public actions (reads), exported from `/actions`:
  - `quoteOft(client, { address, amount, destinationChainId })` — the amounts a send moves, as `{ amountReceived, amountSent }`.
  - `quoteSend(client, { amount, destinationChainId, minAmount, oftAddress, recipient })` — the LayerZero messaging fee, as `{ lzTokenFee, nativeFee }`. Throws `SlippageExceeded` when `minAmount` is above the received amount.
  - `approvalRequired(client, { oftAddress })` — whether the OFT/OFTAdapter needs an allowance.
  - `token(client, { oftAddress })` — the underlying ERC20 of an OFTAdapter.
- Wallet action (write), exported from `/actions`: `send(client, { address, amount, destinationChainId, fee, minAmount, recipient })` — returns the hash. `address` is the OFT or the OFTAdapter. Throws when the params are not valid; a LayerZero token fee is not supported.
- `validateSend(params)` — the reason the params of `send` (without `fee`) are not valid, or `undefined`.
- `checkSend(client, params)` — the reason the send cannot go (invalid params, no chain on the client, same source and destination chain, received amount below `minAmount`), or `undefined`.
- `encodeSend({ amount, destinationChainId, fee, minAmount, recipient, refundAddress })` — the calldata of `send`.
- `bridgePublicActions()` / `bridgeWalletActions()` — viem extension factories for the same actions.
- `oftAbi` — the ABI subset the package uses.
- Types: `MessagingFee` and `SendParams`.
