import { NarratedDeck } from "../../../components/deck/NarratedDeck";
import { narratedDeck } from "../../../lib/narrated-deck";
import { slideCatalog } from "../../../specimen/slide-catalog";
import narratedCss from "../../../styles/narrated-deck.css?url";
import { NARRATED } from "../../narration";
import audio from "../../narration/narration.m4a?url";
import narration from "../../narration/narration.json";
import SlideFrame from "../../SlideFrame.astro";

export default { component: NarratedDeck };

// The narration is what slides-narrate wrote of the specimen deck.
export const SpecimenDeck = {
  args: import.meta.env.SSR
    ? narratedDeck(slideCatalog, narration, { basePath: NARRATED, audio })
    : undefined,
  decorators: [
    { component: SlideFrame, props: { component: "NarratedDeck", part: true, css: narratedCss } },
  ],
};
