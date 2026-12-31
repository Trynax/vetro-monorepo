import { TEST_ADDRESS } from "@hemilabs/anvil-fork-setup/utils";
import { previewDeposit } from "@vetro-protocol/gateway/actions";
import {
  type Address,
  decodeFunctionData,
  encodeFunctionData,
  formatUnits,
  isAddress,
  isAddressEqual,
  isHex,
  numberToHex,
  parseUnits,
} from "viem";
import { getChainId } from "viem/actions";
import { describe, expect, inject, it } from "vitest";

import {
  type TransactionRequest,
  swapAmount,
  createClients,
  depositAbi,
  mintArgs,
  runCli,
  runCliRaw,
  setDepositActive,
  setMaxMint,
  slippage,
  usdc,
  usdt,
  vusd,
} from "./helpers.ts";

describe("swap mint", function () {
  const rpcUrl = inject("anvilUrl");
  const { publicClient } = createClients(rpcUrl);

  const mintOnFork = (extra: string[] = []) => [
    ...mintArgs(extra),
    "--rpc-url",
    rpcUrl,
  ];

  const swapAmountIn = parseUnits(swapAmount, usdc.decimals);

  const encodeDeposit = (minPeggedTokenOut: bigint) =>
    encodeFunctionData({
      abi: depositAbi,
      args: [usdc.address, swapAmountIn, minPeggedTokenOut, TEST_ADDRESS],
      functionName: "deposit",
    });

  const encodeDepositAtDefaultSlippage = async (gateway: Address) =>
    encodeDeposit(
      ((await previewDeposit(publicClient, {
        address: gateway,
        amountIn: swapAmountIn,
        tokenIn: usdc.address,
      })) *
        999n) /
        1000n,
    );

  it("targets the chain the RPC is on, with no native value", async function () {
    const request = await runCli<TransactionRequest>(mintOnFork());
    expect(request.chainId).toBe(numberToHex(await getChainId(publicClient)));
    expect(isHex(request.data)).toBe(true);
    expect(isAddress(request.to)).toBe(true);
    expect(request.value).toBe("0x0");
  });

  it("deposits into the gateway that mints VUSD", async function () {
    const request = await runCli<TransactionRequest>(mintOnFork());
    const peggedToken = await runCli<Address>([
      "swap",
      "pegged-token",
      "--gateway",
      request.to,
      "--rpc-url",
      rpcUrl,
    ]);
    expect(isAddressEqual(peggedToken, vusd.address)).toBe(true);
  });

  it("encodes the deposit arguments as given", async function () {
    const request = await runCli<TransactionRequest>(
      mintOnFork(["--slippage", slippage]),
    );
    const { args } = decodeFunctionData({
      abi: depositAbi,
      data: request.data,
    });
    const [tokenIn, amountIn, minPeggedTokenOut, receiver] = args;
    const preview = await previewDeposit(publicClient, {
      address: request.to,
      amountIn,
      tokenIn: usdc.address,
    });

    expect(isAddressEqual(tokenIn, usdc.address)).toBe(true);
    expect(amountIn).toBe(parseUnits(swapAmount, usdc.decimals));
    expect(isAddressEqual(receiver, TEST_ADDRESS)).toBe(true);
    expect(minPeggedTokenOut).toBe((preview * 995n) / 1000n);
  });

  it("applies the default slippage when --slippage is omitted", async function () {
    const request = await runCli<TransactionRequest>(mintOnFork());
    const { args } = decodeFunctionData({
      abi: depositAbi,
      data: request.data,
    });
    // Read independently of the CLI, to check its slippage math against the source.
    const preview = await previewDeposit(publicClient, {
      address: request.to,
      amountIn: parseUnits(swapAmount, usdc.decimals),
      tokenIn: usdc.address,
    });
    expect(args[2]).toBe((preview * 999n) / 1000n);
  });

  it("encodes the deposit when --to is the gateway's pegged token", async function () {
    const request = await runCli<TransactionRequest>(
      mintOnFork(["--to", vusd.symbol]),
    );
    const { args } = decodeFunctionData({
      abi: depositAbi,
      data: request.data,
    });
    const [tokenIn, amountIn, , receiver] = args;

    expect(isAddressEqual(tokenIn, usdc.address)).toBe(true);
    expect(amountIn).toBe(parseUnits(swapAmount, usdc.decimals));
    expect(isAddressEqual(receiver, TEST_ADDRESS)).toBe(true);
  });

  it("rejects a --to that is not the gateway's pegged token", async function () {
    const { exitCode, stderr } = await runCliRaw(
      mintOnFork(["--to", "vetBTC"]),
    );
    expect(exitCode).toBe(1);
    expect(JSON.parse(stderr).error).toContain("is not the pegged token");
  });

  it("rejects minting from a pegged token", async function () {
    const { exitCode, stderr } = await runCliRaw([
      "swap",
      "mint",
      "--from",
      vusd.symbol,
      "--amount",
      swapAmount,
      "--receiver",
      TEST_ADDRESS,
      "--rpc-url",
      rpcUrl,
    ]);
    expect(exitCode).toBe(1);
    expect(JSON.parse(stderr).error).toBe(
      `Not a whitelisted token: "${vusd.symbol}"`,
    );
  });

  it("rejects an amount with more decimals than the token supports", async function () {
    const { exitCode, stderr } = await runCliRaw(
      mintOnFork(["--amount", "0.0000001"]),
    );
    expect(exitCode).toBe(1);
    expect(JSON.parse(stderr).error).toBe(
      `Amount has more decimals than "${usdc.symbol}" supports: ${usdc.decimals}`,
    );
  });

  it("rejects an amount that would mint zero", async function () {
    const { exitCode, stderr } = await runCliRaw(
      mintOnFork(["--from", usdt.symbol, "--amount", "0.000001"]),
    );
    expect(exitCode).toBe(1);
    expect(JSON.parse(stderr).error).toBe(
      `Amount is too small to mint from "${usdt.symbol}": it mints 0`,
    );
  });

  it("rejects an amount that would mint past the gateway's remaining capacity", async function () {
    const { to: gateway } = await runCli<TransactionRequest>(mintOnFork());
    const remainingCapacity = parseUnits("0.5", vusd.decimals);
    const { maxMintAfter, maxMintBefore } = await setMaxMint({
      gateway,
      maxMint: remainingCapacity,
      rpcUrl,
    });
    expect(maxMintAfter).toBe(remainingCapacity);

    try {
      // Below the max mint
      const request = await runCli<TransactionRequest>(
        mintOnFork(["--amount", "0.1"]),
      );

      // above the max mint
      const { exitCode, stderr } = await runCliRaw(mintOnFork());
      expect(exitCode).toBe(1);
      expect(JSON.parse(stderr).error).toContain(
        "Amount exceeds the mint limit",
      );

      expect(isHex(request.data)).toBe(true);
    } finally {
      await setMaxMint({ gateway, maxMint: maxMintBefore, rpcUrl });
    }
  });

  it("rejects minting a token whose deposits are paused", async function () {
    const { to: gateway } = await runCli<TransactionRequest>(mintOnFork());
    await setDepositActive({
      active: false,
      gateway,
      rpcUrl,
      token: usdc.address,
    });

    try {
      const { exitCode, stderr } = await runCliRaw(mintOnFork());
      expect(exitCode).toBe(1);
      expect(JSON.parse(stderr).error).toBe(
        `Minting from "${usdc.symbol}" is paused`,
      );
    } finally {
      await setDepositActive({
        active: true,
        gateway,
        rpcUrl,
        token: usdc.address,
      });
    }
  });

  it("prints the calldata past the mint limit with --skip-state-checks", async function () {
    const { to: gateway } = await runCli<TransactionRequest>(mintOnFork());
    const { maxMintBefore } = await setMaxMint({
      gateway,
      maxMint: parseUnits("0.5", vusd.decimals),
      rpcUrl,
    });

    try {
      const { exitCode, stderr } = await runCliRaw(mintOnFork());
      expect(exitCode).toBe(1);
      expect(JSON.parse(stderr).error).toContain(
        "Amount exceeds the mint limit",
      );

      const request = await runCli<TransactionRequest>(
        mintOnFork(["--skip-state-checks"]),
      );
      expect(request.data).toBe(await encodeDepositAtDefaultSlippage(gateway));
    } finally {
      await setMaxMint({ gateway, maxMint: maxMintBefore, rpcUrl });
    }
  });

  it("prints the calldata while deposits are paused with --skip-state-checks", async function () {
    const { to: gateway } = await runCli<TransactionRequest>(mintOnFork());
    await setDepositActive({
      active: false,
      gateway,
      rpcUrl,
      token: usdc.address,
    });

    try {
      const { exitCode, stderr } = await runCliRaw(mintOnFork());
      expect(exitCode).toBe(1);
      expect(JSON.parse(stderr).error).toBe(
        `Minting from "${usdc.symbol}" is paused`,
      );

      const request = await runCli<TransactionRequest>(
        mintOnFork(["--skip-state-checks"]),
      );
      expect(request.data).toBe(await encodeDepositAtDefaultSlippage(gateway));
    } finally {
      await setDepositActive({
        active: true,
        gateway,
        rpcUrl,
        token: usdc.address,
      });
    }
  });

  it("encodes --min-out as the min out, in the pegged token's decimals", async function () {
    const request = await runCli<TransactionRequest>(
      mintOnFork(["--min-out", "12.5"]),
    );
    expect(request.data).toBe(encodeDeposit(parseUnits("12.5", vusd.decimals)));
  });

  it("rejects a --min-out above the preview", async function () {
    const { to: gateway } = await runCli<TransactionRequest>(mintOnFork());
    const preview = await previewDeposit(publicClient, {
      address: gateway,
      amountIn: swapAmountIn,
      tokenIn: usdc.address,
    });
    const minOut = formatUnits(preview + 1n, vusd.decimals);

    const { exitCode, stderr } = await runCliRaw(
      mintOnFork(["--min-out", minOut]),
    );
    expect(exitCode).toBe(1);
    expect(JSON.parse(stderr).error).toBe(
      `Amount mints ${formatUnits(preview, vusd.decimals)} ${vusd.symbol}, below the --min-out of ${minOut} ${vusd.symbol}`,
    );
  });

  it("rejects an amount that would mint zero with --min-out", async function () {
    const { exitCode, stderr } = await runCliRaw(
      mintOnFork([
        "--from",
        usdt.symbol,
        "--amount",
        "0.000001",
        "--min-out",
        "1",
      ]),
    );
    expect(exitCode).toBe(1);
    expect(JSON.parse(stderr).error).toBe(
      `Amount is too small to mint from "${usdt.symbol}": it mints 0`,
    );
  });

  it("does not read the preview with --min-out and --skip-state-checks", async function () {
    const amountIn = parseUnits("0.000001", usdt.decimals);
    const { to: gateway } = await runCli<TransactionRequest>(mintOnFork());
    const preview = await previewDeposit(publicClient, {
      address: gateway,
      amountIn,
      tokenIn: usdt.address,
    });
    expect(preview).toBe(0n);

    const request = await runCli<TransactionRequest>(
      mintOnFork([
        "--from",
        usdt.symbol,
        "--amount",
        "0.000001",
        "--min-out",
        "1",
        "--skip-state-checks",
      ]),
    );
    expect(request.data).toBe(
      encodeFunctionData({
        abi: depositAbi,
        args: [
          usdt.address,
          amountIn,
          parseUnits("1", vusd.decimals),
          TEST_ADDRESS,
        ],
        functionName: "deposit",
      }),
    );
  });

  it("still rejects an amount that would mint zero with --skip-state-checks", async function () {
    const { exitCode, stderr } = await runCliRaw(
      mintOnFork([
        "--from",
        usdt.symbol,
        "--amount",
        "0.000001",
        "--skip-state-checks",
      ]),
    );
    expect(exitCode).toBe(1);
    expect(JSON.parse(stderr).error).toBe(
      `Amount is too small to mint from "${usdt.symbol}": it mints 0`,
    );
  });

  it("rejects --min-out with --slippage as a usage error", async function () {
    const { exitCode, stderr } = await runCliRaw(
      mintOnFork(["--min-out", "1", "--slippage", slippage]),
    );
    expect(exitCode).toBe(1);
    expect(stderr).toContain(
      "option '--min-out <n>' cannot be used with option '--slippage <percent>'",
    );
  });

  it.for([
    ["--min-out", "0"],
    ["--amount", "0"],
    ["--amount", "abc"],
    ["--amount", "-1"],
    ["--slippage", "101"],
    ["--slippage", "0.25"],
    ["--receiver", "notanaddress"],
  ])("rejects %s %s as a usage error", async function ([flag, value]) {
    // Later occurrences win in commander, so appending overrides the default.
    const { exitCode, stderr } = await runCliRaw(mintOnFork([flag, value]));
    expect(exitCode).toBe(1);
    expect(stderr).toContain(`option '${flag}`);
  });
});
