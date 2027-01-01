import type { ScriptSlide } from "../../lib/narration";
import type { Narration, NarrationCue } from "../../types/slide";
import { SAMPLE_RATE, TEMPO } from "./speech";

/** The pause after a sentence, after a slide's last one and before a new chapter, in seconds. */
const SENTENCE_PAUSE = 0.35;
const SLIDE_PAUSE = 0.8;
const CHAPTER_PAUSE = 1.1;
const BYTES = 2;

/** Reads caption times off the bytes laid, at the tempo at which the audio will play. */
export function layTimeline(
  script: ScriptSlide[],
  clips: Buffer[],
  { sampleRate = SAMPLE_RATE, tempo = TEMPO }: { sampleRate?: number; tempo?: number } = {},
): { slides: Narration["slides"]; duration: number; pcm: Buffer } {
  const seconds = (bytes: number) => Math.round((bytes / BYTES / sampleRate / tempo) * 1000) / 1000;
  const silence = (pause: number) => Buffer.alloc(Math.round(pause * tempo * sampleRate) * BYTES);
  const laid: Buffer[] = [];
  let length = 0;
  const lay = (part: Buffer) => {
    laid.push(part);
    length += part.length;
  };
  let next = 0;
  const slides = script.map(({ cues, ...slide }, place) => {
    const pause = script[place + 1]?.chapter ? CHAPTER_PAUSE : SLIDE_PAUSE;
    const start = seconds(length);
    const timed = cues.map((cue, i): NarrationCue => {
      const clip = clips[next++];
      const at = seconds(length);
      lay(clip);
      lay(silence(i < cues.length - 1 ? SENTENCE_PAUSE : pause));
      return { at, dur: seconds(clip.length), ...cue };
    });
    return { ...slide, start, end: seconds(length), cues: timed };
  });
  return { slides, duration: seconds(length), pcm: Buffer.concat(laid) };
}
