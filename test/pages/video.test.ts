import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { rejection } from "@hackersandwizards/scaffolding/rejection";
import type { Browser, Frame } from "puppeteer";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { printCarousel } from "../../scripts/narrated/carousel";
import { fitCaption, setCaption, styleCaptions, addFrame } from "../../scripts/narrated/frame";
import { record } from "../../scripts/narrated/record";
import { holdAtEntrance, openStage, stageSlide } from "../../scripts/narrated/stage";
import { launch } from "../../scripts/video";
import type { Narration } from "../../types/slide";
import { limit } from "./limit";
import { type Served, serveDist } from "./serve-dist";

const owned = new AsyncDisposableStack();
const dir = mkdtempSync(join(tmpdir(), "slides-video-"));
owned.defer(() => rmSync(dir, { recursive: true }));
let site: Served;
let browser: Browser;
let url: string;
beforeAll(async () => {
  site = await serveDist();
  owned.defer(() => void site.close());
  browser = await launch(owned);
  url = `${site.origin}/slides/stories/Deck/deck-view/specimen-deck`;
});
afterAll(() => owned.disposeAsync());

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

/** A browser whose pages take no move before they hydrated, as where hydrating is quick. */
const hydratedFirst = async (browsers: AsyncDisposableStack) => {
  const quick = await launch(browsers);
  const open = quick.newPage.bind(quick);
  quick.newPage = async () => {
    const page = await open();
    await page.evaluateOnNewDocument(() => {
      const push = history.pushState.bind(history);
      history.pushState = (...move) => {
        if (document.documentElement.dataset.at) push(...move);
      };
    });
    return page;
  };
  return quick;
};

interface Filmed {
  url: string;
  narration: Narration;
  open: typeof launch;
}

const film = async (from: number, to: number, how: Partial<Filmed> = {}) => {
  const { open = launch, ...recording } = how;
  await using browsers = new AsyncDisposableStack();
  const frames: string[] = [];
  await record(
    () => open(browsers),
    { url, narration, ...recording, format: "4:5", from, to },
    async (image) => {
      frames.push(Buffer.from(image).toString("base64"));
    },
  );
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
    expect(part).toHaveLength(20);
    expect(part.findIndex((image, i) => image !== whole[30 + i])).toBe(-1);
  },
  limit(60_000),
);

it(
  "films a slide from its first step where the address opened it with all of them",
  async () => {
    await using server = new AsyncDisposableStack();
    // The catalog holds the narrated deck's first page alone; the deck itself runs at any address.
    const answer = async (path: string, response: ServerResponse) => {
      const page = await fetch(site.origin + path.replace(/\/narrated\/39\b/, "/narrated/0/"));
      response.setHeader("Content-Type", String(page.headers.get("Content-Type")));
      response.end(await page.bytes());
    };
    const deck = createServer((request, response) => void answer(String(request.url), response));
    deck.listen(0, "127.0.0.1");
    server.defer(() => void deck.close());
    await once(deck, "listening");
    const { port } = deck.address() as AddressInfo;
    const address = `http://127.0.0.1:${port}/slides/catalog/narrated/39`;
    const alone = { ...narration, slides: narration.slides.slice(0, 1) };
    const plain = await film(0, 45, { url: address, narration: alone });
    const revealed = `${address}?revealed`;
    const open = await film(0, 45, { url: revealed, narration: alone, open: hydratedFirst });
    expect(open).toHaveLength(45);
    expect(open.findIndex((image, i) => image !== plain[i])).toBe(-1);
  },
  limit(60_000),
);

it("opens a second page from a server that answers it from the browser's cache", async () => {
  await using server = new AsyncDisposableStack();
  const known: unknown[] = [];
  const cached = createServer((request, response) => {
    // The first page in full; the second asks whether its copy still stands, and it does.
    response.writeHead([200, 304][known.length], { ETag: '"1"', "Content-Type": "text/html" });
    known.push(request.headers["if-none-match"]);
    response.end("<p>A deck</p>");
  });
  cached.listen(0, "127.0.0.1");
  server.defer(() => void cached.close());
  await once(cached, "listening");
  const { port } = cached.address() as AddressInfo;
  for (const _ of [1, 2]) {
    const page = await openStage(browser, `http://127.0.0.1:${port}/deck`, "16:9");
    await page.close();
  }
  expect(known).toEqual([undefined, '"1"']);
});

it.each([
  ["16:9", true],
  ["4:5", false],
] as const)("shows the deck's page counter in %s: %s", async (format, shown) => {
  const page = await openStage(browser, url, format);
  const { deck } = await stageSlide(page, url, { slide: 39, format });
  const counter = await deck.$eval("[data-page-counter]", (el) => el.checkVisibility());
  expect(counter).toBe(shown);
  await page.close();
});

it(
  "waits for the pictures of a slide that stands outside the window",
  async () => {
    const page = await openStage(browser, url, "4:5");
    const marks: string[] = [];
    const missing: string[] = [];
    for (const slide of [0, 25, 39, 95]) {
      const { deck } = await stageSlide(page, url, { slide, format: "4:5", revealed: true });
      const drawn = await deck.evaluate(() =>
        [...document.querySelectorAll<HTMLImageElement>(".slide-corner img")]
          .filter((img) => img.checkVisibility())
          .filter((img) => img.naturalWidth > 0)
          .map((img) => img.className.split(" ")[0]),
      );
      marks.push(drawn.join());
      missing.push(
        ...(await deck.evaluate(() =>
          [...document.images]
            .filter((img) => img.checkVisibility())
            .filter((img) => img.naturalWidth === 0)
            .map((img) => img.src),
        )),
      );
    }
    expect(marks).toEqual(["hw-wordmark", "hw-wordmark", "hw-wordmark", "hw-wordmark-night"]);
    expect(missing).toEqual([]);
    await page.close();
  },
  limit(60_000),
);

describe("a deck of one slide", () => {
  it(
    "shows its steps from the first, or all open",
    async () => {
      const one = url.replace("specimen-deck", "one-slide");
      const page = await openStage(browser, one, "4:5");
      const cards = (deck: Frame) =>
        deck.$$eval(
          ".hw-card",
          (all) => all.filter((card) => card.checkVisibility({ opacityProperty: true })).length,
        );
      const open = await stageSlide(page, one, { slide: 0, format: "4:5", revealed: true });
      expect(await cards(open.deck)).toBe(4);
      const stepped = await stageSlide(page, one, { slide: 0, format: "4:5" });
      expect(stepped.mark).toMatchObject({ slides: 1, steps: 4 });
      await holdAtEntrance(stepped, one);
      expect(await cards(stepped.deck)).toBe(0);
      await page.close();
    },
    limit(60_000),
  );
});

it("sets a caption at the size that holds its longest word, and breaks one no size holds", async () => {
  const page = await openStage(browser, url, "4:5");
  expect(await fitCaption(page, ["Short."])).toEqual({ step: 2.5, wrap: "normal" });
  expect(await fitCaption(page, ["x".repeat(30)])).toEqual({ step: 1.5, wrap: "normal" });
  const broken = await fitCaption(page, ["x".repeat(200)]);
  expect(broken).toEqual({ step: 1.5, wrap: "anywhere" });
  await styleCaptions(page, broken);
  await setCaption(page, await addFrame(page, "about:blank", "4:5"), "x".repeat(200));
  const spare = await page.$eval(".caption", (p) => p.clientWidth - p.scrollWidth);
  expect(spare).toBe(0);
  await page.close();
});

it(
  "prints a carousel of one 4:5 page per slide with its sentences, and refuses a caption no size fits",
  async () => {
    const out = join(dir, "carousel.pdf");
    await printCarousel(browser, url, { slides: narration.slides, out });
    const pages = readFileSync(out, "latin1").match(/\/MediaBox \[0 0 810 101[23](\.\d+)?\]/g);
    expect(pages).toHaveLength(2);
    const { status, stdout } = spawnSync("pdftotext", ["-raw", out, "-"], { encoding: "utf8" });
    expect(status, "Install Poppler, which brings pdftotext.").toBe(0);
    const [first, second] = stdout.split("\f").map((text) => text.replace(/\s+/g, " "));
    expect(first).toMatch(/Said at 0 Said at 0.3 .*Said at 1.2.*Intake.*Ship/);
    expect(second).toMatch(/Deeper At rest.*operational tactics/);
    const slides = [
      { ...narration.slides[0], cues: [{ at: 0, dur: 1, text: "Too long. ".repeat(200) }] },
    ];
    expect(await rejection(printCarousel(browser, url, { slides, out }))).toContain(
      "A caption is too long",
    );
  },
  limit(60_000),
);

describe("a slides-video that does not finish", () => {
  const folder = join(dir, "film");
  const old = join(folder, "clip.mp4");
  // Writes what it gets, so its file stands half done beside the old one, and like the real one
  // hears no signal while it waits for input; told to, it fails.
  const start = (page: string, fails: boolean) => {
    const tools = join(dir, `tools-${fails}`);
    mkdirSync(tools, { recursive: true });
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      join(tools, "ffmpeg"),
      `#!/bin/sh\nfor out; do :; done\n${fails ? 'echo half > "$out"; exit 3' : 'trap "" TERM; cat > "$out"'}\n`,
    );
    chmodSync(join(tools, "ffmpeg"), 0o755);
    writeFileSync(join(folder, "none.m4a"), "");
    writeFileSync(join(folder, "narration.json"), JSON.stringify(narration));
    writeFileSync(old, "the last good clip");
    const command = join(import.meta.dirname, "../../scripts/video.ts");
    const run = spawn("bun", [command, page, join(folder, "narration.json"), old], {
      env: { ...process.env, PATH: `${tools}${delimiter}${process.env.PATH}` },
      stdio: ["ignore", "ignore", "pipe"],
    });
    const ended = once(run, "exit") as Promise<[number | null, string | null]>;
    return { run, ended };
  };
  const children = (pid = 0) =>
    spawnSync("pgrep", ["-P", String(pid)], { encoding: "utf8" })
      .stdout.split("\n")
      .filter(Boolean)
      .map(Number);
  const running = (pid: number) =>
    !!spawnSync("ps", ["-o", "pid=", "-p", String(pid)], { encoding: "utf8" }).stdout.trim();
  const expectOldClip = () => {
    expect(readFileSync(old, "utf8")).toBe("the last good clip");
    expect(readdirSync(folder).sort()).toEqual(["clip.mp4", "narration.json", "none.m4a"]);
  };

  it(
    "ends its browsers and leaves the last clip when it is interrupted",
    async () => {
      const { run, ended } = start(url, false);
      // Two browsers, one per slide, and ffmpeg.
      await vi.waitUntil(() => children(run.pid).length === 3, limit(30_000));
      const started = children(run.pid);
      run.kill("SIGINT");
      expect(await ended).toEqual([null, "SIGINT"]);
      expect(started.filter(running)).toEqual([]);
      expectOldClip();
    },
    limit(60_000),
  );

  it(
    "stops at once and leaves the last clip when ffmpeg fails",
    async () => {
      // A page that never answers: only the end of ffmpeg can end the command.
      await using server = new AsyncDisposableStack();
      const silent = createServer(() => undefined).listen(0, "127.0.0.1");
      server.defer(() => {
        silent.close();
        silent.closeAllConnections();
      });
      await once(silent, "listening");
      const { port } = silent.address() as AddressInfo;
      const { run, ended } = start(`http://127.0.0.1:${port}/`, true);
      let said = "";
      run.stderr?.on("data", (data: Buffer) => (said += data.toString()));
      expect(await ended).toEqual([1, null]);
      expect(said).toContain("ffmpeg failed (3)");
      expectOldClip();
    },
    limit(60_000),
  );
});
