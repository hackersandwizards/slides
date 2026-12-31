import { describe, expect, it } from "vitest";
import {
  captionParts,
  narrationAt,
  narrationChapters,
  narrationScript,
  narrationVtt,
  readDeckMark,
  revealTimes,
  staleSlides,
} from "../lib/narration";
import type { NarratedSlide, Narration, Presentation, Slide } from "../types/slide";

const slide = (fields: Partial<Slide>) =>
  ({ type: "statement", lines: ["Shown"], ...fields }) as Slide;

const deck: Presentation = {
  name: "Spoken",
  pronunciations: { "h&w": "H and W", MCP: "M C P", "CLAUDE.md": "Claude M D" },
  slides: [
    slide({ say: ["Hello from h&w.", "MCP reads CLAUDE.md."] }),
    slide({ chapter: "Why now" }),
    slide({ say: ["One MCPs server < two."] }),
    slide({ notes: "Never spoken." }),
    slide({ chapter: "What next", say: ["Ship it."] }),
  ],
};

const narration: Narration = {
  audio: "narration.m4a",
  duration: 10,
  voice: "am_michael",
  slides: [
    {
      slide: 0,
      start: 0,
      end: 4,
      cues: [
        { at: 0, dur: 1.5, text: "Hello from h&w.", spoken: "Hello from H and W." },
        { at: 2, dur: 1.25, text: "MCP reads CLAUDE.md.", spoken: "M C P reads Claude M D." },
      ],
    },
    {
      slide: 2,
      chapter: "Why now",
      start: 4,
      end: 7,
      cues: [{ at: 4, dur: 2, text: "One MCPs server < two." }],
    },
    {
      slide: 4,
      chapter: "What next",
      start: 7,
      end: 10,
      cues: [{ at: 7, dur: 2, text: "Ship it." }],
    },
  ],
};

it("scripts the spoken slides, with pronunciations and a divider's chapter on the next one", () => {
  expect(narrationScript(deck)).toEqual([
    {
      slide: 0,
      cues: [
        { text: "Hello from h&w.", spoken: "Hello from H and W." },
        { text: "MCP reads CLAUDE.md.", spoken: "M C P reads Claude M D." },
      ],
    },
    { slide: 2, chapter: "Why now", cues: [{ text: "One MCPs server < two." }] },
    { slide: 4, chapter: "What next", cues: [{ text: "Ship it." }] },
  ]);
});

// A blank line would end the sentence's caption early in the WebVTT file.
it("puts a sentence written over several lines on one", () => {
  const written: Presentation = { ...deck, slides: [slide({ say: ["One\n\n  two."] })] };
  expect(narrationScript(written)).toEqual([{ slide: 0, cues: [{ text: "One two." }] }]);
});

describe("staleSlides", () => {
  const edited = (index: number, fields: Partial<Slide>): Presentation => ({
    ...deck,
    slides: deck.slides.map((s, i) => (i === index ? ({ ...s, ...fields } as Slide) : s)),
  });

  it.each([
    { change: "nothing", now: deck, stale: [] },
    { change: "the notes", now: edited(0, { notes: "New" }), stale: [] },
    { change: "a sentence", now: edited(2, { say: ["Two."] }), stale: [2] },
    { change: "a chapter's name", now: edited(1, { chapter: "Why" }), stale: [2] },
    { change: "a new spoken slide", now: edited(3, { say: ["Now spoken."] }), stale: [3] },
    { change: "a slide gone silent", now: edited(4, { say: [] }), stale: [4] },
    {
      change: "a pronunciation",
      now: { ...deck, pronunciations: { MCP: "em cee pee" } },
      stale: [0],
    },
  ])("names the slides $change made stale", ({ now, stale }) => {
    expect(staleSlides(now, narration)).toEqual(stale);
  });
});

it("ends a chapter where the next starts, and the last with the audio", () => {
  expect(narrationChapters(narration)).toEqual([
    { title: "Why now", slide: 2, start: 4, end: 7 },
    { title: "What next", slide: 4, start: 7, end: 10 },
  ]);
});

it.each([
  { time: 0, slide: 0, text: "Hello from h&w." },
  { time: 1.9, slide: 0, text: "Hello from h&w." },
  { time: 2, slide: 0, text: "MCP reads CLAUDE.md." },
  { time: 3.99, slide: 0, text: "MCP reads CLAUDE.md." },
  { time: 4, slide: 2, text: "One MCPs server < two." },
  { time: 60, slide: 4, text: "Ship it." },
])("shows slide $slide at $time s", ({ time, slide, text }) => {
  const now = narrationAt(narration, time);
  expect(now.slide.slide).toBe(slide);
  expect(now.cue.text).toBe(text);
});

describe("revealTimes", () => {
  const spoken = (sentences: number): NarratedSlide => ({
    slide: 0,
    start: 100,
    end: 100 + sentences * 10,
    cues: Array.from({ length: sentences }, (_, i) => ({ at: 100 + i * 10, dur: 8, text: "x" })),
  });

  it.each([
    { sentences: 3, steps: 0, times: [] },
    { sentences: 4, steps: 3, times: [110, 120, 130] },
    { sentences: 5, steps: 3, times: [110, 120, 130] },
    { sentences: 3, steps: 1, times: [110] },
    { sentences: 3, steps: 3, times: [100.8, 110, 120] },
    { sentences: 1, steps: 4, times: [100.8, 102, 104, 106] },
    { sentences: 2, steps: 4, times: [100.8, 104, 110, 114] },
  ])("places $steps steps over $sentences sentences", ({ sentences, steps, times }) => {
    expect(revealTimes(spoken(sentences), steps)).toEqual(times);
  });
});

it("writes the captions as WebVTT", () => {
  expect(narrationVtt(narration)).toBe(`WEBVTT

00:00:00.000 --> 00:00:01.500
Hello from h&amp;w.

00:00:02.000 --> 00:00:03.250
MCP reads CLAUDE.md.

00:00:04.000 --> 00:00:06.000
One MCPs server &lt; two.

00:00:07.000 --> 00:00:09.000
Ship it.
`);
});

it("reads where a deck page stands, and nothing before the page takes the keys", () => {
  expect(readDeckMark("39 139 1 3")).toEqual({ slide: 39, slides: 139, open: 1, steps: 4 });
  expect(readDeckMark(undefined)).toBeUndefined();
});

describe("captionParts", () => {
  const parts = (text: string) => captionParts({ at: 10, dur: 10, text });

  it("keeps a sentence that fits whole", () => {
    expect(parts("Short.")).toEqual([{ at: 10, text: "Short." }]);
  });

  it("breaks a longer one after its punctuation, each part in time with its words", () => {
    const [first, second, ...rest] = parts(
      "The plan names the steps, the checks and the risks, before anyone writes code in it.",
    );
    expect([first.text, second.text]).toEqual([
      "The plan names the steps, the checks and the risks,",
      "before anyone writes code in it.",
    ]);
    expect(rest).toEqual([]);
    expect(second.at).toBeCloseTo(10 + (10 * 52) / 84);
  });

  it("loses no word, and passes the limit only for a word longer than it", () => {
    const long = `${"word ".repeat(40)}${"x".repeat(90)} end`;
    const texts = parts(long).map(({ text }) => text);
    expect(texts.join(" ")).toBe(long);
    expect(texts.filter((text) => text.length > 60)).toEqual(["x".repeat(90)]);
  });
});
