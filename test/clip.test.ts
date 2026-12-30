import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { clipSpan, readJob } from "../scripts/narrated/clip";
import type { Narration } from "../types/slide";

const slide = (n: number, [start, end]: [number, number], chapter?: string) => ({
  slide: n,
  start,
  end,
  chapter,
  cues: [{ at: start, dur: 1, text: `Slide ${n}` }],
});
const narration: Narration = {
  audio: "narration.m4a",
  duration: 100,
  voice: "am_michael",
  slides: [
    slide(0, [0, 20], "Opening"),
    slide(4, [20, 70], "The Loop"),
    slide(5, [70, 90]),
    slide(9, [90, 100], "Close"),
  ],
};
const dir = mkdtempSync(join(tmpdir(), "slides-clip-"));
afterAll(() => rmSync(dir, { recursive: true }));
writeFileSync(join(dir, "narration.m4a"), "");

const PAGE = "http://127.0.0.1:4321/deck/0";
/** The job for a command line over a narration file; `out` and `options` follow it. */
const job = (line: string | string[], held: object = narration, page = PAGE) => {
  const file = join(dir, "narration.json");
  writeFileSync(file, JSON.stringify(held));
  return readJob(
    [page, file, ...(typeof line === "string" ? line.split(" ") : line)],
    "Usage: slides-video",
  );
};
const pages = (line: string | string[], held?: object) => {
  const read = job(line, held);
  return "slides" in read ? read.slides.map((s) => s.slide) : [];
};

describe("the part of a narration a clip shows, in frames", () => {
  it.each([
    ["a.mp4", { from: 0, to: 3000 }],
    ["a.mp4 --from 15.5 --to 1:10", { from: 465, to: 2100 }],
    ["a.mp4 --from 0:01:05", { from: 1950, to: 3000 }],
    ["a.mp4 --to 100.4", { from: 0, to: 3000 }],
    ["a.mp4 --chapter 2", { from: 600, to: 2700 }],
    ["a.mp4 --from 99.9 --to 100.4", { from: 2997, to: 3000 }],
  ])("%s", (line, span) => {
    expect(job(line)).toMatchObject(span);
  });

  it.each([
    ["a.mp4", "16:9"],
    ["a.mp4 --format 4:5", "4:5"],
  ])("films %s at %s", (line, format) => {
    expect(job(line)).toMatchObject({ format });
  });

  it("finds a chapter by its title, in any case", () => {
    expect(clipSpan(narration, { chapter: "the loop" })).toEqual({ from: 600, to: 2700 });
  });

  it.each([
    ["a.mp4 --chapter 4", "1 Opening, 2 The Loop, 3 Close"],
    ["a.mp4 --from 1m", "--from 1m is no time"],
    ["a.mp4 --from 0:75", "--from 0:75 is no time"],
    ["a.mp4 --from 1:60:00", "--from 1:60:00 is no time"],
    ["a.mp4 --from 30 --to 20", "Set --from before --to"],
    ["a.mp4 --from 100.2 --to 100.4", "Set --from before --to"],
    ["a.mp4 --from 1 --to 1.001", "Set --from before --to"],
    ["a.mp4 --to 101", "the narration is 100 s long"],
    ["a.mp4 --chapter 1 --from 3", "Choose one"],
    ["a.pdf --slides 5 --chapter 99", "Choose one"],
    ["a.pdf --slides 5 --to 9", "Choose one"],
    ["a.mp4 --slides 5", "--slides picks a carousel's pages"],
    ["a.mp4 --format 9:16", "Pass 16:9 or 4:5"],
    ["a.pdf --format 16:9", "A carousel is always 4:5"],
    ["a.pdf --slides 4", "out of: 1, 5, 6, 10"],
    ["a.pdf --slides 5,", "out of: 1, 5, 6, 10"],
    ["a.mov", "Usage: slides-video"],
    ["a.mp4 b.mp4", "Usage: slides-video"],
  ])("refuses %s", (line, message) => {
    expect(() => job(line)).toThrow(message);
  });

  it.each([
    ["a.pdf --slides 10,05", [9, 4]],
    [
      ["a.pdf", "--slides", "10, 5"],
      [9, 4],
    ],
    ["a.pdf --chapter 2", [4, 5]],
  ])("takes the carousel's slides of %s", (line, slides) => {
    expect(pages(line)).toEqual(slides);
  });

  // 3.06 + (7.11 - 3.06) is a hair past 7.11, which took the next chapter's first slide along.
  it("ends a chapter where the next one starts, to the last digit", () => {
    const slides = [
      slide(0, [0, 3.06], "A"),
      slide(1, [3.06, 7.11], "B"),
      slide(2, [7.11, 9], "C"),
    ];
    expect(pages("a.pdf --chapter 2", { ...narration, duration: 9, slides })).toEqual([1]);
  });
});

describe("the files a clip is made from", () => {
  const [first, second] = narration.slides;

  it.each([
    ["no spoken slide", { slides: [] }, "holds spoken slides"],
    ["no audio", { audio: undefined }, "lacks its audio"],
    ["an empty slide", { slides: [{}] }, "slides[0] is no narrated slide"],
    ["a slide twice", { slides: [first, { ...second, slide: 0 }] }, "slides[1] is not after"],
    [
      "overlapping slides",
      { slides: [first, { ...second, start: 10 }] },
      "slides[1] does not start",
    ],
    ["no cues", { slides: [{ ...first, cues: [] }] }, "slides[0] has no cues"],
    [
      "a cue without text",
      { slides: [{ ...first, cues: [{ at: 0, dur: 1 }] }] },
      "without its text",
    ],
    ["a late cue", { slides: [{ ...first, cues: [{ at: 25, dur: 1, text: "x" }] }] }, "out of its"],
    ["a late first slide", { slides: [second] }, "slides[0] does not start"],
    ["a gap", { slides: [first, { ...second, start: 21 }] }, "slides[1] does not start"],
    ["a longer audio", { duration: 101 }, "do not end with the audio"],
    ["a shorter audio", { duration: 50 }, "do not end with the audio"],
    [
      "overlapping cues",
      { slides: [{ ...first, cues: [0, 0.5].map((at) => ({ at, dur: 1, text: "x" })) }] },
      "out of its",
    ],
  ])("refuses a narration with %s", (_, fields, message) => {
    expect(() => job("a.mp4", { ...narration, ...fields })).toThrow(message);
  });

  it("refuses a narration whose audio is missing", () => {
    expect(() => job("a.mp4", { ...narration, audio: "gone.m4a" })).toThrow("gone.m4a is missing");
  });

  it.each(["file:///deck/0", "deck/0"])("refuses the page %s", (page) => {
    expect(() => job("a.mp4", narration, page)).toThrow("pass the http address of a deck page");
  });
});
