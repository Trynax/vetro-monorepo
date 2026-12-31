import { stakingVaultAbi } from "@vetro-protocol/earn";
import {
  checkClaimWithdraw,
  checkRequestWithdraw,
  checkWithdraw,
  claimWithdraw,
  requestWithdraw,
  validateClaimWithdraw,
  validateWithdraw,
  withdraw,
  type WithdrawParams,
} from "@vetro-protocol/earn/actions";
import { defineFlow, type StepContext } from "@vetro-protocol/tx-flow";
import { fetchCanInstantWithdraw } from "fetchers/fetchCanInstantWithdraw";
import { type Address, isAddressEqual, type Log, parseEventLogs } from "viem";

type FormInput = WithdrawParams & { mode: "instant" | "queued" };

type ClaimInput = {
  address: Address;
  mode: "claim";
  receiver: Address;
  requestId: bigint;
};

type EarnWithdrawInput = ClaimInput | FormInput;

type Ctx = StepContext<EarnWithdrawInput>;

const formInputOf = function (input: EarnWithdrawInput) {
  if (input.mode === "claim") {
    throw new Error("A claim of a request starts at the claim step");
  }
  return input;
};

export const withdrawModeChanged =
  "The withdraw mode of the staking vault changed";

const assertMode = async function ({
  chainId,
  input,
  publicClients,
}: Pick<Ctx, "chainId" | "publicClients"> & { input: FormInput }) {
  const instant = await fetchCanInstantWithdraw({
    account: input.owner,
    client: publicClients[chainId],
    stakingVaultAddress: input.address,
  });
  if ((instant ? "instant" : "queued") !== input.mode) {
    throw new Error(withdrawModeChanged);
  }
};

const assertCanRequest = async function ({
  chainId,
  input,
  publicClients,
}: Ctx) {
  if (input.mode === "claim") {
    return;
  }
  await assertMode({ chainId, input, publicClients });
  if (input.mode === "instant") {
    return;
  }
  const reason = await checkRequestWithdraw(publicClients[chainId], {
    address: input.address,
    assets: input.assets,
    owner: input.owner,
  });
  if (reason) {
    throw new Error(reason);
  }
};

const assertCanWithdraw = async function ({
  chainId,
  publicClients,
  ...ctx
}: Ctx) {
  const input = formInputOf(ctx.input);
  await assertMode({ chainId, input, publicClients });
  const reason = await checkWithdraw(publicClients[chainId], {
    address: input.address,
    assets: input.assets,
    owner: input.owner,
    receiver: input.receiver,
  });
  if (reason) {
    throw new Error(reason);
  }
};

// The receipt of a smart wallet can hold the events of other vaults or owners.
export const findWithdrawRequest = ({
  input,
  logs,
}: {
  input: Pick<FormInput, "address" | "assets" | "owner">;
  logs: Log[];
}) =>
  parseEventLogs({
    abi: stakingVaultAbi,
    eventName: "WithdrawRequested",
    logs,
  }).find(
    ({ address, args }) =>
      isAddressEqual(address, input.address) &&
      isAddressEqual(args.owner, input.owner) &&
      args.assets === input.assets,
  );

const readRequest = function ({ input, receipts }: Ctx) {
  const event =
    receipts.request &&
    findWithdrawRequest({
      input: formInputOf(input),
      logs: receipts.request.logs,
    });
  if (!event) {
    throw new Error("The request transaction has no withdraw request");
  }
  return {
    claimableAt: event.args.claimableAt,
    requestId: event.args.requestId,
  };
};

const assertCanClaim = async function ({
  account,
  chainId,
  input,
  publicClients,
  results,
}: Ctx) {
  const requestId =
    input.mode === "claim"
      ? input.requestId
      : (results.cooldown as ReturnType<typeof readRequest> | undefined)
          ?.requestId;
  if (requestId === undefined) {
    throw new Error("The flow has no withdraw request");
  }
  const reason = await checkClaimWithdraw(publicClients[chainId], {
    account,
    address: input.address,
    receiver: input.receiver,
    requestId,
  });
  if (reason) {
    throw new Error(reason);
  }
  return { requestId };
};

const nextOfRequest = {
  claim: "claim",
  instant: "withdraw",
  queued: "cooldown",
} as const;

export const earnWithdrawFlow = defineFlow({
  initial: "request",
  steps: {
    claim: {
      before: assertCanClaim,
      kind: "tx",
      send: ({ input, walletClient }, { requestId }) =>
        claimWithdraw(walletClient, {
          address: input.address,
          receiver: input.receiver,
          requestId,
        }),
    },
    cooldown: { before: readRequest, kind: "gate", next: "claim" },
    request: {
      before: assertCanRequest,
      kind: "tx",
      next: ({ input }) => nextOfRequest[input.mode],
      send({ input, walletClient }) {
        const { address, assets, owner } = formInputOf(input);
        return requestWithdraw(walletClient, { address, assets, owner });
      },
      skip: ({ input }) => input.mode !== "queued",
    },
    withdraw: {
      before: assertCanWithdraw,
      kind: "tx",
      send({ input, walletClient }) {
        const { address, assets, owner, receiver } = formInputOf(input);
        return withdraw(walletClient, { address, assets, owner, receiver });
      },
    },
  },
  type: "earn.withdraw",
  validate: (input: EarnWithdrawInput) =>
    input.mode === "claim"
      ? validateClaimWithdraw(input)
      : validateWithdraw(input),
});
