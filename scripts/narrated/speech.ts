import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { type Owned, publish } from "./command";
import { CLOUD_SAMPLE_RATE, DASHSCOPE, dashScopeBase, dashScopeWav } from "./dashscope";
import { startTool } from "./tool";

/** The local model's samples a second, 16-bit mono. */
export const SAMPLE_RATE = 24_000;
/** How much faster local audio plays. In blind listening 1.15 came before 1, 1.1, 1.2 and 1.25. */
export const TEMPO = 1.15;

const LOCAL_AUDIO = { sampleRate: SAMPLE_RATE, tempo: TEMPO, bitrate: "64k", voice: "narrator" };
const CLOUD_AUDIO = {
  sampleRate: CLOUD_SAMPLE_RATE,
  tempo: 1,
  bitrate: "128k",
  voice: DASHSCOPE.input.voice,
};

interface Download {
  url: string;
  sha256: string;
}

const RELEASE = "https://github.com/0xShug0/audio.cpp/releases/download/v0.9.9/audio-v0.9.9-bin-";
/** audio.cpp, which runs the model on the graphics card, or on the processor without one. */
const RUNTIMES: Partial<Record<string, Download>> = {
  "linux-x64": {
    url: `${RELEASE}ubuntu-x64-vulkan-portable.tar.gz`,
    sha256: "6c01ed5f6a6a6add1d15978ed91f4e229f0f10bbaa7f4a7eb1dd98f7ad8a4564",
  },
  "darwin-arm64": {
    url: `${RELEASE}macos-arm64-metal.tar.gz`,
    sha256: "bf02f66333e74a22cf30423e9780e4a00f6de9c61ca3236073895c3ef4098e25",
  },
};
const MODEL: Download = {
  url: "https://huggingface.co/audio-cpp/audio.cpp-gguf/resolve/0dc9c9307387635eb7731ae879671026c6994824/Qwen3-TTS-12Hz-1.7B-Base-GGUF/qwen3-tts-12hz-1.7b-base-q8_0_v2.gguf",
  sha256: "92641a8022d521efd79a5db45e952589b3f2b781680f9abfcf26f075d37b86c6",
};
/** The voice the model speaks in: a synthetic one, made from a description, and what it says. */
const VOICE = {
  recording: join(import.meta.dirname, "voice.wav"),
  text: "Good evening, and welcome back. Tonight we take our time with one simple question: what changes when a machine writes the code, and a person decides what is worth building?",
};
const SEED = 7;

const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");

/** The git-ignored cache of the repository the command runs in, as `slides-render-pptx` has it. */
function cacheDir(): string {
  const root = spawnSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" });
  const dir = join(
    root.status === 0 ? root.stdout.trim() : process.cwd(),
    "node_modules/.cache/slides-narrate",
  );
  mkdirSync(join(dir, "clips"), { recursive: true });
  return dir;
}

/** The digest is in the name, so a file that is there is the right one. */
const kept = (dir: string, { url, sha256: digest }: Download) =>
  join(dir, `${digest.slice(0, 16)}-${basename(url)}`);

/** The file as this version was built with it. */
export async function download(owned: Owned, file: Download, dir: string) {
  const path = kept(dir, file);
  if (existsSync(path)) return path;
  console.error(`Fetching ${basename(file.url)}`);
  const response = await fetch(file.url);
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status} for ${file.url}`);
  const { body } = response;
  const digest = createHash("sha256");
  await publish(owned, [path], async ([part]) => {
    const hashed = async function* () {
      for await (const chunk of body) {
        digest.update(chunk);
        yield chunk;
      }
    };
    await pipeline(hashed, createWriteStream(part));
    if (digest.digest("hex") !== file.sha256)
      throw new Error(
        `${file.url} is not the file this version was built with, so it was not kept. Run the command again; if it stays, the file changed and scripts/narrated/speech.ts needs its new checksum after a review.`,
      );
  });
  return path;
}

/** The folder of audio.cpp for this machine, unpacked once. */
async function runtime(owned: Owned, dir: string, temporary: string): Promise<string> {
  const machine = `${process.platform}-${process.arch}`;
  const file = RUNTIMES[machine];
  if (!file)
    throw new Error(
      `The voice does not run on ${machine}. Run the command on one of: ${Object.keys(RUNTIMES).join(", ")}.`,
    );
  const folder = kept(dir, file).replace(/\.tar\.gz$/, "");
  if (existsSync(folder)) return folder;
  const archive = await download(owned, file, temporary);
  await publish(owned, [folder], async ([part]) => {
    mkdirSync(part);
    const tar = startTool(owned, ["tar", "-xzf", archive, "-C", part], {
      install: "Install tar and run again.",
    });
    await tar.done();
  });
  return folder;
}

const level = (decibels: number) => 10 ** (decibels / 20);
/** No breath is as loud as VOICE. A breath before a sentence falls under PAUSE ahead of the first
 *  word, whose soft first consonant stays above it. After a sentence a soft last consonant falls
 *  under -45 dB, and the model leaves nothing at all. */
const VOICE_LEVEL = level(-32);
const PAUSE_LEVEL = level(-50);
const SILENCE_LEVEL = level(-60);
/** The longest first consonant before a sentence gets loud, and what stays around the sound, in
 *  windows. */
const CONSONANT = 20;
const MARGIN = 3;

/** The level of each window of 16-bit samples. */
function levels(pcm: Buffer, bytes: number): number[] {
  return Array.from({ length: Math.ceil(pcm.length / bytes) }, (_, i) => {
    const part = pcm.subarray(i * bytes, (i + 1) * bytes);
    let sum = 0;
    for (let at = 0; at + 1 < part.length; at += 2) sum += (part.readInt16LE(at) / 32768) ** 2;
    return Math.sqrt((sum * 2) / part.length);
  });
}

function cutShortWav(): Error {
  return new Error("The voice's file is cut short. Run the command again.");
}

function wavPcm(wav: Buffer, start: number, size: number): Buffer {
  // DashScope uses a placeholder size when it streams a WAV and the final length is unknown.
  const end = size >= 0x7fffff00 ? wav.length : start + size;
  if (end > wav.length) throw cutShortWav();
  return wav.subarray(start, end);
}

function waveChunks(wav: Buffer): { format?: Buffer; pcm: Buffer } {
  if (
    wav.length < 12 ||
    wav.toString("latin1", 0, 4) !== "RIFF" ||
    wav.toString("latin1", 8, 12) !== "WAVE"
  )
    throw new Error("The voice returned audio without a RIFF/WAVE header. Run the command again.");
  let format: Buffer | undefined;
  for (let at = 12; at + 8 <= wav.length;) {
    const name = wav.toString("latin1", at, at + 4);
    const size = wav.readUInt32LE(at + 4);
    const start = at + 8;
    if (name === "data") return { format, pcm: wavPcm(wav, start, size) };
    const end = start + size;
    at = end + (size % 2);
    if (at > wav.length) throw cutShortWav();
    if (name === "fmt ") format = wav.subarray(start, end);
  }
  throw new Error("The voice's WAV has no data chunk. Run the command again.");
}

function checkCloudPcm({ format, pcm }: ReturnType<typeof waveChunks>): void {
  if (!format || format.length < 16)
    throw new Error(
      "The DashScope WAV has no complete fmt chunk. Rerun with --local or try again.",
    );
  if (
    format.readUInt16LE(0) !== 1 ||
    format.readUInt16LE(2) !== 1 ||
    format.readUInt32LE(4) !== CLOUD_SAMPLE_RATE ||
    format.readUInt16LE(14) !== 16
  )
    throw new Error(
      "The DashScope WAV must be 48 kHz mono 16-bit PCM. Rerun with --local or try again.",
    );
  if (!pcm.length)
    throw new Error("The DashScope WAV has no PCM samples. Rerun with --local or try again.");
  if (pcm.length % 2)
    throw new Error(
      "The DashScope WAV does not contain whole samples. Rerun with --local or try again.",
    );
}

/** The samples of a WAV file from its first word to its last, without the breath the model often
 *  takes first and the silence it leaves on both sides: the timeline sets the pauses. */
export function trimmedClip(wav: Buffer, sampleRate = SAMPLE_RATE): Buffer {
  const wave = waveChunks(wav);
  if (sampleRate === CLOUD_SAMPLE_RATE) checkCloudPcm(wave);
  const { pcm } = wave;
  const windowBytes = (sampleRate / 100) * 2;
  const heard = levels(pcm, windowBytes);
  const loud = heard.findIndex((window) => window > VOICE_LEVEL);
  if (loud < 0) return Buffer.alloc(0);
  const earliest = Math.max(0, loud - CONSONANT);
  const pause = heard.slice(earliest, loud).findLastIndex((window) => window < PAUSE_LEVEL);
  const first = Math.max(0, earliest + pause + 1 - MARGIN);
  const last = heard.findLastIndex((window) => window > SILENCE_LEVEL);
  return pcm.subarray(first * windowBytes, (last + 1 + MARGIN) * windowBytes);
}

function silentSentence(text: string): Error {
  return new Error(
    `The voice said nothing for "${text}". Reword the sentence or give a word of it another reading in the deck's pronunciations.`,
  );
}

/** Speaks the sentences in one go, the model loaded once, and gives their clips in that order. */
async function synthesize(
  owned: Owned,
  sentences: string[],
  { dir, language }: { dir: string; language: string },
): Promise<Buffer[]> {
  // What the run writes on the way, gone with it.
  const temporary = mkdtempSync(join(dir, "run-"));
  owned.defer(() => rmSync(temporary, { recursive: true, force: true }));
  const program = join(await runtime(owned, dir, temporary), "audiocpp_cli");
  const model = await download(owned, MODEL, dir);
  const requests = sentences.map((text, i) => ({
    id: String(i),
    text,
    language,
    voice_ref: VOICE.recording,
    reference_text: VOICE.text,
    seed: SEED,
  }));
  const list = join(temporary, "requests.json");
  writeFileSync(list, JSON.stringify(requests));
  const work = ["--family", "qwen3_tts", "--task", "clon", "--model", model, "--backend", "best"];
  const files = ["--request-sequence", list, "--out-dir", temporary];
  console.error(`Speaking ${sentences.length} sentences`);
  const speaker = startTool(owned, [program, ...work, ...files], {
    install: `Delete ${dir} and run again.`,
  });
  await speaker.done();
  return sentences.map((text, i) => {
    const file = join(temporary, `${i}.wav`);
    const clip = existsSync(file) ? trimmedClip(readFileSync(file)) : undefined;
    if (clip?.length) return clip;
    throw silentSentence(text);
  });
}

async function keepCloudClips(
  owned: Owned,
  missing: { text: string; out: string }[],
  { key, language }: { key: string; language: string },
) {
  try {
    const base = dashScopeBase();
    if (missing.length)
      console.error(
        `Speaking with DashScope (${DASHSCOPE.model}); sending ${missing.length} ${missing.length === 1 ? "sentence" : "sentences"} to Alibaba Cloud`,
      );
    for (const { text, out } of missing) {
      const wav = await dashScopeWav(base, key, { text, language });
      const clip = trimmedClip(wav, CLOUD_SAMPLE_RATE);
      if (!clip.length) throw silentSentence(text);
      await publish(owned, [out], async ([part]) => writeFileSync(part, clip));
    }
  } catch (error) {
    if (error instanceof Error) {
      error.message = error.message.replaceAll(key, "[redacted]");
      error.stack = error.stack?.replaceAll(key, "[redacted]");
    }
    throw error;
  }
}

/** Each sentence as a PCM clip, spoken only where the cache holds none for this text. */
export async function speak(
  owned: Owned,
  sentences: string[],
  { language, local = false }: { language: string; local?: boolean },
): Promise<{
  clips: Buffer[];
  spoken: number;
  sampleRate: number;
  tempo: number;
  bitrate: string;
  voice: string;
}> {
  const key = local ? undefined : process.env.DASHSCOPE_API_KEY?.trim();
  const dir = cacheDir();
  const voice = key
    ? DASHSCOPE
    : [RELEASE, MODEL.sha256, sha256(readFileSync(VOICE.recording)), VOICE.text, SEED];
  const wanted = sentences.map((text) => {
    const digest = sha256(JSON.stringify([voice, language, text]));
    return { text, out: join(dir, "clips", `${digest}.pcm`) };
  });
  const absent = wanted.filter(({ out }) => !existsSync(out));
  const missing = [...new Map(absent.map((clip) => [clip.out, clip])).values()];
  if (key) await keepCloudClips(owned, missing, { key, language });
  else if (missing.length) {
    const texts = missing.map(({ text }) => text);
    const spoken = await synthesize(owned, texts, { dir, language });
    const outs = missing.map(({ out }) => out);
    await publish(owned, outs, async (parts) =>
      parts.forEach((part, i) => writeFileSync(part, spoken[i])),
    );
  }
  return {
    clips: wanted.map(({ out }) => readFileSync(out)),
    spoken: missing.length,
    ...(key ? CLOUD_AUDIO : LOCAL_AUDIO),
  };
}
