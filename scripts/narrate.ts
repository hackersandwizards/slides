#!/usr/bin/env bun
// slides-narrate: speaks a deck's `say` with Kokoro and writes what a narrated page and
// slides-video play: the audio, its times and its captions. English only; a sentence is spoken
// again only once its text, its pronunciation or the voice changed.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { narrationScript, narrationVtt } from "../lib/narration";
import { deckLang } from "../lib/slide-utils";
import type { Narration, Presentation } from "../types/slide";
import { type Owned, publish, runCommand } from "./narrated/command";
import { readDeck } from "./narrated/input";
import { SAMPLE_RATE, speak } from "./narrated/speech";
import { layTimeline } from "./narrated/timeline";
import { startFfmpeg } from "./narrated/tool";

const VOICE = "am_michael";
const AUDIO = "narration.m4a";
const USAGE = [
  "Usage: slides-narrate <deck.json|-> <out folder> [--voice <name>]",
  "Speaks each slide's `say` and writes narration.json, narration.m4a and narration.vtt.",
  `  --voice <name>  a Kokoro voice, ${VOICE} by default: af_… and am_… speak American English, bf_… and bm_… British`,
].join("\n");

/** Why Kokoro cannot speak this deck in this voice, if it cannot. */
function problem(deck: Presentation, voice: string): string | undefined {
  const lang = deckLang(deck);
  if (lang !== "en")
    return `The deck "${deck.name}" is in ${lang}, which Kokoro has no voice for. Narrate an English version of it: write its say in English and set the deck's lang to en.`;
  if (!/^[ab][fm]_[a-z]+$/.test(voice))
    return `${voice} is no English Kokoro voice. Pass --voice af_…, am_…, bf_… or bm_…, such as ${VOICE}.`;
}

function encodeAudio(owned: Owned, { duration, out }: { duration: number; out: string }) {
  const input = ["-f", "s16le", "-ar", String(SAMPLE_RATE), "-ac", "1", "-i", "-"];
  // Kokoro speaks at about -27 LUFS: set to -16, the loudness of a podcast, peaks held under -1.5 dB.
  const loud = ["-af", "loudnorm=I=-16:TP=-1.5:LRA=11", "-ar", String(SAMPLE_RATE)];
  // Bit-exact, so the same sentences give the same file and a commit shows only a real change.
  const audio = ["-c:a", "aac", "-b:a", "64k", "-bitexact", "-movflags", "+faststart"];
  // loudnorm runs on for some hundredths of a second past its input.
  return startFfmpeg(owned, [...input, ...loud, ...audio, "-t", String(duration), out]);
}

async function narrate(args: string[], owned: Owned): Promise<string> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { voice: { type: "string", default: VOICE } },
  });
  const [input, out, ...rest] = positionals;
  if (!input || !out || rest.length) throw new Error(USAGE);
  const { voice } = values;
  const deck = readDeck(input);
  const wrong = problem(deck, voice);
  if (wrong) throw new Error(wrong);
  const script = narrationScript(deck);
  const sentences = script.flatMap(({ cues }) => cues.map(({ text, spoken }) => spoken ?? text));
  if (!sentences.length)
    throw new Error(
      `The deck "${deck.name}" holds nothing to speak. Give its slides say: ["One sentence per entry."].`,
    );
  const { clips, spoken } = await speak(owned, sentences, voice);
  const { slides, duration, pcm } = layTimeline(script, clips);
  const narration: Narration = { audio: AUDIO, duration, voice, slides };
  // The file that names the audio last, so it never stands beside an older one.
  const files = [AUDIO, "narration.vtt", "narration.json"].map((file) => join(out, file));
  await publish(owned, files, async ([audio, vtt, json]) => {
    const encoder = encodeAudio(owned, { duration, out: audio });
    await encoder.write(pcm);
    await encoder.done();
    writeFileSync(vtt, narrationVtt(narration));
    writeFileSync(json, `${JSON.stringify(narration, null, 2)}\n`);
  });
  return `Wrote ${out}: ${slides.length} slides, ${sentences.length} sentences (${spoken} spoken now), ${duration.toFixed(1)} s`;
}

if (import.meta.main) await runCommand("slides-narrate", USAGE, narrate);
