import {
  checkRedeem,
  previewRedeem,
  redeem,
  type RedeemParams,
  validateRedeem,
} from "@vetro-protocol/gateway/actions";
import { defineFlow, type StepContext } from "@vetro-protocol/tx-flow";
import { isInstantRedeem } from "fetchers/fetchRedeemDelay";
import { applySlippage } from "utils/slippage";
import type { Address } from "viem";

import { approveStep } from "./approveStep";

export type GatewayRedeemInput = RedeemParams & {
  approveAmount: bigint;
  peggedToken: Address;
  slippage: number;
};

type Ctx = StepContext<GatewayRedeemInput>;

const assertCanRedeem = async function (
  { account, chainId, input, publicClients }: Ctx,
  minAmountOut: bigint,
) {
  const reason = await checkRedeem(publicClients[chainId], {
    ...input,
    account,
    minAmountOut,
  });
  if (reason) {
    throw new Error(reason);
  }
};

const quoteRedeem = async function (ctx: Ctx) {
  const { chainId, input, publicClients, resendCount } = ctx;
  const preview =
    resendCount === 0
      ? undefined
      : await previewRedeem(publicClients[chainId], {
          address: input.address,
          peggedTokenIn: input.peggedTokenIn,
          tokenOut: input.tokenOut,
        });
  const minAmountOut =
    preview === undefined
      ? input.minAmountOut
      : applySlippage({ preview, slippage: input.slippage });
  await assertCanRedeem(ctx, minAmountOut);
  return { minAmountOut, preview };
};

const readMode = async ({ account, chainId, input, publicClients }: Ctx) =>
  (await isInstantRedeem({
    account,
    client: publicClients[chainId],
    gatewayAddress: input.address,
  }))
    ? ("instant" as const)
    : ("queued" as const);

const approvePeggedToken = approveStep((input: GatewayRedeemInput) => ({
  amount: input.peggedTokenIn,
  approveAmount: input.approveAmount,
  spender: input.address,
  token: input.peggedToken,
}));

const readModeAndAllowance = async function (ctx: Ctx) {
  await assertCanRedeem(ctx, ctx.input.minAmountOut);
  const [{ allowance }, mode] = await Promise.all([
    approvePeggedToken.before(ctx),
    readMode(ctx),
  ]);
  return { allowance, mode };
};

const validate = (input: GatewayRedeemInput) =>
  validateRedeem(input) ??
  (input.approveAmount < input.peggedTokenIn
    ? "Approve amount must be greater than or equal to amount"
    : undefined);

export const gatewayRedeemFlow = defineFlow({
  initial: "approve",
  steps: {
    approve: {
      ...approvePeggedToken,
      before: readModeAndAllowance,
      next: "redeem",
      skip: (ctx, data) =>
        data.mode === "queued" || approvePeggedToken.skip(ctx, data),
    },
    redeem: {
      before: quoteRedeem,
      kind: "tx",
      send: ({ input, walletClient }, { minAmountOut }) =>
        redeem(walletClient, {
          address: input.address,
          minAmountOut,
          peggedTokenIn: input.peggedTokenIn,
          receiver: input.receiver,
          tokenOut: input.tokenOut,
        }),
    },
  },
  type: "gateway.redeem",
  validate,
});
