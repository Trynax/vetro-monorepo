import { oftAbi } from "@vetro-protocol/bridge";
import {
  approvalRequired,
  checkSend,
  encodeSend,
  quoteOft,
  quoteSend,
  send,
  type SendParams,
  validateSend,
} from "@vetro-protocol/bridge/actions";
import { defineFlow, type StepContext } from "@vetro-protocol/tx-flow";
import { config } from "providers/web3Provider";
import {
  type Address,
  type Client,
  erc20Abi,
  isAddressEqual,
  type Log,
  parseEventLogs,
} from "viem";
import {
  estimateContractGas,
  estimateFeesPerGas,
  estimateGas,
  getBalance,
  getChainId,
} from "viem/actions";
import { allowance, approve } from "viem-erc20/actions";
import { switchChain } from "wagmi/actions";

type BridgeSendInput = Omit<SendParams, "fee"> & {
  amountSent: bigint;
  approveAmount?: bigint;
  token: Address;
};

type Ctx = StepContext<BridgeSendInput>;

const insufficientForFee = "insufficient balance for fee";
const insufficientForFeeAndGas = "insufficient balance for fee and gas";

const assertCanSend = async function ({
  client,
  input,
  minAmount,
}: {
  client: Client;
  input: BridgeSendInput;
  minAmount: bigint;
}) {
  const reason = await checkSend(client, {
    address: input.address,
    amount: input.amount,
    destinationChainId: input.destinationChainId,
    minAmount,
    recipient: input.recipient,
  });
  if (reason) {
    throw new Error(reason);
  }
};

const quoteFee = ({
  client,
  input,
  minAmount,
}: {
  client: Client;
  input: BridgeSendInput;
  minAmount: bigint;
}) =>
  quoteSend(client, {
    amount: input.amount,
    destinationChainId: input.destinationChainId,
    minAmount,
    oftAddress: input.address,
    recipient: input.recipient,
  });

const readAllowance = async function ({
  account,
  chainId,
  input,
  publicClients,
}: Ctx) {
  const client = publicClients[chainId];
  const required = await approvalRequired(client, {
    oftAddress: input.address,
  });
  return required
    ? allowance(client, {
        address: input.token,
        owner: account,
        spender: input.address,
      })
    : undefined;
};

type Quote = {
  amountSent: bigint;
  minAmount: bigint;
  preview: bigint | undefined;
};

const getQuote = async function ({
  chainId,
  input,
  publicClients,
  resendCount,
  results,
}: Ctx): Promise<Quote> {
  if (resendCount === 0) {
    // The retry count is per step, so the send reuses a new quote of the approval.
    const approved = results.approve as Quote | undefined;
    return (
      approved ?? {
        amountSent: input.amountSent,
        minAmount: input.minAmount,
        preview: undefined,
      }
    );
  }
  const { amountReceived, amountSent } = await quoteOft(
    publicClients[chainId],
    {
      address: input.address,
      amount: input.amount,
      destinationChainId: input.destinationChainId,
    },
  );
  return { amountSent, minAmount: amountReceived, preview: amountReceived };
};

const ensureWalletChain = async function ({ chainId, walletClient }: Ctx) {
  if ((await getChainId(walletClient)) === chainId) {
    return;
  }
  await switchChain(config, { chainId }).catch(function (error: Error) {
    throw Object.assign(new Error(error.message), { code: "wrong-chain" });
  });
};

const getCheckedQuote = async function (ctx: Ctx) {
  const { chainId, input, publicClients } = ctx;
  const quote = await getQuote(ctx);
  await assertCanSend({
    client: publicClients[chainId],
    input,
    minAmount: quote.minAmount,
  });
  return quote;
};

const getCoveredFee = async function (
  { account, chainId, input, publicClients }: Ctx,
  minAmount: bigint,
) {
  const client = publicClients[chainId];
  const [fee, balance] = await Promise.all([
    quoteFee({ client, input, minAmount }),
    getBalance(client, { address: account }),
  ]);
  // eth_estimateGas throws when value exceeds the balance, so check the fee first.
  if (balance < fee.nativeFee) {
    throw new Error(insufficientForFee);
  }
  return { balance, fee };
};

const checkFundsAndReadAllowance = async function (ctx: Ctx) {
  const { account, chainId, input, publicClients } = ctx;
  const client = publicClients[chainId];
  const { amountSent, minAmount, preview } = await getCheckedQuote(ctx);
  const [{ balance, fee }, currentAllowance] = await Promise.all([
    getCoveredFee(ctx, minAmount),
    readAllowance(ctx),
  ]);
  const approveAmount = input.approveAmount ?? amountSent;
  const needsApproval =
    currentAllowance !== undefined && currentAllowance < amountSent;
  if (needsApproval) {
    const [gas, { maxFeePerGas }] = await Promise.all([
      estimateContractGas(client, {
        abi: erc20Abi,
        account,
        address: input.token,
        args: [input.address, approveAmount],
        functionName: "approve",
      }),
      estimateFeesPerGas(client),
    ]);
    if (balance < fee.nativeFee + gas * maxFeePerGas) {
      throw new Error(insufficientForFeeAndGas);
    }
  }
  await ensureWalletChain(ctx);
  return { amountSent, approveAmount, minAmount, needsApproval, preview };
};

const quoteAndCheckSend = async function (ctx: Ctx) {
  const { account, chainId, input, publicClients } = ctx;
  const client = publicClients[chainId];
  const { minAmount, preview } = await getCheckedQuote(ctx);
  const { balance, fee } = await getCoveredFee(ctx, minAmount);
  const [gas, { maxFeePerGas }] = await Promise.all([
    estimateGas(client, {
      account,
      data: encodeSend({
        amount: input.amount,
        destinationChainId: input.destinationChainId,
        fee,
        minAmount,
        recipient: input.recipient,
        refundAddress: account,
      }),
      to: input.address,
      value: fee.nativeFee,
    }),
    estimateFeesPerGas(client),
  ]);
  if (balance < fee.nativeFee + gas * maxFeePerGas) {
    throw new Error(insufficientForFeeAndGas);
  }
  await ensureWalletChain(ctx);
  return { fee, minAmount, preview };
};

export const findOftSent = ({
  account,
  address,
  logs,
}: {
  account: Address;
  address: Address;
  logs: Log[];
}) =>
  parseEventLogs({ abi: oftAbi, eventName: "OFTSent", logs }).find(
    (log) =>
      isAddressEqual(log.address, address) &&
      isAddressEqual(log.args.fromAddress, account),
  );

const validate = (input: BridgeSendInput) =>
  validateSend(input) ??
  (input.approveAmount !== undefined && input.approveAmount < input.amount
    ? "Approve amount must be greater than or equal to amount"
    : undefined);

export const bridgeSendFlow = defineFlow({
  initial: "approve",
  steps: {
    approve: {
      before: checkFundsAndReadAllowance,
      kind: "tx",
      next: "send",
      send: ({ input, walletClient }, { approveAmount }) =>
        approve(walletClient, {
          address: input.token,
          amount: approveAmount,
          spender: input.address,
        }),
      skip: (_ctx, { needsApproval }) => !needsApproval,
    },
    send: {
      before: quoteAndCheckSend,
      kind: "tx",
      send: ({ input, walletClient }, { fee, minAmount }) =>
        send(walletClient, {
          address: input.address,
          amount: input.amount,
          destinationChainId: input.destinationChainId,
          fee,
          minAmount,
          recipient: input.recipient,
        }),
    },
  },
  type: "bridge.send",
  validate,
});
