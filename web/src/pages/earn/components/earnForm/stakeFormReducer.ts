import { sanitizeAmount } from "utils/sanitizeAmount";

export type DepositStep =
  | "approve-failed"
  | "approved"
  | "approving"
  | "completed"
  | "deposit-failed"
  | "depositing"
  | "idle";

type StakeFormState = {
  approvalCompleted: boolean;
  approve10x: boolean;
  depositStep: DepositStep;
  inputValue: string;
};

type StakeFormAction =
  | { payload: DepositStep; type: "SET_DEPOSIT_STEP" }
  | { payload: string; type: "SET_INPUT_VALUE" }
  | { type: "RESET_STEPS" }
  | { type: "TOGGLE_APPROVE_10X" };

export const initialStakeFormState: StakeFormState = {
  approvalCompleted: false,
  approve10x: false,
  depositStep: "idle",
  inputValue: "0",
};

export function stakeFormReducer(
  state: StakeFormState,
  action: StakeFormAction,
): StakeFormState {
  switch (action.type) {
    case "RESET_STEPS":
      return {
        ...state,
        approvalCompleted: false,
        depositStep: "idle",
      };
    case "SET_DEPOSIT_STEP":
      return {
        ...state,
        approvalCompleted:
          state.approvalCompleted || action.payload === "approved",
        depositStep: action.payload,
      };
    case "SET_INPUT_VALUE": {
      const result = sanitizeAmount(action.payload);
      if ("error" in result) {
        return state;
      }
      return { ...state, inputValue: result.value };
    }
    case "TOGGLE_APPROVE_10X":
      return { ...state, approve10x: !state.approve10x };
    default:
      return state;
  }
}
