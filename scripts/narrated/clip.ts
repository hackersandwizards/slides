import { parseArgs } from "node:util";
import { narrationChapters } from "../../lib/narration";
import type { NarratedSlide, Narration } from "../../types/slide";
import type { Format } from "./frame";

export interface ClipOptions {
  format?: string;
  from?: string;
  to?: string;
  chapter?: string;
  slides?: string;
}

/** The part of a narration to show, in seconds. */
export interface Span {
  from: number;
  to: number;
}

/** Splits the command line into its three places and its options; an unknown option throws. */
export function readArgs(args: string[]) {
  const text = { type: "string" } as const;
  return parseArgs({
    args,
    allowPositionals: true,
    options: { format: text, from: text, to: text, chapter: text, slides: text },
  });
}

/** `90`, `90.5`, `1:30` or `1:02:03` as seconds. */
function readTime(name: string, value: string): number {
  if (!/^(\d+:){0,2}\d+(\.\d+)?$/.test(value))
    throw new Error(`--${name} ${value} is no time. Write seconds or minutes, such as 90 or 1:30.`);
  return value.split(":").reduce((sum, part) => sum * 60 + Number(part), 0);
}

function chapterSpan(narration: Narration, wanted: string): Span {
  const chapters = narrationChapters(narration);
  const chapter =
    chapters.find(({ title }) => title.toLowerCase() === wanted.toLowerCase()) ??
    (/^\d+$/.test(wanted) ? chapters[Number(wanted) - 1] : undefined);
  if (!chapter) {
    const known = chapters.map(({ title }, i) => `${i + 1} ${title}`).join(", ");
    throw new Error(
      known
        ? `The narration has no chapter ${wanted}. Name one by number or title: ${known}.`
        : "The narration has no chapters. Set chapter on the slides that open one and run slides-narrate again, or cut with --from and --to.",
    );
  }
  return { from: chapter.start, to: chapter.start + chapter.duration };
}

/** The part `--chapter`, or `--from` and `--to`, cut out; all of it without them. */
export function clipSpan(narration: Narration, { chapter, from, to }: ClipOptions): Span {
  if (chapter !== undefined && (from ?? to) !== undefined)
    throw new Error(
      "--chapter already sets where the clip starts and ends. Leave out --from and --to.",
    );
  if (chapter !== undefined) return chapterSpan(narration, chapter);
  const span = {
    from: from === undefined ? 0 : readTime("from", from),
    to: to === undefined ? narration.duration : readTime("to", to),
  };
  if (span.from >= span.to || span.to > narration.duration + 0.5)
    throw new Error(
      `The clip runs from ${span.from} s to ${span.to} s, but the narration is ${narration.duration} s long. Set --from before --to, both inside it.`,
    );
  return { ...span, to: Math.min(span.to, narration.duration) };
}

/** The spoken slides a carousel shows: those `--slides` names by the number their page counter
 *  shows, in that order, else those of the clip. */
export function clipSlides(narration: Narration, options: ClipOptions): NarratedSlide[] {
  if (options.slides === undefined) {
    const { from, to } = clipSpan(narration, options);
    return narration.slides.filter(({ start, end }) => start < to && end > from);
  }
  return options.slides.split(",").map((number) => {
    const slide = narration.slides.find((s) => String(s.slide + 1) === number.trim());
    if (slide) return slide;
    const known = narration.slides.map((s) => s.slide + 1).join(", ");
    throw new Error(
      `The narration speaks no slide ${number.trim()}. Give --slides numbers as the page counter shows them, out of: ${known}.`,
    );
  });
}

export function readFormat(format = "16:9"): Format {
  if (format === "16:9" || format === "4:5") return format;
  throw new Error(`--format ${format} is unknown. Pass 16:9 or 4:5.`);
}
