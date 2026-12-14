import { makeStyles, mergeClasses, tokens } from "@fluentui/react-components";
import { t } from "../i18n";
import type { Locale, SidePanelTab } from "../hooks/useSettings";
import { pressableButton } from "../styles/interactions";

const useStyles = makeStyles({
  tabs: {
    display: "flex",
    alignItems: "center",
    gap: "2px",
    minWidth: 0,
  },
  // The selected tab reads as the panel's heading (14px semibold, as the
  // single title was); the other one steps back in colour only, so switching
  // does not shift the row.
  tab: {
    border: "none",
    backgroundColor: "transparent",
    fontFamily: "inherit",
    fontSize: "14px",
    fontWeight: 600,
    lineHeight: "20px",
    padding: "2px 8px",
    borderRadius: "6px",
    color: tokens.colorNeutralForeground3,
    cursor: "pointer",
    whiteSpace: "nowrap",
    // The panel is a fixed 240px: a label or count too wide for the row
    // truncates instead of running under the close button.
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    ...pressableButton,
    ":hover": {
      backgroundColor: tokens.colorSubtleBackgroundHover,
      color: tokens.colorNeutralForeground1,
    },
  },
  tabSelected: {
    color: tokens.colorNeutralForeground1,
  },
  // The sidebar's count style (group and All Notes counts).
  count: {
    marginLeft: "5px",
    fontSize: "11px",
    // An inherited 20px line height on the smaller font sits off the
    // label's baseline grid and makes this tab taller than the other one,
    // so its label renders a fraction higher.
    lineHeight: 1,
    fontWeight: 500,
    color: tokens.colorNeutralForeground3,
    fontVariantNumeric: "tabular-nums",
  },
});

export interface SidePanelTabsProps {
  tab: SidePanelTab;
  locale: Locale;
  /** Shown beside the Backlinks label; null while it is not known. */
  backlinkCount: number | null;
  onTabChange: (tab: SidePanelTab) => void;
}

export function SidePanelTabs({ tab, locale, backlinkCount, onTabChange }: SidePanelTabsProps) {
  const styles = useStyles();
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const next: SidePanelTab = tab === "outline" ? "backlinks" : "outline";
    onTabChange(next);
    // Each view renders its own strip, so this one is gone by the next frame.
    requestAnimationFrame(() => {
      document.querySelector<HTMLButtonElement>(`[data-side-panel-tab="${next}"]`)?.focus();
    });
  };
  const renderTab = (id: SidePanelTab, label: string, count: number | null) => (
    <button
      type="button"
      role="tab"
      data-side-panel-tab={id}
      aria-selected={tab === id}
      tabIndex={tab === id ? 0 : -1}
      className={mergeClasses(styles.tab, tab === id && styles.tabSelected)}
      onClick={() => onTabChange(id)}
    >
      {label}
      {count !== null && <span className={styles.count}>{count}</span>}
    </button>
  );
  return (
    <div className={styles.tabs} role="tablist" onKeyDown={handleKeyDown}>
      {renderTab("outline", t("outline.title", locale), null)}
      {renderTab("backlinks", t("backlinks.title", locale), backlinkCount)}
    </div>
  );
}
