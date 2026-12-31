import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";
import type { NarratedPlayer, PlayerState } from "../../lib/narrated-player";
import { deckParts, length } from "../../lib/narrated-text";
import { wholeText } from "../../lib/narration";
import { formatDuration } from "../../lib/slide-timing";

/** A list beside the slide. While it scrolls by itself it keeps the current entry in view, except
 *  under the reader's pointer or keyboard, or while `held`; stacked under the slide it moves with
 *  the page, which stays where the reader left it. */
function Panel({
  name,
  side,
  open,
  current,
  held = false,
  children,
}: {
  name: string;
  side?: "start";
  open: boolean;
  current: number;
  held?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const panel = ref.current;
    const entry = panel?.querySelector('[aria-current="true"]');
    if (!panel || !entry || held || getComputedStyle(panel).overflowY !== "auto") return;
    if (panel.matches(":hover") || panel.querySelector(":focus-visible")) return;
    const [box, at] = [panel.getBoundingClientRect(), entry.getBoundingClientRect()];
    panel.scrollBy({
      top: at.top + at.height / 2 - box.top - box.height / 2,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  }, [current, open, held]);
  return (
    <aside ref={ref} className="hw-player-panel" data-side={side} aria-label={name} hidden={!open}>
      {children}
    </aside>
  );
}

interface Props {
  player: NarratedPlayer;
  state: PlayerState;
  open: boolean;
}

/** The slides by chapter, each with its time and a tick once it was heard to its end. */
export function PlayerContents({ player, state, open }: Props) {
  const { deck } = player;
  const now = state.ended ? undefined : deck.slides[state.slide];
  return (
    <Panel name="Contents" side="start" open={open} current={state.slide}>
      <nav className="hw-nav" aria-label="Contents">
        {deckParts(deck).map(({ title, start, end, slides }) => (
          <Fragment key={start}>
            {title && (
              <p className="hw-label hw-nav-group" data-tone="muted" lang={deck.lang}>
                {title}
                <span className="hw-nav-count">{length(end - start)}</span>
              </p>
            )}
            <ol>
              {slides.map((slide) => {
                const seen = state.seen.includes(slide.slide);
                return (
                  <li key={slide.slide}>
                    <button
                      type="button"
                      aria-current={slide === now ? "true" : undefined}
                      onClick={() => player.seek(slide.start)}
                    >
                      <span className="hw-nav-mark" data-state={seen ? "done" : undefined} />
                      <span lang={deck.lang}>{slide.title}</span>
                      {seen && <span className="hw-sr-only">, seen</span>}
                      <span className="hw-nav-count">{formatDuration(slide.start * 1000)}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </Fragment>
        ))}
      </nav>
    </Panel>
  );
}

/** Every sentence, each a way to its second, and a search that leaves the lines it hits, with
 *  their times. */
export function PlayerTranscript({ player, state, open }: Props) {
  const [query, setQuery] = useState("");
  const words = query.trim();
  // The capture keeps each hit among the parts between the hits, at the odd places.
  const hit = words ? new RegExp(`(${wholeText(words)})`, "gi") : undefined;
  const lines = player.lines
    .map(({ cue }, index) => ({ cue, index, parts: hit ? cue.text.split(hit) : [cue.text] }))
    .filter(({ parts }) => !hit || parts.length > 1);
  return (
    <Panel name="Transcript" open={open} current={state.line} held={!!hit}>
      <div className="hw-search">
        <input
          className="hw-field"
          type="search"
          aria-label="Search the transcript"
          placeholder="Search the transcript"
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
      </div>
      <p className="hw-sr-only" role="status">
        {hit && `${lines.length} of ${player.lines.length} lines`}
      </p>
      {lines.length === 0 && (
        <div className="hw-empty" data-variant="plain">
          <p>No line holds “{words}”.</p>
        </div>
      )}
      <nav className="hw-nav" data-variant="lines" aria-label="Transcript">
        <ol lang={player.deck.lang}>
          {lines.map(({ cue, index, parts }) => (
            <li key={index}>
              <button
                type="button"
                aria-current={index === state.line && !state.ended ? "true" : undefined}
                onClick={() => player.seek(cue.at)}
              >
                <span>{parts.map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))}</span>{" "}
                {hit && <span className="hw-nav-count">{formatDuration(cue.at * 1000)}</span>}
              </button>
            </li>
          ))}
        </ol>
      </nav>
    </Panel>
  );
}
