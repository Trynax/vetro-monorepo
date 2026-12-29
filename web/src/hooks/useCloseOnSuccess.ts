import {
  type FocusEvent,
  type RefObject,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";

const closeDelayMs = 3000;

export const useCloseOnSuccess = function ({
  onClose,
  ref,
  success,
}: {
  onClose: VoidFunction;
  ref: RefObject<HTMLElement | null>;
  success: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const remainingMsRef = useRef(closeDelayMs);
  const close = useEffectEvent(onClose);
  const paused = focused || hovered;

  useEffect(
    function syncFocusOnSuccess() {
      // Removing the focused element, such as Retry, does not reach onBlur,
      // which would keep the drawer open forever.
      if (success && !ref.current?.querySelector(":focus-visible")) {
        setFocused(false);
      }
    },
    [ref, success],
  );

  useEffect(
    function closeDrawerOnSuccess() {
      if (!success) {
        remainingMsRef.current = closeDelayMs;
        return undefined;
      }
      if (paused) {
        return undefined;
      }
      const startedAt = Date.now();
      const timeoutId = setTimeout(() => close(), remainingMsRef.current);
      return function pause() {
        clearTimeout(timeoutId);
        remainingMsRef.current -= Date.now() - startedAt;
      };
    },
    [paused, success],
  );

  return {
    onBlur: () => setFocused(false),
    onFocus: (e: FocusEvent<HTMLElement>) =>
      setFocused(e.target.matches(":focus-visible")),
    onPointerEnter: () => setHovered(true),
    onPointerLeave: () => setHovered(false),
  };
};
