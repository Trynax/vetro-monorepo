import {
  encodeClaimWithdraw,
  getRequestDetails,
} from "@vetro-protocol/earn/actions";
import { type Command } from "commander";
import { type Address } from "viem";
import { getBlock } from "viem/actions";

import { parseReceiver, parseRequestId } from "../../../lib/args.ts";
import { type GlobalOptions, createVetroClient } from "../../../lib/client.ts";
import { checkTicketOpen, checkTicketReady } from "../../../lib/exitTickets.ts";
import { printTransactionRequest } from "../../../lib/output.ts";
import { skipStateChecksOption } from "../../../lib/stateChecks.ts";
import { resolveStakingToken } from "../../../lib/tokens.ts";

export function register(variableYield: Command) {
  variableYield
    .command("claim")
    .description(
      "Print the calldata to claim a ready exit ticket: the vault pays its locked pegged token to the receiver",
    )
    .requiredOption(
      "--token <token>",
      "Pegged token or its share token, by symbol or address",
    )
    .requiredOption(
      "--request-id <id>",
      "Exit ticket id, the requestId of exit-tickets",
      parseRequestId,
    )
    .requiredOption(
      "--receiver <addr>",
      "Address receiving the pegged token",
      parseReceiver,
    )
    .addOption(skipStateChecksOption())
    .action(async function (
      options: {
        receiver: Address;
        requestId: bigint;
        skipStateChecks?: true;
        token: string;
      },
      command: Command,
    ) {
      const { chainId, client } = await createVetroClient(
        command.optsWithGlobals<GlobalOptions>(),
      );
      const { stakingVault } = await resolveStakingToken({
        client,
        value: options.token,
      });

      const [{ assets, claimableAt }, block] = await Promise.all([
        getRequestDetails(client, {
          address: stakingVault,
          requestId: options.requestId,
        }),
        options.skipStateChecks ? undefined : getBlock(client),
      ]);
      checkTicketOpen({
        assets,
        requestId: options.requestId,
        token: options.token,
      });
      if (block) {
        checkTicketReady({
          claimableAt,
          requestId: options.requestId,
          timestamp: block.timestamp,
        });
      }

      printTransactionRequest({
        chainId,
        data: encodeClaimWithdraw({
          receiver: options.receiver,
          requestId: options.requestId,
        }),
        to: stakingVault,
      });
    });
}
