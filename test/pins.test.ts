import { defined } from "@hackersandwizards/scaffolding/defined";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const script = join(__dirname, "../scripts/pins.ts");
const root = mkdtempSync(join(tmpdir(), "slides-pins-"));
afterAll(() => rmSync(root, { recursive: true }));

function consumer(pin?: unknown) {
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({ dependencies: { "@hackersandwizards/brand": pin, react: "19.0.0" } }),
  );
  const run = spawnSync("bun", [script], { cwd: root, encoding: "utf8" });
  return { code: run.status, err: run.stderr };
}

const tag = (v: string) => `git+https://github.com/hackersandwizards/brand.git#v${v}`;

describe("slides-pins", () => {
  const [, minimum] = defined(
    /brand` v(\d+\.\d+\.\d+) or later/.exec(readFileSync(join(__dirname, "../README.md"), "utf8")),
    "minimum brand version in the README",
  );
  const [major, minor, patch] = minimum.split(".").map(Number);
  const below = patch
    ? `${major}.${minor}.${patch - 1}`
    : minor
      ? `${major}.${minor - 1}.0`
      : `${major - 1}.0.0`;
  // Later by number, earlier as text (2.100.0 against 2.20.0, or 10.0.0 against 3.0.0): a string
  // comparison fails it.
  const later = [
    `${major}.1${"0".repeat(String(minor).length)}.0`,
    `1${"0".repeat(String(major).length)}.0.0`,
  ].find((v) => v < minimum);
  it("builds a later tag that sorts before the minimum as text", () => expect(later).toBeDefined());

  it("passes the README's minimum, a later tag and a range starting there", () => {
    for (const pin of [
      tag(minimum),
      tag(defined(later, "later tag sorting before the minimum")),
      tag("3.0.0"),
      `^${minimum}`,
      `~${minimum}`,
      minimum,
    ])
      expect(consumer(pin).code, pin).toBe(0);
  });

  it("fails a tag or range below the minimum, naming pin and minimum", () => {
    for (const pin of [tag("1.68.0"), tag(below), `^${below}`]) {
      const { code, err } = consumer(pin);
      expect(code, pin).toBe(1);
      expect(err).toContain(`@hackersandwizards/brand: ${pin}`);
      expect(err).toContain(`v${minimum}`);
    }
  });

  it("fails a pin it cannot read a version from", () => {
    for (const pin of ["git+https://github.com/hackersandwizards/brand.git#main", "*", "latest"]) {
      const { code, err } = consumer(pin);
      expect(code, pin).toBe(1);
      expect(err).toBe(
        `slides-pins: @hackersandwizards/brand: ${pin} names no version, so the check cannot verify the minimum. Set the pin in package.json to a version tag as shown in the slides README.\n`,
      );
    }
  });

  it("fails a consumer without a brand pin, naming it", () => {
    const { code, err } = consumer();
    expect(code).toBe(1);
    expect(err).toBe(
      "slides-pins: @hackersandwizards/brand: package.json pins no version, so dependencies can install without the slide styles and fonts. Add a version pin to dependencies or devDependencies as shown in the slides README.\n",
    );
  });

  it("reports a malformed brand pin without coercing it to a string", () => {
    const { code, err } = consumer({ toString: null });
    expect(code).toBe(1);
    expect(err).toBe(
      "slides-pins: @hackersandwizards/brand: The brand pin in package.json must be a string so the check can verify its version. Replace the value in dependencies or devDependencies with a version string as shown in the slides README.\n",
    );
  });
});

describe("check:pins", () => {
  // This repository's own check:pins replaces scaffolding's pins step, so it runs that step's floor
  // check too: a pin of ours below the version an installed package of ours pins it is red.
  it("fails a brand pin below the one an installed admin pins", () => {
    const dir = mkdtempSync(join(tmpdir(), "slides-check-pins-"));
    try {
      const pin = (name: string, version: string) =>
        `git+https://github.com/hackersandwizards/${name}.git#v${version}`;
      writeFileSync(
        join(dir, "package.json"),
        JSON.stringify({
          name: "@hackersandwizards/slides",
          devDependencies: {
            "@hackersandwizards/admin": pin("admin", "1.0.0"),
            "@hackersandwizards/brand": pin("brand", "2.15.0"),
          },
        }),
      );
      // The fixture installs an admin that pins a newer brand.
      const admin = join(dir, "node_modules", "@hackersandwizards", "admin");
      mkdirSync(admin, { recursive: true });
      writeFileSync(
        join(admin, "package.json"),
        JSON.stringify({ dependencies: { "@hackersandwizards/brand": pin("brand", "2.40.0") } }),
      );
      mkdirSync(join(dir, "scripts"));
      copyFileSync(script, join(dir, "scripts/pins.ts"));
      spawnSync("git", ["init", "-q"], { cwd: dir });
      const own = JSON.parse(readFileSync(join(__dirname, "../package.json"), "utf8")) as {
        scripts: Record<string, string>;
      };
      const run = spawnSync("sh", ["-c", defined(own.scripts["check:pins"], "check:pins")], {
        cwd: dir,
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `${join(__dirname, "../node_modules/.bin")}:${process.env.PATH}`,
        },
      });
      expect(run.status).toBe(1);
      expect(run.stdout + run.stderr).toContain("@hackersandwizards/brand#v2.15.0");
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});
