import { TEST_ADDRESS } from "@hemilabs/anvil-fork-setup/utils";
import { blueAbi } from "@morpho-org/blue-sdk-viem";
import {
  marketIds,
  morphoBlueAddress,
} from "@vetro-protocol/morpho-blue-market";
import {
  type Hash,
  decodeFunctionData,
  encodeFunctionData,
  formatUnits,
  isAddressEqual,
  keccak256,
  numberToHex,
  parseEventLogs,
  parseUnits,
  zeroAddress,
} from "viem";
import { generatePrivateKey, privateKeyToAddress } from "viem/accounts";
import {
  call,
  getBlock,
  getChainId,
  readContract,
  setNextBlockTimestamp,
} from "viem/actions";
import { balanceOf } from "viem-erc20/actions";
import { describe, expect, inject, it } from "vitest";

import {
  type TransactionRequest,
  createClients,
  fastForward,
  fundTestAccount,
  hemiBtc,
  openBorrowPosition,
  readExpectedPosition,
  readMarketParams,
  runCli,
  runCliRaw,
  sendTransactionRequest,
  vusd,
  weth,
  withSnapshot,
} from "./helpers.ts";

describe("borrow repay", function () {
  const rpcUrl = inject("anvilUrl");
  const { publicClient, testClient } = createClients(rpcUrl);

  const repayOnFork = (extra: string[] = []) => [
    "borrow",
    "repay",
    ...extra,
    "--rpc-url",
    rpcUrl,
  ];

  const hemiBtcPair = `${hemiBtc.symbol}/${vusd.symbol}`;
  const borrowAssets = parseUnits("100", vusd.decimals);
  const liquidity = parseUnits("1000000", vusd.decimals);

  const openDebt = async function (marketId: Hash) {
    const { collateralToken } = await readMarketParams({
      client: publicClient,
      marketId,
    });
    const token = [hemiBtc, weth].find((candidate) =>
      isAddressEqual(candidate.address, collateralToken),
    )!;
    await fundTestAccount({ amount: "1", rpcUrl, token });
    await openBorrowPosition({
      borrowAssets,
      collateral: parseUnits("1", token.decimals),
      liquidity,
      marketId,
      rpcUrl,
    });
    await fastForward({ rpcUrl, seconds: 86_400n });
  };

  const approveLoanToken = async function (amount: string) {
    const receipt = await sendTransactionRequest({
      request: await runCli<TransactionRequest>([
        "borrow",
        "approve",
        "--token",
        vusd.symbol,
        "--amount",
        amount,
        "--rpc-url",
        rpcUrl,
      ]),
      rpcUrl,
    });
    expect(receipt.status).toBe("success");
  };

  const readPosition = (marketId: Hash) =>
    readContract(publicClient, {
      abi: blueAbi,
      address: morphoBlueAddress,
      args: [marketId, TEST_ADDRESS],
      functionName: "position",
    });

  const readMarket = (marketId: Hash) =>
    readContract(publicClient, {
      abi: blueAbi,
      address: morphoBlueAddress,
      args: [marketId],
      functionName: "market",
    });

  const readLoanBalance = () =>
    balanceOf(publicClient, { account: TEST_ADDRESS, address: vusd.address });

  const decodeRepay = function (request: TransactionRequest) {
    const decoded = decodeFunctionData({ abi: blueAbi, data: request.data });
    if (decoded.functionName !== "repay") {
      throw new Error(`Unexpected function: ${decoded.functionName}`);
    }
    return decoded.args;
  };

  it.for(marketIds)(
    "repays the debt of the on-behalf position in market %s once the calldata is broadcast",
    async function (marketId) {
      await withSnapshot({
        rpcUrl,
        async run() {
          await openDebt(marketId);
          await approveLoanToken("40");
          const marketParams = await readMarketParams({
            client: publicClient,
            marketId,
          });
          const [
            [, borrowSharesBefore, collateralBefore],
            [, , , totalBorrowSharesBefore],
            balanceBefore,
          ] = await Promise.all([
            readPosition(marketId),
            readMarket(marketId),
            readLoanBalance(),
          ]);

          const request = await runCli<TransactionRequest>(
            repayOnFork([
              "--market",
              marketId,
              "--amount",
              "40",
              "--on-behalf",
              TEST_ADDRESS,
            ]),
          );

          const assets = parseUnits("40", vusd.decimals);
          expect(request.chainId).toBe(
            numberToHex(await getChainId(publicClient)),
          );
          expect(isAddressEqual(request.to, morphoBlueAddress)).toBe(true);
          expect(request.value).toBe("0x0");
          const [decodedParams, decodedAssets, shares, onBehalf, data] =
            decodeRepay(request);
          expect(
            isAddressEqual(
              decodedParams.collateralToken,
              marketParams.collateralToken,
            ),
          ).toBe(true);
          expect(isAddressEqual(decodedParams.irm, marketParams.irm)).toBe(
            true,
          );
          expect(decodedParams.lltv).toBe(marketParams.lltv);
          expect(
            isAddressEqual(decodedParams.loanToken, marketParams.loanToken),
          ).toBe(true);
          expect(
            isAddressEqual(decodedParams.oracle, marketParams.oracle),
          ).toBe(true);
          expect(decodedAssets).toBe(assets);
          expect(shares).toBe(0n);
          expect(isAddressEqual(onBehalf, TEST_ADDRESS)).toBe(true);
          expect(data).toBe("0x");

          const receipt = await sendTransactionRequest({ request, rpcUrl });

          expect(receipt.status).toBe("success");
          const [
            [, borrowSharesAfter, collateralAfter],
            [, , totalBorrowAssetsAfter, totalBorrowSharesAfter],
          ] = await Promise.all([readPosition(marketId), readMarket(marketId)]);
          // Morpho Blue SharesMathLib.toSharesDown, on the market accrued in the same transaction.
          const expectedShares =
            (assets * (totalBorrowSharesBefore + 1_000_000n)) /
            (totalBorrowAssetsAfter + assets + 1n);
          expect(expectedShares).toBeGreaterThan(0n);
          const [event] = parseEventLogs({
            abi: blueAbi,
            eventName: "Repay",
            logs: receipt.logs,
          });
          expect(event.args.assets).toBe(assets);
          expect(isAddressEqual(event.args.caller, TEST_ADDRESS)).toBe(true);
          expect(event.args.id).toBe(marketId);
          expect(isAddressEqual(event.args.onBehalf, TEST_ADDRESS)).toBe(true);
          expect(event.args.shares).toBe(expectedShares);
          expect(borrowSharesAfter).toBe(borrowSharesBefore - expectedShares);
          expect(collateralAfter).toBe(collateralBefore);
          expect(totalBorrowSharesAfter).toBe(
            totalBorrowSharesBefore - expectedShares,
          );
          expect(await readLoanBalance()).toBe(balanceBefore - assets);
        },
      });
    },
  );

  it("accepts the whole debt and rejects one base unit more", async function () {
    const [marketId] = marketIds;
    await withSnapshot({
      rpcUrl,
      async run() {
        await openDebt(marketId);
        await fundTestAccount({ amount: "200", rpcUrl, token: vusd });
        await approveLoanToken("200");
        const expected = await readExpectedPosition({ marketId, rpcUrl });
        const debt = BigInt(expected.position.borrowAssets);
        expect(debt).toBeGreaterThan(borrowAssets);

        const request = await runCli<TransactionRequest>(
          repayOnFork([
            "--market",
            marketId,
            "--amount",
            formatUnits(debt, vusd.decimals),
            "--on-behalf",
            TEST_ADDRESS,
          ]),
        );
        const [, assets] = decodeRepay(request);
        expect(assets).toBe(debt);

        const tooMuch = debt + 1n;
        const { exitCode, stderr } = await runCliRaw(
          repayOnFork([
            "--market",
            marketId,
            "--amount",
            formatUnits(tooMuch, vusd.decimals),
            "--on-behalf",
            TEST_ADDRESS,
          ]),
        );
        expect(exitCode).toBe(1);
        expect(JSON.parse(stderr).error).toBe(
          `Amount exceeds the debt: ${formatUnits(tooMuch, vusd.decimals)} VUSD is above the ${formatUnits(debt, vusd.decimals)} VUSD that "${TEST_ADDRESS}" owes`,
        );

        // At the same timestamp, the debt rounds up and its shares round down, so the repay underflows.
        await fastForward({ rpcUrl, seconds: 60n });
        const receipt = await sendTransactionRequest({ request, rpcUrl });
        expect(receipt.status).toBe("success");
        const [, borrowShares] = await readPosition(marketId);
        expect(borrowShares).toBeGreaterThan(0n);
      },
    });
  });

  it.for(marketIds)(
    "repays the whole debt of market %s with --all, and the allowance must cover the interest accrued after the calldata is printed",
    async function (marketId) {
      await withSnapshot({
        rpcUrl,
        async run() {
          await openDebt(marketId);
          await fundTestAccount({ amount: "200", rpcUrl, token: vusd });
          const { position: printed } = await readExpectedPosition({
            marketId,
            rpcUrl,
          });
          const printedDebt = BigInt(printed.borrowAssets);
          await approveLoanToken(formatUnits(printedDebt, vusd.decimals));
          const [marketParams, [supplyShares, borrowShares, collateral]] =
            await Promise.all([
              readMarketParams({ client: publicClient, marketId }),
              readPosition(marketId),
            ]);
          expect(borrowShares).toBeGreaterThan(0n);

          const args = repayOnFork([
            "--market",
            marketId,
            "--all",
            "--on-behalf",
            TEST_ADDRESS,
          ]);
          const request = await runCli<TransactionRequest>(args);

          expect(request.chainId).toBe(
            numberToHex(await getChainId(publicClient)),
          );
          expect(isAddressEqual(request.to, morphoBlueAddress)).toBe(true);
          expect(request.value).toBe("0x0");
          expect(request.data).toBe(
            encodeFunctionData({
              abi: blueAbi,
              args: [marketParams, 0n, borrowShares, TEST_ADDRESS, "0x"],
              functionName: "repay",
            }),
          );

          expect(
            await runCli<TransactionRequest>([...args, "--skip-state-checks"]),
          ).toEqual(request);

          await fastForward({ rpcUrl, seconds: 86_400n });
          await expect(
            call(publicClient, {
              account: TEST_ADDRESS,
              data: request.data,
              to: request.to,
            }),
          ).rejects.toThrow("transferFrom reverted");

          await approveLoanToken("200");
          const { position: expected } = await readExpectedPosition({
            marketId,
            rpcUrl,
          });
          const debt = BigInt(expected.borrowAssets);
          expect(debt).toBeGreaterThan(printedDebt);
          const [[, , , totalBorrowSharesBefore], balanceBefore, latest] =
            await Promise.all([
              readMarket(marketId),
              readLoanBalance(),
              getBlock(publicClient),
            ]);

          // Mined at the timestamp of the expected position, so the debt is the same.
          await setNextBlockTimestamp(testClient, {
            timestamp: latest.timestamp,
          });
          const receipt = await sendTransactionRequest({ request, rpcUrl });

          expect(receipt.status).toBe("success");
          const [event] = parseEventLogs({
            abi: blueAbi,
            eventName: "Repay",
            logs: receipt.logs,
          });
          expect(event.args.assets).toBe(debt);
          expect(event.args.shares).toBe(borrowShares);
          expect(await readPosition(marketId)).toEqual([
            supplyShares,
            0n,
            collateral,
          ]);
          const [, , , totalBorrowSharesAfter] = await readMarket(marketId);
          expect(totalBorrowSharesAfter).toBe(
            totalBorrowSharesBefore - borrowShares,
          );
          expect(await readLoanBalance()).toBe(balanceBefore - debt);
        },
      });
    },
  );

  it("reverts the --all calldata when the debt goes down before it is mined", async function () {
    const [marketId] = marketIds;
    await withSnapshot({
      rpcUrl,
      async run() {
        await openDebt(marketId);
        await fundTestAccount({ amount: "200", rpcUrl, token: vusd });
        await approveLoanToken("200");
        const repayArgs = ["--market", marketId, "--on-behalf", TEST_ADDRESS];
        const repayAll = await runCli<TransactionRequest>(
          repayOnFork([...repayArgs, "--all"]),
        );
        const { status } = await sendTransactionRequest({
          request: await runCli<TransactionRequest>(
            repayOnFork([...repayArgs, "--amount", "10"]),
          ),
          rpcUrl,
        });
        expect(status).toBe("success");

        // Panic 0x11 is the arithmetic underflow of the borrow shares.
        await expect(
          call(publicClient, {
            account: TEST_ADDRESS,
            data: repayAll.data,
            to: repayAll.to,
          }),
        ).rejects.toThrow(/0x11|underflow/);
      },
    });
  });

  it("rejects --all when the on-behalf position has no debt, also with --skip-state-checks", async function () {
    const [marketId] = marketIds;
    const account = privateKeyToAddress(generatePrivateKey());
    for (const extra of [[], ["--skip-state-checks"]]) {
      const { exitCode, stderr } = await runCliRaw(
        repayOnFork([
          "--market",
          marketId,
          "--all",
          "--on-behalf",
          account,
          ...extra,
        ]),
      );
      expect(exitCode).toBe(1);
      expect(JSON.parse(stderr).error).toBe(
        `No debt to repay: "${account}" owes nothing in the market "${marketId}"`,
      );
    }
  });

  it("rejects --amount together with --all as a usage error", async function () {
    const { exitCode, stderr } = await runCliRaw(
      repayOnFork([
        "--market",
        hemiBtcPair,
        "--amount",
        "1",
        "--all",
        "--on-behalf",
        TEST_ADDRESS,
      ]),
    );
    expect(exitCode).toBe(1);
    expect(stderr).toContain(
      "option '--amount <n>' cannot be used with option '--all'",
    );
  });

  it("rejects any amount when the on-behalf position has no debt", async function () {
    const account = privateKeyToAddress(generatePrivateKey());
    const { exitCode, stderr } = await runCliRaw(
      repayOnFork([
        "--market",
        hemiBtcPair,
        "--amount",
        "1",
        "--on-behalf",
        account,
      ]),
    );
    expect(exitCode).toBe(1);
    expect(JSON.parse(stderr).error).toBe(
      `Amount exceeds the debt: 1 VUSD is above the 0 VUSD that "${account}" owes`,
    );
  });

  it("prints the calldata for an amount above the debt with --skip-state-checks", async function () {
    const [marketId] = marketIds;
    const account = privateKeyToAddress(generatePrivateKey());
    const args = [
      "--market",
      marketId,
      "--amount",
      "1",
      "--on-behalf",
      account,
    ];

    const { exitCode, stderr } = await runCliRaw(repayOnFork(args));
    expect(exitCode).toBe(1);
    expect(JSON.parse(stderr).error).toBe(
      `Amount exceeds the debt: 1 VUSD is above the 0 VUSD that "${account}" owes`,
    );

    const skipped = await runCli<TransactionRequest>(
      repayOnFork([...args, "--skip-state-checks"]),
    );
    expect(skipped.data).toBe(
      encodeFunctionData({
        abi: blueAbi,
        args: [
          await readMarketParams({ client: publicClient, marketId }),
          parseUnits("1", vusd.decimals),
          0n,
          account,
          "0x",
        ],
        functionName: "repay",
      }),
    );
  });

  it("rejects an amount with more decimals than the loan token supports", async function () {
    const { exitCode, stderr } = await runCliRaw(
      repayOnFork([
        "--market",
        hemiBtcPair,
        "--amount",
        "0.0000000000000000001",
        "--on-behalf",
        TEST_ADDRESS,
      ]),
    );
    expect(exitCode).toBe(1);
    expect(JSON.parse(stderr).error).toBe(
      `Amount has more decimals than "${vusd.symbol}" supports: ${vusd.decimals}`,
    );
  });

  it("rejects a market id that is not enabled", async function () {
    const value = keccak256("0x00");
    const { exitCode, stderr } = await runCliRaw(
      repayOnFork([
        "--market",
        value,
        "--amount",
        "1",
        "--on-behalf",
        TEST_ADDRESS,
      ]),
    );
    expect(exitCode).toBe(1);
    expect(JSON.parse(stderr).error).toContain(
      `Not an enabled market: "${value}". Enabled markets: `,
    );
  });

  it.for([
    ["notanaddress", 'Invalid address: "notanaddress"'],
    [
      zeroAddress,
      `On-behalf address cannot be the zero address: "${zeroAddress}"`,
    ],
  ])("rejects --on-behalf %s", async function ([value, message]) {
    const { exitCode, stderr } = await runCliRaw(
      repayOnFork([
        "--market",
        hemiBtcPair,
        "--amount",
        "1",
        "--on-behalf",
        value,
      ]),
    );
    expect(exitCode).toBe(1);
    expect(stderr).toContain(message);
  });

  it.for(["0", "abc", "-1"])(
    "rejects --amount %s as a usage error",
    async function (amount) {
      const { exitCode, stderr } = await runCliRaw(
        repayOnFork([
          "--market",
          hemiBtcPair,
          "--amount",
          amount,
          "--on-behalf",
          TEST_ADDRESS,
        ]),
      );
      expect(exitCode).toBe(1);
      expect(stderr).toContain("option '--amount");
    },
  );

  it.for([
    [
      ["--amount", "1", "--on-behalf", TEST_ADDRESS],
      "required option '--market",
    ],
    [
      ["--market", hemiBtcPair, "--on-behalf", TEST_ADDRESS],
      "one of '--amount <n>' or '--all' is required",
    ],
    [
      ["--market", hemiBtcPair, "--amount", "1"],
      "required option '--on-behalf",
    ],
  ] as const)(
    "rejects a missing option: %s",
    async function ([extra, message]) {
      const { exitCode, stderr } = await runCliRaw(repayOnFork([...extra]));
      expect(exitCode).toBe(1);
      expect(stderr).toContain(message);
    },
  );
});
