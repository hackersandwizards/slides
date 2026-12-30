#!/usr/bin/env bun
// slides-video: a narrated deck, live in Chrome under a clock of our own (narrated/clock.js), as a
// video with its audio, or as a 4:5 PDF, one page per slide, for a carousel.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import puppeteer from "puppeteer";
import type { Narration } from "../types/slide";
import { printCarousel } from "./narrated/carousel";
import { type ClipOptions, clipSlides, clipSpan, readArgs, readFormat } from "./narrated/clip";
import { ffmpeg } from "./narrated/ffmpeg";
import { FPS, record } from "./narrated/record";

const USAGE = [
  "Usage: slides-video <page url> <narration.json> <out.mp4|out.pdf> [options]",
  "The address of a page of the running deck and what slides-narrate wrote for it. An .mp4 is the video, a .pdf the carousel: a 4:5 page per spoken slide.",
  "  --format 16:9|4:5     the video's shape: 1920x1080, or 1080x1350 with the caption under the slide",
  "  --chapter <n|title>   that chapter alone",
  "  --from, --to <time>   that part alone, in seconds or as 1:30",
  "  --slides <3,5,9>      the carousel's slides, as their page counter numbers them",
].join("\n");

interface Job {
  url: string;
  narration: Narration;
  /** The folder of narration.json, which its audio is named from. */
  folder: string;
  out: string;
  options: ClipOptions;
}

export const launch = () =>
  puppeteer.launch({
    headless: "shell",
    args: [
      "--use-mock-keychain",
      "--password-store=basic",
      "--hide-scrollbars",
      // An animation Chrome's compositor took over before the clock paused it drew its text up to a
      // pixel off, in some runs and not in others.
      "--disable-threaded-animation",
      // Without these three, about 1 recording in 190 rounded a corner one brightness level off.
      "--run-all-compositor-stages-before-draw",
      "--disable-checker-imaging",
      "--disable-partial-raster",
    ],
  });

async function makeVideo({ url, narration, folder, out, options }: Job) {
  const format = readFormat(options.format);
  const span = clipSpan(narration, options);
  const [from, to] = [span.from, span.to].map((time) => Math.round(time * FPS));
  const pictures = ["-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-"];
  const length = String((to - from) / FPS);
  const sound = ["-ss", String(from / FPS), "-t", length, "-i", resolve(folder, narration.audio)];
  // A JPEG is full range in BT.601's matrix; a player reads a video of this size as BT.709.
  const colour =
    "scale=in_range=pc:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709:flags=bicubic+accurate_rnd+full_chroma_int";
  const video = ["-vf", `${colour},format=yuv420p`, "-c:v", "libx264", "-crf", "18"];
  const tags = ["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709"];
  const audio = ["-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", out];
  const encoder = ffmpeg([...pictures, ...sound, ...video, ...tags, ...audio]);
  await record(launch, { url, narration, format, from, to }, encoder.write);
  await encoder.done();
  return `${format}, ${length} s`;
}

async function makeCarousel({ url, narration, out, options }: Job) {
  if (options.format && options.format !== "4:5")
    throw new Error("A carousel is always 4:5. Leave out --format.");
  const slides = clipSlides(narration, options);
  const browser = await launch();
  try {
    await printCarousel(browser, url, { slides, out });
  } finally {
    await browser.close();
  }
  return `${slides.length} pages`;
}

function readNarration(file: string): Narration {
  const narration = JSON.parse(readFileSync(file, "utf8")) as Narration;
  if (!narration.slides?.length)
    throw new Error(`${file} is no narration. Pass the narration.json slides-narrate wrote.`);
  return narration;
}

async function run(args: string[]): Promise<void> {
  const { values: options, positionals } = readArgs(args);
  const [url, file, out, ...rest] = positionals;
  const kind = /\.(mp4|pdf)$/.exec(out ?? "")?.[1];
  if (!kind || rest.length || !URL.canParse(url)) throw new Error(USAGE);
  const pdf = kind === "pdf";
  if (options.slides !== undefined && !pdf)
    throw new Error(
      "--slides picks a carousel's pages. Cut a video with --chapter, or --from and --to.",
    );
  const narration = readNarration(file);
  const job = { url, narration, folder: dirname(file), out, options };
  const made = await (pdf ? makeCarousel : makeVideo)(job);
  console.log(`Wrote ${out}: ${made}`);
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.includes("--help")) {
    console.log(USAGE);
    process.exit(0);
  }
  await run(args).catch((error: Error) => {
    console.error(`slides-video: ${error.message}`);
    process.exit(1);
  });
}
