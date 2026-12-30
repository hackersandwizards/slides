import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { narrationChapters } from "../../lib/narration";
import type { NarratedSlide, Narration } from "../../types/slide";
import { isServed } from "../render-pdf";
import { readNarration } from "./input";
import type { Format } from "./frame";

export const FPS = 30;
export const frameAt = (seconds: number) => Math.round(seconds * FPS);

export interface ClipOptions {
  format?: string;
  from?: string;
  to?: string;
  chapter?: string;
  slides?: string;
}

/** The frames of the clip, the first and the first after it, counted over the whole narration. */
export interface Span {
  from: number;
  to: number;
}

export interface Recording extends Span {
  url: string;
  narration: Narration;
  format: Format;
}

/** What a command line asks for: a video, or a carousel of these slides. */
export type Job = { out: string } & (
  (Recording & { audio: string }) | { url: string; slides: NarratedSlide[] }
);

/** `90`, `90.5`, `1:30` or `1:02:03` as seconds. */
function readTime(name: string, value: string): number {
  if (!/^(\d+|(\d+|\d+:[0-5]?\d):[0-5]?\d)(\.\d+)?$/.test(value))
    throw new Error(`--${name} ${value} is no time. Write seconds or minutes, such as 90 or 1:30.`);
  return value.split(":").reduce((sum, part) => sum * 60 + Number(part), 0);
}

function chapterSpan(narration: Narration, wanted: string) {
  const chapters = narrationChapters(narration);
  const chapter =
    chapters.find(({ title }) => title.toLowerCase() === wanted.toLowerCase()) ??
    (/^\d+$/.test(wanted) ? chapters[Number(wanted) - 1] : undefined);
  if (chapter) return { from: chapter.start, to: chapter.end };
  const known = chapters.map(({ title }, i) => `${i + 1} ${title}`).join(", ");
  throw new Error(
    known
      ? `The narration has no chapter ${wanted}. Name one by number or title: ${known}.`
      : "The narration has no chapters. Set chapter on the slides that open one and run slides-narrate again, or cut with --from and --to.",
  );
}

/** The part `--chapter`, or `--from` and `--to`, cut out; all of it without them. */
export function clipSpan(narration: Narration, { chapter, from, to }: ClipOptions): Span {
  const { duration } = narration;
  const cut =
    chapter === undefined
      ? {
          from: from === undefined ? 0 : readTime("from", from),
          to: to === undefined ? duration : readTime("to", to),
        }
      : chapterSpan(narration, chapter);
  const span = { from: frameAt(cut.from), to: frameAt(Math.min(cut.to, duration)) };
  if (span.from >= span.to || cut.to > duration + 0.5)
    throw new Error(
      `Nothing to show from ${cut.from} s to ${cut.to} s: the narration is ${duration} s long. Set --from before --to, both inside it.`,
    );
  return span;
}

/** The slides with a frame in the span. */
export const slidesIn = ({ slides }: Narration, { from, to }: Span) =>
  slides.filter(({ start, end }) => frameAt(start) < to && frameAt(end) > from);

/** The slides `--slides` names by the number their page counter shows, in that order. */
export const namedSlides = ({ slides }: Narration, numbers: string) =>
  numbers.split(",").map((number) => {
    const slide = slides.find((s) => /^\s*\d+\s*$/.test(number) && s.slide + 1 === Number(number));
    if (slide) return slide;
    const known = slides.map((s) => s.slide + 1).join(", ");
    throw new Error(
      `The narration speaks no slide ${number.trim()}. Give --slides numbers as the page counter shows them, out of: ${known}.`,
    );
  });

/** The options that exclude each other, and what to do instead. */
function refuseConflict({ format, from, to, chapter, slides }: ClipOptions, pdf: boolean): void {
  const cuts = [chapter, from ?? to, slides].filter((cut) => cut !== undefined);
  if (cuts.length > 1)
    throw new Error("Choose one: --chapter, or --from and --to, or a carousel's --slides.");
  if (slides !== undefined && !pdf)
    throw new Error(
      "--slides picks a carousel's pages. Cut a video with --chapter, --from or --to.",
    );
  if (!["16:9", "4:5", undefined].includes(format))
    throw new Error(`--format ${format} is unknown. Pass 16:9 or 4:5.`);
  if (pdf && format === "16:9") throw new Error("A carousel is always 4:5. Leave out --format.");
}

/** Reads the command line and the narration it names; nothing after it meets a wrong value. */
export function readJob(args: string[], usage: string): Job {
  const text = { type: "string" } as const;
  const { values: options, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { format: text, from: text, to: text, chapter: text, slides: text },
  });
  const [url, file, out, ...rest] = positionals;
  if (!/\.(mp4|pdf)$/.test(out ?? "") || rest.length) throw new Error(usage);
  if (!isServed(url))
    throw new Error(`${url} is no page. Start the site and pass the http address of a deck page.`);
  const pdf = out.endsWith(".pdf");
  refuseConflict(options, pdf);
  const narration = readNarration(file);
  if (options.slides !== undefined)
    return { url, out, slides: namedSlides(narration, options.slides) };
  const span = clipSpan(narration, options);
  if (pdf) return { url, out, slides: slidesIn(narration, span) };
  const audio = resolve(dirname(file), narration.audio);
  if (!existsSync(audio))
    throw new Error(`${audio} is missing, the audio of ${file}. Run slides-narrate again.`);
  return { url, out, narration, audio, format: options.format === "4:5" ? "4:5" : "16:9", ...span };
}
