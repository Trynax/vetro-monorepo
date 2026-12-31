import { morphoBlueAddress } from "@vetro-protocol/morpho-blue-market";
import { encodeBorrowAssets } from "@vetro-protocol/morpho-blue-market/actions";
import { type Command } from "commander";
import { type Address, formatUnits } from "viem";
import { getBlock } from "viem/actions";

import {
  type MarketSelector,
  parseAccount,
  parseAmount,
  parseMarket,
  parseReceiver,
  parseTokenAmount,
} from "../../../lib/args.ts";
import { type GlobalOptions, createVetroClient } from "../../../lib/client.ts";
import { resolveMarket } from "../../../lib/markets.ts";
import { printTransactionRequest } from "../../../lib/output.ts";
import { readPosition } from "../../../lib/positions.ts";
import { skipStateChecksOption } from "../../../lib/stateChecks.ts";

export function register(borrow: Command) {
  borrow
    .command("borrow-assets")
    .description(
      "Print the calldata to borrow the loan token against the collateral of a position",
    )
    .requiredOption(
      "--market <market>",
      "Market, as <collateral>/<loan> (symbols or addresses) or a market id",
      parseMarket,
    )
    .requiredOption(
      "--amount <n>",
      "Amount of the loan token, in human units",
      parseAmount,
    )
    .requiredOption(
      "--account <addr>",
      "Position owner whose debt goes up. It must be the signer",
      parseAccount,
    )
    .requiredOption(
      "--receiver <addr>",
      "Address receiving the loan token",
      parseReceiver,
    )
    .addOption(skipStateChecksOption())
    .action(async function (
      options: {
        account: Address;
        amount: string;
        market: MarketSelector;
        receiver: Address;
        skipStateChecks?: true;
      },
      command: Command,
    ) {
      const { chainId, client } = await createVetroClient(
        command.optsWithGlobals<GlobalOptions>(),
      );
      const [
        { collateralToken, irm, lltv, loanToken, marketId, oracle },
        block,
      ] = await Promise.all([
        resolveMarket({ client, selector: options.market }),
        options.skipStateChecks ? undefined : getBlock(client),
      ]);
      const amount = parseTokenAmount({
        amount: options.amount,
        decimals: loanToken.decimals,
        token: loanToken.symbol,
      });
      if (block) {
        const { maxBorrow } = await readPosition({
          account: options.account,
          block,
          client,
          marketId,
        });
        if (maxBorrow === null) {
          throw new Error(
            `Cannot read the max borrow of "${options.account}": the oracle of market "${marketId}" gives no price`,
          );
        }
        if (amount > maxBorrow) {
          const format = (value: bigint) =>
            `${formatUnits(value, loanToken.decimals)} ${loanToken.symbol}`;
          throw new Error(
            `Amount exceeds the max borrow: ${format(amount)} is above the ${format(maxBorrow)} that "${options.account}" can borrow`,
          );
        }
      }
      printTransactionRequest({
        chainId,
        data: encodeBorrowAssets({
          amount,
          marketParams: {
            collateralToken: collateralToken.address,
            irm,
            lltv,
            loanToken: loanToken.address,
            oracle,
          },
          onBehalf: options.account,
          receiver: options.receiver,
        }),
        to: morphoBlueAddress,
      });
    });
}
