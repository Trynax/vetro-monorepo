import {
  cancelWithdraw,
  type CancelWithdrawParams,
  checkCancelWithdraw,
  validateCancelWithdraw,
} from "@vetro-protocol/earn/actions";
import { defineFlow, type StepContext } from "@vetro-protocol/tx-flow";

const assertHasRequest = async function ({
  account,
  chainId,
  input,
  publicClients,
}: StepContext<CancelWithdrawParams>) {
  const reason = await checkCancelWithdraw(publicClients[chainId], {
    account,
    address: input.address,
    requestId: input.requestId,
  });
  if (reason) {
    throw new Error(reason);
  }
};

export const earnCancelWithdrawFlow = defineFlow({
  initial: "cancel",
  steps: {
    cancel: {
      before: assertHasRequest,
      kind: "tx",
      send: ({ input, walletClient }) =>
        cancelWithdraw(walletClient, {
          address: input.address,
          requestId: input.requestId,
        }),
    },
  },
  type: "earn.cancel-withdraw",
  validate: (input: CancelWithdrawParams) => validateCancelWithdraw(input),
});
