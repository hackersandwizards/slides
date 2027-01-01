# Deck structure

How to build a deck from the slide types: which slide carries what. The catalog's print page gives each type's when, do and don't.

Set `Presentation.confidential` to a short line to show it at the bottom left of every slide on
screen, in print and PDF, and in PowerPoint. When the slide has logos at the left, the line follows
them. Keep it short enough to fit beside the logos and page counter.

A deck that runs an hour or longer with three or more chapters shows an `agenda` slide before its
first chapter, listing the chapters in order. Each chapter opens with a `transition` slide: its
`headline` is the chapter's agenda item, its `preText` the chapter's position in the agenda, such
as `"3 / 9"`. A break, lunch, a live demo or the thanks is not a chapter. A timetable is an `agenda`
whose items carry a `when` ("09:00"), and so are a pitch's next steps (a due date as `when`, the
owner as `text`, the decision needed as `footer`). A deck whose agenda is a map that returns before
each part (`phased-pills`) keeps that instead.

One or two short statements under a headline are a `statement` slide, never a content slide of
bullets, which leaves the slide empty around them, and `slides-density` fails on such a slide. Three
are one too where they lead up to one line. Three parallel points stay bullets: only the deck's
author can tell the two apart, so the check leaves three alone. The section label is the `kicker`,
the headline the `lines`, the statements that lead up the `subtitle` (one per line) and the one they
lead to the `closing`.

An exercise, a live demo and a debrief are an `activity` slide (`kind`): the steps, watch points or
questions, the exact instruction as `prompt`, and the timebox, mode and outcome in one card. On
screen a countdown stands under the items, set to the first number in `duration` (else 2): a click on the
time starts, pauses and, at zero, restarts it; minus and plus change it by a minute. The speaker
window's frame counts along; paper and PowerPoint draw no timer.

`evolution`, `dual-pill-overview`, `guidance`, `deep-dive-divider`, `overview` and `media` still
render, as a `process` slide with `loop: false`, a `roadmap` whose columns carry `phases`, a
`comparison` with `variant: "guidance"`, a `transition` with `night: true`, a `phased-pills` slide
and a `content` slide with an `image`, `video` or `gallery` block; new slides use those
(`aliasTypes` in `components/slide-components.ts`). A gallery names each picture by its `caption` and sets its `tags` only
for what the pictures share. `deprecated` beside it lists every prop and value a deck
should no longer write, so a consumer's story coverage can skip them.
A chapter divider is a `transition`; one with `night: true` opens a deep-dive part only. Every slide
of a deep-dive part, its night `transition`, a slide whose `sectionTheme` is `deepdive` and a pill map
whose phases are, stands on night (`isDeepDive` in `lib/slide-framing`); nothing else marks the part.

A concept slide whose words claim a mechanism or a relationship in up to four short cards, and
which has no diagram of the engine, may carry a generated marker sketch beside them: the
`image-and-grid` block takes the sketch as its image, marked `sketch: true` so it stands without a
frame, and the cards as its items, words unchanged.
`bun run brand-slide-sketch-prompt` prints the prompt. No other slide gets
a sketch: on a title, agenda, transition, statement, comparison, process, data or closing slide, and
on a concept slide of paragraphs, the slide reads better without one.

## A narrated deck

A deck that speaks sets `say` on each slide the voice explains. An entry is spoken in
one go, so short sentences that belong together sound more natural in one. Each entry is also a line
in the transcript and its words are the captions, so write it as it reads on screen, without markdown.
`notes` stays the speaker's own text. A slide without `say` is left out of the narrated deck, its
audio and its video. `chapter` on a slide names the chapter that opens there; on a slide without
`say`, such as a divider, it opens at the next slide that has one. No slide, printed page or
PowerPoint file draws either field.

Write the first minute for a listener who can leave at any second: a greeting of one short line, a
question from their own work, one concrete case, then who is speaking and what they will know at the
end. Leave out the agenda and the speaker's biography. Lead into each chapter with a spoken line, and
end on the answer to the opening question and one thing to do. Measured blind on one talk by an audio
model playing three kinds of listener, twice each: this form came first in 11 of 12 runs, and a bold
claim as the first sentence came last in all 6 it was in.

The reveal steps of a slide follow its entries: with fewer steps than entries the first one
introduces the slide and each step comes with a later one, so four cards want five entries; with
as many or more they spread evenly over the time the slide is spoken (`revealTimes` in
`@hackersandwizards/slides/lib/narration`).

The deck's `pronunciations` give the voice another reading of a word than the caption shows, whole
words only: `{ MCP: "M C P", "CLAUDE.md": "Claude M D" }`.

[slides-narrate](commands.md#slides-narrate) speaks the sentences and writes the `Narration` file
(`types/slide`); `staleSlides(deck, narration)` in `lib/narration` names the slides whose `say`,
`chapter` or pronunciations have changed since. [slides-video](commands.md#slides-video) films the
deck from that file, and [its page](setup.md#a-narrated-decks-page) plays it live.
