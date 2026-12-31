# Layout

What each folder and module of the engine holds. The import layers and the public surface: `CLAUDE.md`.

- `components/slides/`: one component per slide type, composed only from the parts in
  `primitives.tsx` and `SlideChrome.tsx` (`SlideCard`, `DisplayHeading`, `NumberTile`,
  `DashedFrame`, `VideoPlayer` and the rest). A part used by a second slide type moves there; a real
  difference is a variant of the part, never a class string of the type's own. What one slide type
  alone draws from those parts sits beside it in a module named for what it draws
  (`ProcessCircle.tsx`, `TimelineVisual.tsx`). `PrintSlide.tsx` is
  the printed page, strip, corner and optional confidentiality line included, and `PrintDeck` the whole deck a consumer's print
  route renders, which the print page renders too. A CSS rule one component owns lives in a `.css`
  beside it, which `slides.css` imports where the rule stands in the cascade, never the component
  itself: trainer-hub's hub pages render components without `slides.css`.
- `components/deck/`: what a deck site draws round the slides, `DeckView` (a deck page's one
  island), `NarratedDeck` (the page of a deck that speaks) and `DeckTile` (one deck on a deck list);
  the list itself stays each site's.
- `components/narrated/`: the parts of `NarratedDeck`: the seek bar, the controls and the two lists,
  each built from brand's elements alone.
- `components/ui/`: effects and `image.tsx`, the engine's image.
- `lib/`: hooks, navigation, presenter sync, the edit mode, themes and section styles.
  `lib/brand-logos.ts` is the h&w marks as `?url` imports of brand's exports, which `Image` draws
  for the root paths a deck names them by (`HW_LOGO`, `/hw-lockup.svg`), and their sizes from brand's
  `logos.json`.
  The engine draws a plain `<img>` and moves with `history` inside one island, as every consumer,
  all on Astro, needs.
  `lib/deck-edit-mode.tsx` is the edit mode, which a tab opened with `?edit` starts with E,
  `lib/deck-edit-field.ts` its text field over the slide, `lib/deck-edit-client.ts` its requests,
  `lib/deck-edit.ts` its file logic, `lib/deck-edit-server.ts` its write endpoint
  as one Node request handler, which each consumer mounts on its dev server with its own map from
  deck path to file. `lib/vite.ts` is a consumer's Vite `optimizeDeps`, read from the engine's
  imports.
  `lib/narration.ts` is what a narrated deck computes from its `say` and its `Narration` file: the
  script the commands speak and draw, chapters, the slide and caption at a time, WebVTT, the times of
  the reveal steps, the parts a long caption is split into and the slides whose spoken text the narration no longer holds.
  `lib/narrated-deck.ts` joins the two into `NarratedDeck`'s props where the page renders,
  `lib/narrated-player.ts` is that page's clock and state, `lib/narrated-frame.ts` moves the deck in
  its frame along, and `lib/narrated-text.ts` writes its times and reads its keys.
- `types/slide.ts`: the slide types and content blocks a deck may use. `types/url-imports.d.ts`
  declares the `?url` imports for a consumer's own typecheck.
- `styles/tokens.css`: the slide's roles, each a `var()` over brand: it imports the brand tokens,
  brand's `stage.css` (the slide scale, the type table, measures, spacing, rules and marks, every
  literal a slide draws) and `night.css` (night on `data-hw-night`, which a night deck's frame and a
  deep-dive slide's shell carry), and derives the type steps and colours from them; the README
  names the brand version a consumer pins.
  `styles/slides.css` imports Tailwind and `tokens.css` and names tokens only, as do the components;
  `test/tokens.test.ts` fails on a raw length or colour anywhere else. `slides.css` imports the brand list marker (`marker.css`) from `@hackersandwizards/brand`
  through the package, never a sibling path, the brand elements a slide draws, one
  `elements/<name>.css` each (`test/brand-elements.test.ts` holds the list to the classes
  `components/` and `lib/` use; the print page links the few only it draws), and its
  text base (`text-base.css`: heading faces and weights, balanced headings, pretty paragraphs)
  and sets their stage scale's settings the engine owns a token for; `SlideShell` puts
  `data-hw-scale="stage"` (and `data-theme="dark"` on night) on every slide. A part that draws a
  brand element renders its `hw-*` class and changes it only through the element's `--hw-*`
  settings (a card's padding is a `card-pad-*` utility); what the brand has no rule for is an
  exception in `brand-elements.json` with its reason. `slides.css` names its own
  `components/` and `lib/` as Tailwind sources, since Tailwind never scans `node_modules`.
  `styles/sources.css` names the same sources for a consumer stylesheet that renders the
  components without importing `slides.css`. `scaffolding.styles` in `package.json` lists both, so a
  consumer's `check-coupling` lets them through.
- `styles/narrated-deck.css`: the page round a narrated deck, which loads no `slides.css`: brand's
  tokens, faces and the elements its player draws, and the scale of the deck's frame.
- `scripts/render-pdf.ts`: prints a deck's print route to a PDF; each consumer's `export-pdf.ts`
  resolves deck, URL and file name and calls it.
- `scripts/pins.ts`, `density.ts`, `usage.ts`, `render-pptx.ts` and `render-pptx-preview.sh`: the commands in `bin`,
  whose behaviour `docs/commands.md` owns. `slides-density --site` serves through
  `scripts/serve-dir.ts`, which the page tests use too; the engine's own regression decks are
  covered where talks runs it over the specimen deck. `slides-usage` counts per anchor of
  `catalog/guidance.ts` and the consumer publishes it: the public engine reads no client deck; its lint of fields that change nothing drawn is
  `ignoredFields`, proven by `test/ignored-fields.test.tsx`.
  `scripts/render-pptx.ts` runs `slides-pptx` through `scripts/pptx/deck.ts`, with `sheet.ts` drawing
  through pptxgenjs and `finish.ts` updating the package with JSZip.
  In `scripts/pptx/`, `slides.ts` and `blocks.ts` dispatch to `slides/` and `blocks/`, and
  `look.ts` measures layouts with `fit.ts` and `lines.ts` using metrics from `faces.ts`.
  `scripts/pptx/overflow.ts` finds text past its box, which `--strict` fails on.
  `scripts/pptx/embed-fonts.ts` embeds the faces under `--embed-fonts`.
  Its lengths and sizes are measured off the print route at 1920x1080.
  `scripts/render-pptx-preview.sh` runs `slides-render-pptx` through offline LibreOffice Impress
  on Linux or PowerPoint on macOS (ask before opening it), and `render-pptx-sheet.py` assembles
  the PNG contact sheets.
- `scripts/narrate.ts` is `slides-narrate`: `narrated/speech.ts` keeps the model and the clips and runs
  audio.cpp, which speaks with Qwen3-TTS in the voice of `narrated/voice.wav`, `narrated/timeline.ts` lays the
  clips and reads the times off them. `slides-narrate` and `slides-video` share `narrated/command.ts`,
  which ends whatever a run started and names its files once they are whole, `narrated/tool.ts`, which
  runs them and `ffmpeg`, and `narrated/input.ts`, which checks the deck and the `Narration`.
- `scripts/video.ts` is `slides-video`: `narrated/clip.ts` reads the command line,
  `narrated/stage.ts` opens the deck's page and moves it to a slide, read off the `data-at` that
  `DeckView` keeps on the page's root, `narrated/clock.js` stops the page's time and moves it, and
  `narrated/record.ts` takes the frames. `narrated/frame.ts` and `frame.css` draw the 4:5 frame, for
  the video and for `narrated/carousel.ts`, which prints the PDF. `test/pages/video.test.ts` films
  the specimen deck in the catalog's `DeckView` story.
- `specimen/`: `slide-catalog.ts` assembles the specimen deck from `slides/`, every slide type and
  variant with fictional content. `images.ts` imports the images in `specimen/slide-catalog/` as
  `?url` like brand's logos, so a consumer's bundler serves them and `specimenImages` names them.
  `test/specimen-coverage.test.ts` fails on a slide type, content block or variant it does not show.
- `catalog/`: the catalog (decision repo-uniformity-plan, hub-max), one Astro app in scaffolding's
  catalog shell (`catalog({...})` in `catalog/astro.config.ts`), never shipped but for
  `guidance.ts`, which `slides-usage` reads, and `SlideFrame.astro`, the story frame a consumer's catalog takes too, which imports its own page
  size and card and below 40rem offers the slide enlarged across the turned phone: Astrobook, `@astrojs/react`
  and scaffolding are dev dependencies, outside `files` and `exports`. Its base is
  the Pages path `/slides`, so the gate reads the build that ships. The catalog's `css` is brand's
  tokens, `homeCss` adds its faces and elements, `dashboardCss` its faces and focus ring; each state hands
  `slides.css` to `SlideFrame` as a `?url`, linked on the slide's page alone. It carries two kinds of page:
  - The stories: `stories/Types/` a story file per slide type, each specimen slide of the type a
    state (`state.ts`), drawn by `StorySlide.tsx` as its deck shows it, strip, corner mark,
    page counter and optional confidentiality line included, and entering as a slide reached from the one before; `stories/Parts/`
    one per part, drawing its sheet of variants from `parts.ts`; `stories/Deck/` one per
    component of `components/deck/`. `test/catalog-stories.test.ts` fails on a type, part or
    deck component without its story, and on a specimen slide of a type other than an alias without its state. `Home.astro` renders the shell's home with the foundations.
  - The print pages, `pages/catalog/print/` over `print.ts`, `print-parts.ts`, `print-elements.ts`, `print-inline.ts` and `print-stylesheet.ts`: `index.html`, a Parts section (every
    part of `primitives.tsx` and `SlideChrome.tsx`, and the chart's `AxisTick`, in each variant, with the slide types using it),
    the Shared elements section (each brand element the slides use as a tile, each exception with
    its reason), then the catalogue in print mode: one slide per slide type (anchored by its name,
    which the brand kit links), per further variant and per content block, each under one or two of
    the 13 communication jobs with its when, do and don't from `catalog/guidance.ts`, with a search
    over all (a trend or bar tile frames its story page, since recharts draws no static plot); `frames.html`, every frame inline, since
    `brand-elements` reads no frame; and `build/slides.css`, compiled by Tailwind. The build copies
    each brand file the pages link to `dist/brand/` under its export name, and the pages name the
    deck's images by the bundler's files relative to them, so `brand-elements` reads them from `dist/` as files, with no server. The page tests
    (`test/pages/`) read them as files too, or through `test/pages/serve-dist.ts`, which serves `dist/`
    under the `/slides` base the story pages load their assets from.
  - The routes `/slides/specimen/` and `/slides/design-system/` forward old links, anchor kept, to the
    print page and the catalog.
- `docs/`: what a consumer reads beside the README: `setup.md`, `commands.md` and
  `deck-structure.md`; this file for whoever changes the engine; `agent-work/` holds dated reports.
- `test/`: the engine's unit tests.
