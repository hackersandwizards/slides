"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { toggleFullscreen } from "../../lib/fullscreen";
import type { NarratedDeckProps } from "../../lib/narrated-deck";
import { FRAME_NAME, followNarration } from "../../lib/narrated-frame";
import { NarratedPlayer, type PlayerState } from "../../lib/narrated-player";
import { keyAction } from "../../lib/narrated-text";
import { PlayerControls, type PlayerActions, type PlayerList } from "../narrated/PlayerControls";
import { PlayerContents, PlayerTranscript } from "../narrated/PlayerLists";
import { PlayerRange } from "../narrated/PlayerRange";

// Loaded in the browser alone: brand ships it as TypeScript, which a server outside the bundler
// does not read.
const behaviour = () => import("@hackersandwizards/brand/elements/behaviour.ts");

/** Stands the toasts at the window's lower edge, above the caption and the controls where they
 *  would cover them there. In a low window the caption sinks while the controls are away: the room
 *  for both stays free, so nothing moves as they come back. */
function placeToasts() {
  const toasts = document.querySelector<HTMLElement>(".hw-toasts");
  const bar = document.querySelector(".hw-player-bar")?.getBoundingClientRect();
  if (!toasts?.hasChildNodes() || !bar) return;
  const lift = (by: number) => toasts.style.setProperty("--hw-toast-offset", `${by}px`);
  lift(0);
  if (toasts.getBoundingClientRect().top >= bar.bottom) return;
  const caption = document.querySelector<HTMLElement>(".hw-player-caption");
  lift(innerHeight - bar.top + (caption?.offsetHeight ?? 0));
}

async function say(...message: Parameters<Awaited<ReturnType<typeof behaviour>>["toast"]>) {
  const { toast } = await behaviour();
  const shown = toast(...message);
  placeToasts();
  return shown;
}

const PROBLEMS: Record<NonNullable<PlayerState["problem"]>, string> = {
  load: "The audio did not load. The transcript still works.",
  refused: "The browser did not start the audio. Press play again.",
};

const SLIDES_MISSING = "The slides did not load. The transcript still works.";

/** Says in words what does not work, until it does or the reader closes it. */
function useProblem(problem: string | undefined, retry: () => void) {
  useEffect(() => {
    if (!problem) return;
    const action = { label: "Try again", run: retry };
    const shown = say(problem, { tone: "error", action });
    return () => void shown.then((toast) => toast.remove());
  }, [problem, retry]);
}

/** Keeps an open toast clear of the controls when the window, the player or the caption changes,
 *  and when the controls scroll with the page or with a player that fills the screen. */
function useClearToasts(root: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const observer = new ResizeObserver(placeToasts);
    const parts = ".hw-player-body, .hw-player-caption, .hw-player-bar";
    root.current?.querySelectorAll(parts).forEach((part) => observer.observe(part));
    addEventListener("resize", placeToasts);
    addEventListener("scroll", placeToasts, { capture: true, passive: true });
    return () => {
      observer.disconnect();
      removeEventListener("resize", placeToasts);
      removeEventListener("scroll", placeToasts, { capture: true });
    };
  }, [root]);
}

/** The width from which a list stands on each side of the slide (brand's `elements/player.css`). */
const BOTH_LISTS_REM = 75;

/** Which lists are open. A player too narrow for both shows the one opened last. */
function useLists(root: React.RefObject<HTMLElement | null>) {
  const [chosen, setChosen] = useState<PlayerList[]>(["contents"]);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    if (!root.current) return;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const observer = new ResizeObserver(([{ contentRect }]) =>
      setWide(contentRect.width >= BOTH_LISTS_REM * rem),
    );
    observer.observe(root.current);
    return () => observer.disconnect();
  }, [root]);
  const open = wide ? chosen : chosen.slice(-1);
  const toggle = (list: PlayerList) =>
    setChosen(open.includes(list) ? open.filter((o) => o !== list) : [...open, list]);
  return { open, toggle };
}

/** Hands the focus to Play when the control that holds it switches off: a disabled one would take
 *  the keys with it. */
function useKeptFocus(root: React.RefObject<HTMLElement | null>, ended: boolean) {
  useLayoutEffect(() => {
    const focused = document.activeElement;
    if (root.current?.contains(focused) && focused?.matches(":disabled"))
      root.current.querySelector<HTMLElement>('[data-on="picture"]')?.focus();
  }, [root, ended]);
}

/** Loads the pictures of the slide after this one, so it stands complete when its time comes. */
function useNextPictures(player: NarratedPlayer, slide: number) {
  useEffect(() => {
    for (const src of player.deck.slides.at(slide + 1)?.images ?? []) new Image().src = src;
  }, [player, slide]);
}

async function copyLink(player: NarratedPlayer) {
  const link = player.link();
  try {
    await navigator.clipboard.writeText(link);
    await say(player.getState().ended ? "Link copied" : "Link to this moment copied", {
      tone: "success",
    });
  } catch {
    await say(`The browser did not allow copying. The link: ${link}`, { tone: "error" });
  }
}

/** Runs the page: the audio, the deck in its frame, and the keys pressed in either. Says so where
 *  the frame shows no deck, and loads it anew on request. */
function useNarration(
  player: NarratedPlayer,
  frame: React.RefObject<HTMLIFrameElement | null>,
  actions: PlayerActions,
) {
  const [missing, setMissing] = useState(false);
  const reload = useCallback(() => {
    setMissing(false);
    frame.current?.setAttribute("src", frame.current.src);
  }, [frame]);
  useProblem(missing ? SLIDES_MISSING : undefined, reload);
  useEffect(() => {
    void behaviour().then(({ enhance }) => enhance());
    function onKey(event: KeyboardEvent) {
      const action = keyAction(event);
      if (!action) return;
      event.preventDefault();
      actions[action]();
    }
    const disconnect = player.connect(new Audio());
    const listeners = { onKey, onClick: actions.toggle, onMissing: setMissing };
    const unfollow = frame.current && followNarration(frame.current, player, listeners);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      unfollow?.();
      disconnect();
    };
  }, [player, frame, actions]);
}

interface PartProps {
  player: NarratedPlayer;
  state: PlayerState;
  actions: PlayerActions;
}

/** What stands in the slide's place once the deck has ended. */
function EndCard({ player, actions }: Omit<PartProps, "state">) {
  const { end, lang } = player.deck;
  return (
    <div className="hw-player-end" lang={lang}>
      <h2>{end.title}</h2>
      <p>{end.text}</p>
      <div className="hw-player-group" lang="en">
        <button type="button" className="hw-button" onClick={actions.toggle}>
          Watch again
        </button>
        <button type="button" className="hw-button" data-variant="secondary" onClick={actions.copy}>
          Copy link
        </button>
      </div>
    </div>
  );
}

function Stage({ player, state, actions }: PartProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  const { slides, basePath } = player.deck;
  useNarration(player, frame, actions);
  useNextPictures(player, state.slide);
  return (
    // The strip beside the slide plays and pauses as the slide does; the keys do it for a keyboard.
    <div
      className="hw-player-stage"
      onClick={(event) => event.target === event.currentTarget && actions.toggle()}
    >
      <div className="hw-player-slide">
        <div className="narrated-slide" style={{ visibility: state.ended ? "hidden" : undefined }}>
          <iframe
            ref={frame}
            name={FRAME_NAME}
            src={`${basePath}/${slides[0].slide}/`}
            title={`Slide ${state.slide + 1}: ${slides[state.slide].title}`}
          />
        </div>
        {state.ended && <EndCard player={player} actions={actions} />}
      </div>
    </div>
  );
}

/** A deck that speaks, as a page: the deck's own page runs in a frame, live, and the audio says
 *  where it stands. Its props come from `narratedDeck`, its look from `styles/narrated-deck.css`,
 *  which draws every control with brand's elements. */
export function NarratedDeck(deck: NarratedDeckProps) {
  const [player] = useState(() => new NarratedPlayer(deck));
  const state = useSyncExternalStore(player.subscribe, player.getState, player.getState);
  const root = useRef<HTMLDivElement>(null);
  const { open, toggle: toggleList } = useLists(root);
  const [actions] = useState<PlayerActions>(() => ({
    toggle: () => void player.toggle(),
    back: () => player.jump(-10),
    forward: () => player.jump(10),
    previous: () => player.step(-1),
    next: () => player.step(1),
    mute: player.toggleMute,
    captions: player.toggleCaptions,
    copy: () => void copyLink(player),
    full: () => toggleFullscreen(root.current),
  }));
  useProblem(state.problem && PROBLEMS[state.problem], actions.toggle);
  useClearToasts(root);
  useKeptFocus(root, state.ended);

  const part = { player, state };
  return (
    <div data-hw-scale="dense" data-hw-type="regular">
      <div
        ref={root}
        className="hw-player"
        data-sticky
        data-playing={(state.playing && !state.ended) || undefined}
        role="region"
        lang="en"
        aria-label={deck.name}
      >
        <div className="hw-player-body">
          <div className="hw-player-main">
            <Stage {...part} actions={actions} />
            <p className="hw-player-caption" lang={deck.lang} hidden={!state.captions}>
              {!state.ended && state.caption}
            </p>
            <div className="hw-player-bar">
              <PlayerRange player={player} />
              <PlayerControls {...part} actions={actions} open={open} onList={toggleList} />
            </div>
          </div>
          <PlayerContents {...part} open={open.includes("contents")} />
          <PlayerTranscript {...part} open={open.includes("transcript")} />
        </div>
      </div>
    </div>
  );
}
