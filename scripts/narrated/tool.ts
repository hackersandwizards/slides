import { spawn } from "node:child_process";
import type { Owned } from "./command";

/** Starts a program that reads its work from standard input. `write` and `done` fail once the
 *  program did; `ended` resolves when it is gone, with the reason where it failed. */
export function startTool(
  owned: Owned,
  [command, ...args]: string[],
  { install, env }: { install: string; env?: Record<string, string> },
) {
  const child = spawn(command, args, {
    stdio: ["pipe", "inherit", "inherit"],
    env: { ...process.env, ...env },
  });
  const ended = new Promise<string | undefined>((resolve) => {
    child.on("error", () => resolve(`${command} did not start. ${install}`));
    child.on("close", (code) =>
      resolve(
        code === 0 ? undefined : `${command} failed (${code}). Its own message stands above.`,
      ),
    );
  });
  owned.defer(async () => {
    // ffmpeg hears a signal only between two reads, and waits in one for as long as its input is open.
    child.stdin.destroy();
    child.kill();
    await ended;
  });
  // A program that ended early closes its input: `ended` has the reason.
  child.stdin.on("error", () => undefined);
  const failOn = (reason: string | undefined) => {
    if (reason) throw new Error(reason);
  };
  return {
    ended,
    write: async (data: Uint8Array | string) => {
      if (child.stdin.writable && child.stdin.write(data)) return;
      const drained = new Promise<undefined>((resolve) =>
        child.stdin.once("drain", () => resolve(undefined)),
      );
      failOn(await Promise.race([drained, ended]));
    },
    done: async () => {
      child.stdin.end();
      failOn(await ended);
    },
  };
}

export const startFfmpeg = (owned: Owned, args: string[]) =>
  startTool(owned, ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", ...args], {
    install: "Install it so that `ffmpeg -version` answers in this shell.",
  });
