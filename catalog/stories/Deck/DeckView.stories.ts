import { DeckView } from "../../../components/deck/DeckView";
import { slideCatalog } from "../../../specimen/slide-catalog";
import { partFrame } from "../../state";

export default { component: DeckView };

// The arrow keys move the deck under the story's own path, /<n> after it, which no page serves: a
// reload there finds none. slides-video takes the story's address as this deck's page.
const stories = `${import.meta.env.BASE_URL.replace(/\/$/, "")}/stories/Deck/deck-view`;

export const SpecimenDeck = {
  args: { presentation: slideCatalog, index: 0, basePath: `${stories}/specimen-deck` },
  decorators: [partFrame("DeckView")],
};

/** A deck of one slide, which has no other to come from or go to. */
export const OneSlide = {
  args: {
    presentation: { ...slideCatalog, slides: [slideCatalog.slides[39]] },
    index: 0,
    basePath: `${stories}/one-slide`,
  },
  decorators: [partFrame("DeckView")],
};
