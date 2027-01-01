# @hackersandwizards/slides

The hackers&wizards slide engine: every slide type as a React component, the deck types, the slide
stylesheet, and the PDF and PowerPoint export. Three Astro sites install it and keep only their
decks: `talks`, `trainer-hub` and `hycle-private`. The colours, faces and logos it draws come from
[`@hackersandwizards/brand`](https://github.com/hackersandwizards/brand).

| You want                                 | Go to                                                                                            |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------ |
| to see every slide type and its variants | [the catalog](https://hackersandwizards.github.io/slides/)                                       |
| the slide type that fits what you say    | [when, do and don't per type](https://hackersandwizards.github.io/slides/catalog/print/#catalog) |
| to export a deck as PowerPoint           | [slides-pptx](docs/commands.md#slides-pptx)                                                      |
| to preview a PowerPoint file             | [slides-render-pptx](docs/commands.md#slides-render-pptx)                                        |
| to plan a deck: agenda, chapters, slides | [Deck structure](docs/deck-structure.md)                                                         |
| to add the engine to an Astro site       | [Install](#install) and [Use](#use)                                                              |
| to check decks in your gate              | [Commands](#commands)                                                                            |
| to change the engine                     | [Work on the package](#work-on-the-package)                                                      |

## Install

Pin the newest tag, with brand beside it:

```json
"@hackersandwizards/slides": "git+https://github.com/hackersandwizards/slides.git#v<version>",
"@hackersandwizards/brand": "git+https://github.com/hackersandwizards/brand.git#v<version>"
```

The engine needs `@hackersandwizards/brand` v2.35.0 or later. Both repositories are public, so Bun
fetches them without GitHub access. `git ls-remote --tags <repository URL>` lists the tags.

For an Astro site, use Bun 1.3 or later, Astro with `@astrojs/react`, and Tailwind 4 with
`@tailwindcss/vite`. Pin the UI peers explicitly: React 19 with `react-dom`, motion, lucide-react,
recharts, shiki and `tailwindcss`. `renderPdf`, `slides-density` and `slides-video` need `puppeteer`; `slides-pptx`
needs `pptxgenjs` and `jszip`.

For `slides-render-pptx` alone, install only the slides package and the
[renderer tools](docs/commands.md#slides-render-pptx). The UI peers and brand are optional.

## Use

The package ships TypeScript source: an Astro site lists it in `vite.ssr.noExternal` and sets
`vite.optimizeDeps` to `slidesOptimizeDeps()` from `lib/vite`. A deck is a `Presentation` from
`types/slide`. A deck page imports `styles/slides.css` and renders `DeckView` from
`components/deck/DeckView`; a print route renders `PrintDeck` from `components/slides/PrintSlide`.
Each path is under `@hackersandwizards/slides/`. A working config, deck, deck page and print route:
[docs/setup.md](docs/setup.md#a-first-deck), with every import.

## Commands

- `slides-pins`: fails when `package.json` pins no brand, or one below the minimum.
- `slides-density`: fails on a slide shrunk below 0.8 to fit, one a statement should carry, or one
  the fit guard never fitted.
- `slides-usage`: counts a deck's slides per slide type, variant and block, and lints the decks.
- `slides-narrate`: speaks a deck's `say` in DashScope or locally and writes the audio, times and captions.
- `slides-video`: films a narrated deck, wide or 4:5 with captions, or prints it as a 4:5 carousel PDF.
- `slides-pptx`: writes a deck as a native PowerPoint file in the h&w design.
- `slides-render-pptx`: previews an existing PowerPoint file as a PDF, PNGs and contact sheets.
  Linux uses offline LibreOffice Impress via `bwrap`. On macOS, ask before running it: it opens PowerPoint.

A consumer's gate runs `slides-pins` and `slides-density` after its build. Every command except
`slides-pins` offers `--help`; see [docs/commands.md](docs/commands.md). To print a web deck to PDF
instead, call `renderPdf` from `scripts/render-pdf`.

## Documentation

- [Set up a consumer](docs/setup.md): a first deck, what the engine takes from brand, every import.
- [Commands](docs/commands.md): what each command checks and writes, with its flags.
- [Deck structure](docs/deck-structure.md): which slide carries what in a deck.

## Work on the package

- `bun install`: also points the git hooks at `.githooks/`.
- `bun run dev`: the catalog at `http://127.0.0.1:4335/`.
- `SLIDES_USAGE=<path>[,<path>] bun run dev`: the same, with the print page at `/catalog/print/`
  showing per entry how many slides use it. Each path is a file `slides-usage --out` wrote.
- `bun run check`: the full gate, including the catalog build and browser suite. Needs Poppler, for its `pdftotext`.
- `bun run scaffolding-explore` runs 512 cases per property with a fresh seed. Pass `--seed <seed>` to replay.
- `bun run mutation`: the Stryker suite with a 15-minute cap.
- `bun run build`: the catalog to `dist/`, as GitHub Pages publishes it.

A release raises `version`, pushes `main` and then tags `v<version>`. The rules for a change, the
layout, the gate and the release order: [CLAUDE.md](CLAUDE.md).

## Maintainer and licence

Benedikt Stemmildt maintains it. The repository is public, its history included, so nothing goes
in that the public may not see. Vulnerabilities: [SECURITY.md](SECURITY.md). Licence: PolyForm
Strict 1.0.0 with a permission for trainers h&w commissions, [LICENSE](LICENSE).
