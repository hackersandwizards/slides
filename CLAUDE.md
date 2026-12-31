# CLAUDE.md

The hackers&wizards slide engine as one package, `@hackersandwizards/slides`: the slide components,
the deck types, the slide stylesheet and the PDF renderer. Three repos run it and keep only their
decks, all on Astro: `talks`, `trainer-hub` and `hycle-private` (its decks in `talks/`).

This repo is public on GitHub (`github.com/hackersandwizards/slides`). Consumers install it as a Git dependency pinned to a tag,
`git+https://github.com/hackersandwizards/slides.git#v<version>`, which needs no GitHub access. `"private": true` stays:
nothing is ever published. A release is a lightweight tag `v<version>` (`git tag`, never `-a`) matching `package.json`. Nothing here
writes into another repo.

**Anyone can read this whole repo, its history included.** Nothing goes in that the public may
not see: no customer deck, price, rate, client
term, personal data or secret. Decks live in the consumers, except the fictional specimen deck.

## Layout

`docs/layout.md` says what each folder and module holds, and where a new part, a slide type's own
drawing and a component's CSS go: read it before adding or moving a module.

`components/slide-components.ts` maps slide types to components. Consumers import it through
`@hackersandwizards/slides/lib/slide-components`.

### Import layers

Dependencies point from `catalog` to `scripts` to `components` to `lib` to `types`.
`components`, `lib` and `types` cannot import from `scripts`, `catalog`, `specimen` or `test`.
`lib` cannot import components. `types` may import types from `lib` and `components`.
Scripts cannot import from the catalog. The one exception is `scripts/usage.ts`, which imports
`../catalog/guidance` for `slides-usage`. The scoped regex in `.oxlintrc.json` matches every other
catalog specifier in that file by checking the suffix length and characters.

`exports` in `package.json` is the whole public surface: every component, the `lib/` modules a
consumer imports (the other modules stay internal), `types/slide`, the four stylesheets (`slides.css`, `narrated-deck.css` for the page of a narrated deck, `sources.css`, and `tokens.css`, for a consumer's design-system page, which none imports yet), `scripts/render-pdf`, the specimen deck and its
images, the catalog's `SlideFrame.astro`, and the commands listed in `bin`. Moving or renaming one of them, or adding one, is
a release. Consumers import by those names, `@hackersandwizards/slides/types/slide`, and ship the source: Astro lists
the package in `vite.ssr.noExternal`, each vitest config in
`server.deps.inline`. React, react-dom, motion, lucide-react, recharts, shiki and Tailwind
are optional peers: sites pin them explicitly, and CLI-only consumers need not install them. `pptxgenjs` and `jszip`, which only
`slides-pptx` imports, are optional peers like `puppeteer`: a consumer installs them to run it,
and `fonteditor-core` too for `--embed-fonts`.
`prettier`, which `lib/deck-edit-server` formats an edited deck with, is optional too, as is
`astro`, which only the exported `catalog/SlideFrame.astro` needs, and scaffolding, whose `serve`
only `slides-density --serve` imports. The brand peer is optional so
that bun never looks it up on the public npm registry; a consumer still pins it.

## Commands

- `bun run check` runs `scaffolding check` and prints each step. The shared static checks include
  `colours` (exceptions in `brand-colours.json`) and `copies`. Both run on every `--changed` check.
  Stylelint reads `stylelint.config.js`. The `scaffolding.check` sequence in `package.json` runs
  `check:pins` (scaffolding's `check-pins` floor check, then `scripts/pins.ts`) and `retired` (`brand-retired` over `dist`) together, then `browser-test` (the tests
  in `test/pages/` over the print pages, story pages and `bun run preview`), then `elements`
  (`brand-elements` over the print pages, with `brand-elements.json`). The pre-push
  hook runs it with `--changed`; the hooks are scaffolding's skeleton, listed in
  `.githooks/README.md`.
- `bun run check:markers`, by hand after a brand raise and after a change to how lists are styled,
  outside the gate: `brand-markers` over `frames.html` and every story page at 1920, the stage
  width, and at 1280, with `dist/` served at `--site-at /slides`, since the pages load their assets
  from that base.
- `bun run scaffolding fix` runs `eslint --fix`, then `prettier --write`.
- On macOS, ask before running `slides-render-pptx`: it opens PowerPoint.
- One test file: `bun run test <file>`.
- `bun run mutation` runs Stryker with a 15-minute cap. `stryker.config.mjs` selects the code,
  including the pure functions tested by the property suite. `vitest.mutation.config.ts` selects
  the tests, leaving out the timer-driven sync scenarios, the browser suite and the PPTX integration
  suite. Mutation runs outside the gate and writes `.stryker-reports/mutation.json`.
- `bun run dev` (or `bun run catalog`, which opens it): the catalog at
  `http://127.0.0.1:4335/`, the print page at `/catalog/print/`: dev serves without the `/slides` base.
  `SLIDES_USAGE=<path>[,<path>] bun run dev`, each path a `slides-usage` output read from this
  checkout, puts on every print page entry how many slides of those files use it, summed
  (`catalog/usage.ts`); only `astro dev` reads it, so no build holds a count
  (`test/pages/astro.test.ts`).
- `bun run build`: the catalog to `dist/`, which the Pages workflow (scaffolding's reusable one)
  publishes at `https://hackersandwizards.github.io/slides/`. `bun run preview` serves that build.

## Releasing a change

1. Change the engine here, `bun run check` green, raise `version` in `package.json`, then commit
   and push `main` (`git push origin main`). Only once that push has landed, tag `v<version>` to
   match and push the tag (`git tag v<version> && git push origin v<version>`): a tag pushed with a
   rejected `main` points at a commit `main` never holds.
2. The regression decks are this repo's `specimen/slide-catalog.ts`, which talks shows, and
   trainer-hub's `slide-master`; a new slide type or variant lands in the specimen deck first.

## Behavioral rules

Project rules live in `.claude/rules/*.md` (relative to this file). Files with no YAML frontmatter
are always-on: read and apply them this session. Files with a `paths:` frontmatter list apply only
when reading or editing files matching those globs. Claude loads these natively and excludes the global
`~/.claude/rules` here via `claudeMdExcludes`. Codex and pi must read `.claude/rules/` themselves
and ignore the global set. These project rules supersede it.
