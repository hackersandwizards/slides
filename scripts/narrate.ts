#!/usr/bin/env bun
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { narrationScript, narrationVtt } from "../lib/narration";
import { deckLang } from "../lib/slide-utils";
import type { Narration } from "../types/slide";
import { type Owned, publish, runCommand } from "./narrated/command";
import { readDeck } from "./narrated/input";
import { speak } from "./narrated/speech";
import { layTimeline } from "./narrated/timeline";
import { startFfmpeg } from "./narrated/tool";

const AUDIO = "narration.m4a";
const USAGE = [
  "Usage: slides-narrate <deck.json|-> <out folder> [--local]",
  "Speaks each slide's `say` and writes narration.json, narration.m4a and narration.vtt.",
  "Uses DashScope when DASHSCOPE_API_KEY is set; --local keeps narration on this machine.",
].join("\n");

function encodeAudio(
  owned: Owned,
  {
    duration,
    out,
    sampleRate,
    tempo,
    bitrate,
  }: { duration: number; out: string; sampleRate: number; tempo: number; bitrate: string },
) {
  const input = ["-f", "s16le", "-ar", String(sampleRate), "-ac", "1", "-i", "-"];
  // The local voice speaks at about -20 LUFS; normalize to -16 LUFS, with peaks below -1.5 dB.
  const filter = `${tempo === 1 ? "" : `atempo=${tempo},`}loudnorm=I=-16:TP=-1.5:LRA=11`;
  const sound = ["-af", filter, "-ar", String(sampleRate)];
  // Bit-exact, so the same sentences give the same file and a commit shows only a real change.
  const audio = ["-c:a", "aac", "-b:a", bitrate, "-bitexact", "-movflags", "+faststart"];
  // loudnorm runs on for some hundredths of a second past its input.
  return startFfmpeg(owned, [...input, ...sound, ...audio, "-t", String(duration), out]);
}

async function narrate(args: string[], owned: Owned): Promise<string> {
  const {
    positionals,
    values: { local },
  } = parseArgs({
    args,
    allowPositionals: true,
    options: { local: { type: "boolean", default: false } },
  });
  const [input, out, ...rest] = positionals;
  if (!input || !out || rest.length) throw new Error(USAGE);
  const deck = readDeck(input);
  const script = narrationScript(deck);
  const sentences = script.flatMap(({ cues }) => cues.map(({ text, spoken }) => spoken ?? text));
  if (!sentences.length)
    throw new Error(
      `The deck "${deck.name}" holds nothing to speak. Give its slides say: ["One sentence per entry."].`,
    );
  const { clips, spoken, voice, sampleRate, tempo, bitrate } = await speak(owned, sentences, {
    language: deckLang(deck),
    local,
  });
  const { slides, duration, pcm } = layTimeline(script, clips, { sampleRate, tempo });
  const narration: Narration = { audio: AUDIO, duration, voice, slides };
  // The file that names the audio last, so it never stands beside an older one.
  const files = [AUDIO, "narration.vtt", "narration.json"].map((file) => join(out, file));
  await publish(owned, files, async ([audio, vtt, json]) => {
    const encoder = encodeAudio(owned, { duration, out: audio, sampleRate, tempo, bitrate });
    await encoder.write(pcm);
    await encoder.done();
    writeFileSync(vtt, narrationVtt(narration));
    writeFileSync(json, `${JSON.stringify(narration, null, 2)}\n`);
  });
  return `Wrote ${out}: ${slides.length} slides, ${sentences.length} sentences (${spoken} spoken now), ${duration.toFixed(1)} s`;
}

if (import.meta.main) await runCommand("slides-narrate", USAGE, narrate);
