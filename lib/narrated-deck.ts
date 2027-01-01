import type { NarratedSlide, Narration, Presentation, Slide } from "../types/slide";
import { markdownless } from "./markdown";
import { staleSlides } from "./narration";
import { deckLang } from "./slide-utils";

export interface NarratedDeckSlide extends NarratedSlide {
  title: string;
  /** The pictures the deck names on it, which the page loads one slide ahead. */
  images: string[];
}

/** What the page of a narrated deck needs of its deck and its narration: `NarratedDeck`'s props. */
export interface NarratedDeckProps {
  name: string;
  lang: "en" | "de";
  /** The deck's path; slide n lives at `${basePath}/${n}`. */
  basePath: string;
  /** The audio's URL. */
  audio: string;
  duration: number;
  slides: NarratedDeckSlide[];
  /** What the card says once the deck has ended. */
  end: { title: string; text: string };
  /** Whether the reader's browser keeps the place, the slides heard, the captions and the speed. */
  remember: boolean;
}

/** What the contents call a slide: its title, its headline or its statement. */
function slideName(slide: Slide, index: number): string {
  const fields = slide as { title?: string; headline?: string; lines?: string[]; line1?: string };
  const name = fields.title ?? fields.headline ?? fields.lines?.join(" ") ?? fields.line1;
  return name ? markdownless(name).replace(/\s+/g, " ") : `Slide ${index + 1}`;
}

/** Every picture a slide names by its address, wherever it stands in the slide. */
function pictures(value: unknown): string[] {
  if (typeof value === "string")
    return /^(\/|https?:)\S+\.(svg|png|jpe?g|webp|avif|gif)(\?\S*)?$/.test(value) ? [value] : [];
  return value && typeof value === "object" ? Object.values(value).flatMap(pictures) : [];
}

/** Joins a deck and its narration into the props of `NarratedDeck`. It runs where the page renders,
 *  so the whole deck stays out of the browser, and warns there, in the dev server's or the build's
 *  output, when the deck now says something else than was spoken (`staleSlides`). */
export function narratedDeck(
  deck: Presentation,
  narration: Narration,
  options: Pick<NarratedDeckProps, "basePath" | "audio"> &
    Partial<Pick<NarratedDeckProps, "end" | "remember">>,
): NarratedDeckProps {
  const stale = staleSlides(deck, narration);
  if (stale.length)
    console.warn(
      `deck "${deck.name}": the spoken text of slides ${stale.map((slide) => slide + 1).join(", ")} (say, pronunciation or chapter) differs from the narration. Run slides-narrate again.`,
    );
  return {
    name: deck.name,
    lang: deckLang(deck),
    duration: narration.duration,
    remember: true,
    end: { title: "That was the deck", text: "Watch it again, or send someone the link." },
    ...options,
    slides: narration.slides.map((spoken) => {
      const slide = deck.slides.at(spoken.slide);
      if (!slide)
        throw new Error(
          `deck "${deck.name}" has no slide ${spoken.slide + 1}, which its narration speaks. Run slides-narrate again.`,
        );
      return {
        ...spoken,
        title: slideName(slide, spoken.slide),
        images: [...new Set(pictures(slide))],
      };
    }),
  };
}
