import {
  checkClaimWithdrawBatch,
  claimWithdrawBatch,
  validateClaimWithdrawBatch,
} from "@vetro-protocol/earn/actions";
import { defineFlow, type StepContext } from "@vetro-protocol/tx-flow";
import type { Address } from "viem";

type EarnClaimAllInput = {
  receiver: Address;
  withdrawals: { address: Address; requestIds: bigint[] }[];
};

const getWithdrawal = function (input: EarnClaimAllInput, visit: number) {
  const withdrawal = input.withdrawals[visit];
  if (!withdrawal) {
    throw new Error(`The flow has no withdrawal ${visit}`);
  }
  return withdrawal;
};

const assertCanClaim = async function ({
  account,
  chainId,
  input,
  publicClients,
  visit,
}: StepContext<EarnClaimAllInput>) {
  const reason = await checkClaimWithdrawBatch(publicClients[chainId], {
    account,
    receiver: input.receiver,
    ...getWithdrawal(input, visit),
  });
  if (reason) {
    throw new Error(reason);
  }
};

const validate = (input: EarnClaimAllInput) =>
  input.withdrawals.length === 0
    ? "Withdrawals cannot be empty"
    : input.withdrawals
        .map((withdrawal) =>
          validateClaimWithdrawBatch({
            receiver: input.receiver,
            ...withdrawal,
          }),
        )
        .find((reason) => reason !== undefined);

export const earnClaimAllFlow = defineFlow({
  initial: "claim",
  steps: {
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
  },
  type: "earn.claim-all",
  validate,
});
