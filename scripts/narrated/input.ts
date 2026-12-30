import { readFileSync } from "node:fs";
import type { Narration, Presentation } from "../../types/slide";

type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string";
const isTime = (value: unknown): value is number => Number.isFinite(value) && Number(value) >= 0;
const isOptional = (value: unknown, is: (value: unknown) => boolean) =>
  value === undefined || is(value);

/** A JSON file, `-` for standard input, as `parse` types it; `parse` throws what is wrong. */
function readJson<T>(file: string, parse: (json: unknown) => T): T {
  const text = readFileSync(file === "-" ? 0 : file, "utf8");
  try {
    return parse(JSON.parse(text));
  } catch (error) {
    throw new Error(`${file === "-" ? "The input" : file}: ${(error as Error).message}`, {
      cause: error,
    });
  }
}

function parseDeck(json: unknown): Presentation {
  if (!isObject(json) || !isText(json.name) || !Array.isArray(json.slides))
    throw new Error("This is not a presentation: it needs a name and a slides array.");
  const words = json.pronunciations;
  if (!isOptional(words, (map) => isObject(map) && Object.values(map).every(isText)))
    throw new Error('pronunciations maps words to readings: write { "MCP": "M C P" }.');
  json.slides.forEach((slide: unknown, i) => {
    if (!isObject(slide)) throw new Error(`slides[${i}] is no slide. Write an object there.`);
    if (!isOptional(slide.say, (say) => Array.isArray(say) && say.every(isText)))
      throw new Error(`slides[${i}].say is no list of sentences. Write ["One per entry."].`);
    if (!isOptional(slide.chapter, isText))
      throw new Error(`slides[${i}].chapter is no text. Write the chapter's title.`);
  });
  return json as unknown as Presentation;
}

/** What makes a slide's cues impossible to play, if anything does. */
function cueProblem(cues: unknown, slide: { start: number; end: number }): string | undefined {
  if (!Array.isArray(cues) || !cues.length) return "has no cues";
  // Every time is rounded to the millisecond on its own, so a sum may pass the next one by that.
  const rounding = 0.001;
  let earliest = slide.start;
  for (const cue of cues as unknown[]) {
    if (!isObject(cue) || !isText(cue.text) || !isTime(cue.at) || !isTime(cue.dur))
      return "has a cue without its text, at and dur";
    if (cue.at < earliest - rounding || cue.at + cue.dur > slide.end + rounding)
      return "has cues out of its time";
    earliest = cue.at + cue.dur;
  }
}

function slideProblem(slide: unknown, before: { slide: number; end: number }): string | undefined {
  if (!isObject(slide) || !Number.isInteger(slide.slide) || !isOptional(slide.chapter, isText))
    return "is no narrated slide";
  const { slide: index, start, end } = slide;
  if (Number(index) <= before.slide) return "is not after the one before it in the deck";
  if (!isTime(start) || !isTime(end) || start !== before.end || end <= start)
    return "does not start where the one before it ends, or has no length";
  return cueProblem(slide.cues, { start, end });
}

function parseNarration(json: unknown): Narration {
  const again = "Write the file again with slides-narrate.";
  if (!isObject(json) || !Array.isArray(json.slides) || !json.slides.length)
    throw new Error(`This is no narration, which holds spoken slides. ${again}`);
  if (!isText(json.audio) || !isText(json.voice) || !isTime(json.duration))
    throw new Error(`The narration lacks its audio, voice or duration. ${again}`);
  let before = { slide: -1, end: 0 };
  json.slides.forEach((slide: unknown, i) => {
    const wrong = slideProblem(slide, before);
    if (wrong) throw new Error(`slides[${i}] ${wrong}. ${again}`);
    before = slide as typeof before;
  });
  if (before.end !== json.duration)
    throw new Error(`The slides do not end with the audio. ${again}`);
  return json as unknown as Narration;
}

export const readDeck = (file: string) => readJson(file, parseDeck);
export const readNarration = (file: string) => readJson(file, parseNarration);
