import { DEFAULT_SLIPPAGE } from "@vetro-protocol/core";
import {
  encodeDeposit,
  getMaxMint,
  previewDeposit,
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
  isTokenMatch,
  resolveWhitelistedToken,
} from "../../../lib/tokens.ts";

export function register(swap: Command) {
  swap
    .command("mint")
    .description("Print the deposit calldata to swap a whitelisted token in")
    .requiredOption(
      "--from <token>",
      "Whitelisted token to deposit, by symbol or address",
    )
    .option(
      "--to <token>",
      "Pegged token to receive, by symbol or address; inferred from --from when omitted",
    )
    .requiredOption("--amount <n>", "Amount in human units", parseAmount)
    .requiredOption(
      "--receiver <addr>",
      "Address receiving the pegged token",
      parseReceiver,
    )
    .option(
      "--slippage <percent>",
      "Slippage tolerance as a percent with at most one decimal, e.g. 0.5",
      parseSlippage,
      DEFAULT_SLIPPAGE,
    )
    .addOption(minOutOption("pegged token"))
    .addOption(skipStateChecksOption())
    .action(async function (
      options: {
        amount: string;
        from: string;
        minOut?: string;
        receiver: Address;
        skipStateChecks?: true;
        slippage: number;
        to?: string;
      },
      command: Command,
    ) {
      const { chainId, client } = await createVetroClient(
        command.optsWithGlobals<GlobalOptions>(),
      );
      const tokenIn = await resolveWhitelistedToken({
        client,
        value: options.from,
      });
      const amountIn = parseTokenAmount({
        amount: options.amount,
        decimals: tokenIn.decimals,
        token: options.from,
      });
      const peggedToken = await getGatewayPeggedToken({
        client,
        gatewayAddress: tokenIn.gatewayAddress,
      });

      if (
        options.to !== undefined &&
        !isTokenMatch({ token: peggedToken, value: options.to })
      ) {
        throw new Error(
          `"${options.to}" is not the pegged token minted from "${options.from}" (expected ${peggedToken.symbol})`,
        );
      }

      const minOut =
        options.minOut === undefined
          ? undefined
          : parseTokenAmount({
              amount: options.minOut,
              decimals: peggedToken.decimals,
              token: peggedToken.symbol,
            });

      async function readState() {
        const [maxMint, { depositActive }] = await Promise.all([
          getMaxMint(client, { address: tokenIn.gatewayAddress }),
          readGatewayTokenConfig({
            client,
            gatewayAddress: tokenIn.gatewayAddress,
            token: tokenIn.address,
          }),
        ]);
        return { depositActive, maxMint };
      }

      const [peggedTokenOut, state] = await Promise.all([
        minOut !== undefined && options.skipStateChecks
          ? minOut
          : previewDeposit(client, {
              address: tokenIn.gatewayAddress,
              amountIn,
              tokenIn: tokenIn.address,
            }),
        options.skipStateChecks ? undefined : readState(),
      ]);
      const format = (value: bigint) =>
        `${formatUnits(value, peggedToken.decimals)} ${peggedToken.symbol}`;

      if (state && !state.depositActive) {
        throw new Error(`Minting from "${options.from}" is paused`);
      }

      if (peggedTokenOut === 0n) {
        throw new Error(
          `Amount is too small to mint from "${options.from}": it mints 0`,
        );
      }

      if (state && peggedTokenOut > state.maxMint) {
        throw new Error(
          `Amount exceeds the mint limit: it would mint ${format(peggedTokenOut)}, above the ${format(state.maxMint)} the gateway can still mint`,
        );
      }

      if (minOut !== undefined && peggedTokenOut < minOut) {
        throw new Error(
          `Amount mints ${format(peggedTokenOut)}, below the --min-out of ${format(minOut)}`,
        );
      }

      const minPeggedTokenOut =
        minOut ??
        applySlippage({
          preview: peggedTokenOut,
          slippage: options.slippage,
        });

      printTransactionRequest({
        chainId,
        data: encodeDeposit({
          amountIn,
          minPeggedTokenOut,
          receiver: options.receiver,
          tokenIn: tokenIn.address,
        }),
        to: tokenIn.gatewayAddress,
      });
    });
}
