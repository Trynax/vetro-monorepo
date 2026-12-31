import {
  deposit,
  type DepositParams,
  validateDeposit,
} from "@vetro-protocol/earn/actions";
import { defineFlow } from "@vetro-protocol/tx-flow";
import type { Address } from "viem";

import { approveStep } from "./approveStep";

type EarnDepositInput = DepositParams & {
  approveAmount: bigint;
  peggedToken: Address;
};

const approvePeggedToken = approveStep((input: EarnDepositInput) => ({
  amount: input.assets,
  approveAmount: input.approveAmount,
  spender: input.address,
  token: input.peggedToken,
}));

const validate = (input: EarnDepositInput) =>
  validateDeposit(input) ??
  (input.approveAmount < input.assets
    ? "Approve amount must be greater than or equal to amount"
    : undefined);

export const earnDepositFlow = defineFlow({
  initial: "stake-approve",
  steps: {
    stake: {
      kind: "tx",
      send: ({ input, walletClient }) =>
        deposit(walletClient, {
          address: input.address,
          assets: input.assets,
          receiver: input.receiver,
        }),
    },
    "stake-approve": {
      ...approvePeggedToken,
      next: "stake",
    },
  },
  type: "earn.deposit",
  validate,
});
