import { describe, it, expect, afterEach, vi } from "vitest";
import { useState } from "react";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import { BacklinksPanel } from "./BacklinksPanel";
import { SidePanelTabs } from "./SidePanelTabs";

afterEach(cleanup);

describe("BacklinksPanel", () => {
  it("lists linking notes with their lines and opens one on click", () => {
    const onOpenNote = vi.fn();
    render(
      <FluentProvider theme={webLightTheme}>
        <BacklinksPanel
          editor={null}
          locale="en"
          backlinks={[{ noteId: "a", title: "Weekly", contexts: ["see Plan", "Plan again"] }]}
          heading={<span>Backlinks</span>}
          onClose={vi.fn()}
          onOpenNote={onOpenNote}
        />
      </FluentProvider>,
    );
    expect(screen.getByText("see Plan · Plan again")).toBeTruthy();
    fireEvent.click(screen.getByText("Weekly"));
    expect(onOpenNote).toHaveBeenCalledWith("a");
  });

  it("says so when nothing links here, and closes on Escape", () => {
    const onClose = vi.fn();
    render(
      <FluentProvider theme={webLightTheme}>
        <BacklinksPanel editor={null} locale="en" backlinks={[]} heading={null} onClose={onClose} onOpenNote={vi.fn()} />
      </FluentProvider>,
    );
    fireEvent.keyDown(screen.getByText("No notes link to this note"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("SidePanelTabs", () => {
  it("marks the shown view, counts backlinks, and switches with a click or an arrow key", () => {
    const onTabChange = vi.fn();
    render(<SidePanelTabs tab="outline" locale="en" backlinkCount={3} onTabChange={onTabChange} />);
    const [outline, backlinks] = screen.getAllByRole("tab");
    expect(outline.getAttribute("aria-selected")).toBe("true");
    expect(backlinks.textContent).toBe("Backlinks3");
    fireEvent.click(backlinks);
    fireEvent.keyDown(outline, { key: "ArrowRight" });
    expect(onTabChange.mock.calls).toEqual([["backlinks"], ["backlinks"]]);
  });

  it("moves focus to the new tab when the view switch replaces the strip", async () => {
    function Panel() {
      const [tab, setTab] = useState<"outline" | "backlinks">("outline");
      // Keyed by view, as each panel renders its own strip.
      return <SidePanelTabs key={tab} tab={tab} locale="en" backlinkCount={null} onTabChange={setTab} />;
    }
    render(<Panel />);
    const outline = screen.getByRole("tab", { name: "Table of Contents" });
    outline.focus();
    fireEvent.keyDown(outline, { key: "ArrowRight" });
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(document.activeElement?.getAttribute("data-side-panel-tab")).toBe("backlinks");
  });
});
