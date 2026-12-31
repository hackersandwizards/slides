import puppeteer, { type Browser, type Page } from "puppeteer";
import { afterAll, beforeAll, expect, it } from "vitest";
import { type Served, serveDist } from "./serve-dist";
import { limit, newPage } from "./limit";

const STORY = "/slides/stories/Deck/narrated-deck/specimen-deck/";
const PLAY = '[data-on="picture"]';
const SOUND = ".m4a";
interface Recording {
  paused: boolean;
  rate: number;
  from: number;
  to: number;
}
let browser: Browser;
let served: Served;

beforeAll(async () => {
  served = await serveDist();
  browser = await puppeteer.launch({ args: ["--use-mock-keychain", "--password-store=basic"] });
});

afterAll(async () => {
  await browser.close();
  served.close();
});

/** Clicks an element of the slide. Puppeteer's own click takes a frame for unscaled. */
async function clickInDeck(page: Page, selector: string) {
  const { x, y } = await page.evaluate((query) => {
    const frame = window.requireProbeValue(document.querySelector("iframe"), "the deck's frame");
    const target = frame.contentDocument?.querySelector(query)?.getBoundingClientRect();
    const { left, top, width, height } = window.requireProbeValue(target, query);
    const box = frame.getBoundingClientRect();
    const scale = box.width / frame.offsetWidth;
    return { x: box.x + (left + width / 2) * scale, y: box.y + (top + height / 2) * scale };
  }, selector);
  await page.mouse.click(x, y);
}

/** The story in a fresh profile, so no test resumes where another left off. */
async function open(query = "", prepare: (page: Page) => Promise<unknown> = async () => undefined) {
  const context = await browser.createBrowserContext();
  const page = await newPage(context);
  await page.setViewport({ width: 1440, height: 900 });
  await prepare(page);
  await page.goto(`${served.origin}${STORY}${query}`, { waitUntil: "load" });
  return Object.assign(page, { done: () => context.close() });
}

/** Waits until the deck in the frame stands at `mark`: slide, slides, steps open, steps to come. */
const stands = (page: Page, mark: string) =>
  page.waitForFunction(
    (want) =>
      document.querySelector("iframe")?.contentDocument?.documentElement.dataset.at === want,
    {},
    mark,
  );
const seconds = (page: Page) =>
  page.$eval(".hw-player-time", (time) => Number(time.textContent?.match(/:(\d+)/)?.[1]));
/** Waits until the recording on the slide runs or rests, at its `rate`, within `from` and `to`. */
const recordingStands = (page: Page, want: Recording) =>
  page.waitForFunction(
    ({ paused, rate, from, to }) => {
      const video = document.querySelector("iframe")?.contentDocument?.querySelector("video");
      if (!video) return false;
      const { currentTime: at } = video;
      return video.paused === paused && video.playbackRate === rate && at >= from && at <= to;
    },
    {},
    want,
  );
const deck = async (page: Page) => {
  const frame = await (await page.$("iframe"))?.contentFrame();
  if (!frame) throw new Error("The player shows no deck.");
  return frame;
};

it(
  "shows a slide at its step after a jump either way, and plays from there",
  async () => {
    const page = await open("?t=27");
    await stands(page, "39 140 3 1");
    // The hints are for whoever holds the deck's own keys.
    expect(await (await deck(page)).$eval("body", (body) => body.innerText)).not.toContain(
      "to reveal",
    );
    await page.keyboard.press("j");
    await stands(page, "39 140 1 3");
    expect(await seconds(page)).toBe(17);
    await page.click(PLAY);
    await stands(page, "39 140 2 2");
    await page.click(PLAY);
    await page.keyboard.press("ArrowRight");
    await stands(page, "47 140 0 0");
    await page.done();
  },
  limit(30_000),
);

it(
  "runs a recording in the slide with the narration, silent, at its speed",
  async () => {
    const page = await open("?t=8");
    await stands(page, "25 140 0 0");
    // The slide starts at 5.323 s, and a recording may drift by 0.3 s.
    await recordingStands(page, { paused: true, rate: 1, from: 2.37, to: 2.98 });
    await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("[role=menuitemradio]")].at(-1)?.click(),
    );
    // The recording's own button runs the whole deck, as a click on its picture does.
    await clickInDeck(page, "button[aria-label^=Play]");
    await recordingStands(page, { paused: false, rate: 2, from: 4, to: 10 });
    expect(await page.$eval(PLAY, (play) => play.ariaLabel)).toBe("Pause");
    await clickInDeck(page, "video");
    // Short of its end at 10.6 s, where a recording left running would rest too.
    await recordingStands(page, { paused: true, rate: 2, from: 4, to: 10 });
    await page.done();
  },
  limit(30_000),
);

it(
  "takes the keys on the slide as on the page, and none from the search",
  async () => {
    const page = await open("?t=26");
    await stands(page, "39 140 3 1");
    await (await deck(page)).focus("body");
    await page.evaluate(() => document.querySelector("iframe")?.focus());
    await page.keyboard.press("ArrowRight");
    // The deck's own arrow would have opened the fourth step.
    await stands(page, "47 140 0 0");
    await page.evaluate(() =>
      [...document.querySelectorAll("button")]
        .find((button) => button.textContent === "Transcript")
        ?.click(),
    );
    await page.type("[type=search]", "plan j");
    expect(await seconds(page)).toBe(33);
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Backspace");
    expect(await page.$$eval("mark", (marks) => marks.map((m) => m.textContent))).toEqual([
      "plan",
      "plan",
      "plan",
    ]);
    await page.done();
  },
  limit(30_000),
);

const failing = [
  {
    fault: "did not load",
    prepare: async (page: Page) => {
      await page.setRequestInterception(true);
      page.on("request", (r) => void (r.url().endsWith(SOUND) ? r.abort() : r.continue()));
    },
  },
  {
    fault: "did not start",
    prepare: (page: Page) =>
      page.evaluateOnNewDocument(() => {
        HTMLMediaElement.prototype.play = () =>
          Promise.reject(new DOMException("refused", "NotAllowedError"));
      }),
  },
];

it.each(failing)(
  "says that the audio $fault, clear of the controls, and still moves",
  async ({ fault, prepare }) => {
    const page = await open("", prepare);
    await stands(page, "0 140 0 0");
    await page.click(PLAY);
    await page.waitForSelector(".hw-toast[data-tone=error]");
    const [toast, caption] = await page.$$eval(".hw-toast, .hw-player-caption", (found) =>
      found
        .toSorted((a, b) => b.className.localeCompare(a.className))
        .map((e) => ({ text: e.textContent, box: e.getBoundingClientRect().toJSON() as DOMRect })),
    );
    expect(toast.text).toContain(fault);
    expect(toast.box.bottom).toBeLessThanOrEqual(caption.box.top);
    await page.keyboard.press("ArrowRight");
    await stands(page, "25 140 0 0");
    await page.done();
  },
  limit(30_000),
);

it(
  "shows the first slide without JavaScript, and asks for no sound before a click",
  async () => {
    const page = await open("", (p) => p.setJavaScriptEnabled(false));
    const title = await (await deck(page)).$eval("body", (body) => body.innerText);
    expect(title).toContain("Slide Catalog");
    await page.done();
    const played = await open("", (p) =>
      p.evaluateOnNewDocument(() => {
        const { play } = HTMLMediaElement.prototype;
        HTMLMediaElement.prototype.play = function () {
          document.documentElement.dataset.played = "";
          return play.call(this);
        };
      }),
    );
    await stands(played, "0 140 0 0");
    expect(await played.$("[data-played]")).toBeNull();
    await played.click(PLAY);
    await played.waitForSelector("[data-played]");
    await played.done();
  },
  limit(30_000),
);

it(
  "holds the longest caption in two lines at every width",
  async () => {
    const page = await open();
    await stands(page, "0 140 0 0");
    const lines: Record<number, number> = {};
    for (const width of [320, 360, 390, 768, 896, 1000, 1440]) {
      await page.setViewport({ width, height: 844 });
      lines[width] = await page.$eval(".hw-player-caption", (caption) => {
        // 60 characters, the most a caption takes, in words of a German sentence's length.
        caption.textContent = "Entwicklerinnen beschreiben Anforderungen gemeinsam und klar";
        const range = document.createRange();
        range.selectNodeContents(caption);
        return new Set([...range.getClientRects()].map((rect) => rect.top)).size;
      });
    }
    expect(Object.values(lines), JSON.stringify(lines)).toSatisfy((all: number[]) =>
      all.every((n) => n <= 2),
    );
    await page.done();
  },
  limit(30_000),
);
