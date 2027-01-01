import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type NarratedDeckProps, narratedDeck } from "../lib/narrated-deck";
import { NarratedPlayer } from "../lib/narrated-player";
import { deckParts, keyAction, length } from "../lib/narrated-text";
import type { Narration, Presentation, Slide } from "../types/slide";

const presentation: Presentation = {
  name: "Spoken",
  lang: "en",
  slides: [
    { type: "title", title: "Hello **you**", say: ["One.", "Two."] },
    { type: "statement", lines: ["Not", "spoken"] },
    { type: "statement", lines: ["Two", "lines"], chapter: "Next", say: ["Three."] },
    { type: "media", sources: [{ image: "/a.png", also: "/a.png?v=2" }], say: ["Four."] },
  ] as unknown as Slide[],
};
const narration: Narration = {
  audio: "narration.m4a",
  duration: 20,
  voice: "narrator",
  slides: [
    {
      slide: 0,
      start: 0,
      end: 6,
      cues: [
        { at: 0, dur: 2, text: "One." },
        { at: 3, dur: 2, text: "Two." },
      ],
    },
    { slide: 2, chapter: "Next", start: 6, end: 12, cues: [{ at: 6, dur: 4, text: "Three." }] },
    { slide: 3, start: 12, end: 20, cues: [{ at: 12, dur: 7, text: "Four." }] },
  ],
};
const options = { basePath: "/deck", audio: "/deck/narration.m4a" };
const deck = narratedDeck(presentation, narration, options);

describe("narratedDeck", () => {
  it("names the slides and their pictures, and keeps the rest of the deck out", () => {
    expect(deck.slides.map(({ title }) => title)).toEqual(["Hello you", "Two lines", "Slide 4"]);
    expect(deck.slides[2].images).toEqual(["/a.png", "/a.png?v=2"]);
    expect(JSON.stringify(deck)).not.toContain("Not");
  });

  it("warns the author of a slide that changed since it was spoken, and only then", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    narratedDeck(presentation, narration, options);
    expect(warn).not.toHaveBeenCalled();
    const [first, ...rest] = presentation.slides;
    const changed = { ...presentation, slides: [{ ...first, say: ["New."] }, ...rest] };
    narratedDeck(changed, narration, options);
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/spoken text of slides 1 .*slides-narrate/),
    );
    warn.mockRestore();
  });

  it("gives no warning for a slide that only looks different", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const [first, ...rest] = presentation.slides;
    const retitled = { ...first, title: "Hi" } as Slide;
    narratedDeck({ ...presentation, slides: [retitled, ...rest] }, narration, options);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("stops at a narration that speaks a slide the deck has lost", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const shorter = { ...presentation, slides: presentation.slides.slice(0, 2) };
    expect(() => narratedDeck(shorter, narration, options)).toThrow("no slide 3");
    vi.restoreAllMocks();
  });
});

/** The audio element as the player uses it: a clock a test moves, and play as a test decides. */
class FakeAudio extends EventTarget {
  paused = true;
  seeking = false;
  currentTime = 0;
  playbackRate = 1;
  defaultPlaybackRate = 1;
  muted = false;
  preload = "";
  src = "";
  error: object | null = null;
  load = vi.fn(() => (this.error = null));
  play = vi.fn(() => {
    this.paused = false;
    return Promise.resolve(void this.dispatchEvent(new Event("play")));
  });
  pause = () => {
    this.paused = true;
    this.dispatchEvent(new Event("pause"));
  };
  removeAttribute = () => undefined;
}

let frames: { id: number; frame: FrameRequestCallback }[] = [];
const paint = () => frames.splice(0).forEach(({ frame }) => frame(0));

function open(props: NarratedDeckProps = deck) {
  const player = new NarratedPlayer(props);
  const audio = new FakeAudio();
  const close = player.connect(audio as unknown as HTMLAudioElement);
  /** The audio reaches `time`, and the browser paints. */
  const reach = (time: number) => {
    audio.currentTime = time;
    paint();
  };
  return { player, audio, close, reach };
}

describe("NarratedPlayer", () => {
  beforeEach(() => {
    frames = [];
    let last = 0;
    vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => {
      frames.push({ id: ++last, frame });
      return last;
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => {
      frames = frames.filter((asked) => asked.id !== id);
    });
    localStorage.clear();
    history.replaceState(null, "", "/narrated");
  });
  afterEach(() => vi.unstubAllGlobals());

  it("follows the audio, and changes its state with a sentence, never with a frame", async () => {
    const { player, reach } = open();
    await player.toggle();
    const before = player.getState();
    const listener = vi.fn();
    const clocked = vi.fn();
    player.subscribe(listener);
    player.onTime(clocked);
    for (const time of [0.5, 1, 1.5, 2, 2.5]) reach(time);
    expect(clocked).toHaveBeenCalledTimes(5);
    expect(listener).not.toHaveBeenCalled();
    expect(player.getState()).toBe(before);
    reach(3);
    expect(player.getState()).toMatchObject({ slide: 0, line: 1, caption: "Two." });
    reach(6);
    expect(player.getState()).toMatchObject({ slide: 1, line: 2, caption: "Three." });
  });

  it("jumps either way, within the deck, and takes the audio along", () => {
    const { player, audio } = open();
    player.seek(13);
    expect(player.getState()).toMatchObject({ slide: 2, line: 3 });
    player.jump(-10);
    expect(audio.currentTime).toBe(3);
    expect(player.getState()).toMatchObject({ slide: 0, line: 1 });
    player.jump(-10);
    expect(player.time).toBe(0);
  });

  it("steps by slide, past the last one to the end, and back from there to the last", () => {
    const { player } = open();
    const times = ([1, 1, 1, -1, -1, -1, -1] as const).map((by) => {
      player.step(by);
      return [player.time, player.getState().ended];
    });
    expect(times).toEqual([
      [6, false],
      [12, false],
      [20, true],
      [12, false],
      [6, false],
      [0, false],
      [0, false],
    ]);
  });

  it("ticks the slides playback ran to the end of, none by a jump", async () => {
    const { player, audio, reach } = open();
    await player.toggle();
    reach(1);
    player.seek(20);
    audio.dispatchEvent(new Event("ended"));
    player.seek(5.5);
    reach(5.9);
    player.seek(6);
    reach(11.9);
    expect(player.getState().seen).toEqual([]);
    reach(12);
    expect(player.getState().seen).toEqual([2]);
    audio.dispatchEvent(new Event("ended"));
    expect(player.getState().seen).toEqual([2, 3]);
  });

  it.each([true, false])("ticks nothing by a seek from outside, playing: %s", async (playing) => {
    const { player, audio, reach } = open();
    await player.toggle();
    reach(1);
    audio.paused = !playing;
    // A frame may come before the event does.
    audio.seeking = true;
    reach(13);
    audio.dispatchEvent(new Event("seeking"));
    audio.seeking = false;
    audio.dispatchEvent(new Event("timeupdate"));
    expect(player.getState()).toMatchObject({ slide: 2, seen: [], playing });
    reach(14);
    audio.dispatchEvent(new Event("seeking"));
    audio.currentTime = 20;
    audio.dispatchEvent(new Event("seeking"));
    audio.dispatchEvent(new Event("ended"));
    expect(player.getState()).toMatchObject({ ended: true, seen: [] });
  });

  it.each([33.3, 33.301, 33.303, 41.7, 64.1])(
    "stays on the slide that starts at %d where the audio reads a little less",
    async (start) => {
      const [first, second] = deck.slides;
      const cues = [{ at: start, dur: 4, text: "Said." }];
      const slides = [
        { ...first, end: start },
        { ...second, start, end: 80, cues },
      ];
      const { player, audio } = open({ ...deck, slides, duration: 80 });
      const stands = [];
      for (const press of [1, 2]) {
        await player.toggle();
        expect(player.getState().playing).toBe(press === 1);
        player.seek(1);
        player.step(1);
        // Chrome keeps whole microseconds, cut off rather than rounded.
        audio.currentTime = start - 0.000001;
        for (const event of ["seeking", "timeupdate"]) audio.dispatchEvent(new Event(event));
        paint();
        stands.push([player.getState().slide, player.time, player.getState().seen]);
      }
      expect(stands).toEqual([
        [1, start, []],
        [1, start, []],
      ]);
    },
  );

  it("keeps up with an audio that plays on in a tab no frame is painted in", async () => {
    const { player, audio } = open();
    await player.toggle();
    audio.currentTime = 13;
    audio.dispatchEvent(new Event("timeupdate"));
    expect(player.getState()).toMatchObject({ slide: 2, seen: [0, 2] });
    expect(JSON.parse(String(localStorage.getItem("hw-narrated:/deck")))).toMatchObject({ t: 13 });
  });

  it("starts again from the end", async () => {
    const { player, audio } = open();
    player.seek(20);
    expect(player.getState()).toMatchObject({ ended: true });
    await player.toggle();
    expect(audio.currentTime).toBe(0);
    expect(player.getState()).toMatchObject({ ended: false, playing: true });
  });

  it("resumes with the reader's choices, and an address with a time comes first", async () => {
    const first = open();
    first.player.setRate(1.5);
    first.player.toggleCaptions();
    await first.player.toggle();
    first.reach(7);
    first.audio.currentTime = 9;
    // No frame was painted since: the page was in the background.
    dispatchEvent(new Event("pagehide"));
    first.close();
    const second = open();
    expect(second.audio).toMatchObject({ currentTime: 9, playbackRate: 1.5 });
    expect(second.player.getState()).toMatchObject({ slide: 1, captions: false, playing: false });
    second.close();
    history.replaceState(null, "", "/narrated?t=13");
    expect(open().player.time).toBe(13);
  });

  it("leaves nothing in the browser of a page that does not remember", () => {
    const { player } = open({ ...deck, basePath: "/quiet", remember: false });
    player.toggleCaptions();
    dispatchEvent(new Event("pagehide"));
    expect(localStorage.getItem("hw-narrated:/quiet")).toBeNull();
  });

  it.each(["?t=x", "?t=-4", "?t=999", ""])(
    "starts at 0 with %j and an unreadable store",
    (query) => {
      localStorage.setItem("hw-narrated:/deck", '{"t":19.5,"seen":4,"rate":7}');
      history.replaceState(null, "", `/narrated${query}`);
      const { player } = open();
      expect(player.time).toBe(0);
      expect(player.getState()).toMatchObject({ seen: [], rate: 1 });
    },
  );

  it("works where the browser refuses storage", () => {
    const refuse = () => {
      throw new DOMException("refused", "SecurityError");
    };
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(refuse);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(refuse);
    const { player } = open();
    player.seek(13);
    expect(player.getState().slide).toBe(2);
    vi.restoreAllMocks();
  });

  it("links to the moment on show, and to the page itself after the end", () => {
    history.replaceState(null, "", "/narrated?t=3&x=1");
    const { player } = open();
    player.seek(7.9004);
    expect(player.link()).toBe(`${location.origin}/narrated?x=1&t=7.9`);
    player.seek(20);
    expect(player.link()).toBe(`${location.origin}/narrated?x=1`);
  });

  it("opens a copied link on the slide it was copied on, the last second included", () => {
    const starts = deck.slides.map((slide, i) => ({ ...slide, start: slide.start + i * 0.323 }));
    const uneven = { ...deck, slides: starts };
    const { player } = open(uneven);
    const slides = [1, 2, 2].map((slide, i) => {
      player.seek([starts[1].start, starts[2].start, 19.6][i]);
      expect(player.getState().slide).toBe(slide);
      history.replaceState(null, "", player.link());
      return open(uneven).player;
    });
    expect(slides.map((opened) => opened.getState().slide)).toEqual([1, 2, 2]);
    expect(slides[2].time).toBe(19.6);
  });

  it("names a refused start", async () => {
    const { player, audio } = open();
    audio.play.mockRejectedValueOnce(new DOMException("no gesture", "NotAllowedError"));
    await player.toggle();
    expect(player.getState()).toMatchObject({ problem: "refused", playing: false });
  });

  it("names an audio that failed, still moves, and tries it again from there", async () => {
    const { player, audio } = open();
    await player.toggle();
    audio.error = {};
    audio.dispatchEvent(new Event("error"));
    paint();
    // A failed audio still counts as playing until something pauses it.
    expect(player.getState()).toMatchObject({ problem: "load", playing: false });
    player.seek(13);
    await player.toggle();
    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.currentTime).toBe(13);
    expect(player.getState()).toMatchObject({ problem: undefined, playing: true, slide: 2 });
  });

  it("stands where a pause without a frame in between left the audio", async () => {
    const { player, audio } = open();
    await player.toggle();
    audio.currentTime = 9;
    audio.pause();
    expect(player.time).toBe(9);
    expect(player.getState()).toMatchObject({ slide: 1, playing: false });
  });

  it("asks for one frame at a time, however often it was paused, and none at rest", async () => {
    const { player, audio } = open();
    for (let i = 0; i < 3; i++) {
      await player.toggle();
      audio.pause();
    }
    expect(frames).toHaveLength(0);
    await player.toggle();
    paint();
    expect(frames).toHaveLength(1);
  });

  it("takes a pause before the first sound for no fault", async () => {
    const { player, audio } = open();
    audio.play.mockRejectedValueOnce(new DOMException("paused", "AbortError"));
    await player.toggle();
    expect(player.getState().problem).toBeUndefined();
  });
});

describe("the page's words and keys", () => {
  it("writes lengths", () => {
    expect([25.4, 89, 240].map(length)).toEqual(["25 s", "89 s", "4 min"]);
  });

  it("covers the whole deck with its parts, one before the first chapter or without any", () => {
    const shape = (props: NarratedDeckProps) =>
      deckParts(props).map((p) => [p.title, p.start, p.end, p.slides.length]);
    expect(shape(deck)).toEqual([
      [undefined, 0, 6, 1],
      ["Next", 6, 20, 2],
    ]);
    const plain = { ...deck, slides: deck.slides.map((s) => ({ ...s, chapter: undefined })) };
    expect(shape(plain)).toEqual([[undefined, 0, 20, 3]]);
  });

  /** What pressing `key` on the element does. */
  function press(html: string, key: string, init: KeyboardEventInit = {}) {
    document.body.innerHTML = html;
    const event = new KeyboardEvent("keydown", { key, bubbles: true, ...init });
    document.body.firstElementChild?.dispatchEvent(event);
    return keyAction(event);
  }

  it.each([
    ["<p></p>", " ", "toggle"],
    ["<p></p>", "S", "copy"],
    ['<input type="range">', "k", "toggle"],
    ["<button></button>", "j", "back"],
    ["<button></button>", " ", undefined],
    ['<input type="search">', "k", undefined],
    ['<div role="menu"></div>', "f", undefined],
  ])("on %s takes %j for %s", (html, key, action) => {
    expect(press(html, key)).toBe(action);
  });

  it("leaves a key held with Cmd to the browser", () => {
    expect(press("<p></p>", "f", { metaKey: true })).toBeUndefined();
  });

  it("repeats a held jump, not a held switch", () => {
    expect(press("<p></p>", "l", { repeat: true })).toBe("forward");
    expect(press("<p></p>", "m", { repeat: true })).toBeUndefined();
  });
});
