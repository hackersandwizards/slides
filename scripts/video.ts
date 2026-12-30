#!/usr/bin/env bun
// slides-video: a narrated deck, live in Chrome under a clock of our own (narrated/clock.js), as a
// video with its audio, or as a 4:5 PDF, one page per slide, for a carousel.
import puppeteer, { type Browser } from "puppeteer";
import { printCarousel } from "./narrated/carousel";
import { FPS, type Job, readJob } from "./narrated/clip";
import { type Owned, publish, runCommand } from "./narrated/command";
import { record } from "./narrated/record";
import { startFfmpeg } from "./narrated/tool";

const USAGE = [
  "Usage: slides-video <page url> <narration.json> <out.mp4|out.pdf> [options]",
  "The address of a page of the running deck and what slides-narrate wrote for it. An .mp4 is the video, a .pdf the carousel: a 4:5 page per spoken slide.",
  "  --format 16:9|4:5     the video's shape: 1920x1080, or 1080x1350 with the caption under the slide",
  "  --chapter <n|title>   that chapter alone",
  "  --from, --to <time>   that part alone, in seconds or as 1:30",
  "  --slides <3,5,9>      the carousel's slides, as their page counter numbers them",
].join("\n");

export function launch(owned: Owned): Promise<Browser> {
  const browser = puppeteer.launch({
    headless: "shell",
    // `owned` ends it: Puppeteer's own handlers exit before the temporary files are gone.
    handleSIGINT: false,
    handleSIGTERM: false,
    handleSIGHUP: false,
    args: [
      "--use-mock-keychain",
      "--password-store=basic",
      "--hide-scrollbars",
      // An animation Chrome's compositor took over before the clock paused it drew its text up to a
      // pixel off, in some runs and not in others.
      "--disable-threaded-animation",
      // Without these three, about 1 recording in 180 rounded a corner one brightness level off.
      "--run-all-compositor-stages-before-draw",
      "--disable-checker-imaging",
      "--disable-partial-raster",
    ],
  });
  // Owned from its start, so one that opens while another fails is closed too.
  owned.defer(async () => {
    const [opened] = await Promise.allSettled([browser]);
    if (opened.status === "fulfilled") await opened.value.close();
  });
  return browser;
}

type VideoJob = Extract<Job, { audio: string }>;

async function makeVideo(owned: Owned, job: VideoJob, out: string): Promise<void> {
  const [from, length] = [job.from, job.to - job.from].map((frames) => String(frames / FPS));
  const pictures = ["-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-"];
  const sound = ["-ss", from, "-t", length, "-i", job.audio];
  // A JPEG is full range in BT.601's matrix; a player reads a video of this size as BT.709.
  const colour =
    "scale=in_range=pc:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709:flags=bicubic+accurate_rnd+full_chroma_int";
  const video = ["-vf", `${colour},format=yuv420p`, "-c:v", "libx264", "-crf", "18"];
  const tags = ["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709"];
  const audio = ["-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", out];
  const encoder = startFfmpeg(owned, [...pictures, ...sound, ...video, ...tags, ...audio]);
  // An encoder that fails ends the recording at once.
  await Promise.race([record(() => launch(owned), job, encoder.write), encoder.ended]);
  await encoder.done();
}

async function film(args: string[], owned: Owned): Promise<string> {
  const job = readJob(args, USAGE);
  await publish(owned, [job.out], async ([part]) =>
    "audio" in job
      ? makeVideo(owned, job, part)
      : printCarousel(await launch(owned), job.url, { slides: job.slides, out: part }),
  );
  const made =
    "audio" in job ? `${job.format}, ${(job.to - job.from) / FPS} s` : `${job.slides.length} pages`;
  return `Wrote ${job.out}: ${made}`;
}

if (import.meta.main) await runCommand("slides-video", USAGE, film);
