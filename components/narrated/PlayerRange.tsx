import { type CSSProperties, type KeyboardEvent, type RefObject, useEffect, useRef } from "react";
import type { NarratedPlayer } from "../../lib/narrated-player";
import type { NarratedDeckProps } from "../../lib/narrated-deck";
import { deckParts } from "../../lib/narrated-text";
import { narrationAt } from "../../lib/narration";
import { formatDuration } from "../../lib/slide-timing";

/** Writes what follows the clock straight into the page: rendering it would run React on every
 *  frame of playback. */
function useClock<E extends HTMLElement>(
  player: NarratedPlayer,
  write: (element: E, time: number) => void,
): RefObject<E | null> {
  const ref = useRef<E>(null);
  const latest = useRef(write);
  useEffect(() => {
    const tick = () => ref.current && latest.current(ref.current, player.time);
    tick();
    return player.onTime(tick);
  }, [player]);
  return ref;
}

const setText = (element: HTMLElement, text: string) => {
  if (element.textContent !== text) element.textContent = text;
};

export function PlayerTime({ player }: { player: NarratedPlayer }) {
  const now = useClock<HTMLSpanElement>(player, (element, time) =>
    setText(element, formatDuration(time * 1000)),
  );
  return (
    <span className="hw-player-time">
      <span ref={now}>0:00</span> / {formatDuration(player.deck.duration * 1000)}
    </span>
  );
}

const vars = (values: Record<`--hw-${string}`, number | string>) => values as CSSProperties;

/** How far one press of an arrow key moves the slider, in seconds. */
const ARROW = 5;
const ARROWS: Record<string, number | undefined> = {
  ArrowRight: ARROW,
  ArrowUp: ARROW,
  ArrowLeft: -ARROW,
  ArrowDown: -ARROW,
};

const percent = (time: number, duration: number) => (time / duration) * 100;

/** Shows the time and the slide under the pointer. */
function preview({ deck }: NarratedPlayer, tip: HTMLElement, clientX: number) {
  const bar = tip.parentElement as HTMLElement;
  const { left, width } = bar.getBoundingClientRect();
  // The ends stand half of the range's 1.25 em knob in.
  const inset = (parseFloat(getComputedStyle(bar).fontSize) * 1.25) / 2;
  const share = Math.min(1, Math.max(0, (clientX - left - inset) / (width - 2 * inset)));
  const time = share * deck.duration;
  tip.style.setProperty("--hw-range-at", `${share * 100}`);
  setText(tip, `${formatDuration(time * 1000)} · ${narrationAt(deck, time).slide.title}`);
  tip.hidden = false;
}

const ChapterParts = ({ deck }: { deck: NarratedDeckProps }) =>
  deckParts(deck).map(({ start, end }) => (
    <span
      key={start}
      className="hw-range-part"
      style={vars({
        "--hw-range-from": percent(start, deck.duration),
        "--hw-range-to": percent(end, deck.duration),
      })}
    />
  ));

/** The seek bar: the deck's chapters as its parts, and the time and slide under the pointer. */
export function PlayerRange({ player }: { player: NarratedPlayer }) {
  const { deck } = player;
  const tip = useRef<HTMLSpanElement>(null);
  const bar = useClock<HTMLDivElement>(player, (element, time) => {
    const input = element.querySelector("input");
    if (!input) return;
    element.style.setProperty("--hw-range-fill", `${percent(time, deck.duration)}%`);
    input.value = `${time}`;
    const place = `${formatDuration(time * 1000)}, ${narrationAt(deck, time).slide.title}`;
    if (input.ariaValueText !== place) input.ariaValueText = place;
  });
  const leave = () => {
    if (tip.current) tip.current.hidden = true;
  };
  function step(event: KeyboardEvent) {
    const by = ARROWS[event.key];
    if (!by || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    player.jump(by);
  }

  return (
    <div
      ref={bar}
      className="hw-range-parts"
      onPointerMove={(event) => tip.current && preview(player, tip.current, event.clientX)}
      onPointerLeave={leave}
      onPointerUp={(event) => event.pointerType !== "mouse" && leave()}
    >
      <ChapterParts deck={deck} />
      <input
        type="range"
        className="hw-range"
        aria-label="Position"
        min={0}
        max={deck.duration}
        step="any"
        defaultValue={0}
        onChange={(event) => player.seek(Number(event.currentTarget.value))}
        onKeyDown={step}
      />
      <span ref={tip} className="hw-tooltip hw-range-tip" hidden />
    </div>
  );
}
