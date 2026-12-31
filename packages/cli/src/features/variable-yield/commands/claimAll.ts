import {
  encodeClaimWithdrawBatch,
  getClaimableRequests,
  getRequestDetails,
} from "@vetro-protocol/earn/actions";
import { type Command } from "commander";
import { type Address, isAddressEqual } from "viem";
import { getBlock } from "viem/actions";

import {
  parseAccount,
  parseReceiver,
  parseRequestIds,
} from "../../../lib/args.ts";
import { type GlobalOptions, createVetroClient } from "../../../lib/client.ts";
import { checkTicketOpen, checkTicketReady } from "../../../lib/exitTickets.ts";
import { printTransactionRequest } from "../../../lib/output.ts";
import { skipStateChecksOption } from "../../../lib/stateChecks.ts";
import { resolveStakingToken } from "../../../lib/tokens.ts";

export function register(variableYield: Command) {
  variableYield
    .command("claim-all")
    .description(
      "Print the calldata to claim every ready exit ticket of an account, or only the given ones, on the vault of the token in one transaction: the vault pays their locked pegged token to the receiver",
    )
    .requiredOption(
      "--token <token>",
      "Pegged token or its share token, by symbol or address",
    )
    .requiredOption("--account <addr>", "Exit ticket owner", parseAccount)
    .requiredOption(
      "--receiver <addr>",
      "Address receiving the pegged token",
      parseReceiver,
    )
    .option(
      "--request-id <id>",
      "Exit ticket id to claim, repeatable; claims only these tickets instead of every ready one. Required with --skip-state-checks",
      parseRequestIds,
    )
    .addOption(skipStateChecksOption())
    .action(async function (
      options: {
        account: Address;
        receiver: Address;
        requestId?: bigint[];
        skipStateChecks?: true;
        token: string;
      },
      command: Command,
    ) {
      if (options.skipStateChecks && options.requestId === undefined) {
        command.error(
          "error: option '--request-id <id>' is required with '--skip-state-checks'",
        );
      }

      const { chainId, client } = await createVetroClient(
        command.optsWithGlobals<GlobalOptions>(),
      );
      const { stakingVault } = await resolveStakingToken({
        client,
        value: options.token,
      });

      async function readReadyRequestIds() {
        const [readyIds] = await getClaimableRequests(client, {
          account: options.account,
          address: stakingVault,
        });
        if (readyIds.length === 0) {
          throw new Error(
            `No ready exit ticket for "${options.account}" on the vault of "${options.token}"`,
          );
        }
        return readyIds;
      }

      async function checkRequestIds(requestIds: bigint[]) {
        const [tickets, block] = await Promise.all([
          Promise.all(
            requestIds.map((requestId) =>
              getRequestDetails(client, { address: stakingVault, requestId }),
            ),
          ),
          options.skipStateChecks ? undefined : getBlock(client),
        ]);
        tickets.forEach(function ({ assets, claimableAt, owner }, index) {
          const requestId = requestIds[index];
          checkTicketOpen({ assets, requestId, token: options.token });
          if (!isAddressEqual(owner, options.account)) {
            throw new Error(
              `Exit ticket "${requestId}" belongs to "${owner}", not to "${options.account}"`,
            );
          }
          if (block) {
            checkTicketReady({
              claimableAt,
              requestId,
              timestamp: block.timestamp,
            });
          }
        });
        return requestIds;
      }

      const requestIds =
        options.requestId === undefined
          ? await readReadyRequestIds()
          : await checkRequestIds(options.requestId);

      printTransactionRequest({
        chainId,
        data: encodeClaimWithdrawBatch({
          receiver: options.receiver,
          requestIds: [...requestIds].sort((a, b) => (a < b ? -1 : 1)),
        }),
        to: stakingVault,
      });
    });
}
