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
    openRequest: 1,
    locale: "en",
    docs: [doc("a", "회의록", 2), doc("b", "Shopping", 1)],
    activeNoteId: null,
    commands: [{ id: "focus", label: "Toggle focus mode", shortcut: "F8", run: vi.fn() }],
    getTags: vi.fn(() => []),
    onClose: vi.fn(),
    onOpenNote: vi.fn(),
    onCreateNote: vi.fn(),
    onOpenTag: vi.fn(),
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

  it("keeps Tab inside the palette", () => {
    const { input } = renderPalette();
    const event = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    input.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it("takes focus back when asked to open while already open", () => {
    const props = {
      open: true, initialQuery: "", locale: "en" as const, docs: [], activeNoteId: null, commands: [],
      onClose: vi.fn(), onOpenNote: vi.fn(), onCreateNote: vi.fn(), getTags: vi.fn(() => []), onOpenTag: vi.fn(),
    };
    const { rerender } = render(<FluentProvider theme={webLightTheme}><CommandPalette {...props} openRequest={1} /></FluentProvider>);
    const input = screen.getByRole("combobox") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "draft" } });
    input.blur();
    rerender(<FluentProvider theme={webLightTheme}><CommandPalette {...props} openRequest={2} /></FluentProvider>);
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("");
  });

  it("shows a typed title with dollar signs as typed", () => {
    const { input } = renderPalette();
    fireEvent.change(input, { target: { value: "cost $$ and $&" } });
    expect(screen.getByText("Create note “cost $$ and $&”")).toBeTruthy();
  });

  it("loads tags in # mode and opens the chosen tag filter", () => {
    const getTags = vi.fn(() => [{ tag: "project/alpha", label: "Project/Alpha", count: 3 }]);
    const { props, input } = renderPalette({ getTags });
    expect(getTags).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "#pal" } });
    expect(screen.getByRole("option").textContent).toBe("#Project/Alpha3");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(props.onOpenTag).toHaveBeenCalledWith("project/alpha");
  });

  it("selects the first row again on a repeated Ctrl+P with an empty query", () => {
    const { props, input } = renderPalette();
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "p", ctrlKey: true });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(props.onOpenNote).toHaveBeenCalledWith("a");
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
