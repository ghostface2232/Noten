import { memo, useRef, type ReactNode } from "react";
import { Button, Tooltip, makeStyles, mergeClasses, tokens } from "@fluentui/react-components";
import { DismissRegular } from "@fluentui/react-icons";
import type { Editor } from "@tiptap/react";
import { t } from "../i18n";
import type { Locale } from "../hooks/useSettings";
import type { Backlink } from "../utils/noteRefs";
import { useSidePanelStyles } from "./SidePanel.styles";

const useStyles = makeStyles({
  // Two lines per source, as a sidebar search result shows a note: its title
  // as a note row, then the linking line in the sidebar's snippet style.
  item: {
    whiteSpace: "normal",
    paddingTop: "6px",
    paddingBottom: "6px",
  },
  title: {
    display: "block",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    color: tokens.colorNeutralForeground1,
  },
  context: {
    display: "-webkit-box",
    WebkitLineClamp: 2,
    WebkitBoxOrient: "vertical",
    overflow: "hidden",
    fontSize: "11px",
    lineHeight: "16px",
    marginTop: "2px",
    color: tokens.colorNeutralForeground4,
  },
});

export interface BacklinksPanelProps {
  editor: Editor | null;
  locale: Locale;
  backlinks: readonly Backlink[];
  /** The header's left side, shared with the outline view. */
  heading: ReactNode;
  onClose: () => void;
  onOpenNote: (noteId: string) => void;
}

function BacklinksPanelImpl({ editor, locale, backlinks, heading, onClose, onOpenNote }: BacklinksPanelProps) {
  const panel = useSidePanelStyles();
  const styles = useStyles();
  const listRef = useRef<HTMLUListElement>(null);

  const close = () => {
    onClose();
    editor?.commands.focus();
  };

  const handlePanelKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    close();
  };

  const handleListKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End") return;
    const items = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>("[data-backlink-item]") ?? []);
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

  return (
    <nav className={panel.panel} aria-label={t("backlinks.title", locale)} onKeyDown={handlePanelKeyDown}>
      <div className={panel.header}>
        {heading}
        <Tooltip content={t("sidePanel.close", locale)} relationship="label">
          <Button
            appearance="subtle"
            icon={<DismissRegular fontSize={16} />}
            className={panel.closeBtn}
            onClick={close}
            aria-label={t("sidePanel.close", locale)}
          />
        </Tooltip>
      </div>
      {backlinks.length === 0 ? (
        <div className={panel.empty}>{t("backlinks.empty", locale)}</div>
      ) : (
        <ul ref={listRef} className={panel.list} onKeyDown={handleListKeyDown}>
          {backlinks.map((link, idx) => (
            <li key={link.noteId}>
              <button
                type="button"
                data-backlink-item
                className={mergeClasses(panel.item, styles.item)}
                tabIndex={idx === 0 ? 0 : -1}
                onClick={() => onOpenNote(link.noteId)}
                title={link.title}
              >
                <span className={styles.title}>{link.title}</span>
                {link.contexts.length > 0 && (
                  <span className={styles.context}>{link.contexts.join(" · ")}</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </nav>
  );
}

export const BacklinksPanel = memo(BacklinksPanelImpl);
