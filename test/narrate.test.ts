import { execFile, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rejection } from "@hackersandwizards/scaffolding/rejection";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DASHSCOPE, dashScopeWav } from "../scripts/narrated/dashscope";
import { TEMPO, download, trimmedClip } from "../scripts/narrated/speech";
import { layTimeline } from "../scripts/narrated/timeline";
import type { Narration } from "../types/slide";

const dir = mkdtempSync(join(tmpdir(), "slides-narrate-"));
afterAll(() => rmSync(dir, { recursive: true }));

// The command with stand-ins for the voice and the encoder: a clip of 0.1 s per letter in place of
// audio.cpp, which the cache folder pretends to hold with its model, and the samples themselves as the audio.
const tools = join(dir, "bin");
const cache = join(dir, "node_modules/.cache/slides-narrate");
mkdirSync(tools);
mkdirSync(join(cache, "clips"), { recursive: true });
const runtimes = [
  "6c01ed5f6a6a6add-audio-v0.9.9-bin-ubuntu-x64-vulkan-portable",
  "bf02f66333e74a22-audio-v0.9.9-bin-macos-arm64-metal",
].map((name) => join(cache, name));
for (const folder of runtimes) mkdirSync(folder, { recursive: true });
writeFileSync(join(cache, "92641a8022d521ef-qwen3-tts-12hz-1.7b-base-q8_0_v2.gguf"), "");
const tool = (folder: string, name: string, body: string) => {
  writeFileSync(join(folder, name), `#!/usr/bin/env bun\n${body}`);
  chmodSync(join(folder, name), 0o755);
};
/** A mono WAV file of these samples. */
const wav = (samples: number[], sampleRate = 24_000) => {
  const file = Buffer.alloc(44 + samples.length * 2);
  file.write("RIFF", 0, "latin1");
  file.writeUInt32LE(file.length - 8, 4);
  file.write("WAVEfmt ", 8, "latin1");
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20);
  file.writeUInt16LE(1, 22);
  file.writeUInt32LE(sampleRate, 24);
  file.writeUInt32LE(sampleRate * 2, 28);
  file.writeUInt16LE(2, 32);
  file.writeUInt16LE(16, 34);
  file.write("data", 36, "latin1");
  file.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((sample, i) => file.writeInt16LE(sample, 44 + i * 2));
  return file;
};
for (const folder of runtimes)
  tool(
    folder,
    "audiocpp_cli",
    `const after = (flag) => process.argv[process.argv.indexOf(flag) + 1];
const requests = await Bun.file(after("--request-sequence")).json();
if (requests.some(({ text }) => text === "Hang.")) {
  await Bun.write("hanging", String(process.pid));
  await Bun.sleep(60_000);
}
for (const { id, text } of requests) {
  const bytes = 4800 * text.length;
  const file = Buffer.alloc(44 + bytes, text === "Silent." ? 0 : 4);
  file.write("RIFF", 0, "latin1");
  file.writeUInt32LE(file.length - 8, 4);
  file.write("WAVEfmt ", 8, "latin1");
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20);
  file.writeUInt16LE(1, 22);
  file.writeUInt32LE(24000, 24);
  file.writeUInt32LE(48000, 28);
  file.writeUInt16LE(2, 32);
  file.writeUInt16LE(16, 34);
  file.write("data", 36, "latin1");
  file.writeUInt32LE(bytes, 40);
  if (text !== "Missing.") await Bun.write(after("--out-dir") + "/" + id + ".wav", file);
}
await Bun.write("spoken.json", JSON.stringify(requests.map(({ text }) => text)));
await Bun.write("languages.json", JSON.stringify(requests.map(({ language }) => language)));`,
  );
// Broken half way through its file, as by a full disk.
tool(
  tools,
  "ffmpeg",
  `await Bun.write(process.argv.at(-1), await Bun.stdin.bytes());
await Bun.write("encoder-args.json", JSON.stringify(process.argv.slice(2, -1)));
if (await Bun.file("ffmpeg-fails").exists()) process.exit(3);`,
);

const COMMAND = join(__dirname, "../scripts/narrate.ts");
const env = Object.fromEntries(
  Object.entries(process.env).filter(([k]) => !/^(GIT_|DASHSCOPE_(API_KEY|BASE_URL)$)/.test(k)),
);
const inside = {
  cwd: dir,
  env: { ...env, PATH: `${tools}:${env.PATH}`, GIT_CEILING_DIRECTORIES: tmpdir() },
};
const input = (deck: object) => JSON.stringify({ name: "Spoken", lang: "en", ...deck });
const narrate = (deck: object) => {
  rmSync(join(dir, "spoken.json"), { force: true });
  return spawnSync("bun", [COMMAND, "-", "out"], {
    ...inside,
    input: input(deck),
    encoding: "utf8",
  });
};
const written = (file: string) => readFileSync(join(dir, file), "utf8");
const say = (...sentences: string[]) => ({ type: "statement", lines: [], say: sentences });

it("reads every time off the clips at the tempo they are played, a longer pause per slide and the longest before a chapter", () => {
  const clip = (played: number) => Buffer.alloc(Math.round(played * TEMPO * 24_000) * 2);
  const { slides, duration, pcm } = layTimeline(
    [
      { slide: 1, cues: [{ text: "a" }, { text: "b", spoken: "bee" }] },
      { slide: 4, chapter: "Next", cues: [{ text: "c" }] },
    ],
    [clip(1.5), clip(2), clip(0.25)],
  );
  expect(slides).toEqual([
    {
      slide: 1,
      start: 0,
      end: 4.95,
      cues: [
        { at: 0, dur: 1.5, text: "a" },
        { at: 1.85, dur: 2, text: "b", spoken: "bee" },
      ],
    },
    {
      slide: 4,
      chapter: "Next",
      start: 4.95,
      end: 6,
      cues: [{ at: 4.95, dur: 0.25, text: "c" }],
    },
  ]);
  expect(duration).toBe(6);
  expect(pcm.length).toBe(Math.round(6 * TEMPO * 24_000) * 2);
});

it("lays 48 kHz clips and pauses at native speed", () => {
  const { slides, duration, pcm } = layTimeline(
    [{ slide: 0, cues: [{ text: "One." }, { text: "Two." }] }],
    [Buffer.alloc(96_000), Buffer.alloc(48_000)],
    { sampleRate: 48_000, tempo: 1 },
  );
  expect(slides).toEqual([
    {
      slide: 0,
      start: 0,
      end: 2.65,
      cues: [
        { at: 0, dur: 1, text: "One." },
        { at: 1.35, dur: 0.5, text: "Two." },
      ],
    },
  ]);
  expect(duration).toBe(2.65);
  expect(pcm.length).toBe(254_400);
});

describe("slides-narrate", () => {
  it("writes the narration and speaks only the sentence that changed again", () => {
    const deck = { pronunciations: { MCP: "M C P" }, slides: [say("One."), say("MCP.", "Two.")] };
    narrate(deck);
    expect(JSON.parse(written("spoken.json"))).toEqual(["One.", "M C P.", "Two."]);
    const narration = JSON.parse(written("out/narration.json")) as Narration;
    expect(narration).toMatchObject({ audio: "narration.m4a", voice: "narrator" });

    const second = narrate({ ...deck, slides: [say("One."), say("MCP.", "Three.")] });
    expect(JSON.parse(written("spoken.json"))).toEqual(["Three."]);
    expect(second.stdout).toContain("3 sentences (1 spoken now)");
    expect(written("out/narration.vtt")).toContain("\nThree.\n");
  });

  it("speaks a sentence again in the deck's other language", () => {
    narrate({ slides: [say("Autopilot.")] });
    expect(JSON.parse(written("languages.json"))).toEqual(["en"]);
    narrate({ lang: "de", slides: [say("Autopilot.")] });
    expect(JSON.parse(written("languages.json"))).toEqual(["de"]);
  });

  it.each([
    {
      given: "a sentence the voice writes no file for",
      deck: { slides: [say("Missing.")] },
      says: /said nothing for "Missing\."\. Reword/,
    },
    {
      given: "a sentence the voice leaves silent",
      deck: { slides: [say("Silent.")] },
      says: /said nothing for "Silent\."\. Reword/,
    },
    {
      given: "a deck without say",
      deck: { slides: [{ type: "statement" }] },
      says: /nothing to speak.*say: \[/,
    },
    { given: "no deck", deck: { slides: undefined }, says: /needs a name and a slides array/ },
    { given: "no slide", deck: { slides: [null] }, says: /slides\[0\] is no slide/ },
    {
      given: "a say that is no list",
      deck: { slides: [{ say: "One." }] },
      says: /slides\[0\]\.say is no list of sentences/,
    },
    {
      given: "a chapter that is no text",
      deck: { slides: [{ ...say("One."), chapter: 5 }] },
      says: /slides\[0\]\.chapter is no text/,
    },
    {
      given: "a pronunciation that is no text",
      deck: { pronunciations: { MCP: 5 }, slides: [say("One.")] },
      says: /maps words to readings/,
    },
  ])("fails on $given, naming what to do", ({ deck, says }) => {
    const { status, stderr } = narrate(deck);
    expect(status).toBe(1);
    expect(stderr).toMatch(says);
  });
});

describe("cloud narration", () => {
  const key = "mock-credential-not-for-logs";
  const endpoint = "/api/v1/services/audio/tts/SpeechSynthesizer";
  const audio = wav(Array<number>(4_800).fill(1000), 48_000);
  const requests: {
    method?: string;
    path?: string;
    authorization?: string;
    contentType?: string;
    body: { input: { text: string } };
  }[] = [];
  let status = 200;
  let failsFor: string | undefined;
  let audioUrl: string | undefined;
  let audioBody = audio;
  let redirected = false;
  const server = createServer((req, res) => {
    if (req.url === "/audio.wav") {
      if (redirected) return res.writeHead(302, { Location: "/silence.wav" }).end();
      return res.end(req.headers.authorization ? undefined : audioBody);
    }
    if (req.url === "/silence.wav") {
      return res.end(wav(Array<number>(4_800).fill(0), 48_000));
    }
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk: string) => {
      body += chunk;
    });
    req.on("end", () => {
      const parsed = JSON.parse(body) as (typeof requests)[number]["body"];
      requests.push({
        method: req.method,
        path: req.url,
        authorization: req.headers.authorization,
        contentType: req.headers["content-type"],
        body: parsed,
      });
      res.setHeader("Content-Type", "application/json");
      if (status !== 200 || parsed.input.text === failsFor) {
        res.statusCode = status === 200 ? 429 : status;
        return res.end(JSON.stringify({ code: "TestFailure", message: `Denied: ${key}` }));
      }
      return res.end(
        JSON.stringify({ output: { audio: { url: audioUrl ?? `${baseUrl()}/audio.wav` } } }),
      );
    });
  });
  const baseUrl = () => {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Mock server is not listening");
    return `http://127.0.0.1:${address.port}`;
  };
  beforeAll(async () => {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
  });
  afterAll(() => new Promise<void>((done) => server.close(() => done())));
  afterEach(() => {
    requests.length = 0;
    status = 200;
    failsFor = undefined;
    audioUrl = undefined;
    audioBody = audio;
    redirected = false;
  });

  const cloud = (deck: object, args: string[] = [], base = baseUrl()) =>
    new Promise<{ status: number; stdout: string; stderr: string }>((resolve) => {
      const run = execFile(
        "bun",
        [COMMAND, "-", "cloud-out", ...args],
        {
          ...inside,
          env: { ...inside.env, DASHSCOPE_API_KEY: ` ${key} `, DASHSCOPE_BASE_URL: base },
        },
        (error, stdout, stderr) =>
          resolve({ status: error ? Number(error.code) : 0, stdout, stderr }),
      );
      run.stdin?.end(input(deck));
    });

  it("sends the configured voice and speaks repeated text only once, even across runs", async () => {
    const deck = { lang: "de", slides: [say("A cloud sentence.", "A cloud sentence.")] };
    const first = await cloud(deck);
    expect(first.stdout).toContain("2 sentences (1 spoken now)");
    expect(requests).toEqual([
      {
        method: "POST",
        path: endpoint,
        authorization: `Bearer ${key}`,
        contentType: "application/json",
        body: {
          model: "qwen-audio-4-tts",
          input: {
            text: "A cloud sentence.",
            voice: "xunanchuan_v4",
            format: "wav",
            sample_rate: 48_000,
            rate: 1.12,
            language_hints: ["de"],
            instruction:
              "Calm, sharp CTO talking peer-to-peer to engineers at a tech talk. Natural pauses, direct, no hype.",
          },
        },
      },
    ]);
    requests.length = 0;
    expect((await cloud(deck)).stdout).toContain("2 sentences (0 spoken now)");
    expect(requests).toEqual([]);
  });

  it("reports that uncached text is sent to DashScope", async () => {
    const deck = { slides: [say("Upload notice.")] };
    expect((await cloud(deck)).stderr).toContain(
      "Speaking with DashScope (qwen-audio-4-tts); sending 1 sentence to Alibaba Cloud",
    );
    expect((await cloud(deck)).stderr).not.toContain("with DashScope");
  });

  it("writes the cloud voice and encodes at 48 kHz without changing tempo", async () => {
    await cloud({ slides: [say("Cloud encoding.")] });
    const narration = JSON.parse(written("cloud-out/narration.json")) as Narration;
    expect(narration.voice).toBe("xunanchuan_v4");
    expect(narration.duration).toBe(0.9);
    expect(JSON.parse(written("encoder-args.json"))).toEqual([
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      "-f",
      "s16le",
      "-ar",
      "48000",
      "-ac",
      "1",
      "-i",
      "-",
      "-af",
      "loudnorm=I=-16:TP=-1.5:LRA=11",
      "-ar",
      "48000",
      "-c:a",
      "aac",
      "-b:a",
      "128k",
      "-bitexact",
      "-movflags",
      "+faststart",
      "-t",
      "0.9",
    ]);
  });

  it.each([
    {
      name: "missing format",
      change: (file: Buffer) => file.write("JUNK", 12, "latin1"),
      message: "fmt ",
    },
    { name: "24 kHz", change: (file: Buffer) => file.writeUInt32LE(24_000, 24), message: "48 kHz" },
    { name: "stereo", change: (file: Buffer) => file.writeUInt16LE(2, 22), message: "mono" },
    { name: "non-PCM", change: (file: Buffer) => file.writeUInt16LE(3, 20), message: "PCM" },
    { name: "8 bit", change: (file: Buffer) => file.writeUInt16LE(8, 34), message: "16-bit" },
    {
      name: "odd data size",
      change: (file: Buffer) => file.writeUInt32LE(9_599, 40),
      message: "whole samples",
    },
  ])("rejects an invalid WAV ($name) without caching it", async ({ name, change, message }) => {
    audioBody = Buffer.from(audio);
    change(audioBody);
    const clips = join(cache, "clips");
    const before = readdirSync(clips).sort();
    const failed = await cloud({ slides: [say(`Invalid audio: ${name}.`)] });
    expect(failed.status).toBe(1);
    expect(failed.stderr).toContain(message);
    expect(readdirSync(clips).sort()).toEqual(before);
  });

  it.each([
    { name: "empty body", body: Buffer.alloc(0), message: "RIFF/WAVE" },
    {
      name: "non-WAV body",
      body: Buffer.concat([Buffer.alloc(36, 65), audio.subarray(36)]),
      message: "RIFF/WAVE",
    },
    { name: "empty WAV", body: wav([], 48_000), message: "no PCM samples" },
  ])("rejects an HTTP 200 $name without caching it", async ({ name, body, message }) => {
    audioBody = body;
    const clips = join(cache, "clips");
    const before = readdirSync(clips).sort();
    const failed = await cloud({ slides: [say(`Invalid audio: ${name}.`)] });
    expect(failed.status).toBe(1);
    expect(failed.stderr).toContain(message);
    expect(readdirSync(clips).sort()).toEqual(before);
  });

  it("keeps completed clips when a later request hits quota", async () => {
    const deck = { slides: [say("Saved first.", "Retry later.")] };
    failsFor = "Retry later.";
    const failed = await cloud(deck);
    expect(failed.status).toBe(1);
    expect(failed.stderr).toContain("HTTP 429");
    failsFor = undefined;
    requests.length = 0;
    expect((await cloud(deck)).stdout).toContain("2 sentences (1 spoken now)");
    expect(requests.map(({ body }) => body.input.text)).toEqual(["Retry later."]);
  });

  it("names the sentence when the cloud voice returns silence", async () => {
    audioUrl = `${baseUrl()}/silence.wav`;
    const failed = await cloud({ slides: [say("Silent in the cloud.")] });
    expect(failed.status).toBe(1);
    expect(failed.stderr).toContain('The voice said nothing for "Silent in the cloud."');
  });

  it("rejects an untrusted audio URL", async () => {
    audioUrl = "https://evilaliyuncs.com/clip.wav";
    const failed = await cloud({ slides: [say("Untrusted URL.")] });
    expect(failed.status).toBe(1);
    expect(failed.stderr).toContain("untrusted audio URL");
  });

  it("does not follow a redirect from the audio URL", async () => {
    redirected = true;
    const failed = await cloud({ slides: [say("Redirected audio.")] });
    expect(failed.status).toBe(1);
    expect(failed.stderr).toContain("HTTP 302");
  });

  it.each(["http://example.test", "/api/v1"])("rejects an invalid base URL (%s)", async (base) => {
    const url = new URL(base, baseUrl());
    const failed = await cloud({ slides: [say("Invalid base.")] }, [], url.href);
    expect(failed.status).toBe(1);
    expect(failed.stderr).toContain("DASHSCOPE_BASE_URL");
    expect(requests).toEqual([]);
  });

  it.each([403, 429])(
    "reports HTTP %i with next steps but without the credential",
    async (code) => {
      status = code;
      const failed = await cloud({ slides: [say(`Cloud HTTP error ${code}.`)] });
      expect(failed.status).toBe(1);
      expect(failed.stderr).toContain(`HTTP ${code}: TestFailure: Denied: [redacted]`);
      expect(failed.stderr).toContain("DASHSCOPE_API_KEY");
      expect(failed.stderr).toContain("--local");
      expect(failed.stderr).not.toContain(key);
    },
  );

  it("uses local audio.cpp with --local even when credentials are set", async () => {
    const result = await cloud({ slides: [say("Keep this offline.")] }, ["--local"]);
    expect(result.status).toBe(0);
    expect(JSON.parse(written("spoken.json"))).toEqual(["Keep this offline."]);
    expect((JSON.parse(written("cloud-out/narration.json")) as Narration).voice).toBe("narrator");
    expect(requests).toEqual([]);
  });
});

describe("a clip", () => {
  // Windows of 10 ms are 240 samples. Of 32768, 1000 is a voice at -30 dB.
  const sound = (level: number) => (windows: number) => Array<number>(windows * 240).fill(level);
  const voice = sound(1000);
  const breath = sound(400);
  const consonant = sound(130);
  const lastConsonant = sound(66);
  const quiet = sound(20);
  /** The windows of the clip that a file of these parts leaves, by their first sample. */
  const windows = (...parts: number[][]) => {
    const clip = trimmedClip(wav(parts.flat()));
    return Array.from({ length: clip.length / 480 }, (_, i) => clip.readInt16LE(i * 480));
  };
  const of = (level: number, count: number) => Array<number>(count).fill(level);

  it("keeps 30 ms around the voice and every pause within it", () => {
    expect(windows(quiet(40), voice(3), quiet(30), voice(2), quiet(60))).toEqual([
      ...of(20, 3),
      ...of(1000, 3),
      ...of(20, 30),
      ...of(1000, 2),
      ...of(20, 3),
    ]);
  });

  it("keeps 30 ms of margin at 48 kHz", () => {
    const clip = trimmedClip(wav([...quiet(20), ...voice(8), ...quiet(20)], 48_000), 48_000);
    expect(clip.length).toBe(9_600);
    expect(clip.readInt16LE(2_878)).toBe(20);
    expect(clip.readInt16LE(2_880)).toBe(1000);
  });

  it("skips a padded LIST chunk containing the text 'data'", () => {
    const file = wav(Array<number>(480).fill(1000), 48_000);
    const list = Buffer.alloc(14);
    list.write("LIST", 0, "latin1");
    list.writeUInt32LE(5, 4);
    list.write("data", 8, "latin1");
    const withList = Buffer.concat([file.subarray(0, 36), list, file.subarray(36)]);
    withList.writeUInt32LE(withList.length - 8, 4);
    expect(trimmedClip(withList, 48_000)).toEqual(file.subarray(44));
  });

  it.each([0x7fffff9b, 0xffffffff])("reads streaming data size %i through EOF", (size) => {
    const file = wav(Array<number>(480).fill(1000), 48_000);
    file.writeUInt32LE(size, 40);
    expect(trimmedClip(file, 48_000)).toEqual(file.subarray(44));
  });

  it("keeps a soft consonant before and after the voice", () => {
    expect(windows(quiet(40), consonant(9), voice(4), lastConsonant(9), quiet(40))).toEqual([
      ...of(20, 3),
      ...of(130, 9),
      ...of(1000, 4),
      ...of(66, 9),
      ...of(20, 3),
    ]);
  });

  it("leaves out the breath before the first word and keeps the word's consonant", () => {
    expect(windows(quiet(9), breath(30), quiet(4), consonant(5), voice(4))).toEqual([
      ...of(20, 3),
      ...of(130, 5),
      ...of(1000, 4),
    ]);
  });

  it("starts at most 230 ms before the voice where a breath runs into it", () => {
    expect(windows(breath(40), voice(4))).toEqual([...of(400, 23), ...of(1000, 4)]);
  });

  it("starts and ends with the file where the voice does", () => {
    expect(windows(quiet(2), voice(4))).toEqual([...of(20, 2), ...of(1000, 4)]);
  });

  it("is refused where its file is shorter than it says", () => {
    expect(() => trimmedClip(wav(voice(4)).subarray(0, 600))).toThrow("is cut short");
  });

  it("is empty where the voice says nothing", () => {
    expect(trimmedClip(wav(quiet(50))).length).toBe(0);
  });
});

describe("a slides-narrate that does not finish", () => {
  const files = () =>
    Object.fromEntries(readdirSync(join(dir, "out")).map((name) => [name, written(`out/${name}`)]));

  it("leaves the last narration as it was when ffmpeg fails", () => {
    narrate({ slides: [say("Good.")] });
    const good = files();
    writeFileSync(join(dir, "ffmpeg-fails"), "");
    const failed = narrate({ slides: [say("Changed.")] });
    rmSync(join(dir, "ffmpeg-fails"));
    expect(failed.status).toBe(1);
    expect(failed.stderr).toContain("ffmpeg failed (3)");
    expect(files()).toEqual(good);
  });

  it("ends the voice and removes its files when it is interrupted", async () => {
    narrate({ slides: [say("Good.")] });
    const good = files();
    const run = spawn("bun", [COMMAND, "-", "out"], {
      ...inside,
      stdio: ["pipe", "ignore", "ignore"],
    });
    run.stdin.end(input({ slides: [say("Hang.")] }));
    await vi.waitUntil(() => existsSync(join(dir, "hanging")), 10_000);
    run.kill("SIGTERM");
    const [, signal] = (await once(run, "exit")) as [number | null, string | null];
    expect(signal).toBe("SIGTERM");
    expect(() => process.kill(Number(written("hanging")), 0)).toThrow("ESRCH");
    expect(readdirSync(cache).filter((name) => name.startsWith("run-"))).toEqual([]);
    expect(files()).toEqual(good);
  });
});

describe("DashScope transport", () => {
  const base = new URL("https://tts.example.test");
  const sentence = { text: "Hello.", language: "en" };
  const synth = (url: string) => Response.json({ output: { audio: { url } } });
  const brokenBody = () =>
    new Response(
      new ReadableStream({
        start(stream) {
          stream.error(new Error("ECONNRESET"));
        },
      }),
    );
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("fits the provider's 100-character instruction limit", () => {
    expect(DASHSCOPE.input.instruction.length).toBeLessThanOrEqual(100);
  });

  it("upgrades a signed Alibaba audio URL to HTTPS without rewriting its query", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(synth("http://audio.aliyuncs.com/clip.wav?signature=a%2Bb%3D"))
      .mockResolvedValueOnce(new Response("audio"));
    vi.stubGlobal("fetch", fetch);
    await dashScopeWav(base, "mock-key", sentence);
    expect(String(fetch.mock.calls[1][0])).toBe(
      "https://audio.aliyuncs.com/clip.wav?signature=a%2Bb%3D",
    );
  });

  it("rejects plaintext audio on the matching non-loopback host", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(synth("http://tts.example.test/clip.wav"))
      .mockResolvedValueOnce(new Response("audio"));
    vi.stubGlobal("fetch", fetch);
    expect(await rejection(dashScopeWav(base, "mock-key", sentence))).toContain(
      "untrusted audio URL",
    );
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    { part: "synthesis JSON", responses: [] },
    { part: "audio WAV", responses: [synth("https://tts.example.test/clip.wav")] },
  ])("gives a --local hint on a broken $part stream", async ({ responses }) => {
    const fetch = vi.fn();
    for (const response of responses) fetch.mockResolvedValueOnce(response);
    fetch.mockResolvedValueOnce(brokenBody());
    vi.stubGlobal("fetch", fetch);
    expect(await rejection(dashScopeWav(base, "mock-key", sentence))).toContain(
      "rerun with --local",
    );
  });

  it("sets a fresh 60-second timeout for synthesis and download", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(synth("https://tts.example.test/clip.wav"))
      .mockResolvedValueOnce(new Response("audio"));
    vi.stubGlobal("fetch", fetch);
    await dashScopeWav(base, "mock-key", sentence);
    expect(timeout.mock.calls).toEqual([[60_000], [60_000]]);
    expect(fetch.mock.calls[0][1]?.signal).toBe(timeout.mock.results[0].value);
    expect(fetch.mock.calls[1][1]?.signal).toBe(timeout.mock.results[1].value);
  });
});

describe("the model's download", () => {
  const served = (text: string) =>
    vi.stubGlobal("fetch", () => Promise.resolve(new Response(text)));
  const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
  const fetched = async (name: string, content: string) => {
    await using owned = new AsyncDisposableStack();
    return readFileSync(
      await download(owned, { url: `https://models.test/${name}`, sha256: sha256(content) }, dir),
      "utf8",
    );
  };
  afterEach(() => vi.unstubAllGlobals());

  it("keeps no file but the one this version was built with", async () => {
    served("tampered");
    expect(await rejection(fetched("a.bin", "model"))).toContain("is not the file this version");
    expect(readdirSync(dir).filter((name) => name.includes("a.bin"))).toEqual([]);
  });

  it("fetches a model once, and another one of the same name anew", async () => {
    served("model 1");
    expect(await fetched("b.bin", "model 1")).toBe("model 1");
    served("model 2");
    expect(await fetched("b.bin", "model 1")).toBe("model 1");
    expect(await fetched("b.bin", "model 2")).toBe("model 2");
  });
});
