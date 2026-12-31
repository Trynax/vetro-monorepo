import type { Token } from "@vetro-protocol/core";
import type { FlowDefinition, RunningFlow } from "@vetro-protocol/tx-flow";
import type { ActivityPage } from "components/base/activityList/types";
import type { ToastContent } from "components/base/toast";
import type { ExitTicket } from "pages/earn/types";
import type { BridgeableToken, TokenWithGateway } from "types";
import type { Address } from "viem";

import type { bridgeSendFlow } from "./bridgeSend";
import type { earnCancelWithdrawFlow } from "./earnCancelWithdraw";
import type { earnClaimAllFlow } from "./earnClaimAll";
import type { earnDepositFlow } from "./earnDeposit";
import type { earnWithdrawFlow } from "./earnWithdraw";
import type { gatewayCancelRedeemRequestFlow } from "./gatewayCancelRedeemRequest";
import type { gatewayDepositFlow } from "./gatewayDeposit";
import type { gatewayRedeemFlow } from "./gatewayRedeem";
import type { gatewayRequestRedeemFlow } from "./gatewayRequestRedeem";

// A step whose transaction goes to the activity list, with an optional toast
// when it succeeds.
export type TrackedStep = {
  activity: { page: ActivityPage; text: string; title: string };
  stepId: string;
  toast?: ToastContent;
};

type TrackedSteps = [TrackedStep, ...TrackedStep[]];

type DepositMeta = {
  fromAmount: string;
  fromToken: TokenWithGateway;
  outputAmount: bigint | undefined;
  outputValue: string;
  stake?: {
    needsApproval: boolean;
    previewAssets: bigint;
    shareToken: Token;
    stakingVaultAddress: Address;
  };
  startedWithApproval: boolean;
  toToken: TokenWithGateway;
  tracked: TrackedSteps;
  type: "gateway.deposit";
};

export type RedeemMeta = {
  amountLocked?: bigint;
  fromAmount: string;
  fromToken: TokenWithGateway;
  outputAmount: bigint | undefined;
  outputValue: string;
  source: "form" | "queue";
  startedWithApproval: boolean;
  toToken: TokenWithGateway;
  tracked: TrackedSteps;
  type: "gateway.redeem";
};

type RequestRedeemMeta = {
  fromAmount: string;
  fromToken: TokenWithGateway;
  startedWithApproval: boolean;
  subtitle: string;
  tracked: TrackedSteps;
  type: "gateway.request-redeem";
};

type CancelRedeemMeta = {
  peggedToken: TokenWithGateway;
  redeemableAmount: bigint;
  tracked: TrackedSteps;
  type: "gateway.cancel-redeem-request";
};

type EarnDepositMeta = {
  amount: string;
  needsApproval: boolean;
  peggedToken: TokenWithGateway;
  shareToken: Token;
  tracked: TrackedSteps;
  type: "earn.deposit";
};

type EarnWithdrawMeta = {
  amount: string;
  assets: bigint;
  cooldownDays: number | undefined;
  peggedToken: TokenWithGateway;
  shareToken?: Token;
  tracked: TrackedSteps;
  type: "earn.withdraw";
};

export type EarnClaimVault = {
  amount: bigint;
  peggedToken: TokenWithGateway;
  stakingVaultAddress: Address;
};

type EarnClaimAllMeta = {
  tracked: TrackedSteps;
  type: "earn.claim-all";
  vaults: EarnClaimVault[];
};

type EarnCancelWithdrawMeta = {
  peggedToken: TokenWithGateway;
  ticket: ExitTicket;
  tracked: TrackedSteps;
  type: "earn.cancel-withdraw";
};

type BridgeSendMeta = {
  fromAmount: string;
  fromToken: BridgeableToken;
  startedWithApproval: boolean;
  toAmount: string;
  toToken: BridgeableToken;
  tracked: TrackedSteps;
  type: "bridge.send";
};

export type FlowMeta =
  | BridgeSendMeta
  | CancelRedeemMeta
  | DepositMeta
  | EarnCancelWithdrawMeta
  | EarnClaimAllMeta
  | EarnDepositMeta
  | EarnWithdrawMeta
  | RedeemMeta
  | RequestRedeemMeta;

export type FlowForm =
  | {
      amountLocked: bigint;
      peggedToken: TokenWithGateway;
      type: "gateway.redeem";
      whitelistedTokens: TokenWithGateway[];
    }
  | {
      peggedToken: TokenWithGateway;
      redeemableAmount: bigint;
      type: "gateway.cancel-redeem-request";
    }
  | {
      peggedToken: TokenWithGateway;
      ticket: ExitTicket;
      type: "earn.cancel-withdraw";
    };

type FlowTypes<D> =
  D extends FlowDefinition<infer Input, infer Results>
    ? { input: Input; results: Results }
    : never;

type Entry<D, Meta> = {
  flow: RunningFlow<FlowTypes<D>["input"], FlowTypes<D>["results"]>;
  flowId: string;
  meta: Meta;
  resumed: boolean;
};

export type DepositEntry = Entry<typeof gatewayDepositFlow, DepositMeta>;
export type RedeemEntry = Entry<typeof gatewayRedeemFlow, RedeemMeta>;
export type RequestRedeemEntry = Entry<
  typeof gatewayRequestRedeemFlow,
  RequestRedeemMeta
>;
export type CancelRedeemEntry = Entry<
  typeof gatewayCancelRedeemRequestFlow,
  CancelRedeemMeta
>;

export type EarnDepositEntry = Entry<typeof earnDepositFlow, EarnDepositMeta>;
export type EarnWithdrawEntry = Entry<
  typeof earnWithdrawFlow,
  EarnWithdrawMeta
>;
export type EarnClaimAllEntry = Entry<
  typeof earnClaimAllFlow,
  EarnClaimAllMeta
>;
export type EarnCancelWithdrawEntry = Entry<
  typeof earnCancelWithdrawFlow,
  EarnCancelWithdrawMeta
>;

export type BridgeSendEntry = Entry<typeof bridgeSendFlow, BridgeSendMeta>;

export type FlowEntry =
  | BridgeSendEntry
  | CancelRedeemEntry
  | DepositEntry
  | EarnCancelWithdrawEntry
  | EarnClaimAllEntry
  | EarnDepositEntry
  | EarnWithdrawEntry
  | RedeemEntry
  | RequestRedeemEntry;

export const isEntryOf = <Type extends FlowMeta["type"]>(
  entry: FlowEntry,
  type: Type,
): entry is Extract<FlowEntry, { meta: { type: Type } }> =>
  entry.meta.type === type;
