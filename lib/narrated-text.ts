import type { NarratedDeckProps, NarratedDeckSlide } from "./narrated-deck";
import { narrationChapters } from "./narration";

/** A time on the audio, `0:47` or `1:02:03`. */
export function playTime(seconds: number): string {
  const whole = Math.floor(seconds);
  const [h, m, s] = [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60];
  const two = (n: number) => `${n}`.padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

/** How long a chapter runs, `25 s` or `4 min`. */
export const length = (seconds: number) =>
  seconds < 90 ? `${Math.round(seconds)} s` : `${Math.round(seconds / 60)} min`;

export interface Part {
  title?: string;
  start: number;
  end: number;
  slides: NarratedDeckSlide[];
}

/** The deck by chapter; what comes before the first one, or a deck without any, is a part of its
 *  own. */
export function deckParts(deck: NarratedDeckProps): Part[] {
  const chapters: Omit<Part, "slides">[] = narrationChapters(deck);
  const first = chapters.at(0)?.start ?? deck.duration;
  if (first > 0) chapters.unshift({ start: 0, end: first });
  return chapters.map(({ title, start, end }) => ({
    title,
    start,
    end,
    slides: deck.slides.filter((slide) => slide.start >= start && slide.start < end),
  }));
}

export type PlayerAction =
  "toggle" | "back" | "forward" | "previous" | "next" | "mute" | "captions" | "copy" | "full";

const KEYS: Record<string, PlayerAction | undefined> = {
  " ": "toggle",
  k: "toggle",
  j: "back",
  l: "forward",
  arrowleft: "previous",
  arrowright: "next",
  m: "mute",
  c: "captions",
  s: "copy",
  f: "full",
};
const REPEATS = new Set<PlayerAction>(["back", "forward", "previous", "next"]);

/** Where a key belongs to what holds the focus: text being typed, a menu, and Space on a button. */
const takesKeys = (target: Element | null, key: string) =>
  !!target?.closest?.('input:not([type="range"]), textarea, select, [role="menu"]') ||
  (key === " " && !!target?.closest?.("button, a"));

/** What a key does on the page, with Cmd, Ctrl or Alt nothing. */
export function keyAction(event: KeyboardEvent): PlayerAction | undefined {
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
  if (takesKeys(event.target as Element | null, event.key)) return;
  const action = KEYS[event.key.toLowerCase()];
  return action && event.repeat && !REPEATS.has(action) ? undefined : action;
}
