#!/usr/bin/env bun
// slides-narrate: speaks a deck's `say` with Qwen3-TTS and writes what a narrated page and
// slides-video play: the audio, its times and its captions. A sentence is spoken again only once
// its text, its pronunciation, the deck's language or the voice changed.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { narrationScript, narrationVtt } from "../lib/narration";
import { deckLang } from "../lib/slide-utils";
import type { Narration } from "../types/slide";
import { type Owned, publish, runCommand } from "./narrated/command";
import { readDeck } from "./narrated/input";
import { SAMPLE_RATE, speak } from "./narrated/speech";
import { TEMPO, layTimeline } from "./narrated/timeline";
import { startFfmpeg } from "./narrated/tool";

/** What the narration calls the voice `narrated/voice.wav` holds. */
const VOICE = "narrator";
const AUDIO = "narration.m4a";
const USAGE = [
  "Usage: slides-narrate <deck.json|-> <out folder>",
  "Speaks each slide's `say` and writes narration.json, narration.m4a and narration.vtt.",
].join("\n");

function encodeAudio(owned: Owned, { duration, out }: { duration: number; out: string }) {
  const input = ["-f", "s16le", "-ar", String(SAMPLE_RATE), "-ac", "1", "-i", "-"];
  // The voice speaks at about -20 LUFS: set to -16, the loudness of a podcast, peaks held under -1.5 dB.
  const sound = [
    "-af",
    `atempo=${TEMPO},loudnorm=I=-16:TP=-1.5:LRA=11`,
    "-ar",
    String(SAMPLE_RATE),
  ];
  // Bit-exact, so the same sentences give the same file and a commit shows only a real change.
  const audio = ["-c:a", "aac", "-b:a", "64k", "-bitexact", "-movflags", "+faststart"];
  // loudnorm runs on for some hundredths of a second past its input.
  return startFfmpeg(owned, [...input, ...sound, ...audio, "-t", String(duration), out]);
}

async function narrate(args: string[], owned: Owned): Promise<string> {
  const { positionals } = parseArgs({ args, allowPositionals: true });
  const [input, out, ...rest] = positionals;
  if (!input || !out || rest.length) throw new Error(USAGE);
  const deck = readDeck(input);
  const script = narrationScript(deck);
  const sentences = script.flatMap(({ cues }) => cues.map(({ text, spoken }) => spoken ?? text));
  if (!sentences.length)
    throw new Error(
      `The deck "${deck.name}" holds nothing to speak. Give its slides say: ["One sentence per entry."].`,
    );
  const { clips, spoken } = await speak(owned, sentences, deckLang(deck));
  const { slides, duration, pcm } = layTimeline(script, clips);
  const narration: Narration = { audio: AUDIO, duration, voice: VOICE, slides };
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
