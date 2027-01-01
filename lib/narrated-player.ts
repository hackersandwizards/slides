import { parseStoredJson, readStored, writeStored } from "./browser-storage";
import type { NarratedDeckProps } from "./narrated-deck";
import { captionParts, narrationAt } from "./narration";

/** What the page draws. It changes with a sentence, a slide or a press, never with the clock:
 *  what follows the clock itself listens to `onTime`. */
export interface PlayerState {
  playing: boolean;
  ended: boolean;
  /** The slide on show and the line being spoken, counted in the narration. */
  slide: number;
  line: number;
  caption: string;
  /** The deck's indices of the slides whose end playback ran through. */
  seen: readonly number[];
  rate: number;
  muted: boolean;
  captions: boolean;
  /** Why nothing sounds: the audio did not load, or the browser refused to start it. */
  problem?: "load" | "refused";
}

/** To the millisecond, as the narration names its times: a browser's audio cuts its own off at the
 *  microsecond, and would stand just before the slide it was sent to. */
const precise = (time: number) => Math.round(time * 1000) / 1000;

export const RATES = [0.75, 1, 1.25, 1.5, 2];

interface Saved {
  t: number;
  seen: number[];
  captions: boolean;
  rate: number;
}

/** What an earlier visit left; anything else under the key counts as nothing. */
function readSaved(key: string | undefined): Saved {
  const saved = parseStoredJson(key ? readStored("local", key) : null) as Partial<Saved> | null;
  return {
    t: Number(saved?.t) || 0,
    seen: Array.isArray(saved?.seen) ? saved.seen : [],
    captions: saved?.captions !== false,
    rate: RATES.find((rate) => rate === saved?.rate) ?? 1,
  };
}

/** The clock of a narrated deck. The audio is the only one while it sounds; the player keeps the
 *  time beside it, so a deck whose audio is missing can still be read and moved through. */
export class NarratedPlayer {
  readonly deck: NarratedDeckProps;
  /** Every sentence in order, each with the captions that show it. */
  readonly lines;
  time = 0;
  private state: PlayerState;
  private audio: HTMLAudioElement | undefined;
  private frame = 0;
  private readonly listeners = new Set<() => void>();
  private readonly clocks = new Set<() => void>();

  constructor(deck: NarratedDeckProps) {
    this.deck = deck;
    this.lines = deck.slides.flatMap((slide) =>
      slide.cues.map((cue) => ({ slide, cue, parts: captionParts(cue) })),
    );
    this.state = {
      playing: false,
      ended: false,
      slide: 0,
      line: 0,
      caption: this.lines[0].parts[0].text,
      seen: [],
      rate: 1,
      muted: false,
      captions: true,
    };
  }

  getState = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  /** Calls back on every frame of playback and after every jump. */
  onTime = (listener: () => void) => {
    this.clocks.add(listener);
    return () => void this.clocks.delete(listener);
  };

  private get key() {
    return `hw-narrated:${this.deck.basePath}`;
  }

  /** Takes the audio, at the second the address names, else where the reader left off. */
  connect(audio: HTMLAudioElement): () => void {
    const { t, ...choices } = readSaved(this.deck.remember ? this.key : undefined);
    const { duration } = this.deck;
    const linked = Number(new URLSearchParams(location.search).get("t") ?? NaN);
    // A reader who had reached the end starts anew; an address means the second it names.
    const resumed = t < duration - 1 ? t : 0;
    const heard = {
      play: this.run,
      pause: this.run,
      // Comes in a background tab too, where the browser draws no frame.
      timeupdate: this.run,
      // From the system's own controls too, which the player hears of here alone.
      seeking: () => this.show(audio.currentTime),
      ended: () => this.play(duration),
      error: () => {
        // A failed audio does not stop by itself.
        audio.pause();
        this.set({ problem: "load" });
      },
    };
    for (const [type, listener] of Object.entries(heard)) audio.addEventListener(type, listener);
    audio.preload = "metadata";
    audio.src = this.deck.audio;
    this.audio = audio;
    this.set(choices);
    this.setRate(this.state.rate);
    this.seek(linked >= 0 && linked < duration ? linked : resumed);
    addEventListener("pagehide", this.leave);
    return () => {
      removeEventListener("pagehide", this.leave);
      cancelAnimationFrame(this.frame);
      for (const [type, listener] of Object.entries(heard))
        audio.removeEventListener(type, listener);
      audio.pause();
      audio.removeAttribute("src");
      this.audio = undefined;
    };
  }

  private set(change: Partial<PlayerState>) {
    const before = this.state;
    if (Object.entries(change).every(([key, value]) => before[key as keyof PlayerState] === value))
      return;
    this.state = { ...before, ...change };
    this.save();
    this.listeners.forEach((listener) => listener());
  }

  private save() {
    if (!this.deck.remember) return;
    const { seen, captions, rate } = this.state;
    writeStored("local", this.key, JSON.stringify({ t: this.time, seen, captions, rate }));
  }

  private leave = () => {
    if (this.state.playing) this.run();
    this.save();
  };

  /** Takes the time from the audio, on every frame while it plays and once more when it stops. */
  private run = () => {
    cancelAnimationFrame(this.frame);
    if (!this.audio) return;
    const { currentTime, paused, seeking } = this.audio;
    if (seeking) this.show(currentTime);
    else this.play(currentTime);
    this.set({ playing: !paused });
    if (!paused) this.frame = requestAnimationFrame(this.run);
  };

  /** Brings the page to the `time` the audio has played to. */
  private play(time: number) {
    const from = this.time;
    this.show(time);
    const { seen } = this.state;
    const passed = this.deck.slides
      .filter(({ slide, end }) => from < end && end <= this.time && !seen.includes(slide))
      .map(({ slide }) => slide);
    if (passed.length) this.set({ seen: [...seen, ...passed] });
  }

  /** Brings the page to `time`. */
  private show(time: number) {
    const { slides, duration } = this.deck;
    this.time = precise(Math.max(0, Math.min(time, duration)));
    const { slide, cue } = narrationAt(this.deck, this.time);
    const line = this.lines.findIndex((l) => l.cue === cue);
    const { parts } = this.lines[line];
    this.set({
      ended: this.time === duration,
      slide: slides.indexOf(slide),
      line,
      caption: (parts.findLast((part) => part.at <= this.time) ?? parts[0]).text,
    });
    this.clocks.forEach((clock) => clock());
  }

  seek = (time: number) => {
    this.show(time);
    if (this.audio) this.audio.currentTime = this.time;
  };
  jump = (seconds: number) => this.seek(this.time + seconds);

  /** To the start of the slide before or after; past the last one lies the end. */
  step = (by: -1 | 1) => {
    const { slide, ended } = this.state;
    const { slides, duration } = this.deck;
    const to = ended && by < 0 ? slide : slide + by;
    this.seek(to < 0 ? 0 : (slides.at(to)?.start ?? duration));
  };

  toggle = async () => {
    const { audio } = this;
    if (!audio) return;
    if (this.state.playing) return audio.pause();
    this.set({ problem: undefined });
    if (this.state.ended) this.seek(0);
    if (audio.error) {
      audio.load();
      audio.currentTime = this.time;
    }
    try {
      await audio.play();
    } catch (error) {
      const { name } = error as DOMException;
      // A pause before the first sound ends the attempt; a file that failed has told so itself.
      if (name === "NotAllowedError") this.set({ problem: "refused" });
      else if (name !== "AbortError" && name !== "NotSupportedError") throw error;
    }
  };

  setRate = (rate: number) => {
    // Loading the audio again falls back to the default one.
    if (this.audio) this.audio.defaultPlaybackRate = this.audio.playbackRate = rate;
    this.set({ rate });
  };
  toggleMute = () => {
    const muted = !this.state.muted;
    if (this.audio) this.audio.muted = muted;
    this.set({ muted });
  };
  toggleCaptions = () => this.set({ captions: !this.state.captions });

  /** The page's address at this moment; after the end, the page's own. */
  link(): string {
    const url = new URL(location.href);
    url.searchParams.delete("t");
    if (!this.state.ended) url.searchParams.set("t", `${this.time}`);
    return url.href;
  }
}
