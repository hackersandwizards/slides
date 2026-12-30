import type { ScriptSlide } from "../../lib/narration";
import type { Narration, NarrationCue } from "../../types/slide";
import { SAMPLE_RATE } from "./speech";

/** The pause after a sentence, and after a slide's last one, in seconds. */
const SENTENCE_PAUSE = 0.35;
const SLIDE_PAUSE = 0.8;
const BYTES = 2;

const seconds = (bytes: number) => Math.round((bytes / BYTES / SAMPLE_RATE) * 1000) / 1000;
const silence = (pause: number) => Buffer.alloc(Math.round(pause * SAMPLE_RATE) * BYTES);

/** Lays the clips, one per sentence of the script in order, one after the other with their pauses.
 *  Every time is read off the bytes laid, so the captions stay with the voice over any length. */
export function layTimeline(
  script: ScriptSlide[],
  clips: Buffer[],
): { slides: Narration["slides"]; duration: number; pcm: Buffer } {
  const laid: Buffer[] = [];
  let length = 0;
  const lay = (part: Buffer) => {
    laid.push(part);
    length += part.length;
  };
  let next = 0;
  const slides = script.map(({ cues, ...slide }) => {
    const start = seconds(length);
    const timed = cues.map((cue, i): NarrationCue => {
      const clip = clips[next++];
      const at = seconds(length);
      lay(clip);
      lay(silence(i < cues.length - 1 ? SENTENCE_PAUSE : SLIDE_PAUSE));
      return { at, dur: seconds(clip.length), ...cue };
    });
    return { ...slide, start, end: seconds(length), cues: timed };
  });
  return { slides, duration: seconds(length), pcm: Buffer.concat(laid) };
}
