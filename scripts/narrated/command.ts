import { mkdirSync, renameSync, rmSync } from "node:fs";
import { basename, dirname, join } from "node:path";

/** What a command has started and must end: processes, browsers, temporary files. */
export type Owned = AsyncDisposableStack;

const SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

/** Runs a command to its closing line. However it ends, a signal included, what `owned` holds is
 *  ended first, the newest before the older. */
export async function runCommand(
  name: string,
  usage: string,
  work: (args: string[], owned: Owned) => Promise<string>,
): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes("--help")) return console.log(usage);
  const owned = new AsyncDisposableStack();
  const stopped = Promise.withResolvers<never>();
  let signal: NodeJS.Signals | undefined;
  let failure: string | undefined;
  for (const each of SIGNALS)
    process.once(each, () => stopped.reject(new Error(`Stopped by ${(signal = each)}.`)));
  try {
    console.log(await Promise.race([work(args, owned), stopped.promise]));
  } catch (error) {
    failure = `${name}: ${(error as Error).message}`;
  } finally {
    await owned.disposeAsync();
  }
  // After what the programs it ended had to say.
  if (failure) console.error(failure);
  // Dying by the signal tells the calling shell it was an interrupt.
  if (signal) process.kill(process.pid, signal);
  process.exit(failure ? 1 : 0);
}

/** Writes files under temporary names beside their targets and names them only once all are
 *  written, so a run that fails leaves the last good ones. */
export async function publish(
  owned: Owned,
  targets: string[],
  write: (parts: string[]) => Promise<unknown>,
): Promise<void> {
  const parts = targets.map((file) =>
    join(dirname(file), `.${crypto.randomUUID()}-${basename(file)}`),
  );
  for (const file of targets) mkdirSync(dirname(file), { recursive: true });
  owned.defer(() => parts.forEach((part) => rmSync(part, { recursive: true, force: true })));
  await write(parts);
  parts.forEach((part, i) => renameSync(part, targets[i]));
}
