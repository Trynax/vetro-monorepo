import { morphoBlueAddress } from "@vetro-protocol/morpho-blue-market";
import { encodeRepayAssets } from "@vetro-protocol/morpho-blue-market/actions";
import { type Command, Option } from "commander";
import { type Address, formatUnits } from "viem";
import { getBlock } from "viem/actions";

import {
  type MarketSelector,
  parseAmount,
  parseMarket,
  parseOnBehalf,
  parseTokenAmount,
} from "../../../lib/args.ts";
import { type GlobalOptions, createVetroClient } from "../../../lib/client.ts";
import { resolveMarket } from "../../../lib/markets.ts";
import { printTransactionRequest } from "../../../lib/output.ts";
import { readPosition } from "../../../lib/positions.ts";
import { skipStateChecksOption } from "../../../lib/stateChecks.ts";

export function register(borrow: Command) {
  borrow
    .command("repay")
    .description(
      "Print the calldata to repay part or all of the debt of a position.",
    )
    .requiredOption(
      "--market <market>",
      "Market, as <collateral>/<loan> (symbols or addresses) or a market id",
      parseMarket,
    )
    .addOption(
      new Option(
        "--amount <n>",
        "Amount of the loan token, in human units; one of --amount or --all is required",
      )
        .argParser(parseAmount)
        .conflicts("all"),
    )
    .option(
      "--all",
      "Repay the whole debt, by the borrow shares of the position; one of --amount or --all is required",
    )
    .requiredOption(
      "--on-behalf <addr>",
      "Position owner whose debt is repaid. It can be different from the signer",
      parseOnBehalf,
    )
    .addOption(skipStateChecksOption())
    .action(async function (
      options: {
        all?: true;
        amount?: string;
        market: MarketSelector;
        onBehalf: Address;
        skipStateChecks?: true;
      },
      command: Command,
    ) {
      if (options.amount === undefined && !options.all) {
        command.error("error: one of '--amount <n>' or '--all' is required");
      }
      const { chainId, client } = await createVetroClient(
        command.optsWithGlobals<GlobalOptions>(),
      );
      const [
        { collateralToken, irm, lltv, loanToken, marketId, oracle },
        block,
      ] = await Promise.all([
        resolveMarket({ client, selector: options.market }),
        options.skipStateChecks && !options.all ? undefined : getBlock(client),
      ]);
      const amount =
        options.amount === undefined
          ? undefined
          : parseTokenAmount({
              amount: options.amount,
              decimals: loanToken.decimals,
              token: loanToken.symbol,
            });
      const position =
        block &&
        (await readPosition({
          account: options.onBehalf,
          block,
          client,
          marketId,
        }));
      let repayMode: { amount: bigint } | { shares: bigint };
      if (amount === undefined) {
        if (!position?.borrowShares) {
          throw new Error(
            `No debt to repay: "${options.onBehalf}" owes nothing in the market "${marketId}"`,
          );
        }
        repayMode = { shares: position.borrowShares };
      } else {
        if (position && amount > position.borrowAssets) {
          const format = (value: bigint) =>
            `${formatUnits(value, loanToken.decimals)} ${loanToken.symbol}`;
          throw new Error(
            `Amount exceeds the debt: ${format(amount)} is above the ${format(position.borrowAssets)} that "${options.onBehalf}" owes`,
          );
        }
        repayMode = { amount };
      }
      printTransactionRequest({
        chainId,
        data: encodeRepayAssets({
          ...repayMode,
          marketParams: {
            collateralToken: collateralToken.address,
            irm,
            lltv,
            loanToken: loanToken.address,
            oracle,
          },
          onBehalf: options.onBehalf,
        }),
        to: morphoBlueAddress,
      });
    });
}
