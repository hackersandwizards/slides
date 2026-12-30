import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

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

async function download(file: typeof MODEL, dir: string): Promise<string> {
  const path = join(dir, file.name);
  if (existsSync(path)) return path;
  console.error(`Fetching ${file.name} once, into ${dir}`);
  const response = await fetch(RELEASE + file.name);
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${RELEASE}${file.name}`);
  const data = new Uint8Array(await response.arrayBuffer());
  if (sha256(data) !== file.sha256)
    throw new Error(
      `${RELEASE}${file.name} is not the file this version was built with, so it was not kept. Run the command again; if it stays, the release changed and scripts/narrated/speech.ts needs its new checksum after a review.`,
    );
  writeFileSync(`${path}.part`, data);
  renameSync(`${path}.part`, path);
  return path;
}

function runSpeaker(job: object): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn("uv", ["run", "--quiet", "--locked", "--script", SPEAKER], {
      stdio: ["pipe", "inherit", "inherit"],
    });
    child.on("error", (cause) =>
      reject(
        new Error("uv did not start. Install it (https://docs.astral.sh/uv/) and run again.", {
          cause,
        }),
      ),
    );
    child.on("close", (code) =>
      code === 0 ? resolve() : reject(new Error("The voice did not speak every sentence.")),
    );
    child.stdin.on("error", () => undefined);
    child.stdin.end(JSON.stringify(job));
  });
}

/** Each sentence as a PCM clip, spoken only where the cache holds none for this voice and text. */
export async function speak(
  sentences: string[],
  voice: string,
): Promise<{ clips: Buffer[]; spoken: number }> {
  const dir = cacheDir();
  // The speaker's own text and lock name the package versions, so a raise speaks anew.
  const versions = [SPEAKER, `${SPEAKER}.lock`].map((path) => sha256(readFileSync(path)));
  const wanted = sentences.map((text) => ({
    text,
    out: join(
      dir,
      "clips",
      `${sha256(JSON.stringify([MODEL.sha256, VOICES.sha256, versions, voice, text]))}.pcm`,
    ),
  }));
  const absent = wanted.filter(({ out }) => !existsSync(out));
  const missing = [...new Map(absent.map((clip) => [clip.out, clip])).values()];
  if (missing.length) {
    const model = await download(MODEL, dir);
    const voices = await download(VOICES, dir);
    await runSpeaker({ model, voices, voice, clips: missing });
  }
  return { clips: wanted.map(({ out }) => readFileSync(out)), spoken: missing.length };
}
