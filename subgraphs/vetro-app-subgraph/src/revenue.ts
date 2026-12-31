import {
  Address,
  BigInt,
  ByteArray,
  Bytes,
  crypto,
  dataSource,
  DataSourceContext,
  ethereum,
  log,
} from "@graphprotocol/graph-ts";

import {
  GatewayState,
  GatewayTokenFee,
  RevenueEvent,
  RevenueTotal,
  RevenueWeek,
  StrategyRevenue,
  Treasury as TreasuryEntity,
  Vault,
  WhitelistedTokenState,
} from "../generated/schema";
import {
  PeggedToken as PeggedTokenTemplate,
  Treasury as TreasuryTemplate,
  YieldVault as YieldVaultTemplate,
} from "../generated/templates";
import {
  PeggedToken,
  UpdatedTreasury,
} from "../generated/templates/PeggedToken/PeggedToken";
import {
  AddedToWhitelist,
  Treasury,
} from "../generated/templates/Treasury/Treasury";
import {
  EarningReported,
  LossReported,
  YieldVault,
} from "../generated/templates/YieldVault/YieldVault";
import {
  Deposit,
  Gateway,
  MintFeeUpdated,
  RedeemFeeUpdated,
  Withdraw,
  // The code generated is the same for both gateways
} from "../generated/vusdGateway/Gateway";

const gatewayContextKey = "gateway";
const maxBps = BigInt.fromI32(10000);
// 1970-01-05 00:00:00 UTC, the first Monday after the Unix epoch
const mondayOffset = BigInt.fromI32(345600);
const weekSeconds = BigInt.fromI32(604800);
const zero = BigInt.zero();

const earningReportedTopic = crypto.keccak256(
  ByteArray.fromUTF8(
    "EarningReported(address,uint256,uint256,uint256,uint256,uint256,uint256)",
  ),
);
const performanceFeePaidTopic = crypto.keccak256(
  ByteArray.fromUTF8("PerformanceFeePaid(address,uint256,uint256,uint256)"),
);
const ummRole = Bytes.fromByteArray(
  crypto.keccak256(ByteArray.fromUTF8("UMM_ROLE")),
);

class RevenueDelta {
  mintFees: BigInt = zero;
  performanceFees: BigInt = zero;
  redeemFees: BigInt = zero;
  strategyLosses: BigInt = zero;
  strategyProfit: BigInt = zero;
}

function initRevenue<T>(entity: T): void {
  entity.mintFees = zero;
  entity.performanceFees = zero;
  entity.redeemFees = zero;
  entity.strategyLosses = zero;
  entity.strategyProfit = zero;
}

function addRevenue<T>(entity: T, delta: RevenueDelta): void {
  entity.mintFees = entity.mintFees.plus(delta.mintFees);
  entity.performanceFees = entity.performanceFees.plus(delta.performanceFees);
  entity.redeemFees = entity.redeemFees.plus(delta.redeemFees);
  entity.strategyLosses = entity.strategyLosses.plus(delta.strategyLosses);
  entity.strategyProfit = entity.strategyProfit.plus(delta.strategyProfit);
}

const getWeekStart = (timestamp: BigInt): BigInt =>
  timestamp.minus(timestamp.minus(mondayOffset).mod(weekSeconds));

function saveRevenue(
  gateway: Bytes,
  timestamp: BigInt,
  delta: RevenueDelta,
): void {
  const weekStart = getWeekStart(timestamp);
  const weekId = `${gateway.toHexString()}-${weekStart.toString()}`;
  let week = RevenueWeek.load(weekId);
  if (week === null) {
    week = new RevenueWeek(weekId);
    week.gateway = gateway;
    week.weekStart = weekStart;
    initRevenue<RevenueWeek>(week);
  }
  addRevenue<RevenueWeek>(week, delta);
  week.save();

  let total = RevenueTotal.load(gateway);
  if (total === null) {
    total = new RevenueTotal(gateway);
    initRevenue<RevenueTotal>(total);
  }
  addRevenue<RevenueTotal>(total, delta);
  total.save();
}

// eslint-disable-next-line max-params
function createRevenueEvent(
  event: ethereum.Event,
  gateway: Bytes,
  kind: string,
  token: Bytes,
  amount: BigInt,
): RevenueEvent {
  const entity = new RevenueEvent(
    `${event.transaction.hash.toHexString()}-${event.logIndex.toString()}`,
  );
  entity.amount = amount;
  entity.blockNumber = event.block.number;
  entity.gateway = gateway;
  entity.kind = kind;
  entity.logIndex = event.logIndex;
  entity.timestamp = event.block.timestamp;
  entity.token = token;
  return entity;
}

const getScale = (gatewayState: GatewayState, decimals: i32): BigInt =>
  BigInt.fromI32(10).pow(u8(gatewayState.peggedTokenDecimals - decimals));

const getGatewayFromContext = (): Bytes =>
  dataSource.context().getBytes(gatewayContextKey);

function createGatewayContext(gateway: Bytes): DataSourceContext {
  const context = new DataSourceContext();
  context.setBytes(gatewayContextKey, gateway);
  return context;
}

const getGatewayTokenId = (gateway: Bytes, token: Bytes): string =>
  `${gateway.toHexString()}-${token.toHexString()}`;

function registerToken(
  gateway: Bytes,
  treasuryAddress: Address,
  token: Address,
): void {
  const config = Treasury.bind(treasuryAddress).tokenConfig(token);
  const vaultAddress = config.getVault();
  const decimals = config.getDecimals();

  const tokenState = new WhitelistedTokenState(
    getGatewayTokenId(gateway, token),
  );
  tokenState.decimals = decimals;
  tokenState.save();

  if (Vault.load(vaultAddress) !== null) {
    return;
  }
  const vault = new Vault(vaultAddress);
  vault.assetDecimals = decimals;
  vault.gateway = gateway;
  vault.token = token;
  vault.save();
  YieldVaultTemplate.create(vaultAddress);
}

function isCurrentTreasury(gateway: Bytes, treasury: Address): boolean {
  const gatewayState = GatewayState.load(gateway);
  return (
    gatewayState !== null &&
    gatewayState.treasury !== null &&
    Address.fromBytes(gatewayState.treasury!).equals(treasury)
  );
}

export function handleGatewayStart(block: ethereum.Block): void {
  const gateway = dataSource.address();
  // eslint-disable-next-line new-cap
  const peggedToken = Gateway.bind(gateway).PEGGED_TOKEN();

  const gatewayState = new GatewayState(gateway);
  gatewayState.peggedToken = peggedToken;
  gatewayState.peggedTokenDecimals = PeggedToken.bind(peggedToken).decimals();
  gatewayState.startedAt = block.timestamp;
  gatewayState.save();

  PeggedTokenTemplate.createWithContext(
    peggedToken,
    createGatewayContext(gateway),
  );
}

export function handleUpdatedTreasury(event: UpdatedTreasury): void {
  const gateway = getGatewayFromContext();
  const treasuryAddress = event.params.newTreasury;

  const gatewayState = GatewayState.load(gateway)!;
  gatewayState.treasury = treasuryAddress;
  gatewayState.save();

  if (TreasuryEntity.load(treasuryAddress) === null) {
    const treasury = new TreasuryEntity(treasuryAddress);
    treasury.gateway = gateway;
    treasury.save();
    TreasuryTemplate.createWithContext(
      treasuryAddress,
      createGatewayContext(gateway),
    );
  }

  // A Treasury can whitelist tokens before it becomes the current one, even
  // earlier in the same transaction, and its template does not see those
  // events, so read the whitelist here.
  const tokens = Treasury.bind(treasuryAddress).whitelistedTokens();
  for (let i = 0; i < tokens.length; i++) {
    registerToken(gateway, treasuryAddress, tokens[i]);
  }
}

export function handleAddedToWhitelist(event: AddedToWhitelist): void {
  const gateway = getGatewayFromContext();
  if (!isCurrentTreasury(gateway, event.address)) {
    return;
  }
  registerToken(gateway, event.address, event.params.token);
}

function loadTokenFee(gateway: Bytes, token: Bytes): GatewayTokenFee {
  const id = getGatewayTokenId(gateway, token);
  let tokenFee = GatewayTokenFee.load(id);
  if (tokenFee === null) {
    tokenFee = new GatewayTokenFee(id);
    tokenFee.mintFeeBps = zero;
    tokenFee.redeemFeeBps = zero;
  }
  return tokenFee;
}

export function handleMintFeeUpdated(event: MintFeeUpdated): void {
  const tokenFee = loadTokenFee(event.address, event.params.token);
  tokenFee.mintFeeBps = event.params.newMintFee;
  tokenFee.save();
}

export function handleRedeemFeeUpdated(event: RedeemFeeUpdated): void {
  const tokenFee = loadTokenFee(event.address, event.params.token);
  tokenFee.redeemFeeBps = event.params.newRedeemFee;
  tokenFee.save();
}

// Treasury.harvest uses UMM_ROLE, and the harvest receiver deposits the
// harvested amount again. Its mint fee is a part of the strategy profit that
// is already counted.
function isProtocolDeposit(
  gatewayState: GatewayState,
  receiver: Address,
): boolean {
  const treasuryBytes = gatewayState.treasury;
  if (treasuryBytes === null) {
    return false;
  }
  return Treasury.bind(Address.fromBytes(treasuryBytes)).hasRole(
    ummRole,
    receiver,
  );
}

export function handleDeposit(event: Deposit): void {
  const gateway = event.address;
  const token = event.params.token;
  const feeBps = loadTokenFee(gateway, token).mintFeeBps;
  if (feeBps.isZero()) {
    return;
  }

  const gatewayState = GatewayState.load(gateway)!;
  if (isProtocolDeposit(gatewayState, event.params.receiver)) {
    return;
  }
  const tokenState = WhitelistedTokenState.load(
    getGatewayTokenId(gateway, token),
  );
  if (tokenState === null) {
    log.warning("Deposit of unknown token {} in tx {}", [
      token.toHexString(),
      event.transaction.hash.toHexString(),
    ]);
    return;
  }

  const fee = event.params.tokenAmount
    .times(feeBps)
    .div(maxBps)
    .times(getScale(gatewayState, tokenState.decimals));

  createRevenueEvent(event, gateway, "MINT_FEE", token, fee).save();
  const delta = new RevenueDelta();
  delta.mintFees = fee;
  saveRevenue(gateway, event.block.timestamp, delta);
}

export function handleWithdraw(event: Withdraw): void {
  const gateway = event.address;
  const token = event.params.token;
  const feeBps = loadTokenFee(gateway, token).redeemFeeBps;
  if (feeBps.isZero()) {
    return;
  }

  const fee = event.params.peggedTokenAmount.times(feeBps).div(maxBps);

  createRevenueEvent(event, gateway, "REDEEM_FEE", token, fee).save();
  const delta = new RevenueDelta();
  delta.redeemFees = fee;
  saveRevenue(gateway, event.block.timestamp, delta);
}

const isVaultStrategyLog = (
  receiptLog: ethereum.Log,
  vault: Address,
  strategy: Address,
): boolean =>
  receiptLog.address.equals(vault) &&
  receiptLog.topics.length > 1 &&
  ethereum
    .decode("address", receiptLog.topics[1])!
    .toAddress()
    .equals(strategy);

function getPerformanceFee(event: EarningReported): BigInt {
  const receipt = event.receipt;
  if (receipt === null) {
    return zero;
  }

  let fee = zero;
  const logs = receipt.logs;
  for (let i = 0; i < logs.length; i++) {
    const receiptLog = logs[i];
    if (
      receiptLog.logIndex.ge(event.logIndex) ||
      !isVaultStrategyLog(receiptLog, event.address, event.params.strategy)
    ) {
      continue;
    }
    const topic = receiptLog.topics[0];
    if (topic.equals(earningReportedTopic)) {
      fee = zero;
    } else if (topic.equals(performanceFeePaidTopic)) {
      fee = ethereum
        .decode("(uint256,uint256,uint256)", receiptLog.data)!
        .toTuple()[2]
        .toBigInt();
    }
  }
  return fee;
}

function applyTreasuryShare(
  amount: BigInt,
  treasuryShares: BigInt,
  totalSupply: BigInt,
): BigInt {
  if (totalSupply.isZero()) {
    return zero;
  }
  return amount.times(treasuryShares).div(totalSupply);
}

// eslint-disable-next-line max-params
function handleStrategyReport(
  event: ethereum.Event,
  strategy: Address,
  profit: BigInt,
  loss: BigInt,
  performanceFee: BigInt,
): void {
  const vault = Vault.load(event.address)!;
  const gatewayState = GatewayState.load(vault.gateway)!;
  const scale = getScale(gatewayState, vault.assetDecimals);

  const yieldVault = YieldVault.bind(event.address);
  const totalSupply = yieldVault.totalSupply();

  const treasuryShares = yieldVault.balanceOf(
    Gateway.bind(Address.fromBytes(vault.gateway)).treasury(),
  );

  const delta = new RevenueDelta();
  const isEarning = profit.gt(zero);
  let amount = zero;
  if (isEarning) {
    delta.performanceFees = performanceFee.times(scale);
    delta.strategyProfit = applyTreasuryShare(
      profit.minus(performanceFee).times(scale),
      treasuryShares,
      totalSupply,
    ).plus(delta.performanceFees);
    amount = delta.strategyProfit;
  } else {
    delta.strategyLosses = applyTreasuryShare(
      loss.times(scale),
      treasuryShares,
      totalSupply,
    );
    amount = delta.strategyLosses;
  }

  const revenueEvent = createRevenueEvent(
    event,
    vault.gateway,
    isEarning ? "EARNING" : "LOSS",
    vault.token,
    amount,
  );
  if (isEarning) {
    revenueEvent.performanceFee = delta.performanceFees;
  }
  revenueEvent.strategy = strategy;
  revenueEvent.treasuryShares = treasuryShares;
  revenueEvent.vault = event.address;
  revenueEvent.vaultTotalSupply = totalSupply;
  revenueEvent.save();

  const strategyId = `${event.address.toHexString()}-${strategy.toHexString()}`;
  let strategyRevenue = StrategyRevenue.load(strategyId);
  if (strategyRevenue === null) {
    strategyRevenue = new StrategyRevenue(strategyId);
    strategyRevenue.gateway = vault.gateway;
    strategyRevenue.grossLoss = zero;
    strategyRevenue.grossProfit = zero;
    strategyRevenue.performanceFees = zero;
    strategyRevenue.strategy = strategy;
    strategyRevenue.strategyLosses = zero;
    strategyRevenue.strategyProfit = zero;
    strategyRevenue.vault = event.address;
  }
  strategyRevenue.grossLoss = strategyRevenue.grossLoss.plus(loss);
  strategyRevenue.grossProfit = strategyRevenue.grossProfit.plus(profit);
  strategyRevenue.performanceFees = strategyRevenue.performanceFees.plus(
    delta.performanceFees,
  );
  strategyRevenue.strategyLosses = strategyRevenue.strategyLosses.plus(
    delta.strategyLosses,
  );
  strategyRevenue.strategyProfit = strategyRevenue.strategyProfit.plus(
    delta.strategyProfit,
  );
  strategyRevenue.save();

  saveRevenue(vault.gateway, event.block.timestamp, delta);
}

export function handleEarningReported(event: EarningReported): void {
  const profit = event.params.profit;
  const loss = event.params.loss;

  if (profit.isZero() && loss.isZero()) {
    return;
  }
  handleStrategyReport(
    event,
    event.params.strategy,
    profit,
    loss,
    profit.isZero() ? zero : getPerformanceFee(event),
  );
}

export function handleLossReported(event: LossReported): void {
  if (event.params.loss.isZero()) {
    return;
  }
  handleStrategyReport(
    event,
    event.params.strategy,
    zero,
    event.params.loss,
    zero,
  );
}
