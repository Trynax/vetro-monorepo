import { TEST_ADDRESS } from "@hemilabs/anvil-fork-setup/utils";
import { blueAbi } from "@morpho-org/blue-sdk-viem";
import {
  marketIds,
  morphoBlueAddress,
} from "@vetro-protocol/morpho-blue-market";
import {
  type Address,
  type Hash,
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
  setCode,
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

describe("borrow withdraw-collateral", function () {
  const rpcUrl = inject("anvilUrl");
  const { publicClient, testClient } = createClients(rpcUrl);

  const withdrawOnFork = (extra: string[]) => [
    "borrow",
    "withdraw-collateral",
    ...extra,
    "--rpc-url",
    rpcUrl,
  ];

  const hemiBtcPair = `${hemiBtc.symbol}/${vusd.symbol}`;
  const validOptions: Record<string, string> = {
    "--account": TEST_ADDRESS,
    "--amount": "1",
    "--market": hemiBtcPair,
    "--receiver": TEST_ADDRESS,
  };
  const borrowAssets = parseUnits("100", vusd.decimals);
  const liquidity = parseUnits("1000000", vusd.decimals);
  const newAddress = () => privateKeyToAddress(generatePrivateKey());

  const withdrawArgs = ({
    account = TEST_ADDRESS,
    amount,
    market,
    receiver = TEST_ADDRESS,
  }: {
    account?: Address;
    amount: string;
    market: string;
    receiver?: Address;
  }) =>
    withdrawOnFork([
      "--market",
      market,
      "--amount",
      amount,
      "--account",
      account,
      "--receiver",
      receiver,
    ]);

  const openPosition = async function ({
    debt = 0n,
    marketId,
  }: {
    debt?: bigint;
    marketId: Hash;
  }) {
    const { collateralToken } = await readMarketParams({
      client: publicClient,
      marketId,
    });
    const token = [hemiBtc, weth].find((candidate) =>
      isAddressEqual(candidate.address, collateralToken),
    )!;
    await fundTestAccount({ amount: "1", rpcUrl, token });
    await openBorrowPosition({
      borrowAssets: debt,
      collateral: parseUnits("1", token.decimals),
      liquidity: debt > 0n ? liquidity : 0n,
      marketId,
      rpcUrl,
    });
    return token;
  };

  const breakOracle = async function (marketId: Hash) {
    const { oracle } = await readMarketParams({
      client: publicClient,
      marketId,
    });
    await setCode(testClient, { address: oracle, bytecode: "0x60006000fd" });
  };

  const readPosition = (marketId: Hash) =>
    readContract(publicClient, {
      abi: blueAbi,
      address: morphoBlueAddress,
      args: [marketId, TEST_ADDRESS],
      functionName: "position",
    });

  const expectedData = async ({
    assets,
    marketId,
    receiver = TEST_ADDRESS,
  }: {
    assets: bigint;
    marketId: Hash;
    receiver?: Address;
  }) =>
    encodeFunctionData({
      abi: blueAbi,
      args: [
        await readMarketParams({ client: publicClient, marketId }),
        assets,
        TEST_ADDRESS,
        receiver,
      ],
      functionName: "withdrawCollateral",
    });

  const withdrawableError = ({
    account = TEST_ADDRESS,
    amount,
    withdrawable,
  }: {
    account?: Address;
    amount: bigint;
    withdrawable: bigint;
  }) =>
    `Amount exceeds the withdrawable collateral: ${formatUnits(amount, hemiBtc.decimals)} hemiBTC is above the ${formatUnits(withdrawable, hemiBtc.decimals)} hemiBTC that "${account}" can withdraw`;

  const withdrawAndCheck = async function ({
    amount,
    marketId,
    token,
  }: {
    amount: string;
    marketId: Hash;
    token: { address: Address; decimals: number };
  }) {
    const receiver = newAddress();
    const request = await runCli<TransactionRequest>(
      withdrawArgs({ amount, market: marketId, receiver }),
    );

    const assets = parseUnits(amount, token.decimals);
    expect(request.chainId).toBe(numberToHex(await getChainId(publicClient)));
    expect(isAddressEqual(request.to, morphoBlueAddress)).toBe(true);
    expect(request.value).toBe("0x0");
    expect(request.data).toBe(
      await expectedData({ assets, marketId, receiver }),
    );

    await fastForward({ rpcUrl, seconds: 60n });
    const [supplyShares, borrowShares, collateralBefore] =
      await readPosition(marketId);
    const readReceiverBalance = () =>
      balanceOf(publicClient, { account: receiver, address: token.address });
    expect(await readReceiverBalance()).toBe(0n);

    const receipt = await sendTransactionRequest({ request, rpcUrl });

    expect(receipt.status).toBe("success");
    const events = parseEventLogs({
      abi: blueAbi,
      eventName: "WithdrawCollateral",
      logs: receipt.logs,
    });
    expect(events).toHaveLength(1);
    const [{ args }] = events;
    expect(args.assets).toBe(assets);
    expect(isAddressEqual(args.caller, TEST_ADDRESS)).toBe(true);
    expect(args.id).toBe(marketId);
    expect(isAddressEqual(args.onBehalf, TEST_ADDRESS)).toBe(true);
    expect(isAddressEqual(args.receiver, receiver)).toBe(true);
    expect(await readPosition(marketId)).toEqual([
      supplyShares,
      borrowShares,
      collateralBefore - assets,
    ]);
    expect(await readReceiverBalance()).toBe(assets);
  };

  it.for(marketIds)(
    "withdraws collateral of market %s from the account position to the receiver once the calldata is broadcast",
    async function (marketId) {
      await withSnapshot({
        rpcUrl,
        async run() {
          const token = await openPosition({ marketId });
          const [, , collateral] = await readPosition(marketId);
          expect(collateral).toBe(parseUnits("1", token.decimals));

          await withdrawAndCheck({ amount: "0.25", marketId, token });
        },
      });
    },
  );

  it("withdraws from a position that has debt", async function () {
    const [marketId] = marketIds;
    await withSnapshot({
      rpcUrl,
      async run() {
        const token = await openPosition({ debt: borrowAssets, marketId });
        await fastForward({ rpcUrl, seconds: 86_400n });
        const [, borrowShares] = await readPosition(marketId);
        expect(borrowShares).toBeGreaterThan(0n);

        await withdrawAndCheck({ amount: "0.5", marketId, token });
      },
    });
  });

  it("accepts the withdrawable collateral, rejects one base unit more, and prints the calldata above it with --skip-state-checks", async function () {
    const [marketId] = marketIds;
    await withSnapshot({
      rpcUrl,
      async run() {
        await openPosition({ debt: borrowAssets, marketId });
        await fastForward({ rpcUrl, seconds: 86_400n });
        const { position } = await readExpectedPosition({ marketId, rpcUrl });
        const collateral = BigInt(position.collateral);
        const withdrawable = BigInt(position.withdrawableCollateral!);
        expect(withdrawable).toBeGreaterThan(0n);
        expect(withdrawable).toBeLessThan(collateral);

        const args = (amount: bigint) =>
          withdrawArgs({
            amount: formatUnits(amount, hemiBtc.decimals),
            market: marketId,
          });

        const request = await runCli<TransactionRequest>(args(withdrawable));
        expect(request.data).toBe(
          await expectedData({ assets: withdrawable, marketId }),
        );

        const { exitCode, stderr } = await runCliRaw(args(withdrawable + 1n));
        expect(exitCode).toBe(1);
        expect(JSON.parse(stderr).error).toBe(
          withdrawableError({ amount: withdrawable + 1n, withdrawable }),
        );

        const { data, to } = await runCli<TransactionRequest>([
          ...args(collateral),
          "--skip-state-checks",
        ]);
        expect(data).toBe(await expectedData({ assets: collateral, marketId }));
        await expect(
          call(publicClient, { account: TEST_ADDRESS, data, to }),
        ).rejects.toThrow("insufficient collateral");

        // Mined at the timestamp of the expected position, so no interest accrues after the check.
        const { timestamp } = await getBlock(publicClient);
        await setNextBlockTimestamp(testClient, { timestamp });
        const receipt = await sendTransactionRequest({ request, rpcUrl });

        expect(receipt.status).toBe("success");
        const [, , collateralAfter] = await readPosition(marketId);
        expect(collateralAfter).toBe(collateral - withdrawable);
      },
    });
  });

  it("withdraws the whole collateral of a position with no debt when the oracle reverts", async function () {
    const [marketId] = marketIds;
    await withSnapshot({
      rpcUrl,
      async run() {
        const token = await openPosition({ marketId });
        await breakOracle(marketId);

        await withdrawAndCheck({ amount: "1", marketId, token });

        const [, , collateral] = await readPosition(marketId);
        expect(collateral).toBe(0n);
      },
    });
  });

  it("fails when the position has debt and the oracle gives no price", async function () {
    const [marketId] = marketIds;
    await withSnapshot({
      rpcUrl,
      async run() {
        await openPosition({ debt: borrowAssets, marketId });
        await breakOracle(marketId);

        const { exitCode, stderr } = await runCliRaw(
          withdrawArgs({ amount: "0.1", market: marketId }),
        );
        expect(exitCode).toBe(1);
        expect(JSON.parse(stderr).error).toBe(
          `Cannot read the withdrawable collateral of "${TEST_ADDRESS}": the oracle of market "${marketId}" gives no price`,
        );
      },
    });
  });

  it("withdraws the whole collateral after repay --all", async function () {
    const [marketId] = marketIds;
    await withSnapshot({
      rpcUrl,
      async run() {
        const token = await openPosition({ debt: borrowAssets, marketId });
        await fastForward({ rpcUrl, seconds: 86_400n });
        await fundTestAccount({ amount: "200", rpcUrl, token: vusd });
        const approval = await sendTransactionRequest({
          request: await runCli<TransactionRequest>([
            "borrow",
            "approve",
            "--token",
            vusd.symbol,
            "--amount",
            "200",
            "--rpc-url",
            rpcUrl,
          ]),
          rpcUrl,
        });
        expect(approval.status).toBe("success");
        const repayAll = await runCli<TransactionRequest>([
          "borrow",
          "repay",
          "--market",
          marketId,
          "--all",
          "--on-behalf",
          TEST_ADDRESS,
          "--rpc-url",
          rpcUrl,
        ]);
        await fastForward({ rpcUrl, seconds: 60n });
        const repayment = await sendTransactionRequest({
          request: repayAll,
          rpcUrl,
        });
        expect(repayment.status).toBe("success");
        const [, borrowShares] = await readPosition(marketId);
        expect(borrowShares).toBe(0n);

        await withdrawAndCheck({ amount: "1", marketId, token });
      },
    });
  });

  it("rejects any amount when the account has no position", async function () {
    const account = newAddress();
    const { exitCode, stderr } = await runCliRaw(
      withdrawArgs({ account, amount: "1", market: hemiBtcPair }),
    );
    expect(exitCode).toBe(1);
    expect(JSON.parse(stderr).error).toBe(
      withdrawableError({
        account,
        amount: parseUnits("1", hemiBtc.decimals),
        withdrawable: 0n,
      }),
    );
  });

  it("rejects an amount with more decimals than the collateral token supports", async function () {
    const { exitCode, stderr } = await runCliRaw(
      withdrawArgs({ amount: "0.000000001", market: hemiBtcPair }),
    );
    expect(exitCode).toBe(1);
    expect(JSON.parse(stderr).error).toBe(
      `Amount has more decimals than "${hemiBtc.symbol}" supports: ${hemiBtc.decimals}`,
    );
  });

  it("rejects a market id that is not enabled", async function () {
    const value = keccak256("0x00");
    const { exitCode, stderr } = await runCliRaw(
      withdrawArgs({ amount: "1", market: value }),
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
    const { exitCode, stderr } = await runCliRaw(
      withdrawOnFork(
        Object.entries({ ...validOptions, [option]: value }).flat(),
      ),
    );
    expect(exitCode).toBe(1);
    expect(stderr).toContain(message);
  });

  it.for(["0", "abc", "-1"])(
    "rejects --amount %s as a usage error",
    async function (amount) {
      const { exitCode, stderr } = await runCliRaw(
        withdrawArgs({ amount, market: hemiBtcPair }),
      );
      expect(exitCode).toBe(1);
      expect(stderr).toContain("option '--amount");
    },
  );

  it.for(["--market", "--amount", "--account", "--receiver"])(
    "rejects a missing %s option",
    async function (missing) {
      const { exitCode, stderr } = await runCliRaw(
        withdrawOnFork(
          Object.entries(validOptions)
            .filter(([option]) => option !== missing)
            .flat(),
        ),
      );
      expect(exitCode).toBe(1);
      expect(stderr).toContain(`required option '${missing} `);
    },
  );
});
