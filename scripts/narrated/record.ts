import type { Browser, Frame, Page } from "puppeteer";
import { narrationAt, revealTimes } from "../../lib/narration";
import type { NarratedSlide } from "../../types/slide";
import { FPS, type Recording, frameAt, slidesIn } from "./clip";
import { type CaptionStyle, fitCaption, setCaption, setNight, styleCaptions } from "./frame";
import { holdAtEntrance, openStage, stageSlide } from "./stage";

/** Browsers recording side by side, each a slide at a time. */
const BROWSERS = 4;
/** The slides held in memory at most, those being recorded included. */
const AHEAD = 2 * BROWSERS;

/** A picture and how many frames it stands. */
interface Shot {
  image: Uint8Array;
  frames: number;
}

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
  await holdAtEntrance(staged, url);
  const presses = revealTimes(narrated, staged.mark.open + staged.mark.steps).map(frameAt);
  const first = frameAt(start);
  const shots: Shot[] = [];
  let caption = "";
  let dirty = true;
  for (let frame = first; frame < Math.min(to, frameAt(end)); frame++) {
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
 *  in a browser of its own: the tabs of one browser wait for each other to be drawn. Whoever
 *  opened the browsers closes them. */
export async function record(
  open: () => Promise<Browser>,
  recording: Recording,
  write: (image: Uint8Array) => Promise<void>,
): Promise<void> {
  const { narration, format, url } = recording;
  const parts = slidesIn(narration, recording).map((slide) => ({
    slide,
    recorded: Promise.withResolvers<Shot[]>(),
    written: Promise.withResolvers<void>(),
  }));
  const captions = parts.flatMap(({ slide }) => slide.cues.map(({ text }) => text));
  let fitted: Promise<CaptionStyle> | undefined;
  let next = 0;
  const work = async () => {
    const browser = await open();
    while (next < parts.length) {
      const i = next++;
      await parts[i - AHEAD]?.written.promise;
      const page = await openStage(browser, url, format);
      if (format === "4:5")
        await styleCaptions(page, await (fitted ??= fitCaption(page, captions)));
      parts[i].recorded.resolve(await recordSlide(page, recording, parts[i].slide));
      await page.close();
    }
  };
  const writeAll = async () => {
    for (const { recorded, written } of parts) {
      const shots = await recorded.promise;
      for (const { image, frames } of shots) for (let i = 0; i < frames; i++) await write(image);
      // The promise lives as long as the clip: emptied, it holds no picture.
      shots.length = 0;
      written.resolve();
    }
  };
  const workers = Array.from({ length: Math.min(BROWSERS, parts.length) }, work);
  await Promise.all([...workers, writeAll()]);
}
