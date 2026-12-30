import type { Browser, Frame, Page } from "puppeteer";
import { narrationAt, revealTimes } from "../../lib/narration";
import type { NarratedSlide, Narration } from "../../types/slide";
import { type Format, fitCaption, setCaption, setNight } from "./frame";
import { holdAtEntrance, openStage, stageSlide } from "./stage";

export const FPS = 30;
/** Browsers recording side by side, each a slide at a time. */
const BROWSERS = 4;

export interface Recording {
  url: string;
  narration: Narration;
  format: Format;
  /** The first frame of the clip and the first after it, counted over the whole narration. */
  from: number;
  to: number;
}

/** A picture and how many frames it stands. */
interface Shot {
  image: Uint8Array;
  frames: number;
}

const firstFrame = (seconds: number) => Math.round(seconds * FPS);

/** Steps the slide `presses` times and moves its clock on. True where it may look different. */
const advance = (deck: Frame, ms: number, presses: number) =>
  deck.evaluate(
    async (time, count) => {
      for (let i = 0; i < count; i++) await window.slidesClock.press();
      return window.slidesClock.tick(time);
    },
    ms,
    presses,
  );

/** One slide's part of the clip. The slide runs from its entrance even where the clip starts later,
 *  and a frame like the one before it is counted, not taken again. */
async function recordSlide(
  page: Page,
  { url, narration, format, from, to }: Recording,
  narrated: NarratedSlide,
): Promise<Shot[]> {
  const { slide, start, end } = narrated;
  const staged = await stageSlide(page, url, { slide, format });
  await setNight(page, staged.frame, staged.night);
  const presses = revealTimes(narrated, await holdAtEntrance(staged, slide)).map(firstFrame);
  const first = firstFrame(start);
  const shots: Shot[] = [];
  let caption = "";
  let dirty = true;
  for (let frame = first; frame < Math.min(to, firstFrame(end)); frame++) {
    const pressed = presses.filter((at) => at === frame).length;
    const moved = await advance(staged.deck, ((frame - first) * 1000) / FPS, pressed);
    const { text } = narrationAt(narration, Math.max(start, frame / FPS)).cue;
    const recaptioned = text !== caption;
    if (recaptioned) await setCaption(page, staged.frame, (caption = text));
    dirty ||= moved || recaptioned;
    if (frame < from) continue;
    if (dirty)
      shots.push({ image: await page.screenshot({ type: "jpeg", quality: 95 }), frames: 0 });
    shots[shots.length - 1].frames++;
    // What moved last may still be drawn once more.
    dirty = moved;
  }
  return shots;
}

/** Hands on every frame of the clip in order, as JPEG. The slides are recorded side by side, each
 *  in a browser of its own: the tabs of one browser wait for each other to be drawn. */
export async function record(
  launch: () => Promise<Browser>,
  recording: Recording,
  write: (image: Uint8Array) => Promise<void>,
): Promise<void> {
  const { narration, format, from, to, url } = recording;
  const slides = narration.slides.filter(
    ({ start, end }) => firstFrame(start) < to && firstFrame(end) > from,
  );
  const captions = slides.flatMap(({ cues }) => cues.map(({ text }) => text));
  const recorded = slides.map(() => Promise.withResolvers<Shot[]>());
  let next = 0;
  const work = async (browser: Browser) => {
    while (next < slides.length) {
      const i = next++;
      const page = await openStage(browser, url, format);
      if (format === "4:5") await fitCaption(page, captions);
      recorded[i].resolve(await recordSlide(page, recording, slides[i]));
      await page.close();
    }
  };
  const writeAll = async () => {
    for (const { promise } of recorded)
      for (const { image, frames } of await promise)
        for (let i = 0; i < frames; i++) await write(image);
  };
  const browsers = await Promise.all(
    Array.from({ length: Math.min(BROWSERS, slides.length) }, launch),
  );
  try {
    await Promise.all([...browsers.map(work), writeAll()]);
  } finally {
    await Promise.all(browsers.map((browser) => browser.close()));
  }
}
