import { readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { expect, it } from "vitest";
import { brandFile } from "../catalog/brand-urls";
import { STRINGS_OR_COMMENTS } from "../lib/vite";

const ROOT = join(import.meta.dirname, "..");
const ELEMENTS = dirname(brandFile("elements/card.css"));
const css = (name: string) => readFileSync(join(ROOT, "styles", name), "utf8");
const SLIDES_CSS = css("slides.css");
const PLAYER_CSS = css("narrated-deck.css");
/** What draws the narrated deck's page, which loads a stylesheet of its own. */
const PLAYER = /^(components\/(narrated\/|deck\/NarratedDeck)|lib\/narrated-)/;

const sources = ["components", "lib"].flatMap((dir) =>
  readdirSync(join(ROOT, dir), { recursive: true, encoding: "utf8" })
    .filter((f) => /\.(tsx?|css)$/.test(f))
    .map((f) => `${dir}/${f}`),
);
const usedIn = (files: string[]) =>
  new Set(
    files
      .map((f) => readFileSync(join(ROOT, f), "utf8"))
      .join("\n")
      .replace(STRINGS_OR_COMMENTS, (_, string?: string) => string ?? "")
      .match(/(?<![\w-])hw-[a-z-]+(?![\w-])/g),
  );

/** The classes an element's file defines under its own name (`hw-card`, `hw-card-link`), and a
 *  shorter one its name extends (`hw-arrow` in arrow-link.css). */
const own = (name: string) =>
  [...readFileSync(join(ELEMENTS, `${name}.css`), "utf8").matchAll(/\.(hw-[a-z-]+)/g)]
    .map(([, c]) => c)
    .filter(
      (c) => c === `hw-${name}` || c.startsWith(`hw-${name}-`) || `hw-${name}`.startsWith(`${c}-`),
    );

const drawnBy = (files: string[]) => {
  const used = usedIn(files);
  return readdirSync(ELEMENTS)
    .filter((f) => f.endsWith(".css"))
    .map((f) => basename(f, ".css"))
    .filter((name) => own(name).some((c) => used.has(c)));
};
const importedBy = (source: string) =>
  [...source.matchAll(/@import "@hackersandwizards\/brand\/elements\/([\w-]+)\.css"/g)]
    .map(([, name]) => name)
    .sort();

it("imports no element set whole", () => {
  expect(SLIDES_CSS + PLAYER_CSS).not.toMatch(/brand\/elements(\.flat)?\.css/);
});

it("imports the scales and each brand element the slides draw, and no other", () => {
  const drawn = drawnBy(sources.filter((f) => !PLAYER.test(f)));
  expect(importedBy(SLIDES_CSS)).toEqual(["scales", ...drawn].sort());
});

it("imports for the narrated page what its player draws, the focus ring and brand's toasts", () => {
  const drawn = drawnBy(sources.filter((f) => PLAYER.test(f)));
  expect(importedBy(PLAYER_CSS)).toEqual(["focus", "scales", "toast", ...drawn].sort());
});
