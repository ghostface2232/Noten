import { useEffect, type Dispatch, type RefObject, type SetStateAction } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { TiptapEditorHandle } from "../components/TiptapEditor";
import { openNewWindow } from "../utils/newWindow";

function shortcutTargetElement(target: EventTarget | null): HTMLElement | null {
  if (target instanceof HTMLElement) return target;
  if (target instanceof Node) return target.parentElement;
  return null;
}

function isEditorShortcutTarget(target: EventTarget | null) {
  const element = shortcutTargetElement(target);
  return !!element?.closest(".ProseMirror");
}

function isDialogTarget(target: EventTarget | null) {
  const element = shortcutTargetElement(target);
  // Fluent modals (Settings, confirm dialogs) trap focus inside a
  // role="dialog" surface; global editor toggles must not fire from there.
  return !!element?.closest('[role="dialog"]');
}

function isTextEntryTarget(target: EventTarget | null) {
  const element = shortcutTargetElement(target);
  if (!element) return false;
  const tag = element.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA") return true;
  // Any contentEditable host (the editor is also one, but a stray editable
  // surface elsewhere must count too — otherwise Ctrl+R would fall through to
  // the sidebar handler, which bails on contentEditable, and nothing blocks
  // the WebView reload).
  return !!element.closest('[contenteditable="true"], [contenteditable=""]');
}

export type DocSearchFocusTarget = "find" | "replace";

export interface UseKeyboardShortcutsParams {
  tiptapRef: RefObject<TiptapEditorHandle | null>;
  docSearchOpen: boolean;
  docGoToLineOpen: boolean;
  setDocSearchOpen: Dispatch<SetStateAction<boolean>>;
  setDocSearchReplace: Dispatch<SetStateAction<boolean>>;
  setDocGoToLineOpen: Dispatch<SetStateAction<boolean>>;
  /** Ctrl+F / Ctrl+H while the find bar is already open return focus to it. */
  onFocusDocSearch: (target: DocSearchFocusTarget) => void;
  onNewNote: () => Promise<void>;
  onImportFile: () => void;
  onToggleOutline: () => void;
  onToggleFocusMode: () => void;
  onOpenPalette: (mode: "notes" | "commands") => void;
}

export function useKeyboardShortcuts({
  tiptapRef,
  docSearchOpen,
  docGoToLineOpen,
  setDocSearchOpen,
  setDocSearchReplace,
  setDocGoToLineOpen,
  onFocusDocSearch,
  onNewNote,
  onImportFile,
  onToggleOutline,
  onToggleFocusMode,
  onOpenPalette,
}: UseKeyboardShortcutsParams) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // The sidebar-active flag is set on mousedown and goes stale once focus
      // moves into a text-entry region by other means (e.g. Tab into the
      // editor, or a rename field). Confirm the live keydown target really is
      // outside the editor / inputs, so Ctrl+R is only let through to the
      // sidebar's rename handler when that handler would actually act on it —
      // otherwise a stale flag lets Ctrl+R fall through and reload the WebView.
      const sidebarFocused =
        document.documentElement.dataset.sidebarActive === "1" &&
        !isEditorShortcutTarget(e.target) &&
        !isTextEntryTarget(e.target);
      const ctrl = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      // Tab is intentionally NOT hijacked. This handler used to preventDefault
      // every Tab outside a dialog and yank focus back into the editor, which
      // made the sidebar, toolbar, title bar, status bar and the find bar's
      // Find→Replace field unreachable by keyboard (WCAG 2.1.1) and trapped
      // focus in the editor (WCAG 2.1.2). Native Tab traversal is now left
      // intact everywhere; list/indent Tab is still handled inside the editor
      // by ProseMirror's own keymap, so removing the hijack does not regress it.

      // Dev-only shortcuts must run before the browser-shortcut blocker.
      if (ctrl && e.altKey && e.shiftKey && key === "i") {
        e.preventDefault();
        e.stopPropagation();
        void invoke("toggle_devtools").catch(() => {});
        return;
      }
      if (import.meta.env.DEV && ctrl && e.altKey && e.shiftKey && key === "r") {
        e.preventDefault();
        e.stopPropagation();
        window.location.reload();
        return;
      }

      // Block browser/WebView shortcuts; Ctrl+R is sidebar rename when focused.
      if ((ctrl && key === "r" && !sidebarFocused) || (ctrl && e.shiftKey && key === "r")) { e.preventDefault(); return; }
      if (e.key === "F5" || e.key === "F12" || e.key === "F7") { e.preventDefault(); return; }
      if (ctrl && e.shiftKey && (key === "i" || key === "j" || key === "c")) { e.preventDefault(); return; }
      if (ctrl && key === "u") { e.preventDefault(); return; }
      // Ctrl+P is the WebView's print. Inside a dialog it only stays blocked:
      // the palette switches its own mode, and Settings must not open it.
      if (ctrl && !e.altKey && key === "p") {
        e.preventDefault();
        if (!isDialogTarget(e.target)) onOpenPalette(e.shiftKey ? "commands" : "notes");
        return;
      }
      if (ctrl && (key === "=" || key === "+" || key === "-" || key === "0")) { e.preventDefault(); return; }
      if (ctrl && (e.key === "Add" || e.key === "Subtract")) { e.preventDefault(); return; }
      // Ctrl+S has no action — autosave persists every ~1s — but is swallowed so
      // the WebView's "save page" dialog never appears.
      if (ctrl && !e.shiftKey && key === "s") { e.preventDefault(); return; }
      if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) { e.preventDefault(); return; }
      if (e.key === "BrowserBack" || e.key === "BrowserForward") { e.preventDefault(); return; }
      // The palette's input is a text field outside the editor: once the
      // WebView keys above are blocked, no app shortcut below may act behind it.
      if (shortcutTargetElement(e.target)?.closest("[data-command-palette]")) return;

      // F8 (bare — Ctrl/Shift/Alt+F8 are different chords) toggles focus mode
      // globally (editor focus not required), but is ignored while a modal
      // dialog (e.g. Settings) holds focus.
      if (e.key === "F8" && !ctrl && !e.altKey && !e.shiftKey && !isDialogTarget(e.target)) {
        e.preventDefault();
        onToggleFocusMode();
        return;
      }

      // Outline is a global editor toggle like F8: it must not fire from
      // inside a modal dialog either.
      if (ctrl && e.shiftKey && !e.altKey && key === "o" && !isDialogTarget(e.target)) { e.preventDefault(); onToggleOutline(); return; }
      if (ctrl && !e.shiftKey && !e.altKey && key === "o") { e.preventDefault(); onImportFile(); }
      if (ctrl && !e.shiftKey && !e.altKey && key === "n") { e.preventDefault(); void onNewNote(); }
      if (ctrl && e.shiftKey && !e.altKey && key === "n") { e.preventDefault(); openNewWindow(); }
      if (ctrl && !e.shiftKey && !e.altKey && key === "f") {
        e.preventDefault();
        // Only the bar's inputs are tabbable, so once focus has wandered into
        // the editor the ways back are Shift+Tab across whatever sits between
        // or this key; toggling closed here would unmount the bar and discard
        // the query.
        if (docSearchOpen) {
          onFocusDocSearch("find");
          return;
        }
        setDocGoToLineOpen(false);
        setDocSearchReplace(false);
        setDocSearchOpen(true);
        return;
      }
      if (ctrl && !e.shiftKey && !e.altKey && key === "h") {
        e.preventDefault();
        if (docSearchOpen) {
          // Same return path as Ctrl+F, landing in the replace field; also
          // discloses the row if only the find half was open.
          setDocSearchReplace(true);
          onFocusDocSearch("replace");
          return;
        }
        setDocGoToLineOpen(false);
        setDocSearchOpen(true);
        setDocSearchReplace(true);
        return;
      }
      if (ctrl && !e.shiftKey && !e.altKey && key === "g") {
        e.preventDefault();
        setDocSearchOpen(false);
        setDocSearchReplace(false);
        setDocGoToLineOpen((o) => !o);
        return;
      }
      if (ctrl && e.shiftKey && !e.altKey && key === "x" && isEditorShortcutTarget(e.target)) {
        e.preventDefault();
        tiptapRef.current?.getEditor()?.chain().focus().toggleStrike().run();
        return;
      }
      if (e.key === "Escape" && docGoToLineOpen) {
        e.preventDefault();
        setDocGoToLineOpen(false);
      } else if (e.key === "Escape" && docSearchOpen) {
        e.preventDefault();
        setDocSearchOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    docGoToLineOpen,
    docSearchOpen,
    onFocusDocSearch,
    onImportFile,
    onNewNote,
    onOpenPalette,
    onToggleFocusMode,
    onToggleOutline,
    setDocGoToLineOpen,
    setDocSearchOpen,
    setDocSearchReplace,
    tiptapRef,
  ]);
}
