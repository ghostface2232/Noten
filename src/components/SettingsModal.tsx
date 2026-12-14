import { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback } from "react";
import {
  Button,
  Dialog,
  DialogSurface,
  Dropdown,
  Label,
  Option,
  ProgressBar,
  Radio,
  RadioGroup,
  Slider,
  Spinner,
  Switch,
  Tooltip,
  makeStyles,
  mergeClasses,
  tokens,
} from "@fluentui/react-components";
import {
  CheckmarkCircle20Regular,
  DocumentAdd20Regular,
  WindowNew20Regular,
  ArrowDownload20Regular,
  Code20Regular,
  Eye20Regular,
  Search20Regular,
  TextBulletListTree20Regular,
  TextNumberListLtr20Regular,
  TextStrikethrough20Regular,
  Rename20Regular,
  DocumentCopy20Regular,
  ArrowExportUp20Regular,
  CopySelect20Regular,
  Delete20Regular,
  Link20Regular,
  ArrowSwap20Regular,
  ArrowUndo20Regular,
  ArrowRedo20Regular,
  Pin20Regular,
} from "@fluentui/react-icons";
import { getVersion } from "@tauri-apps/api/app";
import { MOTION_DURATION_FAST, MOTION_DURATION_MEDIUM, MOTION_DURATION_SLOWER, pressableButton } from "../styles/interactions";
import { t } from "../i18n";
import { changelogLines, getBundledChangelog, parseChangelogNotes } from "../utils/changelog";
import type { UpdaterState } from "../hooks/useUpdater";
import type {
  FontFamily,
  Locale,
  NotesSortOrder,
  ParagraphSpacing,
  Settings,
  ThemeMode,
  WordWrap,
} from "../hooks/useSettings";
import { getTrashObservation, type TrashedNote } from "../hooks/useNotesLoader";
import { trashDaysLeft } from "../utils/trashRetention";

const NAV_WIDTH = "160px";
const CONTROL_RADIUS = "6px";

const useStyles = makeStyles({
  surface: {
    maxWidth: "620px",
    width: "100%",
    borderRadius: "12px",
    overflow: "hidden",
    padding: "0 !important",
    userSelect: "none",
  },
  layout: {
    display: "flex",
    height: "470px",
    padding: "4px",
    gap: "4px",
    position: "relative",
  },
  noiseOverlay: {
    position: "absolute",
    inset: "0",
    borderRadius: "8px",
    pointerEvents: "none",
    zIndex: 2,
    backgroundRepeat: "repeat",
    backgroundSize: "200px 200px",
  },
  nav: {
    width: NAV_WIDTH,
    flexShrink: 0,
    display: "flex",
    flexDirection: "column",
    padding: "16px 8px",
    gap: "2px",
  },
  navTitle: {
    fontSize: "14px",
    fontWeight: 600,
    padding: "0 8px",
    marginBottom: "12px",
    color: tokens.colorNeutralForeground1,
  },
  navItem: {
    display: "flex",
    alignItems: "center",
    width: "100%",
    justifyContent: "flex-start",
    border: "none",
    borderRadius: CONTROL_RADIUS,
    fontSize: "13px",
    fontWeight: 500,
    minHeight: "32px",
    paddingLeft: "8px",
    paddingRight: "8px",
    cursor: "pointer",
    backgroundColor: "transparent",
    color: tokens.colorNeutralForeground3,
    fontFamily: "inherit",
    ...pressableButton,
    ":hover": {
      backgroundColor: "var(--settings-nav-hover)",
      color: tokens.colorNeutralForeground1,
    },
  },
  navItemActive: {
    display: "flex",
    alignItems: "center",
    width: "100%",
    justifyContent: "flex-start",
    border: "none",
    borderRadius: CONTROL_RADIUS,
    fontSize: "13px",
    fontWeight: 500,
    minHeight: "32px",
    paddingLeft: "8px",
    paddingRight: "8px",
    cursor: "pointer",
    color: tokens.colorNeutralForeground1,
    fontFamily: "inherit",
    ...pressableButton,
    ":hover": {
      backgroundColor: "var(--settings-nav-hover)",
    },
  },
  navUpdateDot: {
    width: "8px",
    height: "8px",
    borderRadius: "50%",
    backgroundColor: "var(--update-dot-color)",
    marginLeft: "auto",
    flexShrink: 0,
    boxShadow: "0 0 4px var(--update-dot-color), 0 0 7px var(--update-dot-color)",
  },
  content: {
    flex: 1,
    minWidth: 0,
    borderRadius: "8px",
    overflow: "hidden",
  },
  contentScroller: {
    height: "calc(100% - 8px)",
    boxSizing: "border-box",
    marginTop: "4px",
    marginRight: "2px",
    marginBottom: "4px",
    paddingTop: "20px",
    paddingRight: "22px",
    paddingBottom: "20px",
    paddingLeft: "24px",
    overflowX: "hidden",
    overflowY: "scroll",
  },
  section: {
    display: "flex",
    flexDirection: "column",
  },
  settingItem: {
    borderTop: `1px solid ${tokens.colorNeutralStroke2}`,
    paddingTop: "14px",
    paddingBottom: "14px",
  },
  settingItemFirst: {
    borderTop: "none",
    paddingTop: 0,
  },
  row: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "16px",
  },
  label: {
    fontSize: "13px",
    fontWeight: 500,
    flexShrink: 0,
  },
  sublabel: {
    fontSize: "12px",
    color: tokens.colorNeutralForeground3,
    fontVariantNumeric: "tabular-nums",
  },
  subtleButton: {
    fontSize: "13px",
    fontWeight: 500,
    borderRadius: CONTROL_RADIUS,
    ...pressableButton,
  },
  primaryButton: {
    borderRadius: CONTROL_RADIUS,
    ...pressableButton,
  },
  // The check-for-updates button morphs its width as its label swaps between
  // idle / checking / up-to-date, so status reads inline instead of in a
  // separate block below. Width is measured off the label span and animated.
  updateCheckBtn: {
    paddingLeft: "12px",
    paddingRight: "12px",
    overflow: "hidden",
    justifyContent: "center",
    whiteSpace: "nowrap",
    transitionProperty: "width, background-color, color, scale",
    transitionDuration: `var(--motion-slower), ${MOTION_DURATION_FAST}, ${MOTION_DURATION_FAST}, ${MOTION_DURATION_FAST}`,
    transitionTimingFunction: "cubic-bezier(0.32, 0.72, 0, 1), ease-out, ease-out, ease-out",
  },
  // Keyed by mode, so a label swap remounts the span and replays the fade.
  updateCheckBtnLabel: {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    whiteSpace: "nowrap",
    flexShrink: 0,
    animationName: {
      from: { opacity: 0 },
      to: { opacity: 1 },
    },
    animationDuration: MOTION_DURATION_MEDIUM,
    animationTimingFunction: "ease",
  },
  // The About tab's column lets the changelog shrink into whatever height the
  // header and footer leave, so a long list scrolls inside its own box instead
  // of pushing the footer out of the panel.
  aboutMain: {
    display: "flex",
    flexDirection: "column",
    flex: "0 1 auto",
    minHeight: 0,
  },
  aboutItem: {
    display: "flex",
    flexDirection: "column",
    flex: "0 1 auto",
    minHeight: 0,
    paddingTop: "12px",
  },
  // Only a changelog may shrink. A status row squeezed beside the bundled list
  // (the error text shows with it) would spill its text over the footer.
  aboutItemFixed: {
    flexShrink: 0,
  },
  changelogScroll: {
    flex: "0 1 auto",
    minHeight: 0,
    overflowX: "hidden",
    overflowY: "auto",
    marginTop: 0,
    marginBottom: 0,
    paddingTop: "6px",
    paddingBottom: "6px",
    paddingLeft: 0,
    paddingRight: "8px",
    listStyleType: "none",
    display: "flex",
    flexDirection: "column",
    gap: "6px",
    fontSize: "13px",
    color: tokens.colorNeutralForeground3,
    lineHeight: "1.6",
    // Same edge fades as the sidebar lists: the bottom one shows while more
    // lines sit below, the top one once the list has scrolled off its start.
    // The mask is attached only while the list overflows (see ChangelogList).
    "--changelog-mask-top": "0px",
    "--changelog-mask-bottom": "0px",
    "&[data-mask-active='true']": {
      maskImage: "linear-gradient(to bottom, transparent, black var(--changelog-mask-top), black calc(100% - var(--changelog-mask-bottom)), transparent)",
    },
    transitionProperty: "--changelog-mask-top, --changelog-mask-bottom",
    transitionDuration: MOTION_DURATION_SLOWER,
    transitionTimingFunction: "ease",
    "&[data-scroll-top='false']": {
      "--changelog-mask-top": "24px",
    },
    "&[data-scroll-bottom='false']": {
      "--changelog-mask-bottom": "24px",
    },
  },
  // Wrapped lines hang under the text, not under the bullet, so each entry
  // still reads as one block.
  changelogItem: {
    display: "flex",
    gap: "6px",
  },
  changelogBullet: {
    flexShrink: 0,
  },
  // A flex item will not shrink below its longest word, and the list hides
  // horizontal overflow, so a URL, path or hash wider than the pane (a line
  // may run to 300 characters) would be clipped out of reach.
  changelogText: {
    minWidth: 0,
    overflowWrap: "anywhere",
  },
  sliderRow: {
    display: "flex",
    flexDirection: "column",
    gap: "8px",
  },
  sliderHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
  },
  shortcutGrid: {
    display: "grid",
    gridTemplateColumns: "1fr auto",
    gap: "10px 20px",
    fontSize: "13px",
  },
  shortcutKey: {
    fontFamily: "var(--editor-font-family-mono)",
    fontSize: "12px",
    color: tokens.colorNeutralForeground2,
    textAlign: "right",
  },
  dropdown: {
    minWidth: "150px",
    fontSize: "13px",
    borderRadius: CONTROL_RADIUS,
    ...pressableButton,
    borderTopColor: "transparent",
    borderRightColor: "transparent",
    borderBottomColor: "transparent",
    borderLeftColor: "transparent",
    ":hover": {
      borderTopColor: "transparent",
      borderRightColor: "transparent",
      borderBottomColor: "transparent",
      borderLeftColor: "transparent",
    },
    ":active": {
      borderTopColor: "transparent",
      borderRightColor: "transparent",
      borderBottomColor: "transparent",
      borderLeftColor: "transparent",
      scale: 0.96,
    },
    ":focus-within": {
      borderTopColor: "transparent",
      borderRightColor: "transparent",
      borderBottomColor: "transparent",
      borderLeftColor: "transparent",
    },
    "::after": {
      display: "none",
    },
  },
});

type TabId = "general" | "display" | "shortcuts" | "trash" | "about";

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  settings: Settings;
  isDarkMode: boolean;
  onUpdate: <K extends keyof Settings>(key: K, value: Settings[K]) => void | Promise<boolean>;
  currentNotesDir: string;
  onChangeNotesDir: () => void;
  onResetNotesDir: () => void;
  trashedNotes: TrashedNote[];
  onRestoreNote: (id: string) => Promise<void>;
  onPermanentlyDeleteNote: (id: string) => Promise<void>;
  onEmptyTrash: () => Promise<void>;
  updaterState: UpdaterState;
  onCheckForUpdate: () => Promise<void>;
  onInstallUpdate: () => Promise<void>;
  onRestartApp: () => Promise<void>;
}

const SORT_ORDER_LABELS: Record<NotesSortOrder, Parameters<typeof t>[0]> = {
  "updated-desc": "settings.noteOrder.updatedDesc",
  "updated-asc": "settings.noteOrder.updatedAsc",
  "created-desc": "settings.noteOrder.createdDesc",
  "created-asc": "settings.noteOrder.createdAsc",
  "title-asc": "settings.noteOrder.titleAsc",
  "title-desc": "settings.noteOrder.titleDesc",
};

function sortOrderLabelKey(order: NotesSortOrder): Parameters<typeof t>[0] {
  return SORT_ORDER_LABELS[order];
}

const NOISE_SVG = `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.65' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")`;

function settingItemClass(
  styles: ReturnType<typeof useStyles>,
  isFirst = false,
) {
  return mergeClasses(styles.settingItem, isFirst && styles.settingItemFirst);
}

// The mask's stops fade over MOTION_DURATION_SLOWER (300ms).
const MASK_FADE_OUT_MS = 320;

function ChangelogList({ lines }: { lines: string[] }) {
  const styles = useStyles();
  const scrollRef = useRef<HTMLUListElement>(null);
  const [atTop, setAtTop] = useState(true);
  const [atBottom, setAtBottom] = useState(true);

  // Measured on mount and on every size change, not only on scroll, so a list
  // that overflows on first paint shows its bottom fade before any scrolling.
  const measure = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setAtTop(el.scrollTop <= 0);
    setAtBottom(el.scrollTop + el.clientHeight >= el.scrollHeight - 1);
  }, []);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure, lines]);

  // As in the sidebar, the mask attaches at once but detaches only after the
  // stops have faded out, so it does not pop off mid-fade when a wider panel
  // stops the list overflowing.
  const maskNeeded = !atTop || !atBottom;
  const [maskActive, setMaskActive] = useState(false);
  useEffect(() => {
    if (maskNeeded) { setMaskActive(true); return; }
    const timer = window.setTimeout(() => setMaskActive(false), MASK_FADE_OUT_MS);
    return () => window.clearTimeout(timer);
  }, [maskNeeded]);

  return (
    <ul
      ref={scrollRef}
      className={styles.changelogScroll}
      onScroll={measure}
      data-scroll-top={atTop ? "true" : "false"}
      data-scroll-bottom={atBottom ? "true" : "false"}
      data-mask-active={maskActive ? "true" : "false"}
    >
      {lines.map((line, index) => (
        <li key={index} className={styles.changelogItem}>
          <span aria-hidden="true" className={styles.changelogBullet}>·</span>
          <span className={styles.changelogText}>{line}</span>
        </li>
      ))}
    </ul>
  );
}

export function SettingsModal({ open, onClose, settings, isDarkMode, onUpdate, currentNotesDir, onChangeNotesDir, onResetNotesDir, trashedNotes, onRestoreNote, onPermanentlyDeleteNote, onEmptyTrash, updaterState, onCheckForUpdate, onInstallUpdate, onRestartApp }: SettingsModalProps) {
  const styles = useStyles();
  const locale = settings.locale;
  const i = (key: Parameters<typeof t>[0]) => t(key, locale);
  const [tab, setTab] = useState<TabId>("general");
  const [appVersion, setAppVersion] = useState("");
  // A purge is irreversible, so both Empty All and a single row's Delete ask first.
  // The target outlives `confirmOpen` so the closing dialog keeps its wording
  // through Fluent's exit animation instead of flipping to Empty All's.
  const [confirmTarget, setConfirmTarget] = useState<{ kind: "all" } | { kind: "note"; note: TrashedNote }>({ kind: "all" });
  const [confirmOpen, setConfirmOpen] = useState(false);
  const askToPurge = (target: typeof confirmTarget) => {
    setConfirmTarget(target);
    setConfirmOpen(true);
  };
  const updateAvailable = updaterState.status === "available" || updaterState.status === "downloading" || updaterState.status === "ready" || updaterState.status === "installing";
  // Highlights for the version being offered, carried in the updater manifest so
  // they render before the update is installed.
  const incomingChangelog = useMemo(() => parseChangelogNotes(updaterState.body), [updaterState.body]);
  const subtleBtnStyle: React.CSSProperties = { backgroundColor: isDarkMode ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.04)" };

  useEffect(() => {
    getVersion().then(setAppVersion).catch(() => {});
  }, []);

  // The up-to-date confirmation lingers briefly in the button, then the
  // label fades back to the idle "check for updates" text.
  const [showUpToDate, setShowUpToDate] = useState(false);
  useEffect(() => {
    if (updaterState.status !== "upToDate") {
      setShowUpToDate(false);
      return;
    }
    setShowUpToDate(true);
    const timer = setTimeout(() => setShowUpToDate(false), 1800);
    return () => clearTimeout(timer);
  }, [updaterState.status]);

  const checkBtnMode =
    updaterState.status === "checking" ? "checking"
    : updaterState.status === "upToDate" && showUpToDate ? "upToDate"
    : "idle";

  // Measure the active label and drive the morphing button's animated width
  // (label width + 12px horizontal padding each side).
  const checkBtnLabelRef = useRef<HTMLSpanElement>(null);
  const [checkBtnWidth, setCheckBtnWidth] = useState<number | undefined>(undefined);
  useLayoutEffect(() => {
    const el = checkBtnLabelRef.current;
    if (el) setCheckBtnWidth(Math.ceil(el.getBoundingClientRect().width) + 24);
  }, [checkBtnMode, locale, open]);

  const themeStyles = useMemo(() => {
    const dark = isDarkMode;
    return {
      micaBg: dark ? "rgba(44, 44, 44, 0.92)" : "rgba(243, 243, 243, 0.90)",
      panelBg: dark ? "rgba(56, 56, 56, 0.70)" : "rgba(255, 255, 255, 0.70)",
      borderColor: dark ? "rgba(255, 255, 255, 0.06)" : "rgba(0, 0, 0, 0.06)",
      noiseOpacity: dark ? 0.035 : 0.025,
      backdropBg: dark ? "rgba(0, 0, 0, 0.45)" : "rgba(0, 0, 0, 0.32)",
      navHover: dark ? "rgba(255, 255, 255, 0.08)" : "rgba(0, 0, 0, 0.04)",
      navActiveBg: dark ? "rgba(255, 255, 255, 0.10)" : "rgba(0, 0, 0, 0.06)",
      surfaceShadow: dark
        ? "0 12px 48px rgba(0,0,0,0.5), 0 4px 12px rgba(0,0,0,0.3)"
        : "0 8px 32px rgba(0,0,0,0.12), 0 2px 8px rgba(0,0,0,0.06)",
      dropdownBg: dark ? "rgba(0,0,0,0.25)" : "rgba(0,0,0,0.08)",
    };
  }, [isDarkMode]);

  const navItems: { id: TabId; labelKey: Parameters<typeof t>[0] }[] = [
    { id: "general", labelKey: "settings.tab.general" },
    { id: "display", labelKey: "settings.tab.display" },
    { id: "shortcuts", labelKey: "settings.tab.shortcuts" },
    { id: "trash", labelKey: "settings.tab.trash" },
    { id: "about", labelKey: "settings.tab.about" },
  ];

  return (
    <>
    <Dialog open={open} onOpenChange={(_, data) => { if (!data.open) onClose(); }}>
      <DialogSurface
        className={styles.surface}
        style={{
          background: themeStyles.micaBg,
          backdropFilter: "saturate(120%) blur(60px)",
          WebkitBackdropFilter: "saturate(120%) blur(60px)",
          border: `1px solid ${themeStyles.borderColor}`,
          boxShadow: themeStyles.surfaceShadow,
          willChange: "transform, opacity",
        }}
        backdrop={{
          style: {
            backgroundColor: themeStyles.backdropBg,
          },
        }}
      >
        <div className={styles.layout}>
          <div
            className={styles.noiseOverlay}
            style={{ backgroundImage: NOISE_SVG, opacity: themeStyles.noiseOpacity }}
          />
          <nav
            className={styles.nav}
            style={{
              "--settings-nav-hover": themeStyles.navHover,
              "--update-dot-color": isDarkMode ? tokens.colorBrandForeground1 : tokens.colorBrandBackground,
            } as React.CSSProperties}
          >
            <span className={styles.navTitle}>{i("settings.title")}</span>
            {navItems.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  className={active ? styles.navItemActive : styles.navItem}
                  style={active ? { backgroundColor: themeStyles.navActiveBg } : undefined}
                  onClick={() => setTab(item.id)}
                >
                  {i(item.labelKey)}
                  {item.id === "about" && updateAvailable && <span className={styles.navUpdateDot} />}
                </button>
              );
            })}
          </nav>

          <div className={styles.content} style={{ backgroundColor: themeStyles.panelBg }}>
            <div className={styles.contentScroller}>
            {tab === "general" && (
              <div className={styles.section}>
                <div className={mergeClasses(styles.row, settingItemClass(styles, true))}>
                  <Label className={styles.label}>{i("settings.language")}</Label>
                  <RadioGroup
                    layout="horizontal"
                    value={settings.locale}
                    onChange={(_, data) => onUpdate("locale", data.value as Locale)}
                  >
                    <Radio value="en" label="English" />
                    <Radio value="ko" label="한국어" />
                  </RadioGroup>
                </div>

                <div className={mergeClasses(styles.row, settingItemClass(styles))}>
                  <Label className={styles.label}>{i("settings.noteOrder")}</Label>
                  <Dropdown
                    className={styles.dropdown}
                    style={{ backgroundColor: themeStyles.dropdownBg }}
                    value={i(sortOrderLabelKey(settings.notesSortOrder))}
                    selectedOptions={[settings.notesSortOrder]}
                    onOptionSelect={(_, data) => {
                      if (data.optionValue) onUpdate("notesSortOrder", data.optionValue as NotesSortOrder);
                    }}
                    appearance="outline"
                  >
                    <Option value="updated-desc">{i("settings.noteOrder.updatedDesc")}</Option>
                    <Option value="updated-asc">{i("settings.noteOrder.updatedAsc")}</Option>
                    <Option value="created-desc">{i("settings.noteOrder.createdDesc")}</Option>
                    <Option value="created-asc">{i("settings.noteOrder.createdAsc")}</Option>
                    <Option value="title-asc">{i("settings.noteOrder.titleAsc")}</Option>
                    <Option value="title-desc">{i("settings.noteOrder.titleDesc")}</Option>
                  </Dropdown>
                </div>

                <div className={settingItemClass(styles)}>
                  <div className={styles.row}>
                    <Label className={styles.label}>{i("settings.notesDirectory")}</Label>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
                      <Button size="medium" appearance="subtle" className={styles.subtleButton} onClick={onChangeNotesDir} style={{ ...subtleBtnStyle, minWidth: 0 }}>
                        {i("settings.notesDirectory.change")}
                      </Button>
                      {settings.notesDirectory && (
                        <Button size="medium" appearance="subtle" className={styles.subtleButton} onClick={onResetNotesDir} style={{ ...subtleBtnStyle, minWidth: 0 }}>
                          {i("settings.notesDirectory.reset")}
                        </Button>
                      )}
                    </div>
                  </div>
                  <Tooltip
                    content={(
                      <span style={{ userSelect: "none", WebkitUserSelect: "none", pointerEvents: "none" }}>
                        {currentNotesDir}
                      </span>
                    )}
                    relationship="description"
                    positioning="above"
                  >
                    <div style={{
                      fontSize: "13px",
                      color: tokens.colorNeutralForeground3,
                      marginTop: "10px",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}>
                      {currentNotesDir}
                    </div>
                  </Tooltip>
                  <div style={{ fontSize: "12px", color: tokens.colorNeutralForeground3, marginTop: "4px", lineHeight: "1.5" }}>
                    {i("settings.notesDirectory.description")}
                  </div>
                </div>
              </div>
            )}

            {tab === "display" && (
              <div className={styles.section}>
                <div className={mergeClasses(styles.row, settingItemClass(styles, true))}>
                  <Label className={styles.label}>{i("settings.theme")}</Label>
                  <RadioGroup
                    layout="horizontal"
                    value={settings.themeMode}
                    onChange={(_, data) => onUpdate("themeMode", data.value as ThemeMode)}
                  >
                    <Radio value="light" label={i("theme.light")} />
                    <Radio value="dark" label={i("theme.dark")} />
                    <Radio value="system" label={i("theme.system")} />
                  </RadioGroup>
                </div>

                <div className={mergeClasses(styles.row, settingItemClass(styles))}>
                  <Label className={styles.label}>{i("settings.fontFamily")}</Label>
                  <RadioGroup
                    layout="horizontal"
                    value={settings.fontFamily}
                    onChange={(_, data) => onUpdate("fontFamily", data.value as FontFamily)}
                  >
                    <Radio value="sans" label={i("settings.fontFamily.sans")} />
                    <Radio value="serif" label={i("settings.fontFamily.serif")} />
                  </RadioGroup>
                </div>

                <div className={mergeClasses(styles.row, settingItemClass(styles))}>
                  <Label className={styles.label}>{i("settings.wordWrap")}</Label>
                  <RadioGroup
                    layout="horizontal"
                    value={settings.wordWrap}
                    onChange={(_, data) => onUpdate("wordWrap", data.value as WordWrap)}
                  >
                    <Radio value="word" label={i("settings.wordWrap.word")} />
                    <Radio value="char" label={i("settings.wordWrap.char")} />
                  </RadioGroup>
                </div>

                <div className={mergeClasses(styles.row, settingItemClass(styles))}>
                  <Label className={styles.label}>{i("settings.keepFormat")}</Label>
                  <Switch
                    checked={settings.keepFormatOnPaste}
                    onChange={(_, data) => onUpdate("keepFormatOnPaste", data.checked)}
                  />
                </div>

                <div className={mergeClasses(styles.row, settingItemClass(styles))}>
                  <Label className={styles.label}>{i("settings.pinEditorToolbar")}</Label>
                  <Switch
                    checked={settings.pinEditorToolbar}
                    onChange={(_, data) => onUpdate("pinEditorToolbar", data.checked)}
                  />
                </div>

                <div className={settingItemClass(styles)}>
                  <div className={styles.row}>
                    <Label className={styles.label}>{i("focus.mode")}</Label>
                    <Switch
                      checked={settings.focusModeEnabled}
                      onChange={(_, data) => onUpdate("focusModeEnabled", data.checked)}
                    />
                  </div>
                  <div style={{ fontSize: "12px", color: tokens.colorNeutralForeground3, marginTop: "4px", lineHeight: "1.5" }}>
                    {i("focus.mode.desc")}
                  </div>
                </div>

                <div className={mergeClasses(styles.sliderRow, settingItemClass(styles))}>
                  <div className={styles.sliderHeader}>
                    <Label className={styles.label}>{i("settings.paragraphSpacing")}</Label>
                    <span className={styles.sublabel}>{settings.paragraphSpacing}%</span>
                  </div>
                  <Slider
                    min={0}
                    max={50}
                    step={10}
                    value={settings.paragraphSpacing}
                    onChange={(_, data) => onUpdate("paragraphSpacing", data.value as ParagraphSpacing)}
                  />
                </div>

                <div className={mergeClasses(styles.row, settingItemClass(styles))}>
                  <Label className={styles.label}>{i("settings.spellcheck")}</Label>
                  <Switch
                    checked={settings.spellcheck}
                    onChange={(_, data) => onUpdate("spellcheck", data.checked)}
                  />
                </div>

                <div className={mergeClasses(styles.row, settingItemClass(styles))}>
                  <Label className={styles.label}>{i("settings.persistColorFilter")}</Label>
                  <Switch
                    checked={settings.persistColorFilterAcrossRestarts}
                    onChange={(_, data) => onUpdate("persistColorFilterAcrossRestarts", data.checked)}
                  />
                </div>
              </div>
            )}

            {tab === "shortcuts" && (
              <div className={styles.section}>
                {([
                  ["settings.shortcut.newFile", "Ctrl+N", DocumentAdd20Regular],
                  ["settings.shortcut.newWindow", "Ctrl+Shift+N", WindowNew20Regular],
                  ["settings.shortcut.import", "Ctrl+O", ArrowDownload20Regular],
                  ["settings.shortcut.showChrome", "Click / Scroll", Code20Regular],
                  ["settings.shortcut.find", "Ctrl+F", Search20Regular],
                  ["settings.shortcut.replace", "Ctrl+H", ArrowSwap20Regular],
                  ["settings.shortcut.gotoLine", "Ctrl+G", TextNumberListLtr20Regular],
                  ["settings.shortcut.outline", "Ctrl+Shift+O", TextBulletListTree20Regular],
                  ["settings.shortcut.focusMode", "F8", Eye20Regular],
                  ["settings.shortcut.undo", "Ctrl+Z", ArrowUndo20Regular],
                  ["settings.shortcut.redo", "Ctrl+Y", ArrowRedo20Regular],
                  ["settings.shortcut.link", "Ctrl+K", Link20Regular],
                  ["settings.shortcut.strike", "Ctrl+Shift+X", TextStrikethrough20Regular],
                  ["settings.shortcut.rename", "Ctrl+R / F2", Rename20Regular],
                  ["settings.shortcut.duplicate", "Ctrl+D", DocumentCopy20Regular],
                  ["settings.shortcut.export", "Ctrl+E", ArrowExportUp20Regular],
                  ["settings.shortcut.pin", "Ctrl+Alt+P", Pin20Regular],
                  ["settings.shortcut.copyContent", "Ctrl+Alt+C", CopySelect20Regular],
                  ["settings.shortcut.delete", "Delete", Delete20Regular],
                ] as [Parameters<typeof t>[0], string, React.ComponentType][]).map(([labelKey, key, Icon], idx) => (
                  <div key={key} className={mergeClasses(styles.row, settingItemClass(styles, idx === 0))}>
                    <Label className={styles.label} style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <Icon />{i(labelKey)}
                    </Label>
                    <span className={styles.shortcutKey}>{key}</span>
                  </div>
                ))}
              </div>
            )}

            {tab === "trash" && (
              <div className={styles.section}>
                <div className={mergeClasses(styles.row, settingItemClass(styles, true))}>
                  <Label className={styles.label}>
                    {i("trash.count").replace("{n}", String(trashedNotes.length))}
                  </Label>
                  {trashedNotes.length > 0 && (
                    <Button
                      size="medium"
                      appearance="subtle"
                      className={styles.subtleButton}
                      onClick={() => askToPurge({ kind: "all" })}
                      style={{ ...subtleBtnStyle, color: tokens.colorPaletteRedForeground1 }}
                    >
                      {i("trash.emptyAll")}
                    </Button>
                  )}
                </div>
                {trashedNotes.length === 0 ? (
                  <div style={{ fontSize: "13px", color: tokens.colorNeutralForeground3, padding: "20px 0", textAlign: "center" }}>
                    {i("trash.empty")}
                  </div>
                ) : (
                  trashedNotes.map((note) => {
                    const daysLeft = trashDaysLeft(note, getTrashObservation(note.id), Date.now());
                    return (
                      <div key={note.id} className={settingItemClass(styles)}>
                        <div className={styles.row}>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontSize: "13px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {note.fileName}
                            </div>
                            <div style={{ fontSize: "12px", color: tokens.colorNeutralForeground3, marginTop: "2px" }}>
                              {i("trash.daysLeft").replace("{n}", String(daysLeft))}
                            </div>
                          </div>
                          <div style={{ display: "flex", gap: "4px", flexShrink: 0 }}>
                            <Button
                              size="medium"
                              appearance="subtle"
                              className={styles.subtleButton}
                              onClick={() => onRestoreNote(note.id)}
                              style={subtleBtnStyle}
                            >
                              {i("trash.restore")}
                            </Button>
                            <Button
                              size="medium"
                              appearance="subtle"
                              className={styles.subtleButton}
                              onClick={() => askToPurge({ kind: "note", note })}
                              style={{ ...subtleBtnStyle, color: tokens.colorPaletteRedForeground1 }}
                            >
                              {i("trash.deletePermanently")}
                            </Button>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {tab === "about" && (
              <div className={styles.section} style={{ justifyContent: "space-between", height: "100%", gap: "14px" }}>
                <div className={styles.aboutMain}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "18px", flexShrink: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                      <img
                        src="/Noten_icon.png"
                        alt="Noten"
                        style={{ width: "40px", height: "40px", borderRadius: "8px" }}
                      />
                      <div>
                        <div style={{ fontSize: "16px", color: tokens.colorNeutralForeground1 }}>{i("app.name")}</div>
                        <div style={{ fontSize: "12px", color: tokens.colorNeutralForeground3 }}>v{appVersion}</div>
                      </div>
                    </div>
                    {(updaterState.status === "idle" ||
                      updaterState.status === "error" ||
                      updaterState.status === "upToDate" ||
                      updaterState.status === "checking") && (
                      <Button
                        size="medium"
                        appearance="subtle"
                        className={mergeClasses(styles.subtleButton, styles.updateCheckBtn)}
                        onClick={onCheckForUpdate}
                        disabled={updaterState.status === "checking"}
                        style={{ ...subtleBtnStyle, width: checkBtnWidth }}
                      >
                        <span key={checkBtnMode} ref={checkBtnLabelRef} className={styles.updateCheckBtnLabel}>
                          {checkBtnMode === "checking" ? (
                            <>
                              <Spinner size="tiny" />
                              {i("about.checkingShort")}
                            </>
                          ) : checkBtnMode === "upToDate" ? (
                            <>
                              <CheckmarkCircle20Regular style={{ color: tokens.colorPaletteGreenForeground1, flexShrink: 0 }} />
                              {i("about.upToDateShort")}
                            </>
                          ) : (
                            i("about.checkUpdate")
                          )}
                        </span>
                      </Button>
                    )}
                    {updaterState.status === "available" && (
                      <Button appearance="primary" size="medium" className={mergeClasses(styles.primaryButton, "noten-filled-button")} onClick={onInstallUpdate}>
                        {i("about.install")}
                      </Button>
                    )}
                  </div>

                  <div className={mergeClasses(settingItemClass(styles), styles.aboutItemFixed)}>
                    <div className={styles.row}>
                      <Label className={styles.label}>{i("about.autoUpdate")}</Label>
                      <Switch
                        checked={settings.autoUpdate}
                        onChange={(_, data) => onUpdate("autoUpdate", data.checked)}
                      />
                    </div>
                    <div style={{ fontSize: "12px", color: tokens.colorNeutralForeground3, marginTop: "4px", lineHeight: "1.5" }}>
                      {i("about.autoUpdate.desc")}
                    </div>
                  </div>

                  {!updateAvailable && (
                  <div className={mergeClasses(settingItemClass(styles), styles.aboutItem)}>
                    <ChangelogList lines={changelogLines(getBundledChangelog(), locale)} />
                  </div>
                  )}

                  {(updaterState.status === "available" ||
                    updaterState.status === "downloading" ||
                    updaterState.status === "ready" ||
                    updaterState.status === "installing" ||
                    updaterState.status === "error") && (
                  <div className={mergeClasses(settingItemClass(styles), styles.aboutItem, updaterState.status !== "available" && styles.aboutItemFixed)}>
                    {updaterState.status === "available" && (
                      <div style={{ display: "flex", flexDirection: "column", gap: "6px", flex: "0 1 auto", minHeight: 0 }}>
                        <span style={{ fontSize: "15px", fontWeight: 500, paddingTop: "6px", flexShrink: 0 }}>
                          {i("about.available")}: v{updaterState.version}
                        </span>
                        {incomingChangelog ? (
                          <ChangelogList lines={changelogLines(incomingChangelog, locale)} />
                        ) : updaterState.body ? (
                          <div style={{ fontSize: "13px", color: tokens.colorNeutralForeground3, lineHeight: "1.6", whiteSpace: "pre-wrap", flex: "0 1 auto", minHeight: 0, overflow: "auto", paddingTop: "6px", paddingBottom: "6px", paddingRight: "8px" }}>
                            {updaterState.body}
                          </div>
                        ) : null}
                      </div>
                    )}

                    {updaterState.status === "downloading" && (
                      <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                        <span style={{ fontSize: "13px", color: tokens.colorNeutralForeground3, fontVariantNumeric: "tabular-nums" }}>
                          {i("about.downloading")} {updaterState.progress}%
                        </span>
                        <ProgressBar value={updaterState.progress / 100} />
                      </div>
                    )}

                    {updaterState.status === "installing" && (
                      <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                        <span style={{ fontSize: "13px", color: tokens.colorNeutralForeground3 }}>
                          {i("about.installing")}
                        </span>
                        <ProgressBar />
                      </div>
                    )}

                    {updaterState.status === "ready" && (
                      <Button appearance="primary" size="medium" className={mergeClasses(styles.primaryButton, "noten-filled-button")} onClick={onRestartApp}>
                        {i("about.restart")}
                      </Button>
                    )}

                    {(updaterState.status === "error" || (updaterState.status === "available" && updaterState.error)) && (
                      <span style={{ fontSize: "12px", color: tokens.colorPaletteRedForeground1 }}>
                        {i(
                          updaterState.error === "install_blocked" ? "about.installBlocked"
                          : updaterState.error === "install_failed" ? "about.installError"
                          : "about.error",
                        )}
                      </span>
                    )}
                  </div>
                  )}
                </div>

                <div style={{ fontSize: "12px", color: tokens.colorNeutralForeground3, marginBottom: "-4px", flexShrink: 0 }}>
                  {i("about.copyright")}
                </div>
              </div>
            )}
            </div>
          </div>
        </div>
      </DialogSurface>
    </Dialog>

    {/* Purge confirm dialog — must be outside settings Dialog to avoid event interference */}
    <Dialog open={confirmOpen} onOpenChange={(_, data) => { if (!data.open) setConfirmOpen(false); }}>
      <DialogSurface
        style={{
          maxWidth: "340px",
          padding: "24px 20px 16px",
          borderRadius: "12px",
          background: themeStyles.micaBg,
          backdropFilter: "saturate(120%) blur(60px)",
          WebkitBackdropFilter: "saturate(120%) blur(60px)",
          border: `1px solid ${themeStyles.borderColor}`,
          boxShadow: themeStyles.surfaceShadow,
        }}
      >
        <div style={{ fontSize: "14px", color: tokens.colorNeutralForeground1, lineHeight: "1.5", textAlign: "center", userSelect: "none", overflowWrap: "anywhere" }}>
          {confirmTarget.kind === "note"
            ? i("trash.deleteConfirm").replace("{name}", () => confirmTarget.note.fileName)
            : i("trash.emptyAllConfirm")}
        </div>
        <div style={{ display: "flex", justifyContent: "center", gap: "8px", marginTop: "20px" }}>
          <Button
            size="medium"
            appearance="subtle"
            className={styles.subtleButton}
            onClick={() => setConfirmOpen(false)}
            style={subtleBtnStyle}
          >
            {i("trash.cancel")}
          </Button>
          <Button
            size="medium"
            appearance="subtle"
            className={styles.subtleButton}
            onClick={async () => {
              setConfirmOpen(false);
              if (confirmTarget.kind === "note") await onPermanentlyDeleteNote(confirmTarget.note.id);
              else await onEmptyTrash();
            }}
            style={{ ...subtleBtnStyle, color: tokens.colorPaletteRedForeground1 }}
          >
            {i("trash.confirmDelete")}
          </Button>
        </div>
      </DialogSurface>
    </Dialog>
    </>
  );
}
