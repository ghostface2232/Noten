import { useState, useRef, useEffect, useCallback } from "react";
import { Button, tokens, mergeClasses } from "@fluentui/react-components";
import {
  ArrowDownloadRegular,
  ArrowExportUpRegular,
  CopySelectRegular,
  DeleteRegular,
  DocumentAddRegular,
  DocumentCopyRegular,
  FolderAddRegular,
  FolderArrowRightRegular,
  FolderRegular,
  PinOffRegular,
  PinRegular,
  RenameRegular,
  WindowNewRegular,
} from "@fluentui/react-icons";
import { t } from "../i18n";
import type { NoteDoc, NoteGroup } from "../hooks/useNotesLoader";
import type { Locale } from "../hooks/useSettings";
import type { NoteColorId } from "../utils/noteColors";
import { openNewWindow } from "../utils/newWindow";
import { clampMenuToViewport } from "../utils/clampMenuPosition";
import { ColorSwatchRow } from "./NoteColorPicker";
import { useStyles } from "./Sidebar.styles";

/* FolderAddRegular variant with a minus glyph. */
export const FolderSubtractRegular = () => (
  <svg fill="currentColor" aria-hidden="true" width="1em" height="1em" viewBox="0 0 20 20" xmlns="http://www.w3.org/2000/svg">
    <path d="M4.5 3A2.5 2.5 0 0 0 2 5.5v9A2.5 2.5 0 0 0 4.5 17h5.1c-.16-.32-.3-.65-.4-1H4.5A1.5 1.5 0 0 1 3 14.5V8h4.09c.4 0 .78-.16 1.06-.44L9.7 6h5.79c.83 0 1.5.67 1.5 1.5v2.1c.36.18.7.4 1 .66V7.5A2.5 2.5 0 0 0 15.5 5H9.7L8.23 3.51A1.75 1.75 0 0 0 6.98 3H4.5ZM3 5.5C3 4.67 3.67 4 4.5 4h2.48c.2 0 .4.08.53.22L8.8 5.5 7.44 6.85a.5.5 0 0 1-.35.15H3V5.5Zm16 9a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0Zm-6.5-.5a.5.5 0 0 0 0 1h4.5a.5.5 0 0 0 0-1h-4.5Z" fill="currentColor" />
  </svg>
);

export interface ContextMenuState {
  type: "note" | "empty" | "group";
  /** Resolved row index. For "note" menus this is derived from `noteId` at
   * render time — never trust an index captured at open time: the sort effect
   * reorders docs on every autosave, so a stale index would point the menu's
   * actions at a different note. */
  index: number;
  /** Identity of the note this menu targets (type "note"). */
  noteId?: string;
  groupId?: string;
  x: number;
  y: number;
  /** Original row index the menu was anchored to (set when opened from a row's
   * "…" button). Used to toggle the menu shut on re-click of the same anchor. */
  anchorIndex?: number;
  /** Id-based anchor for note rows (sort-shift safe toggle). */
  anchorNoteId?: string;
}

interface SidebarContextMenusProps {
  docs: NoteDoc[];
  groups: NoteGroup[];
  groupedNoteIds: Set<string>;
  selectedNoteIds: Set<string>;
  locale: Locale;
  contextMenu: ContextMenuState | null;
  onContextMenuChange: (menu: ContextMenuState | null) => void;
  onNewNote: () => void;
  onDeleteNote: (index: number) => void;
  onDuplicateNote: (index: number) => void;
  onExportNote: (index: number) => void;
  onToggleNotePinned: (index: number) => void;
  onSetNoteColor: (index: number, color: NoteColorId | null) => void;
  onSetNotesColor: (noteIds: string[], color: NoteColorId | null) => void;
  onSetNotesPinned: (noteIds: string[], pinned: boolean) => void;
  onImportFile: () => void;
  onCreateGroup: (name: string, initialNoteIds?: string[]) => string;
  onDeleteGroup: (groupId: string) => void;
  onUngroupGroup: (groupId: string) => void;
  onAddNoteToGroup: (noteId: string, groupId: string) => void;
  onRemoveNoteFromGroup: (noteId: string) => void;
  onMoveNotesToGroup: (noteIds: string[], groupId: string) => void;
  onDeleteNotes: (noteIds: string[]) => void;
  onDeleteGroupAndNotes: (groupId: string, noteIds: string[]) => Promise<unknown>;
  onSelectModeChange: (mode: boolean) => void;
  getDocumentContent: (index: number) => string;
  getGroupForNote: (noteId: string) => NoteGroup | null;
  animateGroupRemoval: (groupId: string, noteIds: string[], callback: () => void | Promise<unknown>) => void;
  onStartRename: (index: number) => void;
  onStartGroupRename: (groupId: string, currentName: string) => void;
  onCreateGroupAndRename: () => void;
  /** The filtered flat list shows no group rows, so a new group could not be named. */
  createGroupDisabled: boolean;
}

export function SidebarContextMenus({
  docs,
  groups,
  groupedNoteIds,
  selectedNoteIds,
  locale,
  contextMenu,
  onContextMenuChange,
  onNewNote,
  onDeleteNote,
  onDuplicateNote,
  onExportNote,
  onToggleNotePinned,
  onSetNoteColor,
  onSetNotesColor,
  onSetNotesPinned,
  onImportFile,
  onCreateGroup,
  onDeleteGroup,
  onUngroupGroup,
  onAddNoteToGroup,
  onRemoveNoteFromGroup,
  onMoveNotesToGroup,
  onDeleteNotes,
  onDeleteGroupAndNotes,
  onSelectModeChange,
  getDocumentContent,
  getGroupForNote,
  animateGroupRemoval,
  onStartRename,
  onStartGroupRename,
  onCreateGroupAndRename,
  createGroupDisabled,
}: SidebarContextMenusProps) {
  const styles = useStyles();
  const i = (key: Parameters<typeof t>[0]) => t(key, locale);

  const [submenuOpen, setSubmenuOpen] = useState(false);
  const [submenuPos, setSubmenuPos] = useState<{ x: number; y: number } | null>(null);
  const [confirmDeleteGroupId, setConfirmDeleteGroupId] = useState<string | null>(null);

  const contextMenuRef = useRef<HTMLDivElement>(null);
  const submenuParentRef = useRef<HTMLDivElement>(null);
  const submenuTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Element focused before the menu opened, restored when it is dismissed by keyboard. */
  const openerRef = useRef<HTMLElement | null>(null);
  /** Set when the submenu is opened by keyboard so its first item takes focus. */
  const focusSubmenuOnOpenRef = useRef(false);

  // Cleanup submenu timer on unmount
  useEffect(() => {
    return () => { if (submenuTimerRef.current) clearTimeout(submenuTimerRef.current); };
  }, []);

  const closeContextMenu = useCallback(() => {
    onContextMenuChange(null);
    setSubmenuOpen(false);
    setSubmenuPos(null);
  }, [onContextMenuChange]);

  // Close context menu on outside click. Clicks on a "…" button are skipped
  // so the button's own onClick can decide whether to toggle the menu shut or
  // re-anchor it to a different row — otherwise mousedown would close first
  // and the subsequent click would re-open, defeating the toggle.
  useEffect(() => {
    if (!contextMenu) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (target?.closest?.("[data-more-btn]")) return;
      if (contextMenuRef.current && !contextMenuRef.current.contains(target as Node)) {
        closeContextMenu();
      }
    };
    window.addEventListener("mousedown", handleOutside);
    return () => window.removeEventListener("mousedown", handleOutside);
  }, [contextMenu, closeContextMenu]);

  // Clamp context menu to viewport
  useEffect(() => {
    if (contextMenu && contextMenuRef.current) {
      clampMenuToViewport(contextMenuRef.current);
    }
  }, [contextMenu]);

  // The roving-focus set: every enabled button in the root menu, excluding the
  // hover-only submenu items (P1-5). Color swatches live in a role="group" and
  // stay in the set so they remain keyboard-reachable, but they keep their own
  // button role (aria-pressed is invalid on role="menuitem").
  const rovingItems = useCallback((): HTMLButtonElement[] => {
    const menuEl = contextMenuRef.current;
    if (!menuEl) return [];
    return Array.from(menuEl.querySelectorAll<HTMLButtonElement>("button")).filter(
      (b) => !b.disabled && !b.closest("[data-submenu]"),
    );
  }, []);

  // When the menu opens, tag its action items with menu roles and move focus to
  // the first real action so it is immediately operable by keyboard / screen
  // reader. The opener is remembered so keyboard dismissal can restore focus.
  useEffect(() => {
    if (!contextMenu || !contextMenuRef.current) return;
    const menuEl = contextMenuRef.current;
    openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    menuEl.querySelectorAll<HTMLButtonElement>("button").forEach((b) => {
      // Swatches (inside role="group") keep their toggle-button semantics.
      if (!b.closest('[role="group"]') && !b.getAttribute("role")) b.setAttribute("role", "menuitem");
      b.tabIndex = -1;
    });
    const items = rovingItems();
    // Prefer a labelled action over a color swatch as the initial focus.
    const first = items.find((b) => !b.closest('[role="group"]')) ?? items[0];
    first?.focus();
  }, [contextMenu, rovingItems]);

  const dismissWithFocusRestore = useCallback(() => {
    const opener = openerRef.current;
    closeContextMenu();
    if (opener?.isConnected) opener.focus();
  }, [closeContextMenu]);

  // Enabled buttons inside the currently-open submenu (P1-5 keyboard path).
  const submenuItems = useCallback((): HTMLButtonElement[] => {
    const menuEl = contextMenuRef.current;
    if (!menuEl) return [];
    return Array.from(
      menuEl.querySelectorAll<HTMLButtonElement>("[data-submenu] button"),
    ).filter((b) => !b.disabled);
  }, []);

  // When the submenu is revealed by keyboard, tag its items with menu roles and
  // move focus onto the first one so it is operable without a pointer.
  useEffect(() => {
    if (!submenuOpen) return;
    const items = submenuItems();
    items.forEach((b) => {
      if (!b.getAttribute("role")) b.setAttribute("role", "menuitem");
      b.tabIndex = -1;
    });
    if (focusSubmenuOnOpenRef.current) {
      focusSubmenuOnOpenRef.current = false;
      items[0]?.focus();
    }
  }, [submenuOpen, submenuItems]);

  const showSubmenu = useCallback(() => {
    if (submenuTimerRef.current) clearTimeout(submenuTimerRef.current);
    setSubmenuOpen(true);
    if (submenuParentRef.current) {
      const rect = submenuParentRef.current.getBoundingClientRect();
      setSubmenuPos({ x: rect.right - 4, y: rect.top });
    }
  }, []);

  const toggleSubmenu = useCallback(() => {
    if (submenuOpen) {
      if (submenuTimerRef.current) clearTimeout(submenuTimerRef.current);
      setSubmenuOpen(false);
      setSubmenuPos(null);
      return;
    }
    showSubmenu();
  }, [showSubmenu, submenuOpen]);

  const hideSubmenu = useCallback(() => {
    submenuTimerRef.current = setTimeout(() => {
      setSubmenuOpen(false);
      setSubmenuPos(null);
    }, 150);
  }, []);

  const keepSubmenu = useCallback(() => {
    if (submenuTimerRef.current) clearTimeout(submenuTimerRef.current);
  }, []);

  const showSubmenuFromKeyboard = useCallback(() => {
    focusSubmenuOnOpenRef.current = true;
    showSubmenu();
  }, [showSubmenu]);

  // Close the submenu and return focus to its parent row (keyboard collapse).
  const closeSubmenuToTrigger = useCallback(() => {
    if (submenuTimerRef.current) clearTimeout(submenuTimerRef.current);
    setSubmenuOpen(false);
    setSubmenuPos(null);
    submenuParentRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
  }, []);

  // Roving-focus keyboard navigation for the root menu + Escape/Tab to dismiss.
  const handleMenuKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "Tab") {
        e.preventDefault();
        dismissWithFocusRestore();
        return;
      }
      // Open the "Add/Move to group" submenu when its parent row has focus.
      const active = document.activeElement as HTMLElement | null;
      const onSubmenuTrigger =
        !!active?.closest("[data-submenu-parent]") && !active.closest("[data-submenu]");
      if (onSubmenuTrigger && (e.key === "Enter" || e.key === " " || e.key === "ArrowRight")) {
        e.preventDefault();
        showSubmenuFromKeyboard();
        return;
      }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End") return;
      const items = rovingItems();
      if (items.length === 0) return;
      e.preventDefault();
      const current = items.indexOf(document.activeElement as HTMLButtonElement);
      let next = current;
      switch (e.key) {
        case "ArrowDown": next = current < 0 ? 0 : (current + 1) % items.length; break;
        case "ArrowUp": next = current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length; break;
        case "Home": next = 0; break;
        case "End": next = items.length - 1; break;
      }
      items[next]?.focus();
    },
    [dismissWithFocusRestore, rovingItems, showSubmenuFromKeyboard],
  );

  // Roving-focus navigation inside the open submenu. Bubbles from the root menu,
  // so it stops propagation to keep the root handler from also acting.
  const handleSubmenuKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "ArrowLeft") {
        e.preventDefault();
        e.stopPropagation();
        closeSubmenuToTrigger();
        return;
      }
      if (e.key === "Tab") {
        e.preventDefault();
        e.stopPropagation();
        dismissWithFocusRestore();
        return;
      }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End") return;
      const items = submenuItems();
      if (items.length === 0) return;
      e.preventDefault();
      e.stopPropagation();
      const current = items.indexOf(document.activeElement as HTMLButtonElement);
      let next = current;
      switch (e.key) {
        case "ArrowDown": next = current < 0 ? 0 : (current + 1) % items.length; break;
        case "ArrowUp": next = current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length; break;
        case "Home": next = 0; break;
        case "End": next = items.length - 1; break;
      }
      items[next]?.focus();
    },
    [closeSubmenuToTrigger, dismissWithFocusRestore, submenuItems],
  );

  const handleCopyContent = useCallback((index: number) => {
    const content = getDocumentContent(index);
    navigator.clipboard.writeText(content).catch(() => {});
    closeContextMenu();
  }, [closeContextMenu, getDocumentContent]);

  return (
    <>
      {/* Context menu */}
      {contextMenu && (
        <div
          ref={contextMenuRef}
          className={styles.contextMenu}
          style={{ left: contextMenu.x, top: contextMenu.y }}
          role="menu"
          aria-orientation="vertical"
          tabIndex={-1}
          onKeyDown={handleMenuKeyDown}
        >
          {contextMenu.type === "empty" && contextMenu.index === -1 && (
            <>
              <Button
                appearance="subtle"
                icon={<DocumentAddRegular />}
                className={styles.contextMenuItem}
                onClick={() => { onNewNote(); closeContextMenu(); }}
                size="small"
              >
                {i("sidebar.newNote")}<span className={styles.shortcutHint}>Ctrl+N</span>
              </Button>
              <Button
                appearance="subtle"
                icon={<ArrowDownloadRegular />}
                className={styles.contextMenuItem}
                onClick={() => { onImportFile(); closeContextMenu(); }}
                size="small"
              >
                {i("sidebar.import")}<span className={styles.shortcutHint}>Ctrl+O</span>
              </Button>
              <Button
                appearance="subtle"
                icon={<WindowNewRegular />}
                className={styles.contextMenuItem}
                onClick={() => { openNewWindow(); closeContextMenu(); }}
                size="small"
              >
                {i("menu.newWindow")}<span className={styles.shortcutHint}>Ctrl+Shift+N</span>
              </Button>
              <Button
                appearance="subtle"
                icon={<FolderAddRegular />}
                className={styles.contextMenuItem}
                onClick={() => { onCreateGroupAndRename(); closeContextMenu(); }}
                disabled={createGroupDisabled}
                size="small"
              >
                {i("sidebar.newGroup")}
              </Button>
            </>
          )}

          {/* Select-mode move-to-group menu */}
          {contextMenu.type === "empty" && contextMenu.index === -2 && (
            <>
              {groups.map((g) => (
                <Button
                  key={g.id}
                  appearance="subtle"
                  icon={<FolderRegular />}
                  className={styles.contextMenuItem}
                  onClick={() => {
                    onMoveNotesToGroup(Array.from(selectedNoteIds), g.id);
                    onSelectModeChange(false);
                    closeContextMenu();
                  }}
                  size="small"
                >
                  {g.name}
                </Button>
              ))}
            </>
          )}

          {/* Select-mode bulk actions (right-click) */}
          {contextMenu.type === "empty" && contextMenu.index === -3 && (
            <>
              <ColorSwatchRow
                value={null}
                onSelect={(c) => {
                  onSetNotesColor(Array.from(selectedNoteIds), c);
                  onSelectModeChange(false);
                  closeContextMenu();
                }}
                locale={locale}
              />
              {(() => {
                // Unpin if every selected note is already pinned, else pin all.
                const selectedDocs = docs.filter((d) => selectedNoteIds.has(d.id));
                const allPinned = selectedDocs.length > 0 && selectedDocs.every((d) => d.pinned === true);
                return (
                  <Button
                    appearance="subtle"
                    icon={allPinned ? <PinOffRegular /> : <PinRegular />}
                    className={styles.contextMenuItem}
                    onClick={() => {
                      onSetNotesPinned(Array.from(selectedNoteIds), !allPinned);
                      onSelectModeChange(false);
                      closeContextMenu();
                    }}
                    size="small"
                  >
                    {allPinned ? i("sidebar.unpin") : i("sidebar.pin")}
                  </Button>
                );
              })()}
              {groups.length > 0 && (
                <div
                  ref={submenuParentRef}
                  className={styles.submenuParent}
                  onMouseEnter={showSubmenu}
                  onMouseLeave={hideSubmenu}
                  data-submenu-parent
                >
                  <Button
                    appearance="subtle"
                    icon={<FolderArrowRightRegular />}
                    className={styles.contextMenuItem}
                    size="small"
                    aria-haspopup="menu"
                    aria-expanded={submenuOpen}
                    onClick={toggleSubmenu}
                  >
                    {i("sidebar.moveToGroup")}
                    <span className={styles.submenuArrow}>▶</span>
                  </Button>
                  {submenuOpen && submenuPos && (
                    <div
                      className={styles.submenu}
                      style={{ left: submenuPos.x, top: submenuPos.y }}
                      ref={(el) => { if (el) clampMenuToViewport(el); }}
                      onMouseEnter={keepSubmenu}
                      onMouseLeave={hideSubmenu}
                      onKeyDown={handleSubmenuKeyDown}
                      role="menu"
                      data-submenu
                    >
                      {groups.map((g) => (
                        <Button
                          key={g.id}
                          appearance="subtle"
                          className={styles.contextMenuItem}
                          onClick={() => {
                            onMoveNotesToGroup(Array.from(selectedNoteIds), g.id);
                            onSelectModeChange(false);
                            closeContextMenu();
                          }}
                          size="small"
                        >
                          {g.name}
                        </Button>
                      ))}
                    </div>
                  )}
                </div>
              )}
              <Button
                appearance="subtle"
                icon={<FolderAddRegular />}
                className={styles.contextMenuItem}
                onClick={() => {
                  onCreateGroup(i("sidebar.newGroup"), Array.from(selectedNoteIds));
                  onSelectModeChange(false);
                  closeContextMenu();
                }}
                size="small"
              >
                {i("sidebar.newGroupFromSelection")}
              </Button>
              {Array.from(selectedNoteIds).some((id) => groupedNoteIds.has(id)) && (
              <Button
                appearance="subtle"
                icon={<FolderSubtractRegular />}
                className={styles.contextMenuItem}
                onClick={() => {
                  for (const id of selectedNoteIds) onRemoveNoteFromGroup(id);
                  onSelectModeChange(false);
                  closeContextMenu();
                }}
                size="small"
              >
                {i("sidebar.removeFromGroup")}
              </Button>
              )}
              <Button
                appearance="subtle"
                icon={<DeleteRegular />}
                className={mergeClasses(styles.contextMenuItem, styles.contextMenuDanger)}
                onClick={() => {
                  onDeleteNotes(docs.filter((d) => selectedNoteIds.has(d.id)).map((d) => d.id));
                  onSelectModeChange(false);
                  closeContextMenu();
                }}
                size="small"
              >
                {i("sidebar.deleteSelected")}
              </Button>
            </>
          )}

          {contextMenu.type === "note" && (
            <>
              <ColorSwatchRow
                value={docs[contextMenu.index]?.color ?? null}
                onSelect={(c) => { onSetNoteColor(contextMenu.index, c); closeContextMenu(); }}
                locale={locale}
              />
              <Button
                appearance="subtle"
                icon={docs[contextMenu.index]?.pinned ? <PinOffRegular /> : <PinRegular />}
                className={styles.contextMenuItem}
                onClick={() => { onToggleNotePinned(contextMenu.index); closeContextMenu(); }}
                size="small"
              >
                {docs[contextMenu.index]?.pinned ? i("sidebar.unpin") : i("sidebar.pin")}<span className={styles.shortcutHint}>Ctrl+Alt+P</span>
              </Button>
              <Button
                appearance="subtle"
                icon={<RenameRegular />}
                className={styles.contextMenuItem}
                onClick={() => { onStartRename(contextMenu.index); closeContextMenu(); }}
                size="small"
              >
                {i("sidebar.rename")}<span className={styles.shortcutHint}>Ctrl+R / F2</span>
              </Button>
              <Button
                appearance="subtle"
                icon={<WindowNewRegular />}
                className={styles.contextMenuItem}
                onClick={() => { openNewWindow(docs[contextMenu.index]?.id); closeContextMenu(); }}
                size="small"
              >
                {i("sidebar.openInNewWindow")}<span className={styles.shortcutHint}>Ctrl+Shift+N</span>
              </Button>
              <Button
                appearance="subtle"
                icon={<DocumentCopyRegular />}
                className={styles.contextMenuItem}
                onClick={() => { onDuplicateNote(contextMenu.index); closeContextMenu(); }}
                size="small"
              >
                {i("sidebar.duplicate")}<span className={styles.shortcutHint}>Ctrl+D</span>
              </Button>
              <Button
                appearance="subtle"
                icon={<ArrowExportUpRegular />}
                className={styles.contextMenuItem}
                onClick={() => { onExportNote(contextMenu.index); closeContextMenu(); }}
                size="small"
              >
                {i("sidebar.export")}<span className={styles.shortcutHint}>Ctrl+E</span>
              </Button>
              <Button
                appearance="subtle"
                icon={<CopySelectRegular />}
                className={styles.contextMenuItem}
                onClick={() => handleCopyContent(contextMenu.index)}
                size="small"
              >
                {i("sidebar.copyContent")}<span className={styles.shortcutHint}>Ctrl+Alt+C</span>
              </Button>

              {/* Add to group submenu */}
              {groups.length > 0 && (
                <div
                  ref={submenuParentRef}
                  className={styles.submenuParent}
                  onMouseEnter={showSubmenu}
                  onMouseLeave={hideSubmenu}
                  data-submenu-parent
                >
                  <Button
                    appearance="subtle"
                    icon={<FolderArrowRightRegular />}
                    className={styles.contextMenuItem}
                    size="small"
                    aria-haspopup="menu"
                    aria-expanded={submenuOpen}
                    onClick={toggleSubmenu}
                  >
                    {i("sidebar.addToGroup")}
                    <span className={styles.submenuArrow}>▶</span>
                  </Button>
                  {submenuOpen && submenuPos && (
                    <div
                      className={styles.submenu}
                      style={{ left: submenuPos.x, top: submenuPos.y }}
                      ref={(el) => { if (el) clampMenuToViewport(el); }}
                      onMouseEnter={keepSubmenu}
                      onMouseLeave={hideSubmenu}
                      onKeyDown={handleSubmenuKeyDown}
                      role="menu"
                      data-submenu
                    >
                      {groups.map((g) => (
                        <Button
                          key={g.id}
                          appearance="subtle"
                          className={styles.contextMenuItem}
                          onClick={() => {
                            const doc = docs[contextMenu.index];
                            if (doc) onAddNoteToGroup(doc.id, g.id);
                            closeContextMenu();
                          }}
                          size="small"
                        >
                          {g.name}
                        </Button>
                      ))}
                      <Button
                        appearance="subtle"
                        icon={<FolderAddRegular />}
                        className={styles.contextMenuItem}
                        onClick={() => {
                          const doc = docs[contextMenu.index];
                          if (doc) {
                            onCreateGroup(
                              i("sidebar.newGroup"),
                              [doc.id],
                            );
                          }
                          closeContextMenu();
                        }}
                        size="small"
                      >
                        {i("sidebar.newGroup")}
                      </Button>
                    </div>
                  )}
                </div>
              )}

              {/* Add to group: direct option when no groups exist */}
              {groups.length === 0 && (
                <Button
                  appearance="subtle"
                  icon={<FolderAddRegular />}
                  className={styles.contextMenuItem}
                  onClick={() => {
                    const doc = docs[contextMenu.index];
                    if (doc) {
                      onCreateGroup(
                        i("sidebar.newGroup"),
                        [doc.id],
                      );
                    }
                    closeContextMenu();
                  }}
                  size="small"
                >
                  {i("sidebar.addToGroup")}
                </Button>
              )}

              {/* Remove from group */}
              {docs[contextMenu.index] && getGroupForNote(docs[contextMenu.index].id) && (
                <Button
                  appearance="subtle"
                  icon={<FolderSubtractRegular />}
                  className={styles.contextMenuItem}
                  onClick={() => {
                    const doc = docs[contextMenu.index];
                    if (doc) onRemoveNoteFromGroup(doc.id);
                    closeContextMenu();
                  }}
                  size="small"
                >
                  {i("sidebar.removeFromGroup")}
                </Button>
              )}

              <Button
                appearance="subtle"
                icon={<DeleteRegular />}
                className={mergeClasses(styles.contextMenuItem, styles.contextMenuDanger)}
                onClick={() => { onDeleteNote(contextMenu.index); closeContextMenu(); }}
                size="small"
              >
                {i("sidebar.delete")}<span className={styles.shortcutHint}>Delete</span>
              </Button>
            </>
          )}

          {contextMenu.type === "group" && contextMenu.groupId && (
            <>
              <Button
                appearance="subtle"
                icon={<RenameRegular />}
                className={styles.contextMenuItem}
                onClick={() => {
                  const group = groups.find((g) => g.id === contextMenu.groupId);
                  if (group) {
                    onStartGroupRename(group.id, group.name);
                  }
                  closeContextMenu();
                }}
                size="small"
              >
                {i("sidebar.renameGroup")}
              </Button>
              <Button
                appearance="subtle"
                icon={<FolderSubtractRegular />}
                className={styles.contextMenuItem}
                onClick={() => {
                  const gid = contextMenu.groupId!;
                  closeContextMenu();
                  animateGroupRemoval(gid, [], () => onUngroupGroup(gid));
                }}
                size="small"
              >
                {i("sidebar.ungroupGroup")}
              </Button>
              <Button
                appearance="subtle"
                icon={<DeleteRegular />}
                className={mergeClasses(styles.contextMenuItem, styles.contextMenuDanger)}
                onClick={() => {
                  const gid = contextMenu.groupId!;
                  const group = groups.find((g) => g.id === gid);
                  const noteIds = group?.noteIds ?? [];
                  closeContextMenu();
                  if (noteIds.length > 0) {
                    setConfirmDeleteGroupId(gid);
                  } else {
                    animateGroupRemoval(gid, [], () => onDeleteGroup(gid));
                  }
                }}
                size="small"
              >
                {i("sidebar.deleteGroupAndNotes")}
              </Button>
            </>
          )}
        </div>
      )}

      {confirmDeleteGroupId && (() => {
        const group = groups.find((g) => g.id === confirmDeleteGroupId);
        const noteIds = group?.noteIds ?? [];
        return (
          <>
            <div className={styles.confirmOverlay} onClick={() => setConfirmDeleteGroupId(null)} />
            <div className={styles.confirmPopover}>
              <span className={styles.confirmMessage}>{i("sidebar.confirmDeleteGroup")}</span>
              <div className={styles.confirmActions}>
                <Button
                  appearance="subtle"
                  size="small"
                  onClick={() => setConfirmDeleteGroupId(null)}
                >
                  {i("sidebar.cancel")}
                </Button>
                <Button
                  appearance="primary"
                  size="small"
                  className="noten-filled-button noten-danger-button"
                  style={{ backgroundColor: tokens.colorPaletteRedBackground3, color: "#fff" }}
                  onClick={() => {
                    const gid = confirmDeleteGroupId;
                    setConfirmDeleteGroupId(null);
                    animateGroupRemoval(gid, noteIds, () => (
                      group
                        ? onDeleteGroupAndNotes(gid, noteIds.filter((nid) => docs.some((d) => d.id === nid)))
                        : onDeleteGroup(gid)
                    ));
                  }}
                >
                  {i("sidebar.confirmDelete")}
                </Button>
              </div>
            </div>
          </>
        );
      })()}
    </>
  );
}
