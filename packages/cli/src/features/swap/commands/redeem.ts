import { DEFAULT_SLIPPAGE } from "@vetro-protocol/core";
import {
  encodeRedeem,
  getMaxWithdraw,
  previewRedeem,
} from "@vetro-protocol/gateway/actions";
import { type Command } from "commander";
import { type Address, formatUnits } from "viem";

import {
  parseAmount,
  parseReceiver,
  parseSlippage,
  parseTokenAmount,
} from "../../../lib/args.ts";
import { type GlobalOptions, createVetroClient } from "../../../lib/client.ts";
import { printTransactionRequest } from "../../../lib/output.ts";
import { applySlippage } from "../../../lib/slippage.ts";
import {
  minOutOption,
  skipStateChecksOption,
} from "../../../lib/stateChecks.ts";
import { readGatewayTokenConfig } from "../../../lib/tokenConfig.ts";
import {
  getGatewayPeggedToken,
  resolveWhitelistedToken,
} from "../../../lib/tokens.ts";

export function register(swap: Command) {
  swap
    .command("redeem")
    .description(
      "Print the redeem calldata to swap a pegged token out into a whitelisted token",
    )
    .requiredOption(
      "--to <token>",
      "Whitelisted token to receive, by symbol or address",
    )
    .requiredOption(
      "--amount <n>",
      "Pegged token amount in human units",
      parseAmount,
    )
    .requiredOption(
      "--receiver <addr>",
      "Address receiving the whitelisted token",
      parseReceiver,
    )
    .option(
      "--slippage <percent>",
      "Slippage tolerance as a percent with at most one decimal, e.g. 0.5",
      parseSlippage,
      DEFAULT_SLIPPAGE,
    )
    .addOption(minOutOption("whitelisted token"))
    .addOption(skipStateChecksOption())
    .action(async function (
      options: {
        amount: string;
        minOut?: string;
        receiver: Address;
        skipStateChecks?: true;
        slippage: number;
        to: string;
      },
      command: Command,
    ) {
      const { chainId, client } = await createVetroClient(
        command.optsWithGlobals<GlobalOptions>(),
      );
      const tokenOut = await resolveWhitelistedToken({
        client,
        value: options.to,
      });
      const peggedToken = await getGatewayPeggedToken({
        client,
        gatewayAddress: tokenOut.gatewayAddress,
      });

      const peggedTokenIn = parseTokenAmount({
        amount: options.amount,
        decimals: peggedToken.decimals,
        token: peggedToken.symbol,
      });
      const minOut =
        options.minOut === undefined
          ? undefined
          : parseTokenAmount({
              amount: options.minOut,
              decimals: tokenOut.decimals,
              token: options.to,
            });

      async function readState() {
        const [maxWithdraw, { withdrawActive }] = await Promise.all([
          getMaxWithdraw(client, {
            address: tokenOut.gatewayAddress,
            tokenOut: tokenOut.address,
          }),
          readGatewayTokenConfig({
            client,
            gatewayAddress: tokenOut.gatewayAddress,
            token: tokenOut.address,
          }),
        ]);
        return { maxWithdraw, withdrawActive };
      }

      const [amountOut, state] = await Promise.all([
        minOut !== undefined && options.skipStateChecks
          ? minOut
          : previewRedeem(client, {
              address: tokenOut.gatewayAddress,
              peggedTokenIn,
              tokenOut: tokenOut.address,
            }),
        options.skipStateChecks ? undefined : readState(),
      ]);
      const format = (value: bigint) =>
        `${formatUnits(value, tokenOut.decimals)} ${options.to}`;

      if (state && !state.withdrawActive) {
        throw new Error(`Redeeming into "${options.to}" is paused`);
      }

      if (amountOut === 0n) {
        throw new Error(
          `Amount is too small to redeem into "${options.to}": it pays out 0`,
        );
      }

      if (state && amountOut > state.maxWithdraw) {
        throw new Error(
          `Amount exceeds the treasury reserves: it would pay out ${format(amountOut)}, above the ${format(state.maxWithdraw)} the treasury holds`,
        );
      }

      if (minOut !== undefined && amountOut < minOut) {
        throw new Error(
          `Amount pays out ${format(amountOut)}, below the --min-out of ${format(minOut)}`,
        );
      }

      const minAmountOut =
        minOut ??
        applySlippage({
          preview: amountOut,
          slippage: options.slippage,
        });

      printTransactionRequest({
        chainId,
        data: encodeRedeem({
          minAmountOut,
          peggedTokenIn,
          receiver: options.receiver,
          tokenOut: tokenOut.address,
        }),
        to: tokenOut.gatewayAddress,
      });
    });
}
