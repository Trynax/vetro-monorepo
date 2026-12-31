import {
  Address,
  BigInt,
  Bytes,
  crypto,
  ByteArray,
  DataSourceContext,
  ethereum,
} from "@graphprotocol/graph-ts";
import {
  assert,
  beforeEach,
  clearStore,
  createMockedFunction,
  dataSourceMock,
  describe,
  newMockEvent,
  test,
} from "matchstick-as/assembly/index";

import { UpdatedTreasury } from "../generated/templates/PeggedToken/PeggedToken";
import { AddedToWhitelist } from "../generated/templates/Treasury/Treasury";
import {
  EarningReported,
  LossReported,
} from "../generated/templates/YieldVault/YieldVault";
import {
  Deposit,
  MintFeeUpdated,
  RedeemFeeUpdated,
  Withdraw,
} from "../generated/vusdGateway/Gateway";
import {
  handleAddedToWhitelist,
  handleDeposit,
  handleEarningReported,
  handleGatewayStart,
  handleLossReported,
  handleMintFeeUpdated,
  handleRedeemFeeUpdated,
  handleUpdatedTreasury,
  handleWithdraw,
} from "../src/revenue";

import { createMockBlock } from "./earn-utils";

const gatewayString = "0x1111111111111111111111111111111111111111";
const gateway = Address.fromString(gatewayString);
const peggedToken = Address.fromString(
  "0x2222222222222222222222222222222222222222",
);
const treasuryA = Address.fromString(
  "0x3333333333333333333333333333333333333333",
);
const treasuryB = Address.fromString(
  "0x4444444444444444444444444444444444444444",
);
const usdt = Address.fromString("0x5555555555555555555555555555555555555555");
const usdc = Address.fromString("0x6666666666666666666666666666666666666666");
const vaultString = "0x7777777777777777777777777777777777777777";
const vault = Address.fromString(vaultString);
const otherVault = Address.fromString(
  "0x8888888888888888888888888888888888888888",
);
const strategy = Address.fromString(
  "0x9999999999999999999999999999999999999999",
);
const otherStrategy = Address.fromString(
  "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
);
const user = Address.fromString("0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb");
const yieldManager = Address.fromString(
  "0xcccccccccccccccccccccccccccccccccccccccc",
);
const ummRole = crypto.keccak256(ByteArray.fromUTF8("UMM_ROLE"));
const txHash = Bytes.fromHexString(
  "0x00000000000000000000000000000000000000000000000000000000000000ab",
);

// 2026-12-07 00:00:00 UTC, a Monday
const monday = BigInt.fromI32(1796601600);
const weekId = `${gatewayString}-${monday.toString()}`;

const zero = BigInt.zero();

function gatewayContext(): DataSourceContext {
  const context = new DataSourceContext();
  context.setBytes("gateway", gateway);
  return context;
}

function mockTreasury(
  treasury: Address,
  tokens: Address[],
  vaults: Address[],
  decimals: i32 = 6,
): void {
  createMockedFunction(
    treasury,
    "whitelistedTokens",
    "whitelistedTokens():(address[])",
  )
    .withArgs([])
    .returns([ethereum.Value.fromAddressArray(tokens)]);
  for (let i = 0; i < tokens.length; i++) {
    createMockedFunction(
      treasury,
      "tokenConfig",
      "tokenConfig(address):(address,address,uint256,bool,bool,uint8)",
    )
      .withArgs([ethereum.Value.fromAddress(tokens[i])])
      .returns([
        ethereum.Value.fromAddress(vaults[i]),
        ethereum.Value.fromAddress(Address.zero()),
        ethereum.Value.fromUnsignedBigInt(BigInt.fromI32(86400)),
        ethereum.Value.fromBoolean(true),
        ethereum.Value.fromBoolean(true),
        ethereum.Value.fromI32(decimals),
      ]);
  }
}

function mockUmmRole(
  treasury: Address,
  account: Address,
  hasRole: boolean,
): void {
  createMockedFunction(treasury, "hasRole", "hasRole(bytes32,address):(bool)")
    .withArgs([
      ethereum.Value.fromFixedBytes(Bytes.fromByteArray(ummRole)),
      ethereum.Value.fromAddress(account),
    ])
    .returns([ethereum.Value.fromBoolean(hasRole)]);
}

function mockShares(
  vaultAddress: Address,
  treasury: Address,
  treasuryShares: BigInt,
  totalSupply: BigInt,
): void {
  createMockedFunction(
    vaultAddress,
    "balanceOf",
    "balanceOf(address):(uint256)",
  )
    .withArgs([ethereum.Value.fromAddress(treasury)])
    .returns([ethereum.Value.fromUnsignedBigInt(treasuryShares)]);
  createMockedFunction(vaultAddress, "totalSupply", "totalSupply():(uint256)")
    .withArgs([])
    .returns([ethereum.Value.fromUnsignedBigInt(totalSupply)]);
}

function mockGatewayTreasury(treasury: Address): void {
  createMockedFunction(gateway, "treasury", "treasury():(address)")
    .withArgs([])
    .returns([ethereum.Value.fromAddress(treasury)]);
}

function newEvent(
  address: Address,
  params: ethereum.EventParam[],
  timestamp: BigInt,
): ethereum.Event {
  const event = newMockEvent();
  event.address = address;
  event.block.timestamp = timestamp;
  event.parameters = params;
  event.transaction.hash = txHash;
  return event;
}

const addressParam = (name: string, value: Address): ethereum.EventParam =>
  new ethereum.EventParam(name, ethereum.Value.fromAddress(value));

const uintParam = (name: string, value: BigInt): ethereum.EventParam =>
  new ethereum.EventParam(name, ethereum.Value.fromUnsignedBigInt(value));

function feeUpdateEvent(bps: i32, logIndex: i32): ethereum.Event {
  const event = newEvent(
    gateway,
    [
      addressParam("token", usdt),
      uintParam("previousFee", zero),
      uintParam("newFee", BigInt.fromI32(bps)),
    ],
    monday,
  );
  event.logIndex = BigInt.fromI32(logIndex);
  return event;
}

function updateMintFee(bps: i32, logIndex: i32): void {
  handleMintFeeUpdated(
    changetype<MintFeeUpdated>(feeUpdateEvent(bps, logIndex)),
  );
}

function updateRedeemFee(bps: i32, logIndex: i32): void {
  handleRedeemFeeUpdated(
    changetype<RedeemFeeUpdated>(feeUpdateEvent(bps, logIndex)),
  );
}

function startGateway(): void {
  createMockedFunction(gateway, "PEGGED_TOKEN", "PEGGED_TOKEN():(address)")
    .withArgs([])
    .returns([ethereum.Value.fromAddress(peggedToken)]);
  createMockedFunction(peggedToken, "decimals", "decimals():(uint8)")
    .withArgs([])
    .returns([ethereum.Value.fromI32(18)]);
  dataSourceMock.setAddress(gatewayString);
  handleGatewayStart(createMockBlock(BigInt.fromI32(1), monday));
}

function updateTreasury(previous: Address, next: Address): void {
  dataSourceMock.setAddressAndContext(
    peggedToken.toHexString(),
    gatewayContext(),
  );
  handleUpdatedTreasury(
    changetype<UpdatedTreasury>(
      newEvent(
        peggedToken,
        [
          addressParam("previousTreasury", previous),
          addressParam("newTreasury", next),
        ],
        monday,
      ),
    ),
  );
}

const topicOf = (signature: string): Bytes =>
  Bytes.fromByteArray(crypto.keccak256(ByteArray.fromUTF8(signature)));

const addressTopic = (value: Address): Bytes =>
  Bytes.fromHexString(
    `0x000000000000000000000000${value.toHexString().slice(2)}`,
  );

class ReceiptLog {
  address: Address = vault;
  fee: BigInt = zero;
  logIndex: i32 = 5;
  signature: string = "PerformanceFeePaid(address,uint256,uint256,uint256)";
  strategy: Address = strategy;
}

function toLog(receiptLog: ReceiptLog): ethereum.Log {
  const log = newMockEvent().receipt!.logs[0];
  log.address = receiptLog.address;
  log.data = ethereum.encode(
    ethereum.Value.fromTuple(
      changetype<ethereum.Tuple>([
        ethereum.Value.fromUnsignedBigInt(zero),
        ethereum.Value.fromUnsignedBigInt(zero),
        ethereum.Value.fromUnsignedBigInt(receiptLog.fee),
      ]),
    ),
  )!;
  log.logIndex = BigInt.fromI32(receiptLog.logIndex);
  log.topics = [
    topicOf(receiptLog.signature),
    addressTopic(receiptLog.strategy),
  ];
  return log;
}

function performanceFeeLog(fee: i32, logIndex: i32): ReceiptLog {
  const receiptLog = new ReceiptLog();
  receiptLog.fee = BigInt.fromI32(fee);
  receiptLog.logIndex = logIndex;
  return receiptLog;
}

class Report {
  logIndex: i32 = 10;
  loss: BigInt = zero;
  payback: BigInt = zero;
  profit: BigInt = zero;
  timestamp: BigInt = monday;
}

function reportEarning(report: Report, receiptLogs: ReceiptLog[]): void {
  const event = newEvent(
    vault,
    [
      addressParam("strategy", strategy),
      uintParam("profit", report.profit),
      uintParam("loss", report.loss),
      uintParam("payback", report.payback),
      uintParam("strategyDebt", zero),
      uintParam("vaultDebt", zero),
      uintParam("creditLine", zero),
    ],
    report.timestamp,
  );
  event.logIndex = BigInt.fromI32(report.logIndex);
  event.receipt!.logs = receiptLogs.map<ethereum.Log>((receiptLog) =>
    toLog(receiptLog),
  );
  handleEarningReported(changetype<EarningReported>(event));
}

function reportLoss(loss: BigInt): void {
  handleLossReported(
    changetype<LossReported>(
      newEvent(
        vault,
        [addressParam("strategy", strategy), uintParam("loss", loss)],
        monday,
      ),
    ),
  );
}

function deposit(
  tokenAmount: BigInt,
  logIndex: i32,
  receiver: Address = user,
): void {
  const event = newEvent(
    gateway,
    [
      addressParam("token", usdt),
      uintParam("tokenAmount", tokenAmount),
      uintParam("peggedTokenAmount", zero),
      addressParam("receiver", receiver),
    ],
    monday,
  );
  event.logIndex = BigInt.fromI32(logIndex);
  handleDeposit(changetype<Deposit>(event));
}

function withdraw(peggedTokenAmount: BigInt, logIndex: i32): void {
  const event = newEvent(
    gateway,
    [
      addressParam("token", usdt),
      uintParam("tokenAmount", zero),
      uintParam("peggedTokenAmount", peggedTokenAmount),
      addressParam("receiver", strategy),
    ],
    monday,
  );
  event.logIndex = BigInt.fromI32(logIndex);
  handleWithdraw(changetype<Withdraw>(event));
}

function assertRevenue(field: string, expected: string): void {
  assert.fieldEquals("RevenueWeek", weekId, field, expected);
  assert.fieldEquals("RevenueTotal", gatewayString, field, expected);
}

describe("revenue", function () {
  beforeEach(function () {
    clearStore();
    dataSourceMock.resetValues();
    startGateway();
    mockTreasury(treasuryA, [usdt], [vault]);
    updateTreasury(Address.zero(), treasuryA);
    mockGatewayTreasury(treasuryA);
    mockUmmRole(treasuryA, user, false);
    mockUmmRole(treasuryA, yieldManager, true);
  });

  test("creates a YieldVault template for each vault of the new Treasury", function () {
    mockTreasury(treasuryB, [usdt, usdc], [vault, otherVault]);
    updateTreasury(treasuryA, treasuryB);

    dataSourceMock.setAddressAndContext(
      treasuryB.toHexString(),
      gatewayContext(),
    );
    handleAddedToWhitelist(
      changetype<AddedToWhitelist>(
        newEvent(
          treasuryB,
          [
            addressParam("token", usdt),
            addressParam("vault", vault),
            addressParam("oracle", Address.zero()),
          ],
          monday,
        ),
      ),
    );

    assert.dataSourceCount("Treasury", 2);
    assert.dataSourceCount("YieldVault", 2);
    assert.dataSourceExists("YieldVault", vaultString);
    assert.fieldEquals(
      "GatewayState",
      gatewayString,
      "startedAt",
      monday.toString(),
    );
    assert.fieldEquals(
      "GatewayState",
      gatewayString,
      "treasury",
      treasuryB.toHexString(),
    );
  });

  test("keeps the first Vault data when a new Treasury registers the same vault", function () {
    mockTreasury(treasuryB, [usdt], [vault], 18);
    updateTreasury(treasuryA, treasuryB);

    assert.fieldEquals("Vault", vaultString, "assetDecimals", "6");
    assert.fieldEquals(
      "WhitelistedTokenState",
      `${gatewayString}-${usdt.toHexString()}`,
      "decimals",
      "18",
    );
  });

  test("ignores tokens added to a Treasury that is not the current one", function () {
    mockTreasury(treasuryB, [usdt], [vault]);
    updateTreasury(treasuryA, treasuryB);

    dataSourceMock.setAddressAndContext(
      treasuryA.toHexString(),
      gatewayContext(),
    );
    mockTreasury(treasuryA, [usdt, usdc], [vault, otherVault]);
    handleAddedToWhitelist(
      changetype<AddedToWhitelist>(
        newEvent(
          treasuryA,
          [
            addressParam("token", usdc),
            addressParam("vault", otherVault),
            addressParam("oracle", Address.zero()),
          ],
          monday,
        ),
      ),
    );
    assert.notInStore(
      "WhitelistedTokenState",
      `${gatewayString}-${usdc.toHexString()}`,
    );
    assert.notInStore("Vault", otherVault.toHexString());
  });

  test("reads the treasury share from the gateway's Treasury at the event block, also before UpdatedTreasury", function () {
    mockShares(vault, treasuryA, BigInt.fromI32(100), BigInt.fromI32(100));
    mockShares(vault, treasuryB, BigInt.fromI32(25), BigInt.fromI32(100));
    // The migration block: UpdatedTreasury comes after this report
    mockGatewayTreasury(treasuryB);

    const report = new Report();
    report.profit = BigInt.fromI32(1000000);
    reportEarning(report, []);

    assertRevenue("strategyProfit", "250000000000000000");
  });

  test("counts a share of 0 when the vault totalSupply is 0", function () {
    mockShares(vault, treasuryA, zero, zero);

    const report = new Report();
    report.profit = BigInt.fromI32(1000000);
    reportEarning(report, []);
    reportLoss(BigInt.fromI32(1000000));

    assertRevenue("strategyProfit", "0");
    assertRevenue("strategyLosses", "0");
  });

  test("converts a 6-decimal profit with a 95% share to the pegged token's decimals", function () {
    mockShares(
      vault,
      treasuryA,
      BigInt.fromString("95000000000000000000"),
      BigInt.fromString("100000000000000000000"),
    );

    const report = new Report();
    report.profit = BigInt.fromI32(1234567);
    reportEarning(report, []);

    assertRevenue("strategyProfit", "1172838650000000000");
  });

  test("adds the performance fee to the profit and does not count the payback", function () {
    mockShares(vault, treasuryA, BigInt.fromI32(50), BigInt.fromI32(100));

    const report = new Report();
    report.payback = BigInt.fromI32(5000000);
    report.profit = BigInt.fromI32(1000000);
    const otherStrategyFee = performanceFeeLog(300000, 6);
    otherStrategyFee.strategy = otherStrategy;
    const otherVaultFee = performanceFeeLog(400000, 7);
    otherVaultFee.address = otherVault;
    // After the EarningReported log of the test (logIndex 10)
    const laterFee = performanceFeeLog(500000, 11);
    reportEarning(report, [
      performanceFeeLog(100000, 5),
      otherStrategyFee,
      otherVaultFee,
      laterFee,
    ]);

    // (1000000 - 100000) * 50% + 100000, in 18 decimals
    assertRevenue("strategyProfit", "550000000000000000");
    assertRevenue("performanceFees", "100000000000000000");
    assert.fieldEquals(
      "StrategyRevenue",
      `${vaultString}-${strategy.toHexString()}`,
      "grossProfit",
      "1000000",
    );
    assert.fieldEquals(
      "StrategyRevenue",
      `${vaultString}-${strategy.toHexString()}`,
      "strategyProfit",
      "550000000000000000",
    );
    assert.fieldEquals(
      "RevenueEvent",
      `${txHash.toHexString()}-10`,
      "performanceFee",
      "100000000000000000",
    );
  });

  test("does not take the performance fee of an earlier report in the same transaction", function () {
    mockShares(vault, treasuryA, BigInt.fromI32(50), BigInt.fromI32(100));

    const earlierReport = new ReceiptLog();
    earlierReport.logIndex = 3;
    earlierReport.signature =
      "EarningReported(address,uint256,uint256,uint256,uint256,uint256,uint256)";
    const report = new Report();
    report.profit = BigInt.fromI32(1000000);
    reportEarning(report, [performanceFeeLog(100000, 2), earlierReport]);

    // 1000000 * 50%, in 18 decimals
    assertRevenue("strategyProfit", "500000000000000000");
    assertRevenue("performanceFees", "0");
  });

  test("counts the losses of EarningReported and LossReported", function () {
    mockShares(vault, treasuryA, BigInt.fromI32(50), BigInt.fromI32(100));

    const report = new Report();
    report.loss = BigInt.fromI32(200000);
    reportEarning(report, []);
    reportLoss(BigInt.fromI32(100000));

    assertRevenue("strategyLosses", "150000000000000000");
    assertRevenue("strategyProfit", "0");
    assert.fieldEquals(
      "StrategyRevenue",
      `${vaultString}-${strategy.toHexString()}`,
      "grossLoss",
      "300000",
    );
    assert.fieldEquals(
      "StrategyRevenue",
      `${vaultString}-${strategy.toHexString()}`,
      "strategyLosses",
      "150000000000000000",
    );
  });

  test("counts each mint and redeem fee with the bps of the last fee update before it", function () {
    withdraw(BigInt.fromString("1000000000000000000"), 1);
    updateMintFee(10, 2);
    deposit(BigInt.fromI32(1000000), 3);

    updateRedeemFee(7, 4);
    withdraw(BigInt.fromString("1000000000000000000"), 5);
    updateRedeemFee(30, 6);
    withdraw(BigInt.fromString("1000000000000000000"), 7);

    // 1000000 * 10 / 10000, in 18 decimals
    assertRevenue("mintFees", "1000000000000000");
    // 0 + 1e18 * 7 / 10000 + 1e18 * 30 / 10000
    assertRevenue("redeemFees", "3700000000000000");
    const txHashHex = txHash.toHexString();
    assert.notInStore("RevenueEvent", `${txHashHex}-1`);
    assert.fieldEquals("RevenueEvent", `${txHashHex}-3`, "kind", "MINT_FEE");
    assert.fieldEquals(
      "RevenueEvent",
      `${txHashHex}-3`,
      "amount",
      "1000000000000000",
    );
    assert.fieldEquals("RevenueEvent", `${txHashHex}-5`, "kind", "REDEEM_FEE");
    assert.fieldEquals(
      "RevenueEvent",
      `${txHashHex}-5`,
      "amount",
      "700000000000000",
    );
  });

  test("does not count the mint fee of a deposit to a UMM_ROLE holder of the current Treasury", function () {
    updateMintFee(10, 0);
    deposit(BigInt.fromI32(400000), 1);
    deposit(BigInt.fromI32(500000), 2, yieldManager);
    // 400000 * 10 / 10000, in 18 decimals
    assertRevenue("mintFees", "400000000000000");
    assert.notInStore("RevenueEvent", `${txHash.toHexString()}-2`);

    mockTreasury(treasuryB, [usdt], [vault]);
    updateTreasury(treasuryA, treasuryB);
    mockUmmRole(treasuryB, yieldManager, false);
    deposit(BigInt.fromI32(500000), 3, yieldManager);
    // (400000 + 500000) * 10 / 10000, in 18 decimals
    assertRevenue("mintFees", "900000000000000");
  });

  test("starts the week on Monday 00:00 UTC", function () {
    mockShares(vault, treasuryA, BigInt.fromI32(1), BigInt.fromI32(1));

    const sunday = new Report();
    sunday.profit = BigInt.fromI32(1);
    sunday.timestamp = monday.minus(BigInt.fromI32(1));
    reportEarning(sunday, []);

    const nextSunday = new Report();
    nextSunday.logIndex = 11;
    nextSunday.profit = BigInt.fromI32(2);
    nextSunday.timestamp = monday.plus(BigInt.fromI32(604799));
    reportEarning(nextSunday, []);

    const previousWeek = monday.minus(BigInt.fromI32(604800)).toString();
    assert.fieldEquals(
      "RevenueWeek",
      `${gatewayString}-${previousWeek}`,
      "strategyProfit",
      "1000000000000",
    );
    assert.fieldEquals(
      "RevenueWeek",
      weekId,
      "strategyProfit",
      "2000000000000",
    );
    assert.fieldEquals(
      "RevenueTotal",
      gatewayString,
      "strategyProfit",
      "3000000000000",
    );
  });
});
