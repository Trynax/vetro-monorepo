import { bridgeSendFlow } from "./bridgeSend";
import { earnCancelWithdrawFlow } from "./earnCancelWithdraw";
import { earnClaimAllFlow } from "./earnClaimAll";
import { earnDepositFlow } from "./earnDeposit";
import { earnWithdrawFlow } from "./earnWithdraw";
import { gatewayCancelRedeemRequestFlow } from "./gatewayCancelRedeemRequest";
import { gatewayDepositFlow } from "./gatewayDeposit";
import { gatewayRedeemFlow } from "./gatewayRedeem";
import { gatewayRequestRedeemFlow } from "./gatewayRequestRedeem";
import { withGeoRestriction } from "./geoRestriction";

export const definitions = [
  bridgeSendFlow,
  earnCancelWithdrawFlow,
  earnClaimAllFlow,
  earnDepositFlow,
  earnWithdrawFlow,
  gatewayCancelRedeemRequestFlow,
  gatewayDepositFlow,
  gatewayRedeemFlow,
  gatewayRequestRedeemFlow,
].map(withGeoRestriction);
