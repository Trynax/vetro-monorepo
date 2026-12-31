import { allowanceQueryKey } from "@hemilabs/react-hooks/useAllowance";
import type { EarnDepositEntry } from "flows/meta";
import { mainnet } from "networks/mainnet";

import { type FlowListenerParams, onFlowSettled, watchToken } from "./shared";
import { applyStake, invalidateStake } from "./stake";

export const earnDepositListeners = function ({
  emitter,
  entry: { flow, meta, resumed },
  queryClient,
}: FlowListenerParams<EarnDepositEntry>) {
  const { account, input } = flow.getSnapshot();
  const invalidateAllowance = () =>
    queryClient.invalidateQueries({
      queryKey: allowanceQueryKey({
        owner: account,
        spender: input.address,
        token: { address: input.peggedToken, chainId: mainnet.id },
      }),
    });

  emitter.on("stake-approve-transaction-succeeded", invalidateAllowance);
  emitter.on("stake-approve-transaction-reverted", invalidateAllowance);
  emitter.on("stake-transaction-succeeded", function () {
    if (resumed) {
      return;
    }
    applyStake({
      account,
      assets: input.assets,
      peggedToken: input.peggedToken,
      queryClient,
      stakingVaultAddress: input.address,
    });
  });
  emitter.on("flow-succeeded", () =>
    watchToken({
      account,
      token: {
        address: meta.shareToken.address,
        chainId: mainnet.id,
        logoURI: meta.shareToken.logoURI,
      },
    }),
  );
  onFlowSettled(emitter, () =>
    invalidateStake({
      account,
      peggedToken: input.peggedToken,
      queryClient,
      resumed,
      stakingVaultAddress: input.address,
    }),
  );
};
