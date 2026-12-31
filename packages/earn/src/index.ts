import type { Client } from "viem";

import {
  getActiveRequestIds,
  getClaimableRequests,
  getCooldownDuration,
  getCooldownEnabled,
  getInstantWithdrawWhitelist,
  getPendingRequests,
  getPeriodFinish,
  getRequestDetails,
  getRewardRate,
  getTotalAssetsInCooldown,
  getYieldDistributor,
} from "./actions/public/index.ts";
import {
  type CancelWithdrawParams,
  cancelWithdraw,
} from "./actions/wallet/cancelWithdraw.ts";
import {
  type ClaimWithdrawParams,
  claimWithdraw,
} from "./actions/wallet/claimWithdraw.ts";
import {
  type ClaimWithdrawBatchParams,
  claimWithdrawBatch,
} from "./actions/wallet/claimWithdrawBatch.ts";
import { deposit, type DepositParams } from "./actions/wallet/deposit.ts";
import {
  type RequestRedeemParams,
  requestRedeem,
} from "./actions/wallet/requestRedeem.ts";
import {
  type RequestWithdrawParams,
  requestWithdraw,
} from "./actions/wallet/requestWithdraw.ts";
import { withdraw, type WithdrawParams } from "./actions/wallet/withdraw.ts";

// Export ABI
export { stakingVaultAbi } from "./abi/stakingVaultAbi.ts";

// Export staking vault addresses
export {
  sVetBtcAddress,
  sVusdAddress,
  stakingVaultAddresses,
} from "./stakingVaultAddresses.ts";

// Export types
export type { CooldownRequest } from "./types.ts";

// Export factory functions for .extend() pattern
export const earnPublicActions = () => (client: Client) => ({
  getActiveRequestIds: (params: Parameters<typeof getActiveRequestIds>[1]) =>
    getActiveRequestIds(client, params),
  getClaimableRequests: (params: Parameters<typeof getClaimableRequests>[1]) =>
    getClaimableRequests(client, params),
  getCooldownDuration: (params: Parameters<typeof getCooldownDuration>[1]) =>
    getCooldownDuration(client, params),
  getCooldownEnabled: (params: Parameters<typeof getCooldownEnabled>[1]) =>
    getCooldownEnabled(client, params),
  getInstantWithdrawWhitelist: (
    params: Parameters<typeof getInstantWithdrawWhitelist>[1],
  ) => getInstantWithdrawWhitelist(client, params),
  getPendingRequests: (params: Parameters<typeof getPendingRequests>[1]) =>
    getPendingRequests(client, params),
  getPeriodFinish: (params: Parameters<typeof getPeriodFinish>[1]) =>
    getPeriodFinish(client, params),
  getRequestDetails: (params: Parameters<typeof getRequestDetails>[1]) =>
    getRequestDetails(client, params),
  getRewardRate: (params: Parameters<typeof getRewardRate>[1]) =>
    getRewardRate(client, params),
  getTotalAssetsInCooldown: (
    params: Parameters<typeof getTotalAssetsInCooldown>[1],
  ) => getTotalAssetsInCooldown(client, params),
  getYieldDistributor: (params: Parameters<typeof getYieldDistributor>[1]) =>
    getYieldDistributor(client, params),
});

export const earnWalletActions = () => (client: Client) => ({
  cancelWithdraw: (params: CancelWithdrawParams) =>
    cancelWithdraw(client, params),
  claimWithdraw: (params: ClaimWithdrawParams) => claimWithdraw(client, params),
  claimWithdrawBatch: (params: ClaimWithdrawBatchParams) =>
    claimWithdrawBatch(client, params),
  deposit: (params: DepositParams) => deposit(client, params),
  requestRedeem: (params: RequestRedeemParams) => requestRedeem(client, params),
  requestWithdraw: (params: RequestWithdrawParams) =>
    requestWithdraw(client, params),
  withdraw: (params: WithdrawParams) => withdraw(client, params),
});
