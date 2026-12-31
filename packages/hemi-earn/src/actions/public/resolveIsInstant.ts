import {
  getCooldownEnabled,
  getInstantWithdrawWhitelist,
} from "@vetro-protocol/earn/actions";
import type { Address, Client } from "viem";

// Mirrors Agent.handleRedeemRequest exactly; any drift makes the Agent cancel and the user eats gas.
export async function resolveIsInstant(
  client: Client,
  {
    address,
    caller,
  }: {
    address: Address;
    caller: Address;
  },
) {
  const [cooldownEnabled, whitelisted] = await Promise.all([
    getCooldownEnabled(client, { address }),
    getInstantWithdrawWhitelist(client, { account: caller, address }),
  ]);

  return !cooldownEnabled || whitelisted;
}
