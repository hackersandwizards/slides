/** The dev-only edit mode's file logic, shared by every host's endpoint: find the string literal a
 *  clicked text came from, and replace exactly that literal. Pure functions, no I/O:
 *  `deck-edit-server.ts` reads and writes the file. Never imported by a page, so it never reaches
 *  a build. */
import { markdownless } from "./markdown";

export interface Literal {
  start: number;
  end: number;
  quote: "'" | '"' | "`";
  value: string;
}

const ESCAPES: Record<string, string> = {
  n: "\n",
  r: "\r",
  t: "\t",
  b: "\b",
  f: "\f",
  v: "\v",
  0: "\0",
};

/** Where a comment opening at `i` ends, or `i` where none opens. */
function afterComment(source: string, i: number): number {
  if (source.startsWith("//", i)) return source.indexOf("\n", i) >>> 0;
  if (source.startsWith("/*", i)) return (source.indexOf("*/", i + 2) >>> 0) + 2;
  return i;
}

/** One escape sequence starting at backslash `i`: where it ends and its cooked text, or `null`
 *  when a tagged template contains an out-of-range Unicode escape without a cooked value. */
function readEscape(source: string, i: number): { end: number; value: string | null } {
  const unicode = /^u\{([0-9a-fA-F]+)\}|^u([0-9a-fA-F]{4})|^x([0-9a-fA-F]{2})/.exec(
    source.slice(i + 1),
  );
  if (unicode) {
    const code = parseInt(unicode[1] ?? unicode[2] ?? unicode[3], 16);
    return {
      end: i + 1 + unicode[0].length,
      value: code > 0x10ffff ? null : String.fromCodePoint(code),
    };
  }
  const next = source[i + 1];
  if (next === "\r" || next === "\n") {
    return { end: i + (source.startsWith("\r\n", i + 1) ? 3 : 2), value: "" };
  }
  return { end: i + 2, value: ESCAPES[next] ?? next };
}

/** The span and cooked value of the literal at `start`, when a cooked value is available. */
function readLiteral(source: string, start: number) {
  const quote = source[start] as Literal["quote"];
  let i = start + 1;
  let value = "";
  let plain = true;
  while (i < source.length && source[i] !== quote) {
    if (source[i] === "\\") {
      const escape = readEscape(source, i);
      if (escape.value === null) plain = false;
      else value += escape.value;
      i = escape.end;
    } else if (quote === "`" && source.startsWith("${", i)) {
      plain = false;
      i = afterSubstitution(source, i + 2);
    } else value += source[i++];
  }
  return { quote, end: i + 1, value, plain };
}

/** Where the substitution whose body starts at `i` ends, past its closing brace. Strings, nested
 *  templates and comments inside it are skipped whole, so a brace or quote in them counts for
 *  nothing. */
function afterSubstitution(source: string, i: number): number {
  for (let depth = 1; i < source.length;) {
    const c = source[i];
    const skipped = afterComment(source, i);
    if (skipped !== i) i = skipped;
    else if (c === "'" || c === '"' || c === "`") i = readLiteral(source, i).end;
    else {
      i++;
      if (c === "{") depth++;
      else if (c === "}" && --depth === 0) break;
    }
  }
  return i;
}

/** Whether a literal names a module (`import … from "x"`, `import("x")`, `export … from "x"`,
 *  `require("x")`): never deck text, and a rewritten one runs whatever it then names. */
const specifier = (source: string, l: Literal) =>
  /(?:\bfrom|\bimport|\brequire)\s*\(?\s*$/.test(source.slice(Math.max(0, l.start - 40), l.start));

/** Whether a literal is a discriminator (`type: "quote"`): it names what the engine draws, so a
 *  label the engine prints that equals it is none of its text. */
const discriminator = (source: string, l: Literal) =>
  /\b(?:type|variant|layout)\s*:\s*$/.test(source.slice(Math.max(0, l.start - 20), l.start));

/** The literals an edit may land on: every plain one but a module specifier, a discriminator and
 *  the narration's. */
const editable = (source: string): Literal[] =>
  scan(source)
    .filter(({ narrated }) => !narrated)
    .map(({ literal }) => literal)
    .filter((l) => !specifier(source, l) && !discriminator(source, l));

/** Whether the code before a literal makes it the narration's: a slide's `chapter`, a sentence of
 *  its `say` or a word of the deck's `pronunciations`. No slide draws them, and a chapter often
 *  repeats its slide's headline. */
const NARRATED = /\b(?:chapter:|say:\[[^\]]*|pronunciations:\{[^}]*)$/;

/** Every plain string literal in a TypeScript source, comments skipped, and whether it is the
 *  narration's. Templates with substitutions or out-of-range Unicode escapes are left out. Regex
 *  literals are not recognised. */
function scan(source: string): { literal: Literal; narrated: boolean }[] {
  const found: { literal: Literal; narrated: boolean }[] = [];
  // The code since the last closing bracket, without its spaces; a string stands there as its
  // text where that is a name, so a quoted property reads like a bare one.
  let code = "";
  let i = 0;
  while (i < source.length) {
    const c = source[i];
    const skipped = afterComment(source, i);
    if (skipped !== i) i = skipped;
    else if (c === "'" || c === '"' || c === "`") {
      const { quote, end, value, plain } = readLiteral(source, i);
      if (plain)
        found.push({ literal: { start: i, end, quote, value }, narrated: NARRATED.test(code) });
      code += /^\w+$/.test(value) ? value : "_";
      i = end;
    } else {
      code = c === "]" || c === "}" ? "" : code + c.trim();
      i++;
    }
  }
  return found;
}

/** Every plain string literal in a TypeScript source, as `scan` finds them. */
export const literals = (source: string): Literal[] => scan(source).map(({ literal }) => literal);

const squash = (s: string) => s.replace(/\s+/g, "");
/** Typographic quote marks a component draws around a quote, outside its string. */
const unquote = (s: string) => s.trim().replace(/^[“”„"«»]+|[“”„"«»]+$/g, "");

/** Does a rendered text show this literal? Whitespace is ignored, since components break lines. */
const shows = (text: string, value: string) =>
  [squash(text), squash(unquote(text))].some(
    (t) => t && (squash(value) === t || squash(markdownless(value)) === t),
  );

/** The finer test that settles a tie: a line break in the source renders as nothing, any other
 *  run of whitespace as one space. Tells a title with a line break from a deck name without. */
const lines = (s: string) =>
  s
    .replace(/\s*\n\s*/g, "")
    .replace(/\s+/g, " ")
    .trim();
const showsExactly = (text: string, value: string) =>
  [lines(text), lines(unquote(text))].some(
    (t) => lines(value) === t || lines(markdownless(value)) === t,
  );

/** Whether a text is two or more other literals side by side, as a title and its subtitle in one
 *  wrapper: a literal equal to the whole, such as a deck name, is none of what was clicked.
 *  `parts` are the literals as shown, squashed. */
function composed(text: string, parts: string[]): boolean {
  const t = squash(text);
  // reached[i]: t's first i characters are parts side by side, none of them t itself.
  const reached = [true];
  for (let i = 1; i <= t.length; i++)
    reached[i] = parts.some(
      (p) => p && p !== t && i >= p.length && reached[i - p.length] && t.endsWith(p, i),
    );
  return t.length > 0 && reached[t.length];
}

/** The source string behind a click. `texts` runs from the clicked element out through its
 *  ancestors; the outermost one that shows a literal wins, so a click on a bold word edits the
 *  whole bullet, unless that text is other literals side by side. `index` names the text that
 *  matched. Refused when the text matches no literal, or more than one in the file. */
export function resolve(
  source: string,
  texts: string[],
): { value: string; index: number } | { error: string } {
  const all = editable(source);
  const parts = [...new Set(all.map((l) => squash(markdownless(l.value))))];
  for (let index = texts.length - 1; index >= 0; index--) {
    const hits = all.filter((l) => shows(texts[index], l.value));
    // A literal with markdown renders as several elements, so it is what the click meant.
    const marked = hits.some((l) => markdownless(l.value) !== l.value);
    if (index > 0 && hits.length && !marked && composed(texts[index], parts)) continue;
    const exact =
      new Set(hits.map((l) => l.value)).size > 1
        ? hits.filter((l) => showsExactly(texts[index], l.value))
        : hits;
    if (exact.length === 1) return { value: exact[0].value, index };
    if (hits.length > 1)
      return { error: `This text is in the deck file ${hits.length} times. Edit it there.` };
  }
  return { error: "No single string in the deck file shows this text." };
}

/** The named escapes `encode` writes; `\0` is left out, since a digit after it is no NUL. */
const NAMED = Object.fromEntries(
  Object.entries(ESCAPES)
    .filter(([name]) => name !== "0")
    .map(([name, char]) => [char, name]),
);
const hexEscape = (code: number) =>
  code > 0xffff ? `\\u{${code.toString(16)}}` : `\\u${code.toString(16).padStart(4, "0")}`;

/** The literal re-written in its own quote style, so the file keeps its quoting. A control or
 *  invisible character goes back as an escape, by name where it has one, so the file shows it:
 *  a template keeps its line breaks, but a raw carriage return there would read as a line feed. */
export function encode(value: string, quote: Literal["quote"]): string {
  let body = value.replace(/\\/g, "\\\\");
  if (quote === "`") body = body.replace(/`/g, "\\`").replace(/\$\{/g, "\\${");
  else body = body.split(quote).join(`\\${quote}`);
  body = body.replace(/(?! )[\p{Cc}\p{Cf}\p{Z}]/gu, (char) =>
    char === "\n" && quote === "`"
      ? char
      : char in NAMED
        ? `\\${NAMED[char]}`
        : hexEscape(char.codePointAt(0) ?? 0),
  );
  return quote + body + quote;
}

/** The source with the one literal whose value is `from` replaced by `to`. Refused unless exactly
 *  one literal holds `from`: a write never lands on a guessed location. */
export function replace(
  source: string,
  from: string,
  to: string,
): { source: string } | { error: string } {
  if (!to.trim())
    return { error: "An empty text leaves a gap on the slide. Delete it in the file." };
  const hits = editable(source).filter((l) => l.value === from);
  if (hits.length !== 1)
    return {
      error: hits.length
        ? `This text is in the deck file ${hits.length} times. Edit it there.`
        : "The text is no longer in the deck file. Reload and try again.",
    };
  const [hit] = hits;
  return { source: source.slice(0, hit.start) + encode(to, hit.quote) + source.slice(hit.end) };
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Whether a request to a dev write endpoint comes from a page this machine serves itself. A DNS
 *  rebinding page reaches the dev server under its own name, so the Host must be loopback on the
 *  dev server's `port`, and an Origin, where sent, the same host. A `*.localhost` name without a
 *  port is the local Caddy proxy: browsers resolve every `.localhost` name to loopback. Headers
 *  alone prove nothing about the sender: the server also checks where the request came from. */
function parseUrl(raw: string): URL | null {
  return URL.canParse(raw) ? new URL(raw) : null;
}

export function fromLocalPage(host: string | null, origin: string | null, port: string): boolean {
  if (host === null) return false;
  const hostUrl = parseUrl(`http://${host}`);
  const isLocal = (url: URL | null): url is URL =>
    url !== null &&
    url.pathname === "/" &&
    !url.username &&
    ((LOOPBACK.has(url.hostname) && url.port === port) ||
      (url.hostname.endsWith(".localhost") && !url.port));
  if (!isLocal(hostUrl)) return false;
  if (origin === null) return true;
  const originUrl = parseUrl(origin);
  return isLocal(originUrl) && originUrl.host === hostUrl.host;
}

/** Whether a request reached the dev server from this machine: a loopback socket, and every
 *  address a local proxy forwarded it for loopback too, since through the proxy every sender's
 *  socket is loopback. */
export function fromThisMachine(remote: string | undefined, forwardedFor: string | undefined) {
  const loopback = (a: string) =>
    /^(?:127\.\d+\.\d+\.\d+|::1|::ffff:127\.\d+\.\d+\.\d+)$/.test(a.trim());
  return (
    remote !== undefined &&
    loopback(remote) &&
    (forwardedFor === undefined || forwardedFor.split(",").every(loopback))
  );
}
