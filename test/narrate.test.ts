import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { layTimeline } from "../scripts/narrated/timeline";
import type { Narration } from "../types/slide";

const dir = mkdtempSync(join(tmpdir(), "slides-narrate-"));
afterAll(() => rmSync(dir, { recursive: true }));

// The command with stand-ins for the voice and the encoder: a clip of 0.1 s per letter in place of
// Kokoro, whose model the cache folder pretends to hold, and the samples themselves as the audio.
const tools = join(dir, "bin");
const cache = join(dir, "node_modules/.cache/slides-narrate");
mkdirSync(tools);
mkdirSync(cache, { recursive: true });
for (const file of ["kokoro-v1.0.onnx", "voices-v1.0.bin"]) writeFileSync(join(cache, file), "");
const tool = (name: string, body: string) => {
  writeFileSync(join(tools, name), `#!/usr/bin/env bun\n${body}`);
  chmodSync(join(tools, name), 0o755);
};
tool(
  "uv",
  `const { clips } = await Bun.stdin.json();
for (const { text, out } of clips) await Bun.write(out, new Uint8Array(4800 * text.length));
await Bun.write("spoken.json", JSON.stringify(clips.map((clip) => clip.text)));`,
);
tool("ffmpeg", `await Bun.write(process.argv.at(-1), await Bun.stdin.bytes());`);

const narrate = (deck: object, ...options: string[]) => {
  rmSync(join(dir, "spoken.json"), { force: true });
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_/.test(k)));
  return spawnSync("bun", [join(__dirname, "../scripts/narrate.ts"), "-", "out", ...options], {
    cwd: dir,
    env: { ...env, PATH: `${tools}:${env.PATH}` },
    input: JSON.stringify({ name: "Spoken", lang: "en", ...deck }),
    encoding: "utf8",
  });
};
const written = (file: string) => readFileSync(join(dir, file), "utf8");
const say = (...sentences: string[]) => ({ type: "statement", lines: [], say: sentences });

it("reads every time off the clips, with a pause after each sentence and a longer one per slide", () => {
  const clip = (seconds: number) => Buffer.alloc(seconds * 48_000);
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
      end: 4.65,
      cues: [
        { at: 0, dur: 1.5, text: "a" },
        { at: 1.85, dur: 2, text: "b", spoken: "bee" },
      ],
    },
    {
      slide: 4,
      chapter: "Next",
      start: 4.65,
      end: 5.7,
      cues: [{ at: 4.65, dur: 0.25, text: "c" }],
    },
  ]);
  expect(duration).toBe(5.7);
  expect(pcm.length).toBe(5.7 * 48_000);
});

describe("slides-narrate", () => {
  it("writes the narration and speaks only the sentence that changed again", () => {
    const deck = { pronunciations: { MCP: "M C P" }, slides: [say("One."), say("MCP.", "Two.")] };
    narrate(deck);
    expect(JSON.parse(written("spoken.json"))).toEqual(["One.", "M C P.", "Two."]);
    const narration = JSON.parse(written("out/narration.json")) as Narration;
    expect(narration).toMatchObject({ audio: "narration.m4a", voice: "am_michael" });

    const second = narrate({ ...deck, slides: [say("One."), say("MCP.", "Three.")] });
    expect(JSON.parse(written("spoken.json"))).toEqual(["Three."]);
    expect(second.stdout).toContain("3 sentences (1 spoken now)");
    expect(written("out/narration.vtt")).toContain("\nThree.\n");
  });

  it("speaks everything again in another voice", () => {
    narrate({ slides: [say("Same.")] });
    narrate({ slides: [say("Same.")] }, "--voice", "bf_emma");
    expect(JSON.parse(written("spoken.json"))).toEqual(["Same."]);
  });

  it.each([
    {
      given: "a German deck",
      deck: { lang: "de", slides: [say("Hallo.")] },
      says: /is in de.*lang to en/,
    },
    {
      given: "a deck without say",
      deck: { slides: [{ type: "statement" }] },
      says: /nothing to speak.*say: \[/,
    },
    { given: "no deck", deck: { slides: undefined }, says: /needs a name and a slides array/ },
  ])("fails on $given, naming what to do", ({ deck, says }) => {
    const { status, stderr } = narrate(deck);
    expect(status).toBe(1);
    expect(stderr).toMatch(says);
  });

  it("refuses a voice of another language", () => {
    const { status, stderr } = narrate({ slides: [say("One.")] }, "--voice", "jf_alpha");
    expect(status).toBe(1);
    expect(stderr).toContain("Pass --voice af_…, am_…, bf_… or bm_…");
  });
});
