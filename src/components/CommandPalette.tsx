import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { makeStyles, mergeClasses, tokens } from "@fluentui/react-components";
import { AddRegular, DocumentRegular, FlashRegular, NumberSymbolRegular } from "@fluentui/react-icons";
import { t } from "../i18n";
import type { Locale } from "../hooks/useSettings";
import { MOTION_DURATION_BASE } from "../styles/interactions";
import type { NoteDoc } from "../utils/noteTypes";
import type { NoteTag } from "../utils/noteRefs";
import {
  buildPaletteItems,
  COMMAND_PREFIX,
  paletteMode,
  type PaletteCommand,
  type PaletteItem,
} from "../utils/paletteItems";

const useStyles = makeStyles({
  overlay: {
    position: "fixed",
    inset: "0",
    zIndex: 9998,
  },
  panel: {
    position: "fixed",
    zIndex: 9999,
    top: "72px",
    left: "50%",
    transform: "translateX(-50%)",
    width: "min(560px, calc(100vw - 48px))",
    display: "flex",
    flexDirection: "column",
    maxHeight: "min(440px, calc(100vh - 120px))",
    backgroundColor: tokens.colorNeutralBackground1,
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    // Rows, radii and colours follow the app's menus and sidebar rows.
    borderRadius: "8px",
    boxShadow: tokens.shadow28,
    overflow: "hidden",
    animationName: {
      from: { opacity: 0, translate: "0 -4px", filter: "blur(4px)" },
      to: { opacity: 1, translate: "0 0", filter: "blur(0px)" },
    },
    animationDuration: MOTION_DURATION_BASE,
    animationTimingFunction: "cubic-bezier(0.2, 0, 0, 1)",
    animationFillMode: "backwards",
  },
  input: {
    flexShrink: 0,
    border: "none",
    outline: "none",
    backgroundColor: "transparent",
    color: tokens.colorNeutralForeground1,
    fontFamily: "inherit",
    fontSize: "14px",
    padding: "12px 14px",
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
    "::placeholder": { color: tokens.colorNeutralForeground4 },
  },
  list: {
    flex: 1,
    minHeight: 0,
    overflowY: "auto",
    margin: 0,
    padding: "4px",
    listStyleType: "none",
    // The offsetParent of its rows, for scrolling the selection into view.
    position: "relative",
  },
  item: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    minHeight: "32px",
    padding: "0 8px",
    borderRadius: "6px",
    fontSize: "13px",
    color: tokens.colorNeutralForeground2,
    cursor: "pointer",
  },
  itemSelected: {
    backgroundColor: tokens.colorSubtleBackgroundSelected,
    color: tokens.colorNeutralForeground1,
  },
  icon: {
    display: "flex",
    flexShrink: 0,
    fontSize: "16px",
    color: tokens.colorNeutralForeground2,
  },
  label: {
    flex: 1,
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  match: {
    fontWeight: 600,
    color: tokens.colorBrandForeground1,
  },
  hint: {
    flexShrink: 0,
    fontSize: "12px",
    opacity: 0.45,
    whiteSpace: "nowrap",
  },
  empty: {
    padding: "16px",
    fontSize: "13px",
    color: tokens.colorNeutralForeground3,
    textAlign: "center",
  },
  footer: {
    flexShrink: 0,
    padding: "6px 12px",
    fontSize: "11px",
    color: tokens.colorNeutralForeground3,
    borderTop: `1px solid ${tokens.colorNeutralStroke2}`,
  },
});

function Highlighted({ text, indices, matchClass }: { text: string; indices: number[]; matchClass: string }) {
  if (indices.length === 0) return <>{text}</>;
  const marked = new Set(indices);
  const parts: React.ReactNode[] = [];
  let run = "";
  let runMarked = false;
  const flush = (key: number) => {
    if (!run) return;
    parts.push(runMarked ? <span key={key} className={matchClass}>{run}</span> : run);
    run = "";
  };
  for (let i = 0; i < text.length; i++) {
    const isMarked = marked.has(i);
    if (isMarked !== runMarked) {
      flush(i);
      runMarked = isMarked;
    }
    run += text[i];
  }
  flush(text.length);
  return <>{parts}</>;
}

export interface CommandPaletteProps {
  open: boolean;
  /** The query the palette opens with: "" for notes, ">" for commands. */
  initialQuery: string;
  /** Changes on every request to open, including one while already open. */
  openRequest: number;
  locale: Locale;
  docs: readonly NoteDoc[];
  activeNoteId: string | null;
  commands: readonly PaletteCommand[];
  getTags: () => readonly NoteTag[];
  onClose: () => void;
  onOpenNote: (noteId: string) => void;
  onCreateNote: (title: string) => void;
  onOpenTag: (tag: string) => void;
}

export function CommandPalette({
  open,
  initialQuery,
  openRequest,
  locale,
  docs,
  activeNoteId,
  commands,
  getTags,
  onClose,
  onOpenNote,
  onCreateNote,
  onOpenTag,
}: CommandPaletteProps) {
  const styles = useStyles();
  const [query, setQuery] = useState(initialQuery);
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  const wasOpenRef = useRef(false);
  useLayoutEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    // Remember where focus came from only on the first open: a repeated
    // request finds focus already on the palette or the page body.
    if (!wasOpenRef.current) {
      returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    wasOpenRef.current = true;
    setQuery(initialQuery);
    setSelected(0);
  }, [open, initialQuery, openRequest]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open, initialQuery, openRequest]);

  const mode = paletteMode(query);
  const items = useMemo(() => {
    if (!open) return [];
    return buildPaletteItems(query, docs, activeNoteId, commands, mode === "tags" ? getTags() : undefined);
  }, [open, query, docs, activeNoteId, commands, mode, getTags]);

  useEffect(() => {
    setSelected(0);
  }, [query]);

  const selectedIndex = Math.min(selected, Math.max(items.length - 1, 0));

  useLayoutEffect(() => {
    const list = listRef.current;
    const el = list?.children[selectedIndex] as HTMLElement | undefined;
    if (!list || !el) return;
    if (el.offsetTop < list.scrollTop) {
      list.scrollTop = el.offsetTop;
    } else if (el.offsetTop + el.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = el.offsetTop + el.offsetHeight - list.clientHeight;
    }
  }, [selectedIndex, items]);

  if (!open) return null;

  // Close first, then act: an action that moves focus (opening a note, a
  // dialog) must not have it pulled back. Focus returns to where the palette
  // was opened from only when nothing else took it.
  const finish = (action?: () => void) => {
    onClose();
    action?.();
    const target = returnFocusRef.current;
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if ((!active || active === document.body) && target?.isConnected) target.focus();
    });
  };

  const choose = (item: PaletteItem | undefined) => {
    if (!item) return;
    if (item.kind === "note") finish(() => onOpenNote(item.noteId));
    else if (item.kind === "create") finish(() => onCreateNote(item.title));
    else if (item.kind === "tag") finish(() => onOpenTag(item.tag));
    else finish(item.command.run);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    // An IME composition owns Enter and the arrows until it commits.
    if (e.nativeEvent.isComposing) return;
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.key === "Tab") {
      // The input is the panel's only stop: Tab would otherwise carry focus
      // to the page behind the overlay, where app shortcuts act unseen.
      e.preventDefault();
    } else if (e.key === "Escape") {
      // Stop before the window-level handler, which would also close an open
      // find bar on the same press.
      e.preventDefault();
      e.stopPropagation();
      finish();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (items.length > 0) setSelected((selectedIndex + 1) % items.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (items.length > 0) setSelected((selectedIndex - 1 + items.length) % items.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(items[selectedIndex]);
    } else if (ctrl && e.key.toLowerCase() === "p") {
      // Ctrl+P / Ctrl+Shift+P switch between notes and commands in place.
      e.preventDefault();
      setQuery(e.shiftKey ? COMMAND_PREFIX : "");
      // The query may not change (an empty one stays empty), so the reset
      // that follows a query change would not run.
      setSelected(0);
    }
  };

  const optionId = (index: number) => `command-palette-option-${index}`;

  return createPortal(
    <>
      <div className={styles.overlay} onMouseDown={() => finish()} />
      <div
        className={styles.panel}
        role="dialog"
        aria-modal="true"
        data-command-palette=""
        aria-label={t("palette.title", locale)}
        onKeyDown={handleKeyDown}
      >
        <input
          ref={inputRef}
          className={styles.input}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t(mode === "commands" ? "palette.commandsPlaceholder" :
            mode === "tags" ? "palette.tagsPlaceholder" : "palette.notesPlaceholder", locale)}
          role="combobox"
          aria-expanded="true"
          aria-controls="command-palette-list"
          aria-activedescendant={items.length > 0 ? optionId(selectedIndex) : undefined}
          aria-autocomplete="list"
          spellCheck={false}
          autoComplete="off"
        />
        {items.length === 0 ? (
          <div className={styles.empty}>{t("palette.noResults", locale)}</div>
        ) : (
          <ul ref={listRef} id="command-palette-list" className={styles.list} role="listbox">
            {items.map((item, index) => {
              const isSelected = index === selectedIndex;
              let icon: React.ReactNode;
              let label: React.ReactNode;
              let hint: string | undefined;
              if (item.kind === "note") {
                icon = <DocumentRegular />;
                label = <Highlighted text={item.title} indices={item.indices} matchClass={styles.match} />;
              } else if (item.kind === "create") {
                icon = <AddRegular />;
                // A function, so `$&` or `$$` in the typed title stay literal.
                label = t("palette.createNote", locale).replace("{title}", () => item.title);
              } else if (item.kind === "tag") {
                icon = <NumberSymbolRegular />;
                label = <>#<Highlighted text={item.label} indices={item.indices} matchClass={styles.match} /></>;
                hint = item.count.toLocaleString(locale);
              } else {
                icon = <FlashRegular />;
                label = <Highlighted text={item.command.label} indices={item.indices} matchClass={styles.match} />;
                hint = item.command.shortcut;
              }
              return (
                <li
                  key={item.key}
                  id={optionId(index)}
                  role="option"
                  aria-selected={isSelected}
                  className={mergeClasses(styles.item, isSelected && styles.itemSelected)}
                  // Keep focus in the input; a click still picks the row.
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseMove={() => { if (!isSelected) setSelected(index); }}
                  onClick={() => choose(item)}
                >
                  <span className={styles.icon} aria-hidden="true">{icon}</span>
                  <span className={styles.label}>{label}</span>
                  {hint && <span className={styles.hint}>{hint}</span>}
                </li>
              );
            })}
          </ul>
        )}
        <div className={styles.footer}>
          {t(mode === "commands" ? "palette.footerCommands" : "palette.footerNotes", locale)}
        </div>
      </div>
    </>,
    document.getElementById("portal-root") ?? document.body,
  );
}
