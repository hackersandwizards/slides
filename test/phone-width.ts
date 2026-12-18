import { vi } from "vitest";
import { NARROW } from "../lib/stage-fit";

/** A window under 48rem: the engine's narrow query matches. Undone by `vi.restoreAllMocks()`. */
export const phoneWidth = () => {
  const original = window.matchMedia;
  vi.spyOn(window, "matchMedia").mockImplementation((query) =>
    Object.defineProperty(original(query), "matches", { value: query === NARROW }),
  );
};
