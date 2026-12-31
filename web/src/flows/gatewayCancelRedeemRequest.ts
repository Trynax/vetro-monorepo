import {
  cancelRedeemRequest,
  type CancelRedeemRequestParams,
  checkCancelRedeemRequest,
  validateCancelRedeemRequest,
} from "@vetro-protocol/gateway/actions";
import { defineFlow, type StepContext } from "@vetro-protocol/tx-flow";

const assertHasRequest = async function ({
  account,
  chainId,
  input,
  publicClients,
}: StepContext<CancelRedeemRequestParams>) {
  const reason = await checkCancelRedeemRequest(publicClients[chainId], {
    account,
    address: input.address,
  });
  if (reason) {
    throw new Error(reason);
  }
};

export const gatewayCancelRedeemRequestFlow = defineFlow({
  initial: "cancel",
  steps: {
    cancel: {
      before: assertHasRequest,
      kind: "tx",
      send: ({ input, walletClient }) =>
        cancelRedeemRequest(walletClient, { address: input.address }),
    },
  },
  type: "gateway.cancel-redeem-request",
  validate: (input: CancelRedeemRequestParams) =>
    validateCancelRedeemRequest(input),
});
