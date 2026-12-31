import { useOnClickOutside } from "@hemilabs/react-hooks/useOnClickOutside";
import { useOnKeyUp } from "@hemilabs/react-hooks/useOnKeyUp";
import { DEFAULT_SLIPPAGE } from "@vetro-protocol/core";
import { ButtonIcon } from "components/base/button";
import { ToggleButton } from "components/base/toggleButton";
import { ExclamationTriangleIcon } from "components/icons/exclamationTriangleIcon";
import { GearIcon } from "components/icons/gearIcon";
import { useFadeMount } from "hooks/useFadeMount";
import { useOverlayLayer } from "hooks/useOverlay";
import {
  type KeyboardEvent,
  type RefObject,
  type TransitionEvent,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { isHighSlippage, sanitizeSlippage } from "utils/slippage";

import { HighSlippageModal } from "./highSlippageModal";

const opacityClass = (show: boolean) => (show ? "opacity-100" : "opacity-0");

type Props = {
  onChange: (slippage: number) => void;
  slippage: number;
};

type TriggerProps = {
  onClick: VoidFunction;
  ref: RefObject<HTMLButtonElement | null>;
  slippage: number;
};

function SlippageTrigger({ onClick, ref, slippage }: TriggerProps) {
  const { t } = useTranslation();
  const high = isHighSlippage(slippage);
  return (
    <div className="flex items-center gap-1.5">
      {slippage !== DEFAULT_SLIPPAGE ? (
        <span
          className={`text-xsm font-medium ${high ? "text-rose-600" : "text-gray-500"}`}
        >
          {high
            ? t("pages.swap.slippage.high-value", { value: slippage })
            : t("pages.swap.slippage.value", { value: slippage })}
        </span>
      ) : null}
      <ButtonIcon
        aria-label={t("pages.swap.slippage.title")}
        onClick={onClick}
        ref={ref}
        type="button"
        variant={high ? "danger" : "tertiary"}
      >
        <GearIcon />
      </ButtonIcon>
    </div>
  );
}

type PanelProps = {
  draft: string;
  isAuto: boolean;
  isHigh: boolean;
  isVisible: boolean;
  onInputChange: (raw: string) => void;
  onInputKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
  onToggleAuto: VoidFunction;
  onTransitionEnd: (event: TransitionEvent) => void;
};

function SlippagePanel({
  draft,
  isAuto,
  isHigh,
  isVisible,
  onInputChange,
  onInputKeyDown,
  onToggleAuto,
  onTransitionEnd,
}: PanelProps) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);

  function handleToggleAuto() {
    onToggleAuto();
    if (isAuto) {
      inputRef.current?.focus();
    }
  }

  return (
    <div
      className={`absolute top-full right-0 z-20 mt-1 w-72 rounded-lg bg-white px-4 py-1 shadow-xl transition-opacity duration-300 ${opacityClass(
        isVisible,
      )}`}
      onTransitionEnd={onTransitionEnd}
    >
      <p className="text-b-medium py-2 text-gray-500">
        {t("pages.swap.slippage.title")}
      </p>
      <div className="text-b-medium flex items-center justify-between gap-2 py-1">
        <span className="text-gray-900">
          {t("pages.swap.slippage.max-slippage")}
        </span>
        <div className="flex items-center gap-2">
          <span className={isAuto ? "text-gray-900" : "text-gray-400"}>
            {t("pages.swap.slippage.auto")}
          </span>
          <ToggleButton
            active={isAuto}
            label={t("pages.swap.slippage.auto")}
            onClick={handleToggleAuto}
          />
          <span className="h-4 w-px bg-gray-200" />
          <div
            className={`text-caption flex items-center rounded-full px-3 py-1 shadow-sm ${
              isHigh ? "text-rose-600" : "text-gray-900"
            }`}
          >
            <input
              className="w-7 bg-transparent text-right outline-none"
              inputMode="decimal"
              onChange={(e) => onInputChange(e.target.value)}
              onKeyDown={onInputKeyDown}
              placeholder={String(DEFAULT_SLIPPAGE)}
              ref={inputRef}
              value={isAuto ? "" : draft}
            />
            <span>%</span>
          </div>
        </div>
      </div>
      {isHigh ? (
        <div className="flex items-center gap-1 py-2 text-rose-600">
          <div className="*:size-4">
            <ExclamationTriangleIcon />
          </div>
          <span className="text-xsm font-medium">
            {t("pages.swap.slippage.high-slippage")}
          </span>
        </div>
      ) : null}
    </div>
  );
}

export function SlippageSettings({ onChange, slippage }: Props) {
  const { close, handleTransitionEnd, isMounted, isVisible, open } =
    useFadeMount();
  const [isAuto, setIsAuto] = useState(slippage === DEFAULT_SLIPPAGE);
  const [draft, setDraft] = useState(
    slippage === DEFAULT_SLIPPAGE ? "" : String(slippage),
  );
  const [pendingHigh, setPendingHigh] = useState<number | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const draftValue = isAuto || draft === "" ? DEFAULT_SLIPPAGE : Number(draft);

  function openPanel() {
    setIsAuto(slippage === DEFAULT_SLIPPAGE);
    setDraft(slippage === DEFAULT_SLIPPAGE ? "" : String(slippage));
    open();
  }

  function commitAndClose() {
    close();
    if (draftValue === slippage) {
      return;
    }
    if (isHighSlippage(draftValue)) {
      setPendingHigh(draftValue);
      return;
    }
    onChange(draftValue);
  }

  function handleTriggerClick() {
    if (isVisible) {
      commitAndClose();
    } else {
      openPanel();
    }
  }

  function handleInputChange(raw: string) {
    const next = sanitizeSlippage(raw);
    if (next === null) {
      return;
    }
    setIsAuto(false);
    setDraft(next);
  }

  function handleToggleAuto() {
    if (!isAuto) {
      setDraft("");
    }
    setIsAuto((previous) => !previous);
  }

  function handleInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      commitAndClose();
    }
  }

  const ref = useOnClickOutside<HTMLDivElement>(function () {
    if (isVisible) {
      commitAndClose();
    }
  });
  const isTopmost = useOverlayLayer({ isActive: isMounted, ref });

  useOnKeyUp(function (event) {
    if (event.key !== "Escape" || !isVisible || !isTopmost()) {
      return;
    }
    if (ref.current?.contains(document.activeElement)) {
      triggerRef.current?.focus();
    }
    commitAndClose();
  });

  return (
    <div className="relative" ref={ref}>
      <SlippageTrigger
        onClick={handleTriggerClick}
        ref={triggerRef}
        slippage={slippage}
      />
      {isMounted ? (
        <SlippagePanel
          draft={draft}
          isAuto={isAuto}
          isHigh={isHighSlippage(draftValue)}
          isVisible={isVisible}
          onInputChange={handleInputChange}
          onInputKeyDown={handleInputKeyDown}
          onToggleAuto={handleToggleAuto}
          onTransitionEnd={handleTransitionEnd}
        />
      ) : null}
      {pendingHigh !== null ? (
        <HighSlippageModal
          onClose={() => setPendingHigh(null)}
          onConfirm={function () {
            onChange(pendingHigh);
            setPendingHigh(null);
          }}
        />
      ) : null}
    </div>
  );
}
