import { useEffect, useRef } from "react";
import { Button, Dialog, DialogSurface, Tooltip, makeStyles, tokens } from "@fluentui/react-components";
import { t } from "../i18n";
import type { Locale } from "../hooks/useSettings";

export type NotesDirConflictChoice = "replace-with-current" | "use-selected-only" | "merge" | null;

export interface NotesDirConflict {
  path: string;
  allowUseSelectedOnly: boolean;
}

const useStyles = makeStyles({
  mergeButton: {
    justifyContent: "flex-start",
    backgroundColor: `${tokens.colorBrandBackground} !important`,
    color: `${tokens.colorNeutralForegroundOnBrand} !important`,
    ":hover, :focus-visible": {
      backgroundColor: `${tokens.colorBrandBackgroundHover} !important`,
      color: `${tokens.colorNeutralForegroundOnBrand} !important`,
    },
    ":hover:active": {
      backgroundColor: `${tokens.colorBrandBackgroundPressed} !important`,
      color: `${tokens.colorNeutralForegroundOnBrand} !important`,
    },
  },
});

export interface NotesDirConflictDialogProps {
  conflict: NotesDirConflict | null;
  locale: Locale;
  isDarkMode: boolean;
  onChoose: (choice: NotesDirConflictChoice) => void;
}

export function NotesDirConflictDialog({ conflict, locale, isDarkMode, onChoose }: NotesDirConflictDialogProps) {
  const styles = useStyles();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const open = conflict !== null;

  // Fluent focuses the first tabbable element on open, which is the red
  // Replace button: one stray Enter would delete the selected folder's notes.
  // Its effect lives in <Dialog>, a child, so this one runs after it and wins.
  useEffect(() => {
    if (open) cancelRef.current?.focus();
  }, [open]);

  return (
    <Dialog
      open={open}
      onOpenChange={(_, data) => {
        if (!data.open) onChoose(null);
      }}
    >
      <DialogSurface
        style={{
          maxWidth: "420px",
          padding: "24px 22px 18px",
          borderRadius: "12px",
          background: isDarkMode ? "rgba(32,32,32,0.92)" : "rgba(255,255,255,0.92)",
          backdropFilter: "saturate(120%) blur(60px)",
          WebkitBackdropFilter: "saturate(120%) blur(60px)",
          border: `1px solid ${isDarkMode ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.08)"}`,
          boxShadow: isDarkMode ? "0 24px 64px rgba(0,0,0,0.48)" : "0 24px 64px rgba(0,0,0,0.18)",
        }}
      >
        <div style={{ fontSize: "16px", fontWeight: 600, color: tokens.colorNeutralForeground1, userSelect: "none" }}>
          {t("settings.notesDirectory.conflictTitle", locale)}
        </div>
        <div
          style={{
            fontSize: "12px",
            color: tokens.colorNeutralForeground3,
            marginTop: "10px",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            userSelect: "none",
          }}
        >
          {conflict?.path}
        </div>
        <div style={{ display: "grid", gap: "8px", marginTop: "22px" }}>
          <Tooltip
            content={t("settings.notesDirectory.replaceWithCurrentHelp", locale)}
            relationship="description"
            positioning="above"
            appearance={isDarkMode ? "inverted" : undefined}
          >
            <Button
              size="medium"
              appearance="subtle"
              onClick={() => onChoose("replace-with-current")}
              style={{ justifyContent: "flex-start", color: tokens.colorPaletteRedForeground1 }}
            >
              {t("dialog.replaceWithCurrent", locale)}
            </Button>
          </Tooltip>
          {conflict?.allowUseSelectedOnly !== false && (
            <Tooltip
              content={t("settings.notesDirectory.useSelectedOnlyHelp", locale)}
              relationship="description"
              positioning="above"
              appearance={isDarkMode ? "inverted" : undefined}
            >
              <Button
                size="medium"
                appearance="subtle"
                onClick={() => onChoose("use-selected-only")}
                style={{ justifyContent: "flex-start", color: tokens.colorPaletteRedForeground1 }}
              >
                {t("dialog.useSelectedOnly", locale)}
              </Button>
            </Tooltip>
          )}
          <Tooltip
            content={t("settings.notesDirectory.mergeHelp", locale)}
            relationship="description"
            positioning="above"
            appearance={isDarkMode ? "inverted" : undefined}
          >
            <Button
              size="medium"
              appearance="subtle"
              className={styles.mergeButton}
              onClick={() => onChoose("merge")}
            >
              {t("dialog.merge", locale)}
            </Button>
          </Tooltip>
          <div style={{ display: "flex", justifyContent: "flex-end", marginTop: "6px" }}>
            <Button
              ref={cancelRef}
              size="medium"
              appearance="subtle"
              onClick={() => onChoose(null)}
            >
              {t("trash.cancel", locale)}
            </Button>
          </div>
        </div>
      </DialogSurface>
    </Dialog>
  );
}
