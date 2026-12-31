import { Option } from "commander";

import { parseAmount } from "./args.ts";

export const skipStateChecksOption = () =>
  new Option(
    "--skip-state-checks",
    "Skip the checks that read chain state that can change before the transaction is sent",
  );

export const minOutOption = (token: string) =>
  new Option(
    "--min-out <n>",
    `Least ${token} amount to receive, in human units; replaces --slippage; fails when the preview is below it, unless --skip-state-checks is set`,
  )
    .argParser(parseAmount)
    .conflicts("slippage");
