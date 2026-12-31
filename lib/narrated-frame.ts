import type { NarratedPlayer, PlayerState } from "./narrated-player";
import { readDeckMark, revealTimes } from "./narration";
import type { ArrowKey, ROLE_NAMES } from "./presenter-sync";

/** The frame's name, which gives the deck page its role. The type alone is imported, since the sync
 *  belongs to the deck's own page. */
export const FRAME_NAME = "hw-slides-narrated" satisfies (typeof ROLE_NAMES)["narrated"];

/** How far a recording may run from the narration before it is set right, in seconds. */
const DRIFT = 0.3;

/** How long the deck page may take to answer once its frame has loaded, in ms. */
const ANSWER = 5000;

/** The recordings the browser refused to play since the narration last started. */
const refused = new WeakSet<HTMLVideoElement>();

type Page = Window & typeof globalThis;

function start(video: HTMLVideoElement) {
  if (refused.has(video)) return;
  video.play().catch((error: DOMException) => {
    // As a phone saving power does: the seeks in `followVideo` then move it along.
    if (error.name === "NotAllowedError") refused.add(video);
    // A pause that comes before the picture runs.
    else if (error.name !== "AbortError") throw error;
  });
}

/** Brings a recording inside the slide to `at` seconds, silent, in step with the narration. */
function followVideo(video: HTMLVideoElement, at: number, { playing, rate }: PlayerState) {
  if (!video.duration) return;
  video.muted = true;
  video.playbackRate = rate;
  const to = Math.min(at, video.duration);
  // While it plays, a new seek on every frame would never let one arrive; at rest the last counts.
  const free = !playing || !video.seeking;
  if (free && Math.abs(video.currentTime - to) > DRIFT) video.currentTime = to;
  if (!playing) refused.delete(video);
  if (!playing || to === video.duration) {
    if (!video.paused) video.pause();
  } else if (video.paused) start(video);
}

/** The recording a click in the slide lands on, its own play button included. */
const clickedVideo = (target: Element) =>
  target.closest("video") ?? target.closest("button")?.parentElement?.querySelector("video");

interface Listeners {
  onKey: (event: KeyboardEvent) => void;
  onClick: () => void;
  /** Whether the frame shows no deck, once that is known. */
  onMissing: (missing: boolean) => void;
}

/** Keeps the deck page in a frame where the narration is: its slide, its reveal steps and its
 *  recordings. It moves the deck as its own keys and address do, one move at a time, and reads off
 *  the page's `data-at` where that led, so any slide can be shown at any step. */
class DeckFrame {
  private readonly frame: HTMLIFrameElement;
  private readonly player: NarratedPlayer;
  private readonly listeners: Listeners;
  private readonly observer = new MutationObserver(() => this.answer());
  private listening = new AbortController();
  private waiting: ReturnType<typeof setTimeout> | undefined;
  private root: HTMLElement | undefined;
  /** The last move and the place it was made from: it is made again only once either differs. */
  private made = "";

  constructor(frame: HTMLIFrameElement, player: NarratedPlayer, listeners: Listeners) {
    this.frame = frame;
    this.player = player;
    this.listeners = listeners;
  }

  /** Takes the page the frame shows now, and again whenever it loads another. Whatever stands there
   *  instead of the deck, an error page or a deck whose script failed, never gives a mark, and the
   *  browser's own error page, of another origin, no document either. */
  attach = () => {
    this.detach();
    this.waiting = setTimeout(() => this.listeners.onMissing(true), ANSWER);
    const root = this.frame.contentDocument?.documentElement;
    if (root !== this.root) this.made = "";
    this.root = root;
    if (!this.root) return;
    this.root.dataset.keysHeld = "";
    this.observer.observe(this.root, { attributeFilter: ["data-at"] });
    this.listening = new AbortController();
    const { signal } = this.listening;
    const page = this.root.ownerDocument.defaultView;
    page?.addEventListener("keydown", this.key, { signal });
    page?.addEventListener("click", this.click, { signal, capture: true });
    // A recording takes its place once it knows its length, while the narration rests too.
    page?.addEventListener("loadedmetadata", this.follow, { signal, capture: true });
    this.answer();
  };

  detach() {
    clearTimeout(this.waiting);
    this.observer.disconnect();
    this.listening.abort();
  }

  private answer() {
    if (!this.root?.dataset.at) return;
    clearTimeout(this.waiting);
    this.listeners.onMissing(false);
    this.follow();
  }

  follow = () => {
    const mark = readDeckMark(this.root?.dataset.at);
    // None once the frame has left the page.
    const page = this.root?.ownerDocument.defaultView;
    if (!page || !mark) return;
    const { deck, time } = this.player;
    const state = this.player.getState();
    const spoken = deck.slides[state.slide];
    if (mark.slide !== spoken.slide)
      return this.move(`slide ${spoken.slide}`, () => this.show(page));
    const open = revealTimes(spoken, mark.steps).filter((at) => at <= time).length;
    if (mark.open !== open) this.move("step", () => this.press(page, mark.open < open));
    for (const video of page.document.getElementsByTagName("video"))
      followVideo(video, time - spoken.start, state);
  };

  private move(to: string, make: () => void) {
    const key = `${this.root?.dataset.at} ${to}`;
    if (this.made === key) return;
    this.made = key;
    make();
  }

  private show(page: Page) {
    const { deck } = this.player;
    const { slide } = deck.slides[this.player.getState().slide];
    page.history.replaceState(null, "", `${deck.basePath}/${slide}`);
    page.dispatchEvent(new page.PopStateEvent("popstate"));
  }

  private press(page: Page, forward: boolean) {
    const key: ArrowKey = forward ? "ArrowRight" : "ArrowLeft";
    page.document.body.dispatchEvent(
      new page.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
    );
  }

  private key = (event: KeyboardEvent) => {
    // The moves made here are keys of the deck, not of the reader.
    if (event.isTrusted) this.listeners.onKey(event);
  };

  private click = (event: MouseEvent) => {
    const target = event.target as Element;
    if (clickedVideo(target)) {
      event.stopPropagation();
      event.preventDefault();
    } else if (target.closest("a, button")) return;
    this.listeners.onClick();
  };
}

/** Runs the deck page in `frame` along the narration, and hands on the keys pressed in it, the
 *  clicks on it and whether it is missing. Returns what ends that. */
export function followNarration(
  frame: HTMLIFrameElement,
  player: NarratedPlayer,
  listeners: Listeners,
): () => void {
  const deck = new DeckFrame(frame, player, listeners);
  deck.attach();
  frame.addEventListener("load", deck.attach);
  const stops = [player.onTime(deck.follow), player.subscribe(deck.follow)];
  return () => {
    frame.removeEventListener("load", deck.attach);
    stops.forEach((stop) => stop());
    deck.detach();
  };
}
