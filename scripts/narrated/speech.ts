import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type Owned, publish } from "./command";
import { startTool } from "./tool";

/** The clips' samples a second: Kokoro's own rate, 16-bit mono. */
export const SAMPLE_RATE = 24_000;

const RELEASE = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1/";
const MODEL = {
  name: "kokoro-v1.0.onnx",
  sha256: "beb0d1848dee9a49da392cc3df26958d46cfa35d321edf434f52949153f0df3a",
};
const VOICES = {
  name: "voices-v1.0.bin",
  sha256: "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d",
};
const SPEAKER = join(import.meta.dirname, "..", "narrate-speak.py");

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

/** The file as this version was built with it. Its digest is in its name, so one that is there is
 *  the right one. */
export async function download(owned: Owned, { name, sha256: digest }: typeof MODEL, dir: string) {
  const path = join(dir, `${digest.slice(0, 16)}-${name}`);
  if (existsSync(path)) return path;
  console.error(`Fetching ${name} once, into ${dir}`);
  const response = await fetch(RELEASE + name);
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${RELEASE}${name}`);
  const data = new Uint8Array(await response.arrayBuffer());
  if (sha256(data) !== digest)
    throw new Error(
      `${RELEASE}${name} is not the file this version was built with, so it was not kept. Run the command again; if it stays, the release changed and scripts/narrated/speech.ts needs its new checksum after a review.`,
    );
  await publish(owned, [path], ([part]) => writeFile(part, data));
  return path;
}

/** Each sentence as a PCM clip, spoken only where the cache holds none for this voice and text. */
export async function speak(
  owned: Owned,
  sentences: string[],
  voice: string,
): Promise<{ clips: Buffer[]; spoken: number }> {
  const dir = cacheDir();
  // The speaker's own text and lock name the package versions, so a raise speaks anew.
  const versions = [SPEAKER, `${SPEAKER}.lock`].map((path) => sha256(readFileSync(path)));
  const wanted = sentences.map((text) => {
    const key = sha256(JSON.stringify([MODEL.sha256, VOICES.sha256, versions, voice, text]));
    return { text, out: join(dir, "clips", `${key}.pcm`) };
  });
  const absent = wanted.filter(({ out }) => !existsSync(out));
  const missing = [...new Map(absent.map((clip) => [clip.out, clip])).values()];
  if (missing.length) {
    const model = await download(owned, MODEL, dir);
    const voices = await download(owned, VOICES, dir);
    // What Python and the speaker write on the way, gone with the run.
    const temporary = mkdtempSync(join(dir, "run-"));
    owned.defer(() => rmSync(temporary, { recursive: true, force: true }));
    const speaker = startTool(owned, ["uv", "run", "--quiet", "--locked", "--script", SPEAKER], {
      install: "Install it (https://docs.astral.sh/uv/) and run again.",
      env: {
        TMPDIR: temporary,
        UV_CACHE_DIR: join(dir, "uv"),
        UV_PYTHON_INSTALL_DIR: join(dir, "python"),
      },
    });
    await speaker.write(JSON.stringify({ model, voices, voice, clips: missing }));
    await speaker.done();
  }
  return { clips: wanted.map(({ out }) => readFileSync(out)), spoken: missing.length };
}
