import puppeteer, { type Browser, type HTTPRequest, type Page } from "puppeteer";
import { afterAll, beforeAll, expect, it } from "vitest";
import { type Served, serveDist } from "./serve-dist";
import { limit, newPage } from "./limit";
import narration from "../../catalog/narration/narration.json";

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

/** The story in a fresh profile, so no test resumes where another left off, or in a tab beside
 *  another. */
async function open(
  query = "",
  prepare: (page: Page) => Promise<unknown> = async () => undefined,
  beside?: Page,
) {
  const context = beside?.browserContext() ?? (await browser.createBrowserContext());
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
const frameAt = (page: Page) =>
  page.$eval("iframe", (frame) => frame.contentDocument?.documentElement.dataset.at);
const seconds = (page: Page) =>
  page.$eval(".hw-player-time", (time) => Number(time.textContent?.match(/:(\d+)/)?.[1]));
/** Waits until the recording on the slide runs or rests, at its `rate`, within `from` and `to`. */
const recordingStands = (page: Page, want: Recording) =>
  page.waitForFunction(
    ({ paused, rate, from, to }) => {
      const video = document.querySelector("iframe")?.contentDocument?.querySelector("video");
      if (!video || video.seeking) return false;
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
    const page = await open("?t=23");
    await stands(page, "39 140 3 1");
    // The hints are for whoever holds the deck's own keys.
    expect(await (await deck(page)).$eval("body", (body) => body.innerText)).not.toContain(
      "to reveal",
    );
    await page.keyboard.press("j");
    await stands(page, "39 140 1 3");
    expect(await seconds(page)).toBe(13);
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
  "leaves a talk on the same deck and another narrated tab alone, and is left alone",
  async () => {
    const page = await open("?t=12");
    await stands(page, "39 140 0 4");
    const other = await open("?t=1", undefined, page);
    await stands(other, "0 140 0 0");
    const talk = await newPage(page.browserContext());
    await talk.goto(`${served.origin}/slides/catalog/narrated/0/?presenter`);
    const at = (tab: Page) => tab.$eval("html", (root) => root.dataset.at);
    await talk.waitForSelector("html[data-at]");
    const before = await at(talk);
    await page.bringToFront();
    await page.keyboard.press("l");
    await stands(page, "39 140 3 1");
    // What a tab would pass on or take over travels at once; half a second is ample.
    await new Promise((done) => setTimeout(done, 500));
    expect([await at(talk), await frameAt(other), await frameAt(page)]).toEqual([
      before,
      "0 140 0 0",
      "39 140 3 1",
    ]);
    await page.done();
  },
  limit(30_000),
);

it(
  "brings a recording at rest to the last of several quick jumps",
  async () => {
    const page = await open("?t=8");
    await recordingStands(page, { paused: true, rate: 1, from: 3.26, to: 3.86 });
    await page.focus("[type=range]");
    // In one task, so the second jump comes while the recording still seeks for the first.
    await page.$eval("[type=range]", (range) => {
      for (const key of ["ArrowRight", "ArrowLeft"])
        range.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    });
    await recordingStands(page, { paused: true, rate: 1, from: 3.26, to: 3.86 });
    expect(await seconds(page)).toBe(8);
    await page.done();
  },
  limit(30_000),
);

it(
  "runs a recording in the slide with the narration, silent, at its speed",
  async () => {
    const page = await open("?t=8");
    await stands(page, "25 140 0 0");
    // The slide starts at 4.44 s, and a recording may drift by 0.3 s.
    await recordingStands(page, { paused: true, rate: 1, from: 3.26, to: 3.86 });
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
    const page = await open("?t=23");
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
    expect(await seconds(page)).toBe(27);
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Backspace");
    expect(await page.$$eval("mark", (marks) => marks.map((m) => m.textContent))).toEqual([
      "plan",
      "plan",
      "plan",
    ]);
    const times = () =>
      page.$$eval("[aria-label=Transcript] li .hw-nav-count", (all) =>
        all.map((time) => time.textContent),
      );
    expect(await times()).toEqual(["0:15", "0:27", "0:31"]);
    await page.$eval("input[type=search]", (field) => field.select());
    await page.keyboard.press("Backspace");
    expect(await times()).toEqual([]);
    await page.done();
  },
  limit(30_000),
);

/** Waits until the toast stands in the window and covers neither the controls nor the caption. */
const toastIsClear = (page: Page) =>
  page.waitForFunction(
    () => {
      const box = (selector: string) =>
        window
          .requireProbeValue(document.querySelector(selector), selector)
          .getBoundingClientRect();
      const toast = box(".hw-toast");
      return (
        toast.top >= 0 &&
        toast.bottom <= innerHeight &&
        [".hw-player-bar", ".hw-player-caption"]
          .map(box)
          .every(({ top, bottom }) => toast.bottom <= top || toast.top >= bottom)
      );
    },
    { timeout: 3000 },
  );

it(
  "plays and pauses on a tap in a phone held sideways, on no control it hides",
  async () => {
    const page = await open("?t=12", (p) =>
      p.setViewport({ width: 844, height: 390, isMobile: true, hasTouch: true }),
    );
    await stands(page, "39 140 0 4");
    const centre = (selector: string) =>
      page.$eval(selector, (element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return [x + width / 2, y + height / 2] as const;
      });
    const next = await centre("[aria-label='Next slide']");
    const paused = () => page.waitForSelector(".hw-player:not([data-playing])");
    const bar = () =>
      page.$eval(".hw-player-bar", (element) => {
        const { opacity, pointerEvents } = getComputedStyle(element);
        return `${opacity} ${pointerEvents}`;
      });
    // Beside the slide, which leaves a strip at the left.
    await page.touchscreen.tap(20, 100);
    await page.waitForSelector(".hw-player[data-playing]");
    expect(await bar()).toBe("0 none");
    await page.touchscreen.tap(...next);
    await paused();
    expect(await bar()).toBe("1 auto");
    expect(await frameAt(page)).toMatch(/^39 /);
    // The bare slide itself, both ways.
    await page.touchscreen.tap(422, 60);
    await page.waitForSelector(".hw-player[data-playing]");
    await page.touchscreen.tap(422, 60);
    await paused();
    await page.done();
  },
  limit(30_000),
);

it(
  "keeps a toast clear in a low window, whose controls come and go, and in full screen and out",
  async () => {
    const page = await open("?t=12", failing[1].prepare);
    await stands(page, "39 140 0 4");
    await page.click(PLAY);
    await page.waitForSelector(".hw-toast[data-tone=error]");
    await page.keyboard.press("f");
    await page.waitForFunction(() => document.fullscreenElement?.querySelector(".hw-toast"));
    await toastIsClear(page);
    await page.keyboard.press("f");
    await page.waitForFunction(() => document.querySelector("body > .hw-toasts > .hw-toast"));
    await toastIsClear(page);
    // As the player marks itself while it plays, which this audio does not.
    await page.$eval(".hw-player", (player) => player.setAttribute("data-playing", ""));
    await page.setViewport({ width: 844, height: 390 });
    await toastIsClear(page);
    await page.$eval(".hw-player", (player) => player.removeAttribute("data-playing"));
    await toastIsClear(page);
    // The end leaves no caption.
    for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
    await page.waitForSelector(".hw-player-end");
    await page.setViewport({ width: 700, height: 390 });
    await toastIsClear(page);
    expect(await page.$$(".hw-toast")).toHaveLength(1);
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
    await page.setViewport({ width: 390, height: 844 });
    await page.click(PLAY);
    await page.waitForSelector(".hw-toast[data-tone=error]");
    expect(await page.$eval(".hw-toast", (toast) => toast.textContent)).toContain(fault);
    await toastIsClear(page);
    // The window alone gets lower, as a phone's does when its address bar shows.
    await page.setViewport({ width: 390, height: 500 });
    await toastIsClear(page);
    await page.keyboard.press("c");
    await page.waitForSelector(".hw-player-caption[hidden]");
    await page.setViewport({ width: 1440, height: 900 });
    await toastIsClear(page);
    await page.keyboard.press("f");
    await page.waitForFunction(() => document.fullscreenElement);
    await toastIsClear(page);
    await page.keyboard.press("c");
    await page.waitForSelector(".hw-player-caption:not([hidden])");
    await toastIsClear(page);
    await page.keyboard.press("ArrowRight");
    await stands(page, "25 140 0 0");
    await page.done();
  },
  limit(30_000),
);

const SLIDE = /\/catalog\/narrated\/0\/?$/;
const absent = [
  { answer: "cut connection", respond: (r: HTTPRequest) => r.abort("connectionreset") },
  {
    answer: "404 page",
    respond: (r: HTTPRequest) =>
      r.respond({ status: 404, contentType: "text/html", body: "<h1>Not found</h1>" }),
  },
];

/** Answers the frame's request for the deck with `respond`, until the page's listeners go. */
async function withoutSlides(page: Page, respond: (r: HTTPRequest) => Promise<void>) {
  await page.setRequestInterception(true);
  page.on("request", (r) => void (SLIDE.test(r.url()) ? respond(r) : r.continue()));
}

it.each(absent)(
  "plays on when a $answer stands for the slides, says so, and loads them on request",
  async ({ respond }) => {
    const errors: unknown[] = [];
    const page = await open("?t=12", async (p) => {
      p.on("pageerror", (error) => errors.push(error));
      await withoutSlides(p, respond);
    });
    await page.click(PLAY);
    await page.waitForSelector(".hw-player[data-playing]");
    await page.waitForSelector(".hw-toast[data-tone=error]");
    expect(await page.$eval(".hw-toast", (toast) => toast.textContent)).toContain(
      "The slides did not load",
    );
    await page.keyboard.press("k");
    await page.waitForSelector(".hw-player:not([data-playing])");
    page.removeAllListeners("request");
    await page.setRequestInterception(false);
    await page.click(".hw-toast-action");
    // A frame changing its page has no root for a moment, which a query stands.
    await page.waitForFunction(
      () => !!document.querySelector("iframe")?.contentDocument?.querySelector("[data-at^='39 ']"),
    );
    expect(await page.$(".hw-toast")).toBeNull();
    expect(errors.map(String)).toEqual([]);
    await page.done();
  },
  limit(30_000),
);

/** Refuses every recording, and counts on it how often it was asked to play. */
const refuseRecordings = (page: Page) =>
  page.evaluateOnNewDocument(() => {
    HTMLVideoElement.prototype.play = function () {
      this.dataset.asked = `${this.dataset.asked ?? ""}x`;
      return Promise.reject(new DOMException("refused", "NotAllowedError"));
    };
  });

it(
  "moves a recording along that the browser refuses to play",
  async () => {
    const errors: unknown[] = [];
    const page = await open("?t=6", async (p) => {
      p.on("pageerror", (error) => errors.push(error));
      await refuseRecordings(p);
    });
    const asked = async () =>
      (await deck(page)).$eval("video", (video) => String(video.dataset.asked));
    await stands(page, "25 140 0 0");
    await page.click(PLAY);
    await recordingStands(page, { paused: true, rate: 1, from: 2, to: 10 });
    expect(await asked()).toBe("x");
    await page.click(PLAY);
    await page.waitForSelector(".hw-player:not([data-playing])");
    await page.click(PLAY);
    await recordingStands(page, { paused: true, rate: 1, from: 3, to: 10 });
    expect(await asked()).toBe("xx");
    expect(errors.map(String)).toEqual([]);
    await page.done();
  },
  limit(30_000),
);

it(
  "keeps a toast clear of the controls while a low window scrolls, in full screen too",
  async () => {
    const page = await open("?t=12", failing[1].prepare);
    await stands(page, "39 140 0 4");
    await page.setViewport({ width: 844, height: 390 });
    await page.click(PLAY);
    await page.waitForSelector(".hw-toast[data-tone=error]");
    const scrolled = async (query: string) => {
      for (const by of [60, 90, 120]) {
        await page.$eval(query, (box, top) => box.scrollBy(0, top), by);
        await toastIsClear(page);
      }
      return page.$eval(query, (box) => box.scrollTop);
    };
    expect(await scrolled(".slide-story")).toBeGreaterThan(200);
    await page.keyboard.press("f");
    await page.waitForFunction(() => document.fullscreenElement?.querySelector(".hw-toast"));
    expect(await scrolled(".hw-player")).toBeGreaterThan(200);
    await page.done();
  },
  limit(30_000),
);

/** Serves the story with its second slide starting at `start`, not where the audio has it: in the same
 *  second, or the time the page shows differs from its data and React builds the page again. */
async function moveSlide(page: Page, start: number) {
  const respond = async (request: HTTPRequest) => {
    const story = await (await fetch(request.url())).text();
    const spoken = `${narration.slides[1].start}`;
    expect(story).toContain(spoken);
    const body = story.replaceAll(spoken, `${start}`);
    await request.respond({ contentType: "text/html", body });
  };
  await page.setRequestInterception(true);
  page.on("request", (r) => void (r.url().includes(STORY) ? respond(r) : r.continue()));
}

// Chrome cuts both off a microsecond short.
it.each([4.004, 4.055])(
  "goes to the slide that starts at %d s by key, list and address, and stays there",
  async (start) => {
    const page = await open("", (p) => moveSlide(p, start));
    await stands(page, "0 140 0 0");
    /** Where the page stands once the audio has told of the seek, which it does within 250 ms. */
    const settled = async () => {
      await new Promise((done) => setTimeout(done, 600));
      return page.$eval("iframe", (frame) => frame.title.split(":")[0]);
    };
    const places = [];
    await page.keyboard.press("ArrowRight");
    places.push(await settled());
    await page.keyboard.press("ArrowLeft");
    await page.$$eval("nav[aria-label=Contents] button", (entries) => entries[1].click());
    places.push(await settled());
    await page.click(PLAY);
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowRight");
    places.push(await settled());
    await page.goto(`${served.origin}${STORY}?t=${start}`, { waitUntil: "load" });
    places.push(await settled());
    expect(places).toEqual(Array(4).fill("Slide 2"));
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
