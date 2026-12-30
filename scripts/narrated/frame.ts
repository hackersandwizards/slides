import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Page } from "puppeteer";

export type Format = "16:9" | "4:5";

/** Each format's pixels, as frame.css sizes its frame from brand's slide page. */
export const FRAME_SIZE: Record<Format, { width: number; height: number }> = {
  "16:9": { width: 1920, height: 1080 },
  "4:5": { width: 1080, height: 1350 },
};

const require = createRequire(import.meta.url);
const brand = (file: string) =>
  readFileSync(require.resolve(`@hackersandwizards/brand/${file}`), "utf8");

/** Brand's faces with their files inside, since the frame's page has no route to them. */
const faces = () =>
  brand("static-fonts.css").replace(/url\("[^"]*\/([^"/]+\.woff2)"\)/g, (_, file: string) => {
    const data = readFileSync(require.resolve(`@hackersandwizards/brand/fonts/${file}`), "base64");
    return `url("data:font/woff2;base64,${data}")`;
  });

const css = () =>
  [
    faces(),
    ...["tokens.root.css", "stage.css", "night.css"].map(brand),
    readFileSync(require.resolve("./frame.css"), "utf8"),
  ].join("\n");

/** Turns the page, already on the deck's origin, into the empty sheet the frames stand on. */
export async function openSheet(page: Page): Promise<void> {
  await page.setContent(`<!doctype html><html><head><style>${css()}</style></head><body></body>`);
  // Loaded before the first caption asks for it, or a frame could show the fallback face.
  await page.evaluate(async () => {
    const family = getComputedStyle(document.documentElement).getPropertyValue("--font-sans");
    // The first alone: the fallback faces name fonts of the system, which may lack them.
    await document.fonts.load(`16px ${family.split(",")[0]}`);
  });
}

/** Stands one more frame on the sheet, the deck loading in it, and returns its number. */
export const addFrame = (page: Page, url: string, format: Format): Promise<number> =>
  page.evaluate(
    (src, size) => {
      const frame = document.createElement("section");
      frame.className = "frame";
      frame.dataset.format = size;
      const slide = document.createElement("iframe");
      slide.src = src;
      const caption = document.createElement("p");
      caption.className = "caption";
      frame.append(slide, caption);
      document.body.append(frame);
      return document.querySelectorAll(".frame").length - 1;
    },
    url,
    format,
  );

export const setCaption = (page: Page, frame: number, text: string) =>
  page.evaluate(
    (n, words) => {
      const caption = document.querySelectorAll(".caption")[n];
      caption.textContent = words;
    },
    frame,
    text,
  );

/** Turns the frame to night with a slide that stands on it. */
export const setNight = (page: Page, frame: number, night: boolean) =>
  page.evaluate(
    (n, on) => {
      const { dataset } = document.querySelectorAll<HTMLElement>(".frame")[n];
      dataset.theme = on ? "dark" : "light";
      if (on) dataset.hwNight = "";
      else delete dataset.hwNight;
    },
    frame,
    night,
  );

/** One look for every caption of an output: its step of the slide's text size, and whether a word
 *  wider than the caption breaks. */
export interface CaptionStyle {
  step: number;
  wrap: "normal" | "anywhere";
}

/** The largest of the slide's text steps at which each of `texts` fits under the slide; words
 *  break only where no step holds the longest whole. */
export async function fitCaption(page: Page, texts: string[]): Promise<CaptionStyle> {
  const probe = await addFrame(page, "about:blank", "4:5");
  for (const wrap of ["normal", "anywhere"] as const)
    for (const step of [2.5, 2, 1.5, 1.25, 1]) {
      await styleCaptions(page, { step, wrap });
      const fits = await page.evaluate(
        (n, all) => {
          const caption = document.querySelectorAll(".caption")[n];
          return all.every((text) => {
            caption.textContent = text;
            return (
              caption.scrollHeight <= caption.clientHeight &&
              caption.scrollWidth <= caption.clientWidth
            );
          });
        },
        probe,
        texts,
      );
      if (!fits) continue;
      await page.evaluate((n) => document.querySelectorAll(".frame")[n].remove(), probe);
      return { step, wrap };
    }
  throw new Error(
    "A caption is too long for the space under the slide at the slide's body size. Split the sentence in say, or give the slide fewer sentences for a carousel.",
  );
}

export const styleCaptions = (page: Page, { step, wrap }: CaptionStyle) =>
  page.evaluate(
    (size, breaking) => {
      document.documentElement.style.setProperty("--caption-step", String(size));
      document.documentElement.style.setProperty("--caption-wrap", breaking);
    },
    step,
    wrap,
  );
