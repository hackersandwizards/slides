---
kind: work
status: open
priority: 1
order: 900
owner: Ada
area: software-engineering
evidence: "Chosen by Benedikt on 30.12.2026 after a comparison of three ways to build narrated decks."
---

# Narrated decks: a deck that speaks, as a page, a video and a carousel

Build narration into the engine, so a deck gives a narrated page, a video and a LinkedIn carousel.

1. A slide's spoken sentences (`say`) and the chapter it opens (`chapter`) are deck data.
2. `slides-narrate` speaks them and writes the audio, the timings and the captions; a changed
   sentence is spoken again, the others are not.
3. The narrated deck shows live slides with chapters, transcript, captions, search and a link to a
   second. Its controls are brand's elements (brand's item `work-media-player-elements`).
4. `slides-video` renders the same deck and timings to a video, wide and as 4:5 with captions, and
   the carousel's pages as a PDF.

The voice is a neutral synthetic one for now, English first: the model tried for German was too slow
on the CPU. Left out until someone records their own voice: recording in the browser, and keeping a
live talk's slide times.

Done when a release carries all four, one talk and one training's prework use it in their own
repositories, and its commands are in `docs/commands.md`.
