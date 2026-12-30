import type { Browser } from "puppeteer";
import type { NarratedSlide } from "../../types/slide";
import { FRAME_SIZE, fitCaption, setCaption, setNight, styleCaptions } from "./frame";
import { openStage, stageSlide } from "./stage";

const spoken = ({ cues }: NarratedSlide) => cues.map(({ text }) => text).join(" ");

/** Prints the slides as a 4:5 PDF, one page each: the slide with every step open over what is said
 *  on it, the text selectable. */
export async function printCarousel(
  browser: Browser,
  url: string,
  { slides, out }: { slides: NarratedSlide[]; out: string },
): Promise<void> {
  const page = await openStage(browser, url, "4:5");
  await styleCaptions(page, await fitCaption(page, slides.map(spoken)));
  for (const narrated of slides) {
    const { frame, night } = await stageSlide(page, url, {
      slide: narrated.slide,
      format: "4:5",
      revealed: true,
    });
    await setCaption(page, frame, spoken(narrated));
    await setNight(page, frame, night);
  }
  // The entrances have run out.
  await new Promise((resolve) => setTimeout(resolve, 2500));
  await page.emulateMediaType("screen");
  const { width, height } = FRAME_SIZE["4:5"];
  await page.pdf({
    path: out,
    width: `${width}px`,
    height: `${height}px`,
    printBackground: true,
    tagged: true,
  });
}
