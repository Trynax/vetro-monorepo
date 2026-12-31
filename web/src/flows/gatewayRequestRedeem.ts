import {
  checkRequestRedeem,
  requestRedeem,
  type RequestRedeemParams,
  validateRequestRedeem,
} from "@vetro-protocol/gateway/actions";
import { defineFlow, type StepContext } from "@vetro-protocol/tx-flow";
import type { Address } from "viem";

import { approveStep } from "./approveStep";

type GatewayRequestRedeemInput = RequestRedeemParams & {
  approveAmount: bigint;
  peggedToken: Address;
};

type Ctx = StepContext<GatewayRequestRedeemInput>;

const assertCanRequest = async function ({
  chainId,
  input,
  publicClients,
}: Ctx) {
  const reason = await checkRequestRedeem(publicClients[chainId], input);
  if (reason) {
    throw new Error(reason);
  }
};

const approvePeggedToken = approveStep((input: GatewayRequestRedeemInput) => ({
  amount: input.peggedTokenAmount,
  approveAmount: input.approveAmount,
  spender: input.address,
  token: input.peggedToken,
}));

const checkAndReadAllowance = async function (ctx: Ctx) {
  await assertCanRequest(ctx);
  return approvePeggedToken.before(ctx);
};

const validate = (input: GatewayRequestRedeemInput) =>
  validateRequestRedeem(input) ??
  (input.approveAmount < input.peggedTokenAmount
    ? "Approve amount must be greater than or equal to amount"
    : undefined);

export const gatewayRequestRedeemFlow = defineFlow({
  initial: "approve",
  steps: {
    approve: {
      ...approvePeggedToken,
      before: checkAndReadAllowance,
      next: "request",
    },
    request: {
      before: assertCanRequest,
      kind: "tx",
      send: ({ input, walletClient }) =>
        requestRedeem(walletClient, {
          address: input.address,
          peggedTokenAmount: input.peggedTokenAmount,
        }),
    },
  },
  type: "gateway.request-redeem",
  validate,
});
