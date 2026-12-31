import { morphoBlueAddress } from "@vetro-protocol/morpho-blue-market";
import { encodeWithdrawCollateral } from "@vetro-protocol/morpho-blue-market/actions";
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
    .command("withdraw-collateral")
    .description("Print the calldata to withdraw collateral from a position")
    .requiredOption(
      "--market <market>",
      "Market, as <collateral>/<loan> (symbols or addresses) or a market id",
      parseMarket,
    )
    .requiredOption(
      "--amount <n>",
      "Amount of the collateral token, in human units",
      parseAmount,
    )
    .requiredOption(
      "--account <addr>",
      "Position owner whose collateral goes down. It must be the signer",
      parseAccount,
    )
    .requiredOption(
      "--receiver <addr>",
      "Address receiving the collateral token",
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
        decimals: collateralToken.decimals,
        token: collateralToken.symbol,
      });
      if (block) {
        const { withdrawableCollateral } = await readPosition({
          account: options.account,
          block,
          client,
          marketId,
        });
        if (withdrawableCollateral === null) {
          throw new Error(
            `Cannot read the withdrawable collateral of "${options.account}": the oracle of market "${marketId}" gives no price`,
          );
        }
        if (amount > withdrawableCollateral) {
          const format = (value: bigint) =>
            `${formatUnits(value, collateralToken.decimals)} ${collateralToken.symbol}`;
          throw new Error(
            `Amount exceeds the withdrawable collateral: ${format(amount)} is above the ${format(withdrawableCollateral)} that "${options.account}" can withdraw`,
          );
        }
      }
      printTransactionRequest({
        chainId,
        data: encodeWithdrawCollateral({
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
