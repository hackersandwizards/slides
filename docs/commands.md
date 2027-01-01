# Commands

The commands in `bin`. `slides-pins` takes no arguments; the others print theirs with `--help`.

## slides-pins

The command `slides-pins` belongs in each consumer's gate, after scaffolding's shared steps: it
fails when `package.json` pins no brand, which bun lets pass because the brand peer is optional, or
a brand below the minimum the README names.
That the install matches each pin, scaffolding's install and `coupling` steps check.

## slides-density

The command `slides-density [--site <dir> | --serve "<command>"] <print-url or path> ...` belongs in each consumer's gate:
it renders each deck's print route and fails on a slide the fit guard shrinks below 0.8, and lists
those below 0.9, a heading it shrinks so that its widest word fits included. It fails too on a content slide holding only one or two short bullets, a regular slide drawn as
one included, which a `statement` carries (`bulletsAsStatement` in `@hackersandwizards/slides/lib/slide-utils`), and on a slide the fit guard
never fitted, as on a print route that did not hydrate. `--site` serves a built
site's folder for the run, such as `dist`; `--serve` starts the consumer's server through
scaffolding's `serve`, which sets `HOST` and `PORT` for it, and stops it afterwards. With either, a
path such as `/<deck>/print` is read against that server.

## slides-usage

The command `slides-usage [--out <file> [--check]] <deck.json|-> ...` prints, as JSON, how many
slides of those decks use each entry of the catalogue's print page, and which entries none uses, for
a consumer to publish; `--out` writes it to the file instead, and `--check` fails where the file
differs, naming what to run instead: `bun run usage` where the check ran as `bun run usage --check`
on a script `"usage": "… | slides-usage --out <file> -"`. A slide drawn through a replaced form counts for the entry that replaces it. It lints the
decks too, failing on a slide no entry draws, on a field that changes nothing the slide draws (such
as `numberFrom` on cards that are not numbered, or a `sectionTheme` that colours no rule or pill),
and on a deck that names its `lang` neither on itself nor on a title slide. Each
argument, `-` for standard input, holds one deck or a JSON array of decks, so a consumer whose
decks are code pipes them all in at once; no deck at all fails. An error names a deck of an array
by its `slug`, where the consumer sets one, else its `name`, and by its place in the array.

## slides-narrate

The command `slides-narrate <deck.json|-> <out folder> [--local]` speaks a deck's `say`
([deck structure](deck-structure.md#a-narrated-deck)) and writes three files into the folder:
`narration.m4a`, `narration.vtt` with the captions, and `narration.json`, the `Narration` of
`types/slide` that a narrated page and [slides-video](#slides-video) read. The deck is the
`Presentation` as JSON, as `slides-pptx` takes it. A sentence is spoken again only once its text, its
pronunciation, the deck's language or the voice changed; with its clips still cached, the same deck
gives the same files.

```sh
bun scripts/slides-json.ts <slug> | bun run slides-narrate - public/<slug>
```

Set `DASHSCOPE_API_KEY` to send uncached sentences to Alibaba Cloud Model Studio (DashScope
International). The `qwen-audio-4-tts` model returns lossless 48 kHz WAV clips in the
`xunanchuan_v4` voice, spoken at a native rate of 1.12 with a peer-to-peer conference delivery.
The command saves each clip as it finishes, so a rerun after an error reuses the completed clips.
`DASHSCOPE_BASE_URL` defaults to `https://dashscope-intl.aliyuncs.com`. If you override it, give
only the scheme, host and optional port, without `/api/v1` or any other path. Plain HTTP is
accepted only on `localhost` or `127.0.0.1`.

For private decks or offline use, pass `--local` to keep the spoken text on your machine. The
command also uses local Qwen3-TTS 1.7B when `DASHSCOPE_API_KEY` is unset. The local model speaks
English or German in the voice of `scripts/narrated/voice.wav` and plays at 1.15× its original speed.
It runs on Linux (x64 with glibc 2.38 or later, with Vulkan GPU acceleration) and on Apple silicon.
On a Radeon RX 9070 XT, synthesis took about a quarter of the audio's running time; CPU-only
synthesis is far slower. The first local run needs a connection to fetch the model (2.7 GB) and
audio.cpp (up to 100 MB). Both downloads are checked against their pinned checksums. To change
the local voice, replace `scripts/narrated/voice.wav` and update `VOICE.text` in
`scripts/narrated/speech.ts` to match what the new recording says.

Both modes need `ffmpeg`. The clips and local model files stay in
`node_modules/.cache/slides-narrate/` under the Git root. If a word or name comes out wrong, give
it another reading in the deck's `pronunciations`.

Licences, as we read them: the model's weights and audio.cpp are under Apache 2.0. This package
contains neither.

## slides-video

The command `slides-video <page url> <narration.json> <out.mp4|out.pdf> [options]` films a narrated
deck as its live slides show it, with entrances, reveal steps and its recordings running, or prints
it as a carousel. Start the site first and pass the address of any page of the deck; the audio is
read beside `narration.json`.

```sh
slides-video http://127.0.0.1:4321/<deck>/0 public/<deck>/narration.json deck.mp4
slides-video http://127.0.0.1:4321/<deck>/0 public/<deck>/narration.json post.mp4 --format 4:5 --chapter 2
slides-video http://127.0.0.1:4321/<deck>/0 public/<deck>/narration.json post.pdf --slides 3,5,9
```

- An `.mp4` is H.264 at 30 frames a second with AAC sound: 1920x1080, or with `--format 4:5`
  1080x1350, the slide on top and the sentence being spoken large under it. A 4:5 file shows no page
  counter, since its viewers do not have the deck.
- `--chapter <number|title>` cuts one chapter out, `--from` and `--to` any part, in seconds or as
  `1:30`.
- A `.pdf` is the carousel: a 4:5 page per spoken slide with every step open, all its sentences
  under it, the text selectable. `--slides` picks and orders the slides by the number the page
  counter shows on the deck's page; `narration.json` counts from 0. `--chapter`, `--from` and `--to` work too.
- Every caption of one file has the same size, the largest at which the longest fits. Where none
  does, the command fails and says so.
- A word wider than the caption breaks only where no size holds it whole.
- A deck of one slide shows it as it opens on a load, without its entrance.
- A recording on a slide starts with the slide, silent, and rests on its last frame.

Chrome runs under a clock the command moves frame by frame, so no frame is skipped or half drawn
and the same deck gives the same file. It takes about as long as the audio runs; a slide with a
recording takes longer, since every frame of it is sought. The command cannot see whether the deck
changed since it was spoken: run `slides-narrate` before it, which speaks only what changed.

Both commands check their input first and name what is wrong in it. They write beside the last output
and replace each file only once the new ones are whole, so one that fails or is interrupted before
that leaves the last output as it was. `slides-narrate` renames its three files one after the other:
a failure in that moment can leave new ones beside old ones, and running the command again repairs
it. The recorder holds the pictures of eight slides at most.

It needs `ffmpeg`, and `puppeteer` in the consumer with its `chrome-headless-shell`.

## slides-pptx

The command `slides-pptx <deck.json|-> <out.pptx> [--assets <dir>] [--strict] [--embed-fonts]` writes a deck as a native
PowerPoint file in the h&w design: text as text boxes, tables as tables, trend and bar charts as
charts, diagrams as shapes, and only the deck's own images and the h&w logos as pictures. A chart's
labels and card, and the fill under a trend's measured part, are shapes beside the chart, so the
fill does not follow data someone edits in the chart in PowerPoint. The deck
is the `Presentation` as JSON, `-` reads it from stdin. `--assets` is the folder a deck's `/…`
image paths resolve against, `./public` by default; a path to an existing file, as Bun gives the
specimen's imported images, is read as it stands. It sets each line at the slide's own line height and breaks headings
where the web balances them, measured with the brand fonts' metrics. It warns on what it cannot
draw as the slide does, such as a missing image, blocks taller than the slide, or text taller or
wider than its box, crossing the shape it stands in or off the slide, and `--strict` makes a
warning exit 1, for a consumer's gate; an argument it does not know exits 1 too. It needs `pptxgenjs` and `jszip`, optional
peer dependencies a consumer installs only to run it (`bun add -d pptxgenjs jszip`). `talks` runs it
so:

```sh
bun scripts/slides-json.ts <slug> > deck.json && bun run slides-pptx deck.json <slug>.pptx
```

The file names its fonts, Inter and JetBrains Mono, each with its kind (sans, monospace), so a
machine without them shows a font of the same kind. `--embed-fonts` puts both into the file as
PowerPoint stores them, an Embedded OpenType part per face for regular and bold, built from brand's
static woff2 subsets and cut to the deck's characters and the Latin-1 range: about 50 kB. It needs
`fonteditor-core`, a further optional peer. PowerPoint for Windows and for Mac reads embedded
fonts; LibreOffice 7.4 ignored them and substituted, and the parts are not yet proven in PowerPoint,
so installing both fonts stays the sure way to the h&w look.
It shows a client's deck in the h&w design only; a deck on a client's template needs that
consumer's own exporter. The PowerPoint parser pulls in `image-size`, whose old version carries
advisories, so a consumer adds `"overrides": { "image-size": "2.2.0" }` as this package does.

## slides-render-pptx

```sh
bun run slides-render-pptx ./deck.pptx
```

This command leaves the input alone. It writes `deck.pdf` beside the input and 60 dpi page PNGs
and numbered 2x2 contact sheets to `node_modules/.cache/decks/deck/` under the current Git root
(or the current directory outside Git). Both paths are printed. If conversion produces no PDF,
the previous PDF stays in place. Decks with the same base name share a preview cache directory.

Install Poppler (`pdftoppm`) and `uv` (which runs Python with Pillow). On Linux, install `bwrap`
and LibreOffice Impress (`/usr/bin/soffice`); conversion runs offline in a sandbox with a clean
profile and read-only access to the deck and installed fonts. On macOS, ask before running this
command: it opens Microsoft PowerPoint and exports from a temporary copy beside the deck.

The command needs no UI peers. If Bun resolves `@hackersandwizards/brand` from the output root,
slide numbers use its red token; otherwise they use Pillow's named red.
