#!/usr/bin/env bun
// slides-narrate: speaks a deck's `say` with Kokoro and writes what a narrated page and
// slides-video play: the audio, its times and its captions. English only; a sentence is spoken
// again only once its text, its pronunciation or the voice changed.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { narrationScript, narrationVtt } from "../lib/narration";
import { deckLang } from "../lib/slide-utils";
import type { Narration, Presentation } from "../types/slide";
import { ffmpeg } from "./narrated/ffmpeg";
import { SAMPLE_RATE, speak } from "./narrated/speech";
import { layTimeline } from "./narrated/timeline";

const VOICE = "am_michael";
const AUDIO = "narration.m4a";
const USAGE = [
  "Usage: slides-narrate <deck.json|-> <out folder> [--voice <name>]",
  "Speaks each slide's `say` and writes narration.json, narration.m4a and narration.vtt.",
  `  --voice <name>  a Kokoro voice, ${VOICE} by default: af_… and am_… speak American English, bf_… and bm_… British`,
].join("\n");

function problem(deck: Presentation, voice: string): string | undefined {
  if (typeof deck?.name !== "string" || !Array.isArray(deck.slides))
    return "The input is not a presentation: it needs a name and a slides array.";
  const lang = deckLang(deck);
  if (lang !== "en")
    return `The deck "${deck.name}" is in ${lang}, which Kokoro has no voice for. Narrate an English version of it: write its say in English and set the deck's lang to en.`;
  if (!/^[ab][fm]_[a-z]+$/.test(voice))
    return `${voice} is no English Kokoro voice. Pass --voice af_…, am_…, bf_… or bm_…, such as ${VOICE}.`;
  if (!narrationScript(deck).length)
    return `The deck "${deck.name}" holds nothing to speak. Give its slides say: ["One sentence per entry."].`;
}

async function encodeAudio(
  { pcm, duration }: { pcm: Buffer; duration: number },
  out: string,
): Promise<void> {
  const input = ["-f", "s16le", "-ar", String(SAMPLE_RATE), "-ac", "1", "-i", "-"];
  // Kokoro speaks at about -27 LUFS: set to -16, the loudness of a podcast, peaks held under -1.5 dB.
  const loud = ["-af", "loudnorm=I=-16:TP=-1.5:LRA=11", "-ar", String(SAMPLE_RATE)];
  // Bit-exact, so the same sentences give the same file and a commit shows only a real change.
  const audio = ["-c:a", "aac", "-b:a", "64k", "-bitexact", "-movflags", "+faststart"];
  // loudnorm runs on for some hundredths of a second past its input.
  const end = ["-t", String(duration), out];
  const encoder = ffmpeg([...input, ...loud, ...audio, ...end]);
  await encoder.write(pcm);
  await encoder.done();
}

async function narrate(deck: Presentation, out: string, voice: string): Promise<void> {
  const script = narrationScript(deck);
  const sentences = script.flatMap(({ cues }) => cues.map(({ text, spoken }) => spoken ?? text));
  const { clips, spoken } = await speak(sentences, voice);
  const { slides, duration, pcm } = layTimeline(script, clips);
  const narration: Narration = { audio: AUDIO, duration, voice, slides };
  mkdirSync(out, { recursive: true });
  await encodeAudio({ pcm, duration }, join(out, AUDIO));
  writeFileSync(join(out, "narration.vtt"), narrationVtt(narration));
  writeFileSync(join(out, "narration.json"), `${JSON.stringify(narration, null, 2)}\n`);
  console.log(
    `Wrote ${out}: ${slides.length} slides, ${sentences.length} sentences (${spoken} spoken now), ${duration.toFixed(1)} s`,
  );
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.includes("--help")) {
    console.log(USAGE);
    process.exit(0);
  }
  const at = args.indexOf("--voice");
  const voice = at < 0 ? VOICE : args.splice(at, 2)[1];
  const [input, out, ...rest] = args;
  if (!input || !out || !voice || rest.length) {
    console.error(USAGE);
    process.exit(1);
  }
  const deck = JSON.parse(readFileSync(input === "-" ? 0 : input, "utf8")) as Presentation;
  try {
    const wrong = problem(deck, voice);
    if (wrong) throw new Error(wrong);
    await narrate(deck, out, voice);
  } catch (error) {
    console.error(`slides-narrate: ${(error as Error).message}`);
    process.exit(1);
  }
}
