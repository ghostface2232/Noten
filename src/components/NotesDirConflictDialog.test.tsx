import { describe, it, expect, afterEach, beforeAll, vi } from "vitest";
import { useState } from "react";
import { render, screen, cleanup, act, fireEvent } from "@testing-library/react";
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import { NotesDirConflictDialog, type NotesDirConflict, type NotesDirConflictChoice } from "./NotesDirConflictDialog";

beforeAll(() => {
  // jsdom has no layout, and tabster skips elements without an offsetParent,
  // so without this Fluent would focus the surface and hide the bug.
  Object.defineProperty(HTMLElement.prototype, "offsetParent", { get() { return document.body; }, configurable: true });
});

afterEach(cleanup);

function Harness({ onChoose }: { onChoose: (choice: NotesDirConflictChoice) => void }) {
  const [conflict, setConflict] = useState<NotesDirConflict | null>(null);
  return (
    <FluentProvider theme={webLightTheme}>
      <button onClick={() => setConflict({ path: "D:/Notes", allowUseSelectedOnly: true })}>Open</button>
      <NotesDirConflictDialog
        conflict={conflict}
        locale="en"
        isDarkMode={false}
        onChoose={(choice) => { onChoose(choice); setConflict(null); }}
      />
    </FluentProvider>
  );
}

describe("NotesDirConflictDialog", () => {
  it("opens with focus on Cancel, so a stray Enter does not replace the selected folder", async () => {
    const onChoose = vi.fn();
    render(<Harness onChoose={onChoose} />);
    await act(async () => { fireEvent.click(screen.getByText("Open")); });

    const cancel = screen.getByRole("button", { name: "Cancel" });
    expect(document.activeElement).toBe(cancel);

    fireEvent.click(document.activeElement as HTMLElement);
    expect(onChoose).toHaveBeenCalledWith(null);
  });
});
