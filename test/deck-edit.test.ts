import { assert, describe, expect, it, vi } from "vitest";
import { fromLocalPage, literals, replace, resolve } from "../lib/deck-edit";

const DECK = `// A comment with an apostrophe: don't
export const deck = {
  slides: [
    { title: "Agenda", bullets: ['Use **Claude** daily', "Say \\"yes\\"", \`Grüße\`] },
    /* "Agenda" in a comment is no literal */
    { title: "Agenda", notes: \`Line one
Line two\`, label: \`\${x} items\` },
  ],
};
`;

describe("literals", () => {
  it("decodes escapes, skips comments and templates with substitutions", () => {
    expect(literals(DECK).map((l) => l.value)).toEqual([
      "Agenda",
      "Use **Claude** daily",
      'Say "yes"',
      "Grüße",
      "Agenda",
      "Line one\nLine two",
    ]);
  });
});

describe("resolve", () => {
  // Every * was dropped, the one a code span shows included, so such a text found no literal.
  it("finds a text whose code span holds an asterisk", () => {
    const src =
      'const deck = { slides: [{ lines: ["Edit `*.ts` files", "**Bold** and [a link](/x)"] }] };';
    expect(resolve(src, ["Edit *.ts files"])).toEqual({ value: "Edit `*.ts` files", index: 0 });
    expect(resolve(src, ["Bold and a link"])).toEqual({
      value: "**Bold** and [a link](/x)",
      index: 0,
    });
  });

  it("finds a string by its rendered text, markdown markers and whitespace ignored", () => {
    expect(resolve(DECK, ["Claude", "Use Claude daily"])).toEqual({
      value: "Use **Claude** daily",
      index: 1,
    });
    expect(resolve(DECK, ["Line oneLine two"])).toEqual({ value: "Line one\nLine two", index: 0 });
  });

  // A chapter repeats its slide's headline and a sentence may repeat a line: the click means the
  // text on the slide.
  it("never lands on a slide's chapter or spoken sentences", () => {
    const slide = `const s = { chapter: "Why now", say: ["It moved.", "Ship it."], headline: "Why now", lines: ["Ship it."] }`;
    expect(resolve(slide, ["Why now"])).toEqual({ value: "Why now", index: 0 });
    expect(resolve(slide, ["Ship it."])).toEqual({ value: "Ship it.", index: 0 });
    expect(resolve(slide, ["It moved."])).toHaveProperty("error");
    expect(replace(slide, "Ship it.", "Go.")).toEqual({
      source: slide.replace('lines: ["Ship it."]', 'lines: ["Go."]'),
    });
  });

  it.each([
    ["a comment that mentions a field", `/* say: [ */ const s = { headline: "Now" }`],
    ["quoted fields", `const s = { "chapter": "Now", "say": ["Now"], headline: "Now" }`],
    ["a comment inside a field", `const s = { say: [ // ]\n "Now"], headline: "Now" }`],
    ["pronunciations", `const d = { pronunciations: { "Now": "Now", x: "Now" }, name: "Now" }`],
    [
      "a computed pronunciation",
      `const d = { pronunciations: { ["Now"]: "Now", y: "Now" }, name: "Now" }`,
    ],
    ["a bracket in a sentence", `const s = { say: ["a ] b", "Now"], headline: "Now" }`],
  ])("still finds the slide's own text beside %s", (_, source) => {
    const last = source.lastIndexOf('"Now"');
    expect(replace(source, "Now", "Later")).toEqual({
      source: `${source.slice(0, last)}"Later"${source.slice(last + 5)}`,
    });
  });

  // F17: a wrapper of a title and its subtitle showed the deck's name, which the click then
  // rewrote; an engine label equal to a `type` rewrote the slide's type.
  it("passes over a wrapper of two strings and never lands on a discriminator", () => {
    const deck = `export default { name: "Stop. Build.", slides: [{ type: "title", title: "Stop.", subtitle: "Build." }] };`;
    expect(resolve(deck, ["Stop.", "Stop.Build."])).toEqual({ value: "Stop.", index: 0 });
    expect(resolve(deck, ["Stop.Build."])).toEqual({ value: "Stop. Build.", index: 0 });
    expect(resolve(`const s = { type: "quote", text: "A" }`, ["quote"])).toHaveProperty("error");
    expect(resolve(`const s = { title: "quote" }`, ["quote"])).toEqual({
      value: "quote",
      index: 0,
    });
  });

  // A bullet whose markdown splits it into elements is one literal, even where its words are
  // other literals too.
  it("edits a bullet with bold words as a whole, though its words are other strings", () => {
    const deck = `const d = { chips: ["API", "first"], items: ["**API** first"] };`;
    expect(resolve(deck, ["API", "API first"])).toEqual({ value: "**API** first", index: 1 });
  });
});

describe("replace", () => {
  it("keeps each literal's quote style and escapes what that style needs", () => {
    const to = `It's "Grüße" \\ done`;
    const single = replace(DECK, "Use **Claude** daily", to);
    expect(single).toEqual({
      source: DECK.replace(`'Use **Claude** daily'`, `'It\\'s "Grüße" \\\\ done'`),
    });
    const double = replace(DECK, 'Say "yes"', to);
    expect(double).toEqual({
      source: DECK.replace(`"Say \\"yes\\""`, `"It's \\"Grüße\\" \\\\ done"`),
    });
    const template = replace(DECK, "Grüße", "a `b` ${c}");
    expect(template).toEqual({ source: DECK.replace("`Grüße`", "`a \\`b\\` \\${c}`") });
  });
});

describe("review findings", () => {
  const deck = `export const d = {
  name: "Stop Building Features. Build the Factory.",
  slides: [{ title: "Stop Building Features.\\nBuild the Factory.", quote: "Stay curious." }],
};`;

  it("tells a title with a line break from a deck name without one", () => {
    expect(resolve(deck, ["Stop Building Features.Build the Factory."])).toEqual({
      value: "Stop Building Features.\nBuild the Factory.",
      index: 0,
    });
  });

  it("ignores the quote marks a component draws around a quote", () => {
    expect(resolve(deck, ["“Stay curious.”"])).toEqual({ value: "Stay curious.", index: 0 });
  });

  it("refuses to write an empty text", () => {
    expect(replace(deck, "Stay curious.", "  ")).toHaveProperty("error");
  });
});

describe("substitutions and escapes", () => {
  it("reads the NUL escape with eight leading zeros that exceeded the parser's lookahead", () => {
    expect(literals('"\\u{000000000}"').map(({ value }) => value)).toEqual(["\0"]);
  });

  it("decodes a two-digit hex escape and leaves escape-like text after a newline escape alone", () => {
    const source = '["\\nu{41}", "\\nx41", "\\x41"]';
    expect(literals(source).map(({ value }) => value)).toEqual(["\nu{41}", "\nx41", "A"]);
  });

  it("decodes four-digit Unicode escapes and joins line continuations", () => {
    const source = '["\\u0041", "a\\\nb", "c\\\r\nd"]';
    expect(literals(source).map(({ value }) => value)).toEqual(["A", "ab", "cd"]);
  });

  it("can edit text after a tagged template with an out-of-range Unicode escape", () => {
    const source = 'const raw = String.raw`\\u{000000110000}`; const title = "Before";';

    expect(literals(source).map(({ value }) => value)).toEqual(["Before"]);
    expect(replace(source, "Before", "After")).toEqual({
      source: source.replace('"Before"', '"After"'),
    });
  });

  it("skips a substitution whose quoted strings hold an unmatched brace", () => {
    const source = 'const a = `${x ? "{" : ""} items`;\nconst b = "after";';
    expect(literals(source).map((l) => l.value)).toEqual(["after"]);
  });

  it("writes tabs, invisible spaces and carriage returns back as escapes", () => {
    const source = 'const a = "one";\nconst t = `two`;';
    expect(replace(source, "one", "a\tb\u00a0c")).toEqual({
      source: source.replace('"one"', '"a\\tb\\u00a0c"'),
    });
    const written = replace(source, "two", "a\rb");
    expect(written).toEqual({ source: source.replace("`two`", "`a\\rb`") });
    assert("source" in written, "replace should return rewritten source");
    expect(literals(written.source).map((l) => l.value)).toContain("a\rb");
  });
});

describe("fromLocalPage", () => {
  it("takes loopback on the dev port, and a .localhost name behind the local proxy", () => {
    expect(fromLocalPage("127.0.0.1:4324", null, "4324")).toBe(true);
    expect(fromLocalPage("localhost:4324", "http://localhost:4324", "4324")).toBe(true);
    expect(fromLocalPage("[::1]:4324", "http://[::1]:4324", "4324")).toBe(true);
    expect(fromLocalPage("talks.localhost", "https://talks.localhost", "4324")).toBe(true);
  });

  it.each<[string, string | null, string | null]>([
    ["a foreign host", "evil.example:4324", null],
    ["a foreign origin", "127.0.0.1:4324", "http://evil.example"],
    ["another port", "127.0.0.1:8080", null],
    ["an opaque origin", "127.0.0.1:4324", "null"],
    ["a localhost prefix on a foreign domain", "localhost.evil.example:4324", null],
    ["a different .localhost origin", "talks.localhost", "http://evil.localhost"],
    ["a mismatched loopback host and origin", "localhost:4324", "http://127.0.0.1:4324"],
    ["a missing host", null, null],
  ])("refuses %s", (_label, host, origin) => {
    expect(fromLocalPage(host, origin, "4324")).toBe(false);
  });

  it("propagates unexpected errors thrown while parsing a valid URL", () => {
    const RealURL = globalThis.URL;
    const BrokenURL = Object.assign(
      function BrokenURL() {
        throw new RangeError("unexpected URL failure");
      } as unknown as typeof URL,
      { canParse: RealURL.canParse.bind(RealURL) },
    );
    vi.stubGlobal("URL", BrokenURL);
    try {
      expect(() => fromLocalPage("127.0.0.1:4324", "http://127.0.0.1:4324", "4324")).toThrow(
        "unexpected URL failure",
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

// A rewritten import specifier makes the dev server import whatever it then names (F04).
describe("module specifiers", () => {
  const source = `import { a } from "./parts";
import "./side-effect";
const lazy = () => import("./lazy");
export { b } from "./more";
export const deck = { title: "./parts", note: "./lazy" };
`;
  it("are never edited, so a deck text of the same value is the one hit", () => {
    expect(replace(source, "./side-effect", "data:x")).toEqual({
      error: "The text is no longer in the deck file. Reload and try again.",
    });
    expect(replace(source, "./more", "data:x")).toHaveProperty("error");
    const edited = replace(source, "./parts", "Parts");
    assert("source" in edited, "replace should rewrite the matching deck text");
    expect(edited.source).toContain('import { a } from "./parts"');
    expect(edited.source).toContain('title: "Parts"');
    expect(resolve(source, ["./lazy"])).toEqual({ value: "./lazy", index: 0 });
  });
});
