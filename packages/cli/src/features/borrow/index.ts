import { type Command } from "commander";

import { register as allowance } from "./commands/allowance.ts";
import { register as approve } from "./commands/approve.ts";
import { register as borrowAssets } from "./commands/borrowAssets.ts";
import { register as market } from "./commands/market.ts";
import { register as markets } from "./commands/markets.ts";
import { register as position } from "./commands/position.ts";
import { register as positions } from "./commands/positions.ts";
import { register as repay } from "./commands/repay.ts";
import { register as supplyCollateral } from "./commands/supplyCollateral.ts";
import { register as withdrawCollateral } from "./commands/withdrawCollateral.ts";

const borrowCommands = [
  allowance,
  approve,
  borrowAssets,
  market,
  markets,
  position,
  positions,
  repay,
  supplyCollateral,
  withdrawCollateral,
];

export function register(program: Command) {
  const borrow = program
    .command("borrow")
    .description("Borrow a pegged token against collateral on Morpho Blue");

  borrowCommands.forEach((registerCommand) => registerCommand(borrow));
}
