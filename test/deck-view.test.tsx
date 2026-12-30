import { act, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DeckTile } from "../components/deck/DeckTile";
import { DeckView } from "../components/deck/DeckView";
import { slideTitle } from "../lib/slide-utils";
import { slideCatalog } from "../specimen/slide-catalog";

const press = (key: string) =>
  act(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });

function advance() {
  const from = location.pathname;
  for (let i = 0; i < 20 && location.pathname === from; i++) press("ArrowRight");
}

describe("DeckView", () => {
  it("changes slides inside the island, without loading a document", () => {
    history.replaceState(null, "", "/specimen/0");
    render(<DeckView presentation={slideCatalog} index={0} basePath="/specimen" />);
    expect(screen.getByText("Slide Catalog")).toBeInTheDocument();
    advance();
    expect(location.pathname).toBe("/specimen/1");
    expect(screen.queryByText("Slide Catalog")).not.toBeInTheDocument();
  });

  it("follows the browser's back button", async () => {
    history.replaceState(null, "", "/specimen/0");
    render(<DeckView presentation={slideCatalog} index={0} basePath="/specimen" />);
    advance();
    act(() => history.back());
    expect(await screen.findByText("Slide Catalog")).toBeInTheDocument();
  });

  it("keeps the document's title on the slide where asked, and leaves it otherwise", () => {
    history.replaceState(null, "", "/specimen/0");
    document.title = "Talks";
    const { unmount } = render(
      <DeckView presentation={slideCatalog} index={0} basePath="/specimen" />,
    );
    advance();
    expect(document.title).toBe("Talks");
    unmount();
    history.replaceState(null, "", "/specimen/0");
    render(<DeckView presentation={slideCatalog} index={0} basePath="/specimen" documentTitle />);
    advance();
    expect(document.title).toBe(slideTitle(slideCatalog, 1));
  });

  it("keeps where it stands on the root: slide, slides, steps open and to come", () => {
    history.replaceState(null, "", "/stepped/0");
    const slides = [slideCatalog.slides[39], slideCatalog.slides[0]];
    const at = () => document.documentElement.dataset.at;
    render(<DeckView presentation={{ name: "Stepped", slides }} index={0} basePath="/stepped" />);
    expect(at()).toBe("0 2 0 4");
    press("ArrowRight");
    expect(at()).toBe("0 2 1 3");
    press("ArrowRight");
    press("ArrowLeft");
    expect(at()).toBe("0 2 1 3");
    act(() => history.replaceState(null, "", "/stepped/1"));
    act(() => void window.dispatchEvent(new PopStateEvent("popstate")));
    expect(at()).toBe("1 2 0 0");
  });

  it("renders the requested slide on a server without storage", () => {
    vi.stubGlobal("window", undefined);
    vi.stubGlobal("localStorage", undefined);
    vi.stubGlobal("sessionStorage", undefined);
    try {
      expect(
        renderToString(<DeckView presentation={slideCatalog} index={0} basePath="/specimen" />),
      ).toContain("Slide Catalog");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("DeckTile", () => {
  it("opens the deck from the title and prints from a link of its own", () => {
    render(
      <DeckTile
        href="/decks/a/3"
        printHref="/decks/a/print"
        title="A deck"
        blurb="What it is for"
        slideCount={12}
        family={{ label: "Talk", hue: ["var(--color-teal)", "var(--color-teal-night)"] }}
      />,
    );
    expect(screen.getByRole("link", { name: "A deck" })).toHaveAttribute("href", "/decks/a/3");
    expect(screen.getByRole("link", { name: "Print view" })).toHaveAttribute(
      "href",
      "/decks/a/print",
    );
    expect(screen.getByText("Talk")).not.toHaveAttribute("data-tone");
    expect(screen.getByText("12 slides")).toBeInTheDocument();
  });

  it("takes the neutral pill without a hue and leaves out what it is not given", () => {
    const { container } = render(
      <DeckTile href="/x/0" title="Draft" slideCount={3} family={{ label: "Unsorted" }} />,
    );
    expect(screen.getByText("Unsorted")).toHaveAttribute("data-tone", "neutral");
    expect(container.querySelector("p")).toBeNull();
    expect(screen.queryByRole("link", { name: "Print view" })).toBeNull();
  });
});
