"use client";

import { useEffect, useRef } from "react";
import { useReportPendingReveal } from "./use-progressive-reveal";
import { ignoredKey } from "./slide-input";

interface UseSlideKeyboardOptions {
  onRight?: () => boolean | void;
  onLeft?: () => boolean | void;
  onSpace?: () => void;
  onBackspace?: () => void;
  onKey?: (key: string) => void;
  enabled?: boolean;
  /** How many steps ArrowRight still reveals on this slide. */
  pending?: number;
  /** How many steps ArrowLeft still takes back on this slide. */
  undoable?: number;
}

interface SlideKeyAction {
  handler: "onRight" | "onLeft" | "onSpace" | "onBackspace";
  consumeBeforeHandler: boolean;
}

const slideKeyActions = new Map<string, SlideKeyAction>([
  ["ArrowRight", { handler: "onRight", consumeBeforeHandler: false }],
  ["ArrowLeft", { handler: "onLeft", consumeBeforeHandler: false }],
  [" ", { handler: "onSpace", consumeBeforeHandler: true }],
  ["Backspace", { handler: "onBackspace", consumeBeforeHandler: true }],
]);

function consumeSlideKey(event: KeyboardEvent) {
  event.preventDefault();
  event.stopPropagation();
}

export function useSlideKeyboard(options: UseSlideKeyboardOptions) {
  const optionsRef = useRef(options);
  const enabled = options.enabled !== false;
  useReportPendingReveal(
    enabled ? (options.pending ?? 0) : 0,
    enabled ? (options.undoable ?? 0) : 0,
  );

  useEffect(() => {
    optionsRef.current = options;
  });

  useEffect(() => {
    if (options.enabled === false) return;

    function handleKeyDown(event: KeyboardEvent) {
      const current = optionsRef.current;
      if (current.enabled === false || ignoredKey(event)) return;

      const action = slideKeyActions.get(event.key);
      const handler = action && current[action.handler];
      if (!action || !handler) {
        const { onKey } = current;
        onKey?.(event.key);
        return;
      }
      if (action.consumeBeforeHandler) {
        consumeSlideKey(event);
        handler();
        return;
      }
      if (handler() !== false) consumeSlideKey(event);
    }

    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [options.enabled]);
}
