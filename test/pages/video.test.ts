import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rejection } from "@hackersandwizards/scaffolding/rejection";
import type { Browser } from "puppeteer";
import { afterAll, beforeAll, expect, it } from "vitest";
import { printCarousel } from "../../scripts/narrated/carousel";
import { record } from "../../scripts/narrated/record";
import { openStage, stageSlide } from "../../scripts/narrated/stage";
import { launch } from "../../scripts/video";
import type { Narration } from "../../types/slide";
import { limit } from "./limit";
import { type Served, serveDist } from "./serve-dist";

let site: Served;
let browser: Browser;
let url: string;
const dir = mkdtempSync(join(tmpdir(), "slides-video-"));
beforeAll(async () => {
  site = await serveDist();
  browser = await launch();
  url = `${site.origin}/slides/stories/Deck/deck-view/specimen-deck`;
});
afterAll(async () => {
  await browser.close();
  site.close();
  rmSync(dir, { recursive: true });
});

// The four cards that open one by one, then a night divider that has come to rest by its second
// sentence.
const narration: Narration = {
  audio: "none.m4a",
  duration: 5,
  voice: "am_michael",
  slides: [
    {
      slide: 39,
      start: 0,
      end: 1.5,
      cues: [0, 0.3, 0.6, 0.9, 1.2].map((at) => ({ at, dur: 0.3, text: `Said at ${at}` })),
    },
    {
      slide: 95,
      start: 1.5,
      end: 5,
      cues: [
        { at: 1.5, dur: 0.5, text: "Deeper" },
        { at: 4.5, dur: 0.5, text: "At rest" },
      ],
    },
  ],
};

const film = async (from: number, to: number) => {
  const frames: string[] = [];
  await record(launch, { url, narration, format: "4:5", from, to }, async (image) => {
    frames.push(Buffer.from(image).toString("base64"));
  });
  return frames;
};

it(
  "films every frame of the clip, a part of it the same as in the whole",
  async () => {
    const whole = await film(0, 150);
    expect(whole).toHaveLength(150);
    // The frames that repeat the one before: none where a sentence begins, all once at rest.
    const repeats = [9, 18, 27, 36, 45, 134, 135, 136].filter((at) => whole[at] === whole[at - 1]);
    expect(repeats).toEqual([134, 136]);
    const part = await film(30, 50);
    expect(part.map((image, i) => image === whole[30 + i])).toEqual(part.map(() => true));
  },
  limit(60_000),
);

it(
  "waits for the pictures of a slide that stands outside the window",
  async () => {
    const page = await openStage(browser, url, "4:5");
    const missing: string[] = [];
    for (const slide of [0, 25, 39, 95]) {
      const { deck } = await stageSlide(page, url, { slide, format: "4:5", revealed: true });
      missing.push(
        ...(await deck.evaluate(() =>
          [...document.images]
            .filter((img) => img.checkVisibility())
            .filter((img) => img.naturalWidth === 0)
            .map((img) => img.src),
        )),
      );
    }
    expect(missing).toEqual([]);
    await page.close();
  },
  limit(60_000),
);

it(
  "prints a carousel of one 4:5 page per slide, and refuses a caption no size fits",
  async () => {
    const out = join(dir, "carousel.pdf");
    await printCarousel(browser, url, { slides: narration.slides, out });
    const pages = readFileSync(out, "latin1").match(/\/MediaBox \[0 0 810 101[23](\.\d+)?\]/g);
    expect(pages).toHaveLength(2);
    const [first] = narration.slides;
    const slides = [{ ...first, cues: [{ at: 0, dur: 1, text: "Too long. ".repeat(200) }] }];
    expect(await rejection(printCarousel(browser, url, { slides, out }))).toContain(
      "A caption is too long",
    );
  },
  limit(60_000),
);
