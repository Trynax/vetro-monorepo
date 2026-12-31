import { deposit as stakeDeposit } from "@vetro-protocol/earn/actions";
import {
  checkDeposit,
  deposit,
  type DepositParams,
  previewDeposit,
  validateDeposit,
} from "@vetro-protocol/gateway/actions";
import { defineFlow, type StepContext } from "@vetro-protocol/tx-flow";
import { getReceivedAmount } from "utils/receipt";
import { applySlippage } from "utils/slippage";
import type { Address } from "viem";
import { allowance, approve } from "viem-erc20/actions";

import { approveStep } from "./approveStep";

type GatewayDepositInput = DepositParams & {
  approveAmount: bigint;
  slippage: number;
  stake?: { approve10x: boolean; peggedToken: Address; vaultAddress: Address };
};

type Ctx = StepContext<GatewayDepositInput>;

const assertCanDeposit = async function ({
  chainId,
  input,
  publicClients,
}: Ctx) {
  const reason = await checkDeposit(publicClients[chainId], input);
  if (reason) {
    throw new Error(reason);
  }
};

const quoteDeposit = async function (ctx: Ctx) {
  await assertCanDeposit(ctx);
  const { chainId, input, publicClients, resendCount } = ctx;
  const publicClient = publicClients[chainId];
  if (resendCount === 0) {
    return { minPeggedTokenOut: input.minPeggedTokenOut, preview: undefined };
  }
  const preview = await previewDeposit(publicClient, {
    address: input.address,
    amountIn: input.amountIn,
    tokenIn: input.tokenIn,
  });
  return {
    minPeggedTokenOut: applySlippage({ preview, slippage: input.slippage }),
    preview,
  };
};

const getStake = function (input: GatewayDepositInput) {
  if (!input.stake) {
    throw new Error("The flow has no stake input");
  }
  return input.stake;
};

const getMintedAssets = function ({ account, input, receipts }: Ctx) {
  const receipt = receipts.deposit;
  const assets = receipt
    ? getReceivedAmount({
        account,
        logs: receipt.logs,
        token: getStake(input).peggedToken,
      })
    : undefined;
  if (assets === undefined) {
    throw new Error("The mint receipt has no transfer of the pegged token");
  }
  return assets;
};

const readStakeAllowance = async function (ctx: Ctx) {
  const assets = getMintedAssets(ctx);
  const { peggedToken, vaultAddress } = getStake(ctx.input);
  const value = await allowance(ctx.publicClients[ctx.chainId], {
    address: peggedToken,
    owner: ctx.account,
    spender: vaultAddress,
  });
  return { allowance: value, assets };
};

const readStakeAssets = async (ctx: Ctx) => ({
  assets: getMintedAssets(ctx),
});

const approveTokenIn = approveStep((input: GatewayDepositInput) => ({
  amount: input.amountIn,
  approveAmount: input.approveAmount,
  spender: input.address,
  token: input.tokenIn,
}));

const checkAndReadAllowance = async function (ctx: Ctx) {
  await assertCanDeposit(ctx);
  return approveTokenIn.before(ctx);
};

const validate = (input: GatewayDepositInput) =>
  validateDeposit(input) ??
  (input.approveAmount < input.amountIn
    ? "Approve amount must be greater than or equal to amount"
    : undefined);

export const gatewayDepositFlow = defineFlow({
  initial: "approve",
  steps: {
    approve: {
      ...approveTokenIn,
      before: checkAndReadAllowance,
      next: "deposit",
    },
    deposit: {
      before: quoteDeposit,
      kind: "tx",
      next: ({ input }) => (input.stake ? "stake-approve" : "done"),
      send: ({ input, walletClient }, { minPeggedTokenOut }) =>
        deposit(walletClient, {
          address: input.address,
          amountIn: input.amountIn,
          minPeggedTokenOut,
          receiver: input.receiver,
          tokenIn: input.tokenIn,
        }),
    },
    stake: {
      before: readStakeAssets,
      kind: "tx",
      send: ({ account, input, walletClient }, { assets }) =>
        stakeDeposit(walletClient, {
          address: getStake(input).vaultAddress,
          assets,
          receiver: account,
        }),
    },
    "stake-approve": {
      before: readStakeAllowance,
      kind: "tx",
      next: "stake",
      send: ({ input, walletClient }, { assets }) =>
        approve(walletClient, {
          address: getStake(input).peggedToken,
          amount: getStake(input).approve10x ? assets * 10n : assets,
          spender: getStake(input).vaultAddress,
        }),
      skip: (_ctx, data) => data.allowance >= data.assets,
    },
  },
  type: "gateway.deposit",
  validate,
});
