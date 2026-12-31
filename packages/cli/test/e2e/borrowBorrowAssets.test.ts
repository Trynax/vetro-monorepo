import { TEST_ADDRESS } from "@hemilabs/anvil-fork-setup/utils";
import { blueAbi } from "@morpho-org/blue-sdk-viem";
import {
  marketIds,
  morphoBlueAddress,
} from "@vetro-protocol/morpho-blue-market";
import {
  type Address,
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
import { getChainId, readContract, setCode } from "viem/actions";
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

describe("borrow borrow-assets", function () {
  const rpcUrl = inject("anvilUrl");
  const { publicClient, testClient } = createClients(rpcUrl);

  const borrowOnFork = (extra: string[] = []) => [
    "borrow",
    "borrow-assets",
    ...extra,
    "--rpc-url",
    rpcUrl,
  ];

  const hemiBtcPair = `${hemiBtc.symbol}/${vusd.symbol}`;
  const liquidity = parseUnits("1000000", vusd.decimals);
  const newAddress = () => privateKeyToAddress(generatePrivateKey());

  const openPosition = async function ({
    borrowAssets = 0n,
    collateral = "1",
    liquidity: supplied = liquidity,
    marketId,
  }: {
    borrowAssets?: bigint;
    collateral?: string;
    liquidity?: bigint;
    marketId: Hash;
  }) {
    const { collateralToken } = await readMarketParams({
      client: publicClient,
      marketId,
    });
    const token = [hemiBtc, weth].find((candidate) =>
      isAddressEqual(candidate.address, collateralToken),
    )!;
    await fundTestAccount({ amount: collateral, rpcUrl, token });
    await openBorrowPosition({
      borrowAssets,
      collateral: parseUnits(collateral, token.decimals),
      liquidity: supplied,
      marketId,
      rpcUrl,
    });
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

  const readLoanBalance = (account: Address) =>
    balanceOf(publicClient, { account, address: vusd.address });

  const decodeBorrow = function (request: TransactionRequest) {
    const decoded = decodeFunctionData({ abi: blueAbi, data: request.data });
    if (decoded.functionName !== "borrow") {
      throw new Error(`Unexpected function: ${decoded.functionName}`);
    }
    return decoded.args;
  };

  const maxBorrowError = ({
    account,
    amount,
    maxBorrow,
  }: {
    account: Address;
    amount: bigint;
    maxBorrow: bigint;
  }) =>
    `Amount exceeds the max borrow: ${formatUnits(amount, vusd.decimals)} VUSD is above the ${formatUnits(maxBorrow, vusd.decimals)} VUSD that "${account}" can borrow`;

  const borrowAndCheck = async function ({
    amount,
    marketId,
  }: {
    amount: string;
    marketId: Hash;
  }) {
    const receiver = newAddress();
    const marketParams = await readMarketParams({
      client: publicClient,
      marketId,
    });

    const request = await runCli<TransactionRequest>(
      borrowOnFork([
        "--market",
        marketId,
        "--amount",
        amount,
        "--account",
        TEST_ADDRESS,
        "--receiver",
        receiver,
      ]),
    );

    const assets = parseUnits(amount, vusd.decimals);
    expect(request.chainId).toBe(numberToHex(await getChainId(publicClient)));
    expect(isAddressEqual(request.to, morphoBlueAddress)).toBe(true);
    expect(request.value).toBe("0x0");
    const [decodedParams, decodedAssets, shares, onBehalf, decodedReceiver] =
      decodeBorrow(request);
    expect(
      isAddressEqual(
        decodedParams.collateralToken,
        marketParams.collateralToken,
      ),
    ).toBe(true);
    expect(isAddressEqual(decodedParams.irm, marketParams.irm)).toBe(true);
    expect(decodedParams.lltv).toBe(marketParams.lltv);
    expect(
      isAddressEqual(decodedParams.loanToken, marketParams.loanToken),
    ).toBe(true);
    expect(isAddressEqual(decodedParams.oracle, marketParams.oracle)).toBe(
      true,
    );
    expect(decodedAssets).toBe(assets);
    expect(shares).toBe(0n);
    expect(isAddressEqual(onBehalf, TEST_ADDRESS)).toBe(true);
    expect(isAddressEqual(decodedReceiver, receiver)).toBe(true);

    await fastForward({ rpcUrl, seconds: 60n });
    const [
      [, borrowSharesBefore, collateralBefore],
      [, , , totalBorrowSharesBefore],
    ] = await Promise.all([readPosition(marketId), readMarket(marketId)]);
    expect(await readLoanBalance(receiver)).toBe(0n);

    const receipt = await sendTransactionRequest({ request, rpcUrl });

    expect(receipt.status).toBe("success");
    const [
      [, borrowSharesAfter, collateralAfter],
      [, , totalBorrowAssetsAfter, totalBorrowSharesAfter],
    ] = await Promise.all([readPosition(marketId), readMarket(marketId)]);
    // Morpho Blue SharesMathLib.toSharesUp, on the market accrued in the same transaction.
    const denominator = totalBorrowAssetsAfter - assets + 1n;
    const expectedShares =
      (assets * (totalBorrowSharesBefore + 1_000_000n) + denominator - 1n) /
      denominator;
    const [event] = parseEventLogs({
      abi: blueAbi,
      eventName: "Borrow",
      logs: receipt.logs,
    });
    expect(event.args.assets).toBe(assets);
    expect(isAddressEqual(event.args.caller, TEST_ADDRESS)).toBe(true);
    expect(event.args.id).toBe(marketId);
    expect(isAddressEqual(event.args.onBehalf, TEST_ADDRESS)).toBe(true);
    expect(isAddressEqual(event.args.receiver, receiver)).toBe(true);
    expect(event.args.shares).toBe(expectedShares);
    expect(borrowSharesAfter).toBe(borrowSharesBefore + expectedShares);
    expect(collateralAfter).toBe(collateralBefore);
    expect(totalBorrowSharesAfter).toBe(
      totalBorrowSharesBefore + expectedShares,
    );
    expect(await readLoanBalance(receiver)).toBe(assets);
  };

  it.for(marketIds)(
    "opens a debt on the account position in market %s and pays the receiver once the calldata is broadcast",
    async function (marketId) {
      await withSnapshot({
        rpcUrl,
        async run() {
          await openPosition({ marketId });
          const [, borrowShares] = await readPosition(marketId);
          expect(borrowShares).toBe(0n);

          await borrowAndCheck({ amount: "100", marketId });
        },
      });
    },
  );

  it("borrows more on a position that has debt", async function () {
    const [marketId] = marketIds;
    await withSnapshot({
      rpcUrl,
      async run() {
        await openPosition({
          borrowAssets: parseUnits("100", vusd.decimals),
          marketId,
        });
        await fastForward({ rpcUrl, seconds: 86_400n });
        const [, borrowShares] = await readPosition(marketId);
        expect(borrowShares).toBeGreaterThan(0n);

        await borrowAndCheck({ amount: "50", marketId });
      },
    });
  });

  it("accepts the max borrow and rejects one base unit more", async function () {
    const [marketId] = marketIds;
    await withSnapshot({
      rpcUrl,
      async run() {
        await openPosition({
          borrowAssets: parseUnits("100", vusd.decimals),
          marketId,
        });
        await fastForward({ rpcUrl, seconds: 86_400n });
        const expected = await readExpectedPosition({ marketId, rpcUrl });
        const maxBorrow = BigInt(expected.position.maxBorrow!);
        expect(maxBorrow).toBeGreaterThan(0n);
        expect(maxBorrow).toBeLessThan(expected.liquidity);

        const args = (amount: bigint) =>
          borrowOnFork([
            "--market",
            marketId,
            "--amount",
            formatUnits(amount, vusd.decimals),
            "--account",
            TEST_ADDRESS,
            "--receiver",
            TEST_ADDRESS,
          ]);

        const request = await runCli<TransactionRequest>(args(maxBorrow));
        const [, assets] = decodeBorrow(request);
        expect(assets).toBe(maxBorrow);

        const { exitCode, stderr } = await runCliRaw(args(maxBorrow + 1n));
        expect(exitCode).toBe(1);
        expect(JSON.parse(stderr).error).toBe(
          maxBorrowError({
            account: TEST_ADDRESS,
            amount: maxBorrow + 1n,
            maxBorrow,
          }),
        );
      },
    });
  });

  it("caps the max borrow at the market liquidity", async function () {
    const [marketId] = marketIds;
    await withSnapshot({
      rpcUrl,
      async run() {
        await openPosition({
          collateral: "1000",
          liquidity: parseUnits("50", vusd.decimals),
          marketId,
        });
        const expected = await readExpectedPosition({ marketId, rpcUrl });
        expect(expected.maxBorrowAssets).toBeGreaterThan(expected.liquidity);

        const args = (amount: bigint) =>
          borrowOnFork([
            "--market",
            marketId,
            "--amount",
            formatUnits(amount, vusd.decimals),
            "--account",
            TEST_ADDRESS,
            "--receiver",
            TEST_ADDRESS,
          ]);

        const request = await runCli<TransactionRequest>(
          args(expected.liquidity),
        );
        const [, assets] = decodeBorrow(request);
        expect(assets).toBe(expected.liquidity);

        const { exitCode, stderr } = await runCliRaw(
          args(expected.liquidity + 1n),
        );
        expect(exitCode).toBe(1);
        expect(JSON.parse(stderr).error).toBe(
          maxBorrowError({
            account: TEST_ADDRESS,
            amount: expected.liquidity + 1n,
            maxBorrow: expected.liquidity,
          }),
        );
      },
    });
  });

  it("rejects any amount when the account has no collateral", async function () {
    const account = newAddress();
    const { exitCode, stderr } = await runCliRaw(
      borrowOnFork([
        "--market",
        hemiBtcPair,
        "--amount",
        "1",
        "--account",
        account,
        "--receiver",
        account,
      ]),
    );
    expect(exitCode).toBe(1);
    expect(JSON.parse(stderr).error).toBe(
      maxBorrowError({
        account,
        amount: parseUnits("1", vusd.decimals),
        maxBorrow: 0n,
      }),
    );
  });

  it("fails when the oracle gives no price", async function () {
    const [marketId] = marketIds;
    await withSnapshot({
      rpcUrl,
      async run() {
        const { oracle } = await readMarketParams({
          client: publicClient,
          marketId,
        });
        await setCode(testClient, {
          address: oracle,
          bytecode: "0x60006000fd",
        });

        const { exitCode, stderr } = await runCliRaw(
          borrowOnFork([
            "--market",
            marketId,
            "--amount",
            "1",
            "--account",
            TEST_ADDRESS,
            "--receiver",
            TEST_ADDRESS,
          ]),
        );
        expect(exitCode).toBe(1);
        expect(JSON.parse(stderr).error).toBe(
          `Cannot read the max borrow of "${TEST_ADDRESS}": the oracle of market "${marketId}" gives no price`,
        );
      },
    });
  });

  it("prints the calldata for an amount above the max borrow with --skip-state-checks", async function () {
    const [marketId] = marketIds;
    const account = newAddress();
    const receiver = newAddress();
    const args = [
      "--market",
      marketId,
      "--amount",
      "1",
      "--account",
      account,
      "--receiver",
      receiver,
    ];

    const { exitCode, stderr } = await runCliRaw(borrowOnFork(args));
    expect(exitCode).toBe(1);
    expect(JSON.parse(stderr).error).toBe(
      maxBorrowError({
        account,
        amount: parseUnits("1", vusd.decimals),
        maxBorrow: 0n,
      }),
    );

    const skipped = await runCli<TransactionRequest>(
      borrowOnFork([...args, "--skip-state-checks"]),
    );
    expect(skipped.data).toBe(
      encodeFunctionData({
        abi: blueAbi,
        args: [
          await readMarketParams({ client: publicClient, marketId }),
          parseUnits("1", vusd.decimals),
          0n,
          account,
          receiver,
        ],
        functionName: "borrow",
      }),
    );
  });

  it("rejects an amount with more decimals than the loan token supports", async function () {
    const { exitCode, stderr } = await runCliRaw(
      borrowOnFork([
        "--market",
        hemiBtcPair,
        "--amount",
        "0.0000000000000000001",
        "--account",
        TEST_ADDRESS,
        "--receiver",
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
      borrowOnFork([
        "--market",
        value,
        "--amount",
        "1",
        "--account",
        TEST_ADDRESS,
        "--receiver",
        TEST_ADDRESS,
      ]),
    );
    expect(exitCode).toBe(1);
    expect(JSON.parse(stderr).error).toContain(
      `Not an enabled market: "${value}". Enabled markets: `,
    );
  });

  it.for([
    ["--account", "notanaddress", 'Invalid address: "notanaddress"'],
    [
      "--account",
      zeroAddress,
      `Account cannot be the zero address: "${zeroAddress}"`,
    ],
    ["--receiver", "notanaddress", 'Invalid address: "notanaddress"'],
    [
      "--receiver",
      zeroAddress,
      `Receiver cannot be the zero address: "${zeroAddress}"`,
    ],
  ])("rejects %s %s", async function ([option, value, message]) {
    const options: Record<string, string> = {
      "--account": TEST_ADDRESS,
      "--amount": "1",
      "--market": hemiBtcPair,
      "--receiver": TEST_ADDRESS,
      [option]: value,
    };
    const { exitCode, stderr } = await runCliRaw(
      borrowOnFork(Object.entries(options).flat()),
    );
    expect(exitCode).toBe(1);
    expect(stderr).toContain(message);
  });

  it.for(["0", "abc", "-1"])(
    "rejects --amount %s as a usage error",
    async function (amount) {
      const { exitCode, stderr } = await runCliRaw(
        borrowOnFork([
          "--market",
          hemiBtcPair,
          "--amount",
          amount,
          "--account",
          TEST_ADDRESS,
          "--receiver",
          TEST_ADDRESS,
        ]),
      );
      expect(exitCode).toBe(1);
      expect(stderr).toContain("option '--amount");
    },
  );

  it.for(["--market", "--amount", "--account", "--receiver"])(
    "rejects a missing %s option",
    async function (missing) {
      const options: Record<string, string> = {
        "--account": TEST_ADDRESS,
        "--amount": "1",
        "--market": hemiBtcPair,
        "--receiver": TEST_ADDRESS,
      };
      const { exitCode, stderr } = await runCliRaw(
        borrowOnFork(
          Object.entries(options)
            .filter(([option]) => option !== missing)
            .flat(),
        ),
      );
      expect(exitCode).toBe(1);
      expect(stderr).toContain(`required option '${missing} `);
    },
  );
});
