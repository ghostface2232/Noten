import { makeStyles, tokens } from "@fluentui/react-components";
import { pressableButton } from "../styles/interactions";
import { OUTLINE_PANEL_WIDTH } from "../utils/outline";

/** The frame shared by the right-hand panel's views (outline, backlinks). */
export const useSidePanelStyles = makeStyles({
  panel: {
    width: `${OUTLINE_PANEL_WIDTH}px`,
    height: "100%",
    display: "flex",
    flexDirection: "column",
    minHeight: 0,
    borderLeft: `1px solid ${tokens.colorNeutralStroke2}`,
    backgroundColor: tokens.colorNeutralBackground1,
    userSelect: "none",
  },
  header: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "4px",
    flexShrink: 0,
    padding: "12px 8px 10px 16px",
  },
  // A step above the 13px list items so the title reads as a panel heading.
  title: {
    fontSize: "14px",
    fontWeight: 600,
    color: tokens.colorNeutralForeground1,
  },
  closeBtn: {
    minWidth: "24px",
    height: "24px",
    padding: "0",
    borderRadius: "6px",
    border: "none",
    flexShrink: 0,
    ...pressableButton,
  },
  list: {
    flex: 1,
    overflowY: "auto",
    overflowX: "hidden",
    margin: 0,
    padding: "0 8px 12px",
    listStyleType: "none",
  },
  item: {
    display: "block",
    width: "100%",
    textAlign: "left",
    border: "none",
    borderRadius: "6px",
    backgroundColor: "transparent",
    fontSize: "13px",
    lineHeight: "20px",
    fontFamily: "inherit",
    padding: "4px 8px",
    color: tokens.colorNeutralForeground2,
    cursor: "pointer",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    ...pressableButton,
    ":hover": {
      backgroundColor: tokens.colorSubtleBackgroundHover,
      color: tokens.colorNeutralForeground1,
    },
  },
  itemActive: {
    backgroundColor: tokens.colorSubtleBackgroundSelected,
    color: tokens.colorNeutralForeground1,
    fontWeight: 500,
    ":hover": {
      backgroundColor: tokens.colorSubtleBackgroundSelected,
    },
  },
  itemUntitled: {
    fontStyle: "italic",
    color: tokens.colorNeutralForeground4,
  },
  // Anchored at a fixed offset from the panel top — vertical centering would
  // drift as the status bar shows/hides with scroll and changes panel height.
  empty: {
    display: "flex",
    justifyContent: "center",
    textAlign: "center",
    fontSize: "12px",
    color: tokens.colorNeutralForeground3,
    padding: "96px 16px 0",
  },
});
