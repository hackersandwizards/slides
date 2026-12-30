import { describe, expect, it } from "vitest";
import { clipSlides, clipSpan, readFormat } from "../scripts/narrated/clip";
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
const numbers = (options: object) => clipSlides(narration, options).map((s) => s.slide);

describe("the part of a narration a clip shows", () => {
  it.each([
    [{}, { from: 0, to: 100 }],
    [
      { from: "15.5", to: "1:10" },
      { from: 15.5, to: 70 },
    ],
    [{ from: "0:01:05" }, { from: 65, to: 100 }],
    [{ to: "100.4" }, { from: 0, to: 100 }],
    [{ chapter: "2" }, { from: 20, to: 90 }],
    [{ chapter: "the loop" }, { from: 20, to: 90 }],
  ])("%o", (options, span) => {
    expect(clipSpan(narration, options)).toEqual(span);
  });

  it.each([
    [{ chapter: "4" }, "1 Opening, 2 The Loop, 3 Close"],
    [{ chapter: "1", from: "3" }, "Leave out --from and --to"],
    [{ from: "1m" }, "--from 1m is no time"],
    [{ from: "30", to: "20" }, "Set --from before --to"],
    [{ to: "101" }, "the narration is 100 s long"],
  ])("refuses %o", (options, message) => {
    expect(() => clipSpan(narration, options)).toThrow(message);
  });

  it("takes a carousel's slides by page counter in the order named, else the clip's", () => {
    expect(numbers({ slides: "10, 5" })).toEqual([9, 4]);
    expect(numbers({ chapter: "2" })).toEqual([4, 5]);
    expect(() => numbers({ slides: "4" })).toThrow("out of: 1, 5, 6, 10");
  });

  it("knows two formats", () => {
    expect([readFormat(), readFormat("4:5")]).toEqual(["16:9", "4:5"]);
    expect(() => readFormat("9:16")).toThrow("Pass 16:9 or 4:5");
  });
});
