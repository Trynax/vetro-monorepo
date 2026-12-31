import type { Token } from "@vetro-protocol/core";
import { SegmentedControl } from "components/base/segmentedControl";
import {
  initialStakeFormState,
  stakeFormReducer,
} from "pages/earn/components/earnForm/stakeFormReducer";
import { useStakeInProgress } from "pages/earn/hooks/useStakeInProgress";
import { useReducer, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TokenWithGateway } from "types";
import type { Address } from "viem";

import { StakeDepositForm } from "./stakeDepositForm";
import { StakeWithdrawForm } from "./stakeWithdrawForm";
import type { StakeMode } from "./types";

type Props = {
  peggedToken: TokenWithGateway;
  shareToken: Token;
  stakingVaultAddress: Address;
};

export function StakeForm({
  peggedToken,
  shareToken,
  stakingVaultAddress,
}: Props) {
  const { t } = useTranslation();
  const [state, dispatch] = useReducer(stakeFormReducer, initialStakeFormState);
  const [mode, setMode] = useState<StakeMode>("deposit");
  const isInProgress = useStakeInProgress(stakingVaultAddress);

  function handleInputChange(value: string) {
    dispatch({ payload: value, type: "SET_INPUT_VALUE" });
  }

  function handleToggleApprove10x() {
    dispatch({ type: "TOGGLE_APPROVE_10X" });
  }

  const sharedProps = {
    inputValue: state.inputValue,
    isInProgress,
    onInputChange: handleInputChange,
    peggedToken,
    shareToken,
    stakingVaultAddress,
  };

  return (
    <>
      <div className="bg-gray-100 p-3">
        <SegmentedControl
          disabled={isInProgress}
          onChange={setMode}
          options={[
            { label: t("pages.earn.stake.deposit"), value: "deposit" },
            { label: t("pages.earn.stake.withdraw"), value: "withdraw" },
          ]}
          size="xs"
          value={mode}
        />
      </div>
      {mode === "deposit" ? (
        <StakeDepositForm
          {...sharedProps}
          approve10x={state.approve10x}
          onApprove10xToggle={handleToggleApprove10x}
        />
      ) : (
        <StakeWithdrawForm {...sharedProps} />
      )}
    </>
  );
}
