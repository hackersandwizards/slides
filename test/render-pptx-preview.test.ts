import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";

const repoRoot = join(import.meta.dirname, "..");
const preview = join(repoRoot, "scripts/render-pptx-preview.sh");
const sheet = join(repoRoot, "scripts/render-pptx-sheet.py");
const cleanEnv = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
);
const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function previewFixture(platform = "Linux") {
  const root = mkdtempSync(join(realpathSync(tmpdir()), "slides-render-"));
  roots.push(root);
  const bin = join(root, "bin");
  const cwd = join(root, "source decks");
  mkdirSync(bin);
  mkdirSync(cwd);
  const init = spawnSync("git", ["init", "-q"], { cwd: root, env: cleanEnv });
  expect(init.status).toBe(0);
  const cli = join(bin, "slides-render-pptx");
  symlinkSync(preview, cli);
  const log = join(root, "args");
  const env = { ...cleanEnv, PATH: `${bin}:${cleanEnv.PATH}`, HOME: root, ARGS_LOG: log };
  const stub = (name: string, body: string) =>
    writeFileSync(join(bin, name), `#!/bin/sh\nset -eu\n${body}\n`, { mode: 0o755 });
  stub("uname", `echo ${platform}`);
  stub("bwrap", "exit 91");
  stub("osascript", "exit 92");
  stub("pdftoppm", 'test "$1 $2 $3" = "-r 60 -png"; cp "$4" "$5-1.png"');
  stub(
    "uv",
    'test "$1 $2 $3 $4 $5" = "run --with pillow python -I"; test -f "$6"; test "$8" = "$HOME"; cp "$7/p-1.png" "$7/sheet-01.png"',
  );
  const deck = join(cwd, "A deck.pptx");
  const pdf = join(cwd, "A deck.pdf");
  const cache = join(root, "node_modules/.cache/decks");
  const out = join(cache, "A deck");
  writeFileSync(deck, "current");
  writeFileSync(pdf, "previous");
  const run = (...args: string[]) =>
    spawnSync(cli, args, { cwd, env, encoding: "utf8", timeout: 5000 });
  return { root, cwd, run, deck, pdf, cache, out, stub, log };
}

it("prints help without invoking either exporter", () => {
  const { run } = previewFixture();
  const result = run("--help");
  expect(result.status, result.error?.message).toBe(0);
  expect(result.stdout).toContain("Usage: slides-render-pptx <deck.pptx>");
});

it.each(
  [[], ["A deck.pdf"], ["missing.pptx"], [".pptx"], ["A deck.pptx", "extra"]].map((args) => ({
    args,
  })),
)("rejects invalid arguments ($args)", ({ args }) => {
  const { cwd, run } = previewFixture();
  writeFileSync(join(cwd, ".pptx"), "unnamed");
  expect(run(...args).status).toBe(1);
});

it("rejects a symlinked output directory", () => {
  const { cache, cwd, out, run } = previewFixture();
  mkdirSync(cache, { recursive: true });
  symlinkSync(cwd, out);
  const result = run("A deck.pptx");
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("Refusing symlinked output");
});

it("runs Impress offline and publishes the PDF and previews without leaving work files", () => {
  const { root, run, deck, pdf, cache, out, stub, log } = previewFixture();
  stub(
    "bwrap",
    `printf '%s\n' "$@" > "$ARGS_LOG"
    while [ "$#" -gt 0 ]; do
      case "$1" in
        --ro-bind) if [ "$3" = /in/deck.pptx ]; then input=$2; fi; shift 2 ;;
        --bind) test "$3" = /out; out=$2; shift 2 ;;
      esac
      shift
    done
    cp "$input" "$out/deck.pdf"`,
  );
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "p-9.png"), "stale");
  const result = run("A deck.pptx");
  expect(result.status, result.stderr).toBe(0);
  const args = readFileSync(log, "utf8").trimEnd().split("\n");
  expect(args).toEqual([
    "--unshare-net",
    "--unshare-pid",
    "--die-with-parent",
    "--ro-bind",
    "/usr",
    "/usr",
    "--ro-bind",
    "/etc/fonts",
    "/etc/fonts",
    "--ro-bind-try",
    "/lib",
    "/lib",
    "--ro-bind-try",
    "/lib64",
    "/lib64",
    "--ro-bind-try",
    "/bin",
    "/bin",
    "--ro-bind-try",
    join(root, ".local/share/fonts"),
    "/home/render/.local/share/fonts",
    "--bind",
    expect.stringContaining(`${cache}/.render-`),
    "/out",
    "--ro-bind",
    deck,
    "/in/deck.pptx",
    "--tmpfs",
    "/tmp",
    "--dev",
    "/dev",
    "--proc",
    "/proc",
    "--chdir",
    "/out",
    "--clearenv",
    "--setenv",
    "HOME",
    "/home/render",
    "--setenv",
    "LANG",
    "C.UTF-8",
    "--setenv",
    "PATH",
    "/usr/bin:/bin",
    "--setenv",
    "SAL_USE_VCLPLUGIN",
    "svp",
    "/usr/bin/soffice",
    "-env:UserInstallation=file:///tmp/lo",
    "--headless",
    "--convert-to",
    "pdf:impress_pdf_Export",
    "--outdir",
    "/out",
    "/in/deck.pptx",
  ]);
  expect(result.stdout.trimEnd().split("\n").slice(-2)).toEqual([pdf, out]);
  expect(readFileSync(pdf, "utf8")).toBe("current");
  expect(readdirSync(cache, { recursive: true }).sort()).toEqual([
    "A deck",
    "A deck/p-1.png",
    "A deck/sheet-01.png",
  ]);
});

it("preserves the prior PDF if Impress succeeds without exporting", () => {
  const { run, pdf, cache, stub } = previewFixture();
  stub("bwrap", "exit 0");
  const result = run("A deck.pptx");
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("No PDF produced");
  expect(readFileSync(pdf, "utf8")).toBe("previous");
  expect(readdirSync(cache)).toEqual([]);
});

it("exports from a separate PowerPoint copy and removes it on macOS", () => {
  const { cwd, run, deck, pdf, stub } = previewFixture("Darwin");
  stub(
    "osascript",
    `test "$#" = 4; test "$1" = -; test "$4" = "$(basename "$2")"
    case "$2" in "$(pwd)"/*.render-*.pptx) ;; *) exit 93 ;; esac
    command cat >/dev/null
    cp "$2" "$3"
    printf 'edited' > "$2"`,
  );
  const result = run("A deck.pptx");
  expect(result.status, result.stderr).toBe(0);
  expect(readFileSync(pdf, "utf8")).toBe("current");
  expect(readFileSync(deck, "utf8")).toBe("current");
  expect(readdirSync(cwd).sort()).toEqual(["A deck.pdf", "A deck.pptx"]);
});

const hasUv = spawnSync("uv", ["--version"]).status === 0;

it.skipIf(!hasUv).each(["brand", "fallback"])(
  "renders numbered 2x2 sheets with %s red",
  (mode) => {
    const root = mkdtempSync(join(tmpdir(), "slides-sheets-"));
    roots.push(root);
    const script = `
import subprocess
import sys
from pathlib import Path
from PIL import Image, ImageChops, ImageColor, ImageDraw

sheet, root, repo, mode = sys.argv[1:]
root = Path(root)
for i in range(1, 6):
    Image.new("RGB", (40, 30), (i, i, i)).save(root / f"p-{i}.png")
args = [sys.executable, "-I", sheet, str(root)]
red = "red"
if mode == "brand":
    args.append(repo)
    red = subprocess.check_output(
        ["bun", "--no-install", "-e", 'import {colors} from "@hackersandwizards/brand/tokens"; console.log(colors["--color-red"])'],
        cwd=repo, text=True,
    ).strip()
    assert ImageColor.getrgb(red) != ImageColor.getrgb("red")
subprocess.run(args, cwd=root, check=True)
assert sorted(p.name for p in root.glob("sheet-*.png")) == ["sheet-01.png", "sheet-02.png"]
for first in (1, 5):
    expected = Image.new("RGB", (90, 70), "black")
    for i in range(first, min(first + 4, 6)):
        k = i - first
        x, y = (k % 2) * 50, (k // 2) * 40
        expected.paste((i, i, i), (x, y, x + 40, y + 30))
        ImageDraw.Draw(expected).text((x + 5, y + 5), str(i), fill=red)
    with Image.open(root / f"sheet-{first // 4 + 1:02d}.png") as actual:
        assert actual.size == expected.size
        assert ImageChops.difference(actual, expected).getbbox() is None
`;
    const result = spawnSync(
      "uv",
      ["run", "--with", "pillow", "python", "-I", "-c", script, sheet, root, repoRoot, mode],
      { cwd: root, env: cleanEnv, encoding: "utf8", timeout: 30_000 },
    );
    expect(result.status, result.stderr).toBe(0);
  },
  35_000,
);
