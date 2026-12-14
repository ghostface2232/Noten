import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import type { RefObject } from "react";
import type { TiptapEditorHandle } from "../components/TiptapEditor";
import { useKeyboardShortcuts, type UseKeyboardShortcutsParams } from "./useKeyboardShortcuts";
import { openNewWindow } from "../utils/newWindow";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => {}) }));
vi.mock("../utils/newWindow", () => ({ openNewWindow: vi.fn() }));

const focusSpy = vi.fn();

function makeParams(): UseKeyboardShortcutsParams {
  const tiptapRef = {
    current: { getEditor: () => ({ commands: { focus: focusSpy } }) },
  } as unknown as RefObject<TiptapEditorHandle | null>;
  return {
    tiptapRef,
    docSearchOpen: false,
    docGoToLineOpen: false,
    setDocSearchOpen: vi.fn(),
    setDocSearchReplace: vi.fn(),
    setDocGoToLineOpen: vi.fn(),
    onFocusDocSearch: vi.fn(),
    onNewNote: vi.fn(async () => {}),
    onImportFile: vi.fn(),
    onToggleOutline: vi.fn(),
    onToggleFocusMode: vi.fn(),
    onOpenPalette: vi.fn(),
  };
}

/** Dispatch a keydown from `target` and report whether the default was blocked. */
function press(target: Element, init: KeyboardEventInit): boolean {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event.defaultPrevented;
}

const pressCtrlR = (target: Element) => press(target, { key: "r", ctrlKey: true });

let editorEl: HTMLElement;
let inputEl: HTMLInputElement;
let editableEl: HTMLElement;
let plainEl: HTMLElement;

beforeEach(() => {
  vi.clearAllMocks();
  document.documentElement.dataset.sidebarActive = "";

  editorEl = document.createElement("div");
  editorEl.className = "ProseMirror";
  const editorChild = document.createElement("p");
  editorEl.appendChild(editorChild);

  inputEl = document.createElement("input");

  editableEl = document.createElement("div");
  editableEl.setAttribute("contenteditable", "true");

  plainEl = document.createElement("div");

  document.body.append(editorEl, inputEl, editableEl, plainEl);
});

afterEach(() => {
  editorEl.remove();
  inputEl.remove();
  editableEl.remove();
  plainEl.remove();
  document.documentElement.dataset.sidebarActive = "";
});

describe("useKeyboardShortcuts — Ctrl+R / WebView reload guard", () => {
  it("blocks Ctrl+R (no reload) when the sidebar is not active", () => {
    renderHook(() => useKeyboardShortcuts(makeParams()));
    expect(pressCtrlR(plainEl)).toBe(true);
  });

  // The sidebar's rename runs from its own listener either way. Letting
  // Ctrl+R through whenever the sidebar was active reloaded the WebView when
  // the sidebar then ignored the key (e.g. a group rename with no input).
  it("blocks Ctrl+R even when the sidebar is active and focus is outside any text-entry region", () => {
    document.documentElement.dataset.sidebarActive = "1";
    renderHook(() => useKeyboardShortcuts(makeParams()));
    expect(pressCtrlR(plainEl)).toBe(true);
  });

  it("blocks Ctrl+R when the sidebar flag is stale but focus is now inside the editor (Tab-after-click)", () => {
    document.documentElement.dataset.sidebarActive = "1";
    renderHook(() => useKeyboardShortcuts(makeParams()));
    // Target inside .ProseMirror — the stale flag must not let the reload through.
    const editorChild = editorEl.querySelector("p")!;
    expect(pressCtrlR(editorChild)).toBe(true);
  });

  it("blocks Ctrl+R when the sidebar flag is set but focus is in a text input (e.g. rename field)", () => {
    document.documentElement.dataset.sidebarActive = "1";
    renderHook(() => useKeyboardShortcuts(makeParams()));
    expect(pressCtrlR(inputEl)).toBe(true);
  });

  it("blocks Ctrl+R when the sidebar flag is set but focus is in any contentEditable host", () => {
    document.documentElement.dataset.sidebarActive = "1";
    renderHook(() => useKeyboardShortcuts(makeParams()));
    // A contentEditable that is NOT the .ProseMirror editor: the sidebar
    // handler would bail on it, so this layer must block the reload.
    expect(pressCtrlR(editableEl)).toBe(true);
  });

  it("always blocks Ctrl+Shift+R (hard reload) even when the sidebar is active", () => {
    document.documentElement.dataset.sidebarActive = "1";
    renderHook(() => useKeyboardShortcuts(makeParams()));
    expect(press(plainEl, { key: "r", ctrlKey: true, shiftKey: true })).toBe(true);
  });
});

describe("useKeyboardShortcuts — Tab is not hijacked (keyboard navigation)", () => {
  it("lets Tab through from app chrome so focus can leave the editor (WCAG 2.1.1/2.1.2)", () => {
    renderHook(() => useKeyboardShortcuts(makeParams()));
    expect(press(plainEl, { key: "Tab" })).toBe(false);
    expect(focusSpy).not.toHaveBeenCalled();
  });

  it("lets Tab through from a text input (e.g. find bar Find→Replace)", () => {
    renderHook(() => useKeyboardShortcuts(makeParams()));
    expect(press(inputEl, { key: "Tab" })).toBe(false);
    expect(focusSpy).not.toHaveBeenCalled();
  });

  it("lets Shift+Tab through from app chrome", () => {
    renderHook(() => useKeyboardShortcuts(makeParams()));
    expect(press(plainEl, { key: "Tab", shiftKey: true })).toBe(false);
  });

  it("does not force focus into the editor on a Tab from inside the editor", () => {
    renderHook(() => useKeyboardShortcuts(makeParams()));
    const editorChild = editorEl.querySelector("p")!;
    // ProseMirror handles list/indent Tab itself; this hook must not intervene.
    expect(press(editorChild, { key: "Tab" })).toBe(false);
    expect(focusSpy).not.toHaveBeenCalled();
  });
});

describe("useKeyboardShortcuts — v0.3.0 toggles (Ctrl+Shift+O, F8)", () => {
  let dialogChild: HTMLElement;

  beforeEach(() => {
    const dialogEl = document.createElement("div");
    dialogEl.setAttribute("role", "dialog");
    dialogChild = document.createElement("button");
    dialogEl.appendChild(dialogChild);
    document.body.appendChild(dialogEl);
  });

  afterEach(() => {
    dialogChild.parentElement?.remove();
  });

  it("Ctrl+Shift+O toggles the outline panel and does NOT fall through to the Ctrl+O import handler", () => {
    const params = makeParams();
    renderHook(() => useKeyboardShortcuts(params));
    expect(press(plainEl, { key: "o", ctrlKey: true, shiftKey: true })).toBe(true);
    expect(params.onToggleOutline).toHaveBeenCalledTimes(1);
    expect(params.onImportFile).not.toHaveBeenCalled();
  });

  it("Ctrl+O still opens the import dialog, not the outline panel", () => {
    const params = makeParams();
    renderHook(() => useKeyboardShortcuts(params));
    expect(press(plainEl, { key: "o", ctrlKey: true })).toBe(true);
    expect(params.onImportFile).toHaveBeenCalledTimes(1);
    expect(params.onToggleOutline).not.toHaveBeenCalled();
  });

  it("F8 toggles focus mode globally — from app chrome and from inside the editor", () => {
    const params = makeParams();
    renderHook(() => useKeyboardShortcuts(params));
    expect(press(plainEl, { key: "F8" })).toBe(true);
    expect(press(editorEl.querySelector("p")!, { key: "F8" })).toBe(true);
    expect(params.onToggleFocusMode).toHaveBeenCalledTimes(2);
  });

  it("ignores F8 while focus is inside an open dialog (e.g. Settings modal)", () => {
    const params = makeParams();
    renderHook(() => useKeyboardShortcuts(params));
    expect(press(dialogChild, { key: "F8" })).toBe(false);
    expect(params.onToggleFocusMode).not.toHaveBeenCalled();
  });

  it("ignores Ctrl+Shift+O while focus is inside an open dialog (e.g. Settings modal)", () => {
    const params = makeParams();
    renderHook(() => useKeyboardShortcuts(params));
    expect(press(dialogChild, { key: "o", ctrlKey: true, shiftKey: true })).toBe(false);
    expect(params.onToggleOutline).not.toHaveBeenCalled();
    expect(params.onImportFile).not.toHaveBeenCalled();
  });

  it("only bare F8 toggles focus mode — Ctrl/Meta/Shift/Alt+F8 do nothing", () => {
    const params = makeParams();
    renderHook(() => useKeyboardShortcuts(params));
    expect(press(plainEl, { key: "F8", ctrlKey: true })).toBe(false);
    expect(press(plainEl, { key: "F8", metaKey: true })).toBe(false);
    expect(press(plainEl, { key: "F8", shiftKey: true })).toBe(false);
    expect(press(plainEl, { key: "F8", altKey: true })).toBe(false);
    expect(params.onToggleFocusMode).not.toHaveBeenCalled();
  });

  it("does not fire Ctrl+O / Ctrl+Shift+O actions when Alt is also held — the chord falls through", () => {
    const params = makeParams();
    renderHook(() => useKeyboardShortcuts(params));
    expect(press(plainEl, { key: "o", ctrlKey: true, altKey: true })).toBe(false);
    expect(press(plainEl, { key: "o", ctrlKey: true, shiftKey: true, altKey: true })).toBe(false);
    expect(params.onImportFile).not.toHaveBeenCalled();
    expect(params.onToggleOutline).not.toHaveBeenCalled();
  });

  it("does not fire Ctrl+N / Ctrl+Shift+N / Ctrl+F actions when Alt is also held — the chord falls through", () => {
    const params = makeParams();
    renderHook(() => useKeyboardShortcuts(params));
    expect(press(plainEl, { key: "n", ctrlKey: true, altKey: true })).toBe(false);
    expect(press(plainEl, { key: "n", ctrlKey: true, shiftKey: true, altKey: true })).toBe(false);
    expect(press(plainEl, { key: "f", ctrlKey: true, altKey: true })).toBe(false);
    expect(params.onNewNote).not.toHaveBeenCalled();
    expect(openNewWindow).not.toHaveBeenCalled();
    expect(params.setDocSearchOpen).not.toHaveBeenCalled();
  });

  it("does not fire Ctrl+H / Ctrl+G / Ctrl+Shift+X actions when Alt is also held — the chord falls through", () => {
    const params = makeParams();
    renderHook(() => useKeyboardShortcuts(params));
    expect(press(plainEl, { key: "h", ctrlKey: true, altKey: true })).toBe(false);
    expect(press(plainEl, { key: "g", ctrlKey: true, altKey: true })).toBe(false);
    expect(
      press(editorEl.querySelector("p")!, { key: "x", ctrlKey: true, shiftKey: true, altKey: true }),
    ).toBe(false);
    expect(params.setDocSearchReplace).not.toHaveBeenCalled();
    expect(params.setDocGoToLineOpen).not.toHaveBeenCalled();
  });

  it("opens the palette on Ctrl+P (notes) and Ctrl+Shift+P (commands), blocking print", () => {
    const params = makeParams();
    renderHook(() => useKeyboardShortcuts(params));
    expect(press(editorEl.querySelector("p")!, { key: "p", ctrlKey: true })).toBe(true);
    expect(press(plainEl, { key: "P", ctrlKey: true, shiftKey: true })).toBe(true);
    expect(params.onOpenPalette).toHaveBeenNthCalledWith(1, "notes");
    expect(params.onOpenPalette).toHaveBeenNthCalledWith(2, "commands");
  });

  it("keeps Ctrl+P blocked but closed to the palette inside a dialog", () => {
    const params = makeParams();
    renderHook(() => useKeyboardShortcuts(params));
    expect(press(dialogChild, { key: "p", ctrlKey: true })).toBe(true);
    expect(params.onOpenPalette).not.toHaveBeenCalled();
  });

  it("lets no app shortcut act behind the open palette, while still blocking WebView keys", () => {
    const params = makeParams();
    renderHook(() => useKeyboardShortcuts(params));
    const palette = document.createElement("div");
    palette.setAttribute("data-command-palette", "");
    const field = document.createElement("input");
    palette.appendChild(field);
    document.body.appendChild(palette);
    try {
      expect(press(field, { key: "n", ctrlKey: true })).toBe(false);
      expect(press(field, { key: "f", ctrlKey: true })).toBe(false);
      expect(press(field, { key: "F8" })).toBe(false);
      expect(press(field, { key: "F5" })).toBe(true);
      expect(press(field, { key: "s", ctrlKey: true })).toBe(true);
      expect(press(field, { key: "=", ctrlKey: true })).toBe(true);
      expect(press(field, { key: "ArrowLeft", altKey: true })).toBe(true);
      expect(params.onNewNote).not.toHaveBeenCalled();
      expect(params.setDocSearchOpen).not.toHaveBeenCalled();
      expect(params.onToggleFocusMode).not.toHaveBeenCalled();
    } finally {
      palette.remove();
    }
  });
});

describe("useKeyboardShortcuts — Ctrl+F", () => {
  it("opens the find bar when it is closed", () => {
    const params = makeParams();
    renderHook(() => useKeyboardShortcuts(params));
    expect(press(editorEl, { key: "f", ctrlKey: true })).toBe(true);
    expect(params.setDocSearchOpen).toHaveBeenCalledWith(true);
    expect(params.onFocusDocSearch).not.toHaveBeenCalled();
  });

  it("returns focus to the open find bar instead of closing it", () => {
    // After clicking into the editor this is the discoverable way back into
    // the bar's input; closing would discard the query.
    const params = { ...makeParams(), docSearchOpen: true };
    renderHook(() => useKeyboardShortcuts(params));
    expect(press(editorEl, { key: "f", ctrlKey: true })).toBe(true);
    expect(params.onFocusDocSearch).toHaveBeenCalledTimes(1);
    expect(params.onFocusDocSearch).toHaveBeenCalledWith("find");
    expect(params.setDocSearchOpen).not.toHaveBeenCalled();
    expect(params.setDocSearchReplace).not.toHaveBeenCalled();
  });
});

describe("useKeyboardShortcuts — Ctrl+H", () => {
  it("opens the find bar with the replace row when it is closed", () => {
    const params = makeParams();
    renderHook(() => useKeyboardShortcuts(params));
    expect(press(editorEl, { key: "h", ctrlKey: true })).toBe(true);
    expect(params.setDocSearchOpen).toHaveBeenCalledWith(true);
    expect(params.setDocSearchReplace).toHaveBeenCalledWith(true);
    expect(params.onFocusDocSearch).not.toHaveBeenCalled();
  });

  it("returns focus to the replace field of the open bar", () => {
    const params = { ...makeParams(), docSearchOpen: true };
    renderHook(() => useKeyboardShortcuts(params));
    expect(press(editorEl, { key: "h", ctrlKey: true })).toBe(true);
    expect(params.setDocSearchReplace).toHaveBeenCalledWith(true);
    expect(params.onFocusDocSearch).toHaveBeenCalledTimes(1);
    expect(params.onFocusDocSearch).toHaveBeenCalledWith("replace");
    expect(params.setDocSearchOpen).not.toHaveBeenCalled();
  });
});
