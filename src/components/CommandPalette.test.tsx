import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import { CommandPalette, type CommandPaletteProps } from "./CommandPalette";
import type { NoteDoc } from "../utils/noteTypes";

afterEach(cleanup);

function doc(id: string, fileName: string, updatedAt: number): NoteDoc {
  return { id, fileName, filePath: `${id}.md`, isDirty: false, content: "", createdAt: 0, updatedAt };
}

function renderPalette(overrides: Partial<CommandPaletteProps> = {}) {
  const props: CommandPaletteProps = {
    open: true,
    initialQuery: "",
    locale: "en",
    docs: [doc("a", "회의록", 2), doc("b", "Shopping", 1)],
    activeNoteId: null,
    commands: [{ id: "focus", label: "Toggle focus mode", shortcut: "F8", run: vi.fn() }],
    onClose: vi.fn(),
    onOpenNote: vi.fn(),
    onCreateNote: vi.fn(),
    ...overrides,
  };
  render(
    <FluentProvider theme={webLightTheme}>
      <CommandPalette {...props} />
    </FluentProvider>,
  );
  return { props, input: screen.getByRole("combobox") as HTMLInputElement };
}

describe("CommandPalette", () => {
  it("opens the chosen note on Enter and closes", () => {
    const { props, input } = renderPalette();
    fireEvent.change(input, { target: { value: "ㅎㅇ" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(props.onOpenNote).toHaveBeenCalledWith("a");
  });

  it("moves the selection with the arrow keys", () => {
    const { props, input } = renderPalette();
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(props.onOpenNote).toHaveBeenCalledWith("b");
  });

  it("leaves Enter to an open IME composition", () => {
    const { props, input } = renderPalette();
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    expect(props.onOpenNote).not.toHaveBeenCalled();
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it("creates a note whose title nothing matches", () => {
    const { props, input } = renderPalette();
    fireEvent.change(input, { target: { value: "Groceries 2027" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(props.onCreateNote).toHaveBeenCalledWith("Groceries 2027");
  });

  it("runs a command in > mode and shows its shortcut", () => {
    const { props, input } = renderPalette({ initialQuery: ">" });
    expect(screen.getByText("F8")).toBeTruthy();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(props.commands[0].run).toHaveBeenCalledTimes(1);
  });

  it("closes on Escape without letting the window handler see it", () => {
    const windowHandler = vi.fn();
    window.addEventListener("keydown", windowHandler);
    try {
      const { props, input } = renderPalette();
      fireEvent.keyDown(input, { key: "Escape" });
      expect(props.onClose).toHaveBeenCalledTimes(1);
      expect(windowHandler).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("keydown", windowHandler);
    }
  });
});
