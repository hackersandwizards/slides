import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Browser, Frame, Page } from "puppeteer";
import { type DeckMark, readDeckMark } from "../../lib/narration";
import { UNFITTED_SLIDE, isDrawn } from "../render-pdf";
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
/** What a format leaves out of the deck's page: the buttons for a reader, and in a post's shape the
 *  page counter, which counts a deck its viewers do not have. */
const HIDDEN: Record<Format, string> = {
  "16:9": ".slide-controls { display: none !important; }",
  "4:5": ".slide-controls, [data-page-counter] { display: none !important; }",
};

/** A page showing the empty sheet at `format`. */
export async function openStage(browser: Browser, url: string, format: Format): Promise<Page> {
  const page = await browser.newPage();
  await page.setViewport(FRAME_SIZE[format]);
  await page.evaluateOnNewDocument(CLOCK);
  const response = await page.goto(url, { waitUntil: "domcontentloaded" });
  // A 304 shows the page as well: the browser had it from the last one it opened.
  if (!response || response.status() >= 400)
    throw new Error(
      `HTTP ${response?.status()} from ${url}. Start the site and pass the address of one of the deck's pages, such as http://127.0.0.1:4321/<deck>/0.`,
    );
  // As the presenter's H key hides the key hints (SlideHints).
  await page.evaluate(() => localStorage.setItem("slide-hints-visible", "false"));
  await openSheet(page);
  return page;
}

/** Moves the deck to a slide within the page, as its arrow keys do, and waits until the slide takes
 *  the keys, `revealed` with no step left to open. The move is repeated, since one made before the
 *  page hydrated reaches no one, and the wait counts real frames, since timers may be held. */
async function goTo(deck: Frame, slide: number, revealed = false): Promise<DeckMark> {
  const shown = await deck.evaluate(
    async (n, query, stands) => {
      const base = location.pathname.replace(/\/(\d+\/?)?$/, "");
      for (let frames = 0; frames < 1800; frames++) {
        const mark = document.documentElement.dataset.at;
        if (mark && new RegExp(stands).test(mark)) return mark;
        if (frames % 10 === 0) {
          history.pushState(null, "", `${base}/${n}${query}`);
          window.dispatchEvent(new PopStateEvent("popstate"));
        }
        await window.slidesClock.realFrame();
      }
      return undefined;
    },
    slide,
    revealed ? "?revealed" : "",
    `^${slide} \\d+ \\d+ ${revealed ? "0" : "\\d+"}$`,
  );
  const mark = readDeckMark(shown);
  if (!mark)
    throw new Error(
      `Slide ${slide} never showed at ${deck.url()}. Pass the address of a page of the narrated deck that renders DeckView, and narrate the deck again if it lost slides.`,
    );
  return mark;
}

/** How long a slide may take to draw, in ms. */
const DRAW_LIMIT = 60_000;

/** Waits until a slide stands: fitted, which its page does once it hydrated, its charts drawn, its
 *  code highlighted, its pictures, faces and videos loaded. */
async function loaded(deck: Frame): Promise<void> {
  const frame = () => deck.evaluate(() => window.slidesClock.realFrame().then(() => undefined));
  // Two frames for the fit guard, which refits on its ResizeObserver.
  await frame();
  await frame();
  const until = Date.now() + DRAW_LIMIT;
  while ((await deck.$(UNFITTED_SLIDE)) || !(await deck.evaluate(isDrawn))) {
    if (Date.now() > until)
      throw new Error(
        `The slide at ${deck.url()} is not drawn after ${DRAW_LIMIT / 1000} s. Open it in a browser and fix the error its console shows.`,
      );
    await frame();
  }
  await deck.evaluate(async () => {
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
    await window.slidesClock.settle();
  });
}

export interface StagedSlide {
  format: Format;
  frame: number;
  deck: Frame;
  /** The slide, its deck and its steps, as it was staged. */
  mark: DeckMark;
  night: boolean;
}

/** Loads the deck in a new frame of the sheet and shows a slide there, `revealed` with every step
 *  open. */
export async function stageSlide(
  page: Page,
  url: string,
  { slide, format, revealed = false }: { slide: number; format: Format; revealed?: boolean },
): Promise<StagedSlide> {
  const address = new URL(url);
  if (revealed) address.searchParams.set("revealed", "");
  const frame = await addFrame(page, address.href, format);
  const element = (await page.$$(".frame iframe"))[frame];
  const deck = await element.contentFrame();
  await deck.addStyleTag({ content: HIDDEN[format] });
  const mark = await goTo(deck, slide, revealed);
  await loaded(deck);
  const night = await deck.evaluate(
    () => !!document.querySelector('.slide-night, .slide-viewport[data-theme="dark"]'),
  );
  return { format, frame, deck, mark, night };
}

/** Leaves the slide, so that going to it mounts it anew. A deck of one slide has no other: its page
 *  loads again, and the slide stands without its entrance, as for a reader who opens the page. */
async function leave({ format, deck, mark }: StagedSlide, url: string): Promise<void> {
  if (mark.slides > 1) {
    await goTo(deck, mark.slide === 0 ? 1 : mark.slide - 1);
    return;
  }
  await deck.goto(url);
  await deck.addStyleTag({ content: HIDDEN[format] });
}

/** Stops the clock and opens the staged slide anew: its entrance stands at its first moment. */
export async function holdAtEntrance(staged: StagedSlide, url: string): Promise<void> {
  const { deck, mark } = staged;
  await leave(staged, url);
  await loaded(deck);
  await deck.evaluate(() => window.slidesClock.hold());
  await goTo(deck, mark.slide);
  await loaded(deck);
}
