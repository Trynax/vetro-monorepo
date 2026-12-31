import type { StepContext, WalletClient } from "@vetro-protocol/tx-flow";
import type { Address } from "viem";
import { allowance, approve } from "viem-erc20/actions";

export const approveStep = function <Input>(
  getApproval: (input: Input) => {
    amount: bigint;
    approveAmount: bigint;
    spender: Address;
    token: Address;
  },
) {
  const readAllowance = async function ({
    account,
    chainId,
    input,
    publicClients,
  }: StepContext<Input>) {
    const { spender, token } = getApproval(input);
    const value = await allowance(publicClients[chainId], {
      address: token,
      owner: account,
      spender,
    });
    return { allowance: value };
  };
  return {
    before: readAllowance,
    kind: "tx" as const,
    send({
      input,
      walletClient,
    }: {
      input: Input;
      walletClient: WalletClient;
    }) {
      const { approveAmount, spender, token } = getApproval(input);
      return approve(walletClient, {
        address: token,
        amount: approveAmount,
        spender,
      });
    },
    skip: ({ input }: { input: Input }, data: { allowance: bigint }) =>
      data.allowance >= getApproval(input).amount,
  };
};
