/** What `slides-narrate` writes beside the audio: when each slide shows and each sentence is
 *  spoken. Every time is in seconds from the start of the audio. */
export interface Narration {
  /** The audio's URL, relative to this file. */
  audio: string;
  duration: number;
  voice: string;
  /** The spoken slides in deck order; a slide without `say` is left out. */
  slides: NarratedSlide[];
}

export interface NarratedSlide {
  /** The slide's index in the deck, from 0, as its URL counts it. */
  slide: number;
  /** The chapter that opens here: the slide's own, or that of an unspoken slide just before it. */
  chapter?: string;
  start: number;
  /** Where the next spoken slide starts, the pause between the two included. */
  end: number;
  cues: NarrationCue[];
}

export interface NarrationCue {
  at: number;
  dur: number;
  /** The sentence as the deck's `say` writes it: the caption and the transcript line. */
  text: string;
  /** What the voice was given, where the deck's `pronunciations` change the text. */
  spoken?: string;
}
