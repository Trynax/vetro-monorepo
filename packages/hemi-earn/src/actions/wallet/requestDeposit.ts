import { isAddressValid } from "@vetro-protocol/core";
import { EventEmitter } from "events";
import { toPromiseEvent } from "to-promise-event";
import {
  type Address,
  type Client,
  type TransactionReceipt,
  type WalletClient,
  encodeFunctionData,
} from "viem";
import {
  getBalance,
  waitForTransactionReceipt,
  writeContract,
} from "viem/actions";
import { allowance, approve, balanceOf } from "viem-erc20/actions";

import { hemiEarnRouterAbi } from "../../abi/hemiEarnRouterAbi.ts";
import { hemiEarnRouterAddress } from "../../constants.ts";
import type { RequestDepositEvents } from "../../types.ts";
import { resolveApprovalAmount } from "../../utils.ts";
import { readRemoteMaxDeposit } from "../internal/readRemoteMaxDeposit.ts";
import { getAssetData } from "../public/getAssetData.ts";
import { quoteDeposit } from "../public/quoteDeposit.ts";

type RequestDepositParams = {
  address?: Address;
  amount: bigint;
  approvalAmount?: bigint;
  asset: Address;
  callbackFee: bigint;
  ethereumClient?: Client;
  // Authorized to call Agent.cancel on the remote chain; reverts if 0x0.
  operator: Address;
  receiver: Address;
  // Despite the name, the Agent enforces it on the pegged tokens the gateway mints, not on shares; 0n disables it.
  sharesOutMin: bigint;
};

const canRequestDeposit = async function ({
  address,
  amount,
  asset,
  ethereumClient,
  operator,
  receiver,
  walletClient,
}: {
  address: Address;
  amount: bigint;
  asset: Address;
  ethereumClient?: Client;
  operator: Address;
  receiver: Address;
  walletClient: WalletClient;
}): Promise<
  | { canDeposit: false; reason: string }
  | { canDeposit: true; remoteAsset: Address; remoteShare: Address }
> {
  if (!walletClient.chain) {
    return { canDeposit: false, reason: "chain is not defined on wallet" };
  }

  if (!walletClient.account) {
    return { canDeposit: false, reason: "account is not defined on wallet" };
  }

  if (typeof amount !== "bigint" || amount <= 0n) {
    return { canDeposit: false, reason: "invalid amount" };
  }

  if (!isAddressValid(address)) {
    return { canDeposit: false, reason: "invalid router address" };
  }

  if (!isAddressValid(asset)) {
    return { canDeposit: false, reason: "invalid asset" };
  }

  if (!isAddressValid(operator)) {
    return { canDeposit: false, reason: "invalid operator" };
  }

  if (!isAddressValid(receiver)) {
    return { canDeposit: false, reason: "invalid receiver" };
  }

  const { enabled, remoteAsset, remoteShare } = await getAssetData(
    walletClient,
    { address, asset },
  );

  if (!enabled) {
    return { canDeposit: false, reason: "asset is disabled" };
  }

  if (ethereumClient) {
    const remoteMaxDeposit = await readRemoteMaxDeposit({
      ethereumClient,
      remoteAsset,
      remoteShare,
    });

    if (amount > remoteMaxDeposit) {
      return {
        canDeposit: false,
        reason: "amount exceeds remote max deposit",
      };
    }
  }

  const tokenBalance = await balanceOf(walletClient, {
    account: walletClient.account.address,
    address: asset,
  });

  if (tokenBalance < amount) {
    return { canDeposit: false, reason: "insufficient balance" };
  }

  return { canDeposit: true, remoteAsset, remoteShare };
};

const runRequestDeposit = (
  walletClient: WalletClient,
  {
    address = hemiEarnRouterAddress,
    amount,
    approvalAmount,
    asset,
    callbackFee,
    ethereumClient,
    operator,
    receiver,
    sharesOutMin,
  }: RequestDepositParams,
) =>
  // eslint-disable-next-line complexity -- linear request workflow with branching event emissions
  async function (emitter: EventEmitter<RequestDepositEvents>) {
    try {
      const validation = await canRequestDeposit({
        address,
        amount,
        asset,
        ethereumClient,
        operator,
        receiver,
        walletClient,
      });

      if (!validation.canDeposit) {
        emitter.emit("deposit-failed-validation", validation.reason);
        return;
      }

      const account = walletClient.account!;
      const chain = walletClient.chain!;

      const quote = () =>
        quoteDeposit(walletClient, {
          address,
          asset,
          assets: amount,
          callbackFee,
        }).catch((error: Error) => error);

      emitter.emit("pre-quote");
      emitter.emit("check-allowance");
      const [initialFee, currentAllowance, nativeBalance] = await Promise.all([
        quote(),
        allowance(walletClient, {
          address: asset,
          owner: account.address,
          spender: address,
        }),
        getBalance(walletClient, { address: account.address }),
      ]);

      if (initialFee instanceof Error) {
        emitter.emit("quote-failed", initialFee);
        return;
      }
      emitter.emit("quote-succeeded", initialFee);

      if (nativeBalance < initialFee) {
        emitter.emit(
          "deposit-failed-validation",
          "insufficient balance for fee",
        );
        return;
      }

      let nativeFee = initialFee;

      if (currentAllowance < amount) {
        emitter.emit("pre-approve");

        const approvalHash = await approve(walletClient, {
          address: asset,
          amount: resolveApprovalAmount({ approvalAmount, required: amount }),
          spender: address,
        }).catch(function (error: Error) {
          emitter.emit("user-signing-approval-error", error);
        });

        if (!approvalHash) {
          return;
        }

        emitter.emit("user-signed-approval", approvalHash);

        const approvalReceipt = await waitForTransactionReceipt(walletClient, {
          hash: approvalHash,
        }).catch(function (error: Error) {
          emitter.emit("deposit-failed", error);
        });

        if (!approvalReceipt) {
          return;
        }

        if (approvalReceipt.status === "reverted") {
          emitter.emit("approve-transaction-reverted", approvalReceipt);
          return;
        }

        emitter.emit("approve-transaction-succeeded", approvalReceipt);

        // The gateway cap can change while waiting for approval.
        if (ethereumClient) {
          const remoteMaxDeposit = await readRemoteMaxDeposit({
            ethereumClient,
            remoteAsset: validation.remoteAsset,
            remoteShare: validation.remoteShare,
          });
          if (amount > remoteMaxDeposit) {
            emitter.emit(
              "deposit-failed-validation",
              "amount exceeds remote max deposit",
            );
            return;
          }
        }

        // The approval wait has no upper bound, so the LayerZero fee may have moved.
        emitter.emit("pre-quote");
        const refreshedFee = await quote();
        if (refreshedFee instanceof Error) {
          emitter.emit("quote-failed", refreshedFee);
          return;
        }
        emitter.emit("quote-succeeded", refreshedFee);

        // The approval cost gas, so the balance that passed the first check may no longer cover the fee.
        const refreshedBalance = await getBalance(walletClient, {
          address: account.address,
        });
        if (refreshedBalance < refreshedFee) {
          emitter.emit(
            "deposit-failed-validation",
            "insufficient balance for fee",
          );
          return;
        }

        nativeFee = refreshedFee;
      }

      emitter.emit("pre-deposit");

      const depositHash = await writeContract(walletClient, {
        abi: hemiEarnRouterAbi,
        account,
        address,
        args: [
          asset,
          amount,
          sharesOutMin,
          receiver,
          operator,
          true,
          callbackFee,
        ],
        chain,
        functionName: "requestDeposit",
        value: nativeFee,
      }).catch(function (error: Error) {
        emitter.emit("user-signing-deposit-error", error);
      });

      if (!depositHash) {
        return;
      }

      emitter.emit("user-signed-deposit", depositHash);

      const depositReceipt = await waitForTransactionReceipt(walletClient, {
        hash: depositHash,
      }).catch(function (error: Error) {
        emitter.emit("deposit-failed", error);
      });

      if (!depositReceipt) {
        return;
      }

      const depositEventMap: Record<
        TransactionReceipt["status"],
        keyof RequestDepositEvents
      > = {
        reverted: "deposit-transaction-reverted",
        success: "deposit-transaction-succeeded",
      };

      emitter.emit(depositEventMap[depositReceipt.status], depositReceipt);
    } catch (error) {
      emitter.emit("unexpected-error", error as Error);
    } finally {
      emitter.emit("deposit-settled");
    }
  };

export const requestDeposit = (...args: Parameters<typeof runRequestDeposit>) =>
  toPromiseEvent<RequestDepositEvents>(runRequestDeposit(...args));

export const encodeRequestDeposit = ({
  amount,
  asset,
  automatic = true,
  callbackFee,
  operator,
  receiver,
  sharesOutMin,
}: Omit<
  RequestDepositParams,
  "address" | "approvalAmount" | "ethereumClient"
> & {
  automatic?: boolean;
}) =>
  encodeFunctionData({
    abi: hemiEarnRouterAbi,
    args: [
      asset,
      amount,
      sharesOutMin,
      receiver,
      operator,
      automatic,
      callbackFee,
    ],
    functionName: "requestDeposit",
  });
