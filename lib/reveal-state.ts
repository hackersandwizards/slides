"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

// How many reveal steps each handler on the page holds ahead, so the presenter hint can say "to
// reveal" only while the next arrow press reveals something rather than changing slides, and how
// many behind, so Previous stays live on the first slide while a step can be taken back.
const held = new Map<symbol, { ahead: number; behind: number }>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const count = (direction: "ahead" | "behind") =>
  [...held.values()].reduce((sum, steps) => sum + steps[direction], 0);

/** Registers this handler as holding `ahead` steps to reveal and `behind` steps to take back. */
export function useReportPendingReveal(ahead: number, behind = 0) {
  const [id] = useState(() => Symbol("reveal"));
  useEffect(() => {
    held.set(id, { ahead, behind });
    notify();
    return () => {
      held.delete(id);
      notify();
    };
  }, [id, ahead, behind]);
}

/** True while any handler on the page still holds a reveal step ahead. */
export const hasPendingReveal = () => count("ahead") > 0;

/** The same, as a hook that re-renders when it changes; `"behind"` asks for a step to take back. */
export function usePendingReveal(direction: "ahead" | "behind" = "ahead"): boolean {
  return useSyncExternalStore(
    subscribe,
    () => count(direction) > 0,
    () => false,
  );
}

/** Keeps `data-at` on the page's root for a script that drives the deck, as the narrated page and
 *  `slides-video` do: the slide on show, the deck's slides, the open steps and those to come, as in
 *  `39 139 1 3` (`readDeckMark`). It stands from the moment the slide takes the arrow keys. */
export function useDeckMark(slide: number, slides: number) {
  useEffect(() => {
    const mark = () => {
      document.documentElement.dataset.at = `${slide} ${slides} ${count("behind")} ${count("ahead")}`;
    };
    mark();
    return subscribe(mark);
  }, [slide, slides]);
}
