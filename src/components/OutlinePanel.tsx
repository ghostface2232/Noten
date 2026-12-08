import { memo, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, Tooltip, mergeClasses } from "@fluentui/react-components";
import { DismissRegular } from "@fluentui/react-icons";
import type { Editor } from "@tiptap/react";
import { t } from "../i18n";
import type { Locale } from "../hooks/useSettings";
import { useSidePanelStyles as useStyles } from "./SidePanel.styles";
import {
  activeHeadingIndex,
  extractHeadings,
  headingsSignature,
  outlineIndentDepth,
  type OutlineHeading,
} from "../utils/outline";

/**
 * Heading list derived from the live document. Follows the StatusBar
 * useEditorStats pattern: subscribe to `transaction`, coalesce to one pass per
 * frame via rAF, unsubscribe + cancel on unmount. Two extra rules on top:
 * (a) a frame that left the document untouched skips the doc walk and only
 * refreshes the current-heading highlight, and (b) after a doc walk the
 * result is compared by signature so unchanged outlines skip setState.
 *
 * Whether the document changed is decided by doc-node identity, not by the
 * transactions' docChanged flags: note switches go through openDocument's
 * `view.updateState(...)`, which swaps the whole EditorState without emitting
 * any transaction. The `docKey` dependency re-runs the initial compute on
 * note switch so the panel refreshes even when no transaction follows the
 * swap; the identity check then catches any updateState that a later
 * selection-only transaction reveals.
 */
function useOutline(editor: Editor | null, docKey: string | null, enabled: boolean) {
  const [headings, setHeadings] = useState<OutlineHeading[]>([]);
  const [activeIndex, setActiveIndex] = useState(-1);

  useLayoutEffect(() => {
    // Keep the panel mounted for its width transition, but do no document
    // work while it is closed. Existing state intentionally stays rendered
    // during the close animation; reopening recomputes below before paint.
    if (!enabled) return;

    if (!editor) {
      setHeadings([]);
      setActiveIndex(-1);
      return;
    }

    let frame: number | null = null;
    let lastDoc: Editor["state"]["doc"] | null = null;
    let lastSignature: string | null = null;
    let current: OutlineHeading[] = [];

    const compute = () => {
      frame = null;
      const doc = editor.state.doc;
      if (doc !== lastDoc) {
        lastDoc = doc;
        const next = extractHeadings(doc);
        const signature = headingsSignature(next);
        if (signature !== lastSignature) {
          lastSignature = signature;
          current = next;
          setHeadings(next);
        }
      }
      setActiveIndex(activeHeadingIndex(current, editor.state.selection.$head.pos));
    };

    const schedule = () => {
      if (frame === null) frame = requestAnimationFrame(compute);
    };

    compute();
    editor.on("transaction", schedule);
    return () => {
      editor.off("transaction", schedule);
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [editor, docKey, enabled]);

  return { headings, activeIndex };
}

export interface OutlinePanelProps {
  editor: Editor | null;
  locale: Locale;
  /** Whether the panel is open and should observe the editor document. */
  open: boolean;
  /** Active note id — recomputes the outline on note switch (see useOutline). */
  docKey: string | null;
  /** The header's left side; the panel's tabs, or its title when omitted. */
  heading?: ReactNode;
  onClose: () => void;
  /** Jump to a heading pos — chrome lock, selection, and scroll live in App. */
  onNavigate: (pos: number) => void;
}

function OutlinePanelImpl({ editor, locale, open, docKey, heading, onClose, onNavigate }: OutlinePanelProps) {
  const styles = useStyles();
  const i = (key: Parameters<typeof t>[0]) => t(key, locale);
  const { headings, activeIndex } = useOutline(editor, docKey, open);
  const listRef = useRef<HTMLUListElement>(null);

  const close = () => {
    onClose();
    // Return focus to the editor so it doesn't die inside the hidden panel.
    editor?.commands.focus();
  };

  const handlePanelKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "Escape") return;
    // Stop before the window-level shortcut handler, which would also close
    // an open find/go-to-line bar on the same press.
    e.preventDefault();
    e.stopPropagation();
    close();
  };

  const handleListKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End") return;
    const items = Array.from(
      listRef.current?.querySelectorAll<HTMLButtonElement>("[data-outline-item]") ?? [],
    );
    if (items.length === 0) return;
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    let next: number;
    if (e.key === "Home") next = 0;
    else if (e.key === "End") next = items.length - 1;
    else if (e.key === "ArrowDown") next = current < 0 ? 0 : Math.min(current + 1, items.length - 1);
    else next = current < 0 ? 0 : Math.max(current - 1, 0);
    e.preventDefault();
    items[next]?.focus();
  };

  // Roving tabindex: one tab stop for the whole list — the current heading,
  // or the first item when the caret is above every heading.
  const tabStopIndex = activeIndex >= 0 ? activeIndex : 0;

  return (
    <nav
      className={styles.panel}
      aria-label={i("outline.title")}
      onKeyDown={handlePanelKeyDown}
    >
      <div className={styles.header}>
        {heading ?? <span className={styles.title}>{i("outline.title")}</span>}
        <Tooltip content={i("sidePanel.close")} relationship="label">
          <Button
            appearance="subtle"
            icon={<DismissRegular fontSize={16} />}
            className={styles.closeBtn}
            onClick={close}
            aria-label={i("sidePanel.close")}
          />
        </Tooltip>
      </div>
      {headings.length === 0 ? (
        <div className={styles.empty}>{i("outline.empty")}</div>
      ) : (
        <ul ref={listRef} className={styles.list} onKeyDown={handleListKeyDown}>
          {headings.map((h, idx) => {
            const untitled = h.text.trim().length === 0;
            return (
              <li key={`${h.pos}-${idx}`}>
                <button
                  type="button"
                  data-outline-item
                  className={mergeClasses(
                    styles.item,
                    idx === activeIndex && styles.itemActive,
                    untitled && styles.itemUntitled,
                  )}
                  style={{ paddingLeft: `${8 + outlineIndentDepth(h.level) * 14}px` }}
                  tabIndex={idx === tabStopIndex ? 0 : -1}
                  aria-current={idx === activeIndex ? "true" : undefined}
                  onClick={() => onNavigate(h.pos)}
                  title={untitled ? undefined : h.text}
                >
                  {untitled ? i("outline.untitled") : h.text}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </nav>
  );
}

// Memoized like StatusBar/EditorToolbar: unrelated App state changes don't
// re-render the panel; it re-renders from its own transaction subscription.
export const OutlinePanel = memo(OutlinePanelImpl);
