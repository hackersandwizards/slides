import { spawn } from "node:child_process";
import { once } from "node:events";

/** An ffmpeg run whose standard input takes what it encodes; `done` waits for it to end and fails
 *  with what ffmpeg said. */
export function ffmpeg(args: string[]) {
  const child = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], {
    stdio: ["pipe", "inherit", "pipe"],
  });
  let said = "";
  child.stderr.on("data", (data: Buffer) => (said += data.toString()));
  // A run that ended early closes its input: `done` reports why.
  child.stdin.on("error", () => undefined);
  const failure = new Promise<string | undefined>((resolve) => {
    child.on("error", () =>
      resolve("ffmpeg did not start. Install it so that `ffmpeg -version` answers in this shell."),
    );
    child.on("close", (code) =>
      resolve(code === 0 ? undefined : `ffmpeg failed (${code}): ${said.trim()}`),
    );
  });
  return {
    write: async (data: Uint8Array) => {
      if (!child.stdin.write(data)) await Promise.race([once(child.stdin, "drain"), failure]);
    },
    done: async () => {
      child.stdin.end();
      const why = await failure;
      if (why) throw new Error(why);
    },
  };
}
