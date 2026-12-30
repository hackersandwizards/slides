import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Browser, Frame, Page } from "puppeteer";
import { type Format, FRAME_SIZE, addFrame, openSheet } from "./frame";

interface SlidesClock {
  settle: () => Promise<boolean>;
  realFrame: () => Promise<unknown>;
  press: () => Promise<boolean>;
  hold: () => void;
  tick: (ms: number) => Promise<boolean>;
}
declare global {
  interface Window {
    slidesClock: SlidesClock;
  }
}

const require = createRequire(import.meta.url);
const CLOCK = readFileSync(require.resolve("./clock.js"), "utf8");
/** The buttons for a reader, which no recording shows. */
const HIDDEN = ".slide-controls { display: none !important; }";

/** A page showing the empty sheet at `format`. */
export async function openStage(browser: Browser, url: string, format: Format): Promise<Page> {
  const page = await browser.newPage();
  await page.setViewport(FRAME_SIZE[format]);
  await page.evaluateOnNewDocument(CLOCK);
  const response = await page.goto(url, { waitUntil: "domcontentloaded" });
  if (!response?.ok())
    throw new Error(
      `HTTP ${response?.status()} from ${url}. Start the site and pass the address of one of the deck's pages, such as http://127.0.0.1:4321/<deck>/0.`,
    );
  // As the presenter's H key hides the key hints (SlideHints).
  await page.evaluate(() => localStorage.setItem("slide-hints-visible", "false"));
  await openSheet(page);
  return page;
}

/** Moves the deck to a slide within the page, as its arrow keys do, and waits until it stands. The
 *  move is repeated, since one made before the page hydrated reaches no one, and the wait counts
 *  real frames, since timers may be held. */
async function goTo(deck: Frame, slide: number, revealed = false): Promise<void> {
  const shown = await deck.evaluate(
    async (n, query) => {
      const base = location.pathname.replace(/\/(\d+\/?)?$/, "");
      for (let frames = 0; frames < 1800; frames++) {
        if (document.querySelector<HTMLElement>("[data-slide]")?.dataset.slide === String(n))
          return true;
        if (frames % 10 === 0) {
          history.pushState(null, "", `${base}/${n}${query}`);
          window.dispatchEvent(new PopStateEvent("popstate"));
        }
        await window.slidesClock.realFrame();
      }
      return false;
    },
    slide,
    revealed ? "?revealed" : "",
  );
  if (!shown)
    throw new Error(
      `Slide ${slide} never showed at ${deck.url()}. Pass the address of a page of the narrated deck that renders DeckView, and narrate the deck again if it lost slides.`,
    );
}

/** Waits until what a slide loads is there: pictures, faces, highlighted code, a chart's drawing
 *  and its videos' first frames. */
const loaded = (deck: Frame) =>
  deck.evaluate(async () => {
    const { settle, realFrame } = window.slidesClock;
    const drawn = () =>
      [...document.querySelectorAll("[data-chart-plot]")].every((box) =>
        box.querySelector("svg"),
      ) && !document.querySelector("[data-code-plain]");
    // Two frames for the fit guard, which refits on its ResizeObserver.
    for (let frames = 0; frames < 2 || (!drawn() && frames < 600); frames++) await realFrame();
    const pictures = [...document.images].filter((img) => img.checkVisibility() && img.src);
    // A frame further down the sheet lies outside the window, where a lazy picture never loads.
    for (const img of pictures) img.loading = "eager";
    await Promise.all(pictures.map((img) => img.decode()));
    await Promise.all(
      [...document.querySelectorAll("video")].map(async (video) => {
        // Whole, from memory: a server that answers no byte ranges leaves a video without seeking.
        const file = await fetch(video.currentSrc || video.src);
        video.src = URL.createObjectURL(await file.blob());
        video.preload = "auto";
        await new Promise((resolve, reject) => {
          video.addEventListener("loadeddata", resolve, { once: true });
          video.addEventListener("error", () =>
            reject(new Error(`The video ${video.currentSrc} did not load.`)),
          );
        });
      }),
    );
    await document.fonts.ready;
    await settle();
  });

/** How often the arrow key steps the slide on show before it would leave it. */
const countSteps = (deck: Frame) =>
  deck.evaluate(async () => {
    let steps = 0;
    while (await window.slidesClock.press()) {
      steps++;
      await window.slidesClock.realFrame();
    }
    return steps;
  });

export interface StagedSlide {
  frame: number;
  deck: Frame;
  night: boolean;
}

/** Loads the deck in a new frame of the sheet and shows a slide there with every step open. */
export async function stageSlide(
  page: Page,
  url: string,
  { slide, format, revealed = false }: { slide: number; format: Format; revealed?: boolean },
): Promise<StagedSlide> {
  const frame = await addFrame(page, url, format);
  const element = (await page.$$(".frame iframe"))[frame];
  const deck = await element.contentFrame();
  await deck.addStyleTag({ content: HIDDEN });
  // Away first, since a slide the page opened on is not reached revealed.
  if (revealed) await goTo(deck, slide === 0 ? 1 : 0, revealed);
  await goTo(deck, slide, revealed);
  await loaded(deck);
  const night = await deck.evaluate(
    () => !!document.querySelector('.slide-night, .slide-viewport[data-theme="dark"]'),
  );
  return { frame, deck, night };
}

/** Rehearses the staged slide, which loads it and counts its reveal steps, then stops the clock and
 *  opens the slide anew: its entrance stands at its first moment. */
export async function holdAtEntrance({ deck }: StagedSlide, slide: number): Promise<number> {
  const steps = await countSteps(deck);
  await goTo(deck, slide === 0 ? 1 : slide - 1);
  await loaded(deck);
  await deck.evaluate(() => window.slidesClock.hold());
  await goTo(deck, slide);
  await loaded(deck);
  return steps;
}
