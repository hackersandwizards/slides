import type { NarratedSlide, Narration, NarrationCue, Presentation } from "../types/slide";

/** A slide's part of the script `slides-narrate` speaks, its cues still without times. */
export type ScriptSlide = Pick<NarratedSlide, "slide" | "chapter"> & {
  cues: Pick<NarrationCue, "text" | "spoken">[];
};

export interface NarrationChapter {
  title: string;
  /** The index of its first spoken slide in the deck. */
  slide: number;
  start: number;
  /** Where the next chapter starts, or the audio ends. */
  end: number;
}

/** The pattern that matches `text` itself. */
export const wholeText = (text: string) => text.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");

/** Gives a sentence each word of `pronunciations` as the voice should read it, whole words only,
 *  so `MCP` leaves `MCPs` to an entry of its own. */
function pronouncer(pronunciations: Record<string, string>): (text: string) => string {
  const words = Object.keys(pronunciations)
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map(wholeText);
  if (!words.length) return (text) => text;
  const whole = new RegExp(`(^|[^\\p{L}\\p{N}])(${words.join("|")})(?![\\p{L}\\p{N}])`, "gu");
  return (text) =>
    text.replace(whole, (_, before: string, word: string) => before + pronunciations[word]);
}

/** What a deck says: its slides that hold a spoken sentence, in order, each sentence on one line. The chapter of a slide
 *  without one, such as a divider, opens at the next that has one. */
export function narrationScript(deck: Presentation): ScriptSlide[] {
  const script: ScriptSlide[] = [];
  const pronounce = pronouncer(deck.pronunciations ?? {});
  let chapter: string | undefined;
  deck.slides.forEach((slide, index) => {
    chapter = slide.chapter ?? chapter;
    const lines = (slide.say ?? []).map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean);
    if (!lines.length) return;
    const cues = lines.map((text) => {
      const spoken = pronounce(text);
      return spoken === text ? { text } : { text, spoken };
    });
    script.push({ slide: index, ...(chapter ? { chapter } : {}), cues });
    chapter = undefined;
  });
  return script;
}

const words = ({ chapter, cues }: ScriptSlide) =>
  JSON.stringify([chapter, cues.map(({ text, spoken }) => [text, spoken])]);

/** The indices of the deck's slides whose sentences, pronunciations or chapter differ from what
 *  the narration holds, a slide only one of the two has included: none while the file still fits
 *  the deck. Any at all means running `slides-narrate` again. A changed title or figure with the
 *  same sentences is none: the narration holds only what is spoken. */
export function staleSlides(deck: Presentation, narration: Narration): number[] {
  const wanted = new Map(narrationScript(deck).map((s) => [s.slide, words(s)]));
  const held = new Map(narration.slides.map((s) => [s.slide, words(s)]));
  return [...new Set([...wanted.keys(), ...held.keys()])]
    .filter((slide) => wanted.get(slide) !== held.get(slide))
    .sort((a, b) => a - b);
}

/** The chapters in order, each up to the next. */
export function narrationChapters(
  narration: Pick<Narration, "slides" | "duration">,
): NarrationChapter[] {
  const opening = narration.slides.flatMap(({ chapter, slide, start }) =>
    chapter ? [{ title: chapter, slide, start }] : [],
  );
  return opening.map((chapter, i) => ({
    ...chapter,
    end: opening[i + 1]?.start ?? narration.duration,
  }));
}

/** The slide on show at `time` and its sentence: the one being spoken, or the last one through the
 *  pause after it, so a caption stays until the next begins. */
export function narrationAt<S extends NarratedSlide>(
  narration: { slides: S[] },
  time: number,
): { slide: S; cue: NarrationCue } {
  const slide = narration.slides.findLast((s) => s.start <= time) ?? narration.slides[0];
  return { slide, cue: slide.cues.findLast((c) => c.at <= time) ?? slide.cues[0] };
}

/** What two lines of brand's player caption hold on a phone, in characters. */
const CAPTION = 60;

/** A sentence as the captions that show it, each short enough for two lines and on show for its
 *  share of the sentence. A break falls after punctuation where one stands near an even split. */
export function captionParts({ text, at, dur }: NarrationCue): Pick<NarrationCue, "at" | "text">[] {
  const parts: Pick<NarrationCue, "at" | "text">[] = [];
  let from = 0;
  while (from < text.length) {
    const rest = text.slice(from);
    const even = rest.length / Math.ceil(rest.length / CAPTION);
    const cost = (end: number) => Math.abs(end - even) - (/[,;:.!?–]/.test(rest[end - 1]) ? 20 : 0);
    const ends = [...rest.matchAll(/\s/g)].map(({ index }) => index);
    const fitting = ends.filter((end) => end <= CAPTION).sort((a, b) => cost(a) - cost(b));
    const end = rest.length <= CAPTION ? rest.length : (fitting[0] ?? ends[0] ?? rest.length);
    parts.push({ at: at + (dur * from) / text.length, text: rest.slice(0, end) });
    from += end + 1;
  }
  return parts;
}

/** Where a deck page stands. */
export interface DeckMark {
  slide: number;
  slides: number;
  /** How many of the slide's reveal steps are open, and how many it has. */
  open: number;
  steps: number;
}

/** Reads the `data-at` that `useDeckMark` keeps on a deck page's root; undefined while the page does
 *  not take the arrow keys yet. */
export function readDeckMark(mark: string | undefined): DeckMark | undefined {
  if (!mark) return undefined;
  const [slide, slides, open, ahead] = mark.split(" ").map(Number);
  return { slide, slides, open, steps: open + ahead };
}

/** How long a slide's entrance runs before its first step may come, in seconds. */
const ENTRANCE = 0.8;

/** When to press through a slide's `steps` reveal steps, one time per step. With fewer steps than
 *  sentences each step comes with a sentence, spread so that the first sentence introduces the slide
 *  (three cards under four sentences: one card with each from the second on). With as many or more,
 *  they spread evenly from the first sentence on, each at its share of the sentence it falls in. */
export function revealTimes({ start, cues }: NarratedSlide, steps: number): number[] {
  return Array.from({ length: steps }, (_, i) => {
    const place =
      steps < cues.length
        ? Math.floor(((i + 1) * cues.length) / (steps + 1))
        : (i * cues.length) / steps;
    const cue = cues[Math.floor(place)];
    return Math.max(start + ENTRANCE, cue.at + (place % 1) * cue.dur);
  });
}

const vttTime = (seconds: number) =>
  new Date(Math.round(seconds * 1000)).toISOString().slice(11, 23);

/** The captions as a WebVTT file. */
export function narrationVtt(narration: Narration): string {
  const cues = narration.slides
    .flatMap((slide) => slide.cues)
    .map(({ at, dur, text }) => {
      const escaped = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      return `${vttTime(at)} --> ${vttTime(at + dur)}\n${escaped}\n`;
    });
  return ["WEBVTT\n", ...cues].join("\n");
}
