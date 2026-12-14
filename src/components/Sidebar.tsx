import { Fragment, memo, useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo } from "react";
import { Button, Tooltip, tokens, mergeClasses } from "@fluentui/react-components";
import {
  ChevronLeftRegular,
  ChevronRightRegular,
  DeleteRegular,
  DismissRegular,
  DocumentAddRegular,
  DocumentMultipleRegular,
  DocumentRegular,
  FolderAddRegular,
  FolderArrowRightRegular,
  MoreHorizontalRegular,
  PinRegular,
  SettingsRegular,
} from "@fluentui/react-icons";
import { t } from "../i18n";
import type { NoteDoc, NoteGroup } from "../hooks/useNotesLoader";
import { stripMarkdownContent } from "../hooks/useNotesLoader";
import type { Locale, NotesSortOrder } from "../hooks/useSettings";
import { colorHex, type NoteColorId } from "../utils/noteColors";
import { extractNoteRefs, findTagSnippet, parseTagQuery, type NoteRefs } from "../utils/noteRefs";
import { useSidebarDrag } from "../hooks/useSidebarDrag";
import { useSidebarGroupDrag } from "../hooks/useSidebarGroupDrag";
import { useSidebarAnimations, type ExitingDoc } from "../hooks/useSidebarAnimations";
import { useStyles } from "./Sidebar.styles";
import { SidebarContextMenus, FolderSubtractRegular } from "./SidebarContextMenus";
import type { ContextMenuState } from "./SidebarContextMenus";

interface SearchSnippet { before: string; match: string; after: string }
type MatchType = "title" | "body" | "both";
const MATCH_TYPE_ORDER: Record<MatchType, number> = { both: 0, title: 1, body: 2 };

function compareNotesForSidebar(a: NoteDoc, b: NoteDoc, order: NotesSortOrder, locale: Locale): number {
  if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;

  const desc = order.endsWith("-desc");
  const byTitle = order.startsWith("title");
  const byCreated = order.startsWith("created");
  const dir = desc ? -1 : 1;

  if (byTitle) {
    const cmp = a.fileName.localeCompare(b.fileName, locale);
    if (cmp !== 0) return cmp * dir;
    return b.updatedAt - a.updatedAt;
  }

  const primary = byCreated
    ? a.createdAt - b.createdAt
    : a.updatedAt - b.updatedAt;
  if (primary !== 0) return primary * dir;

  const secondary = byCreated
    ? a.updatedAt - b.updatedAt
    : a.createdAt - b.createdAt;
  if (secondary !== 0) return secondary * dir;

  return a.fileName.localeCompare(b.fileName, locale);
}

function extractSnippet(text: string, lowerText: string, query: string, windowSize = 80): SearchSnippet | null {
  const lowerQuery = query.toLowerCase();
  const idx = lowerText.indexOf(lowerQuery);
  if (idx === -1) return null;

  const matchEnd = idx + query.length;
  const half = Math.floor((windowSize - query.length) / 2);
  const start = Math.max(0, idx - half);
  const end = Math.min(text.length, matchEnd + half);

  return {
    before: (start > 0 ? "..." : "") + text.slice(start, idx),
    match: text.slice(idx, matchEnd),
    after: text.slice(matchEnd, end) + (end < text.length ? "..." : ""),
  };
}

function formatTimestamp(ts: number, locale: Locale): string {
  const now = Date.now();
  const diff = now - ts;
  const ONE_DAY = 24 * 60 * 60 * 1000;

  if (diff < ONE_DAY) {
    const date = new Date(ts);
    const h = date.getHours();
    const m = date.getMinutes().toString().padStart(2, "0");
    if (locale === "ko") {
      return `${h >= 12 ? "오후" : "오전"} ${h % 12 || 12}:${m}`;
    }
    const ampm = h >= 12 ? "PM" : "AM";
    return `${h % 12 || 12}:${m} ${ampm}`;
  }

  const date = new Date(ts);
  if (locale === "ko") {
    return `${date.getMonth() + 1}/${date.getDate()}`;
  }
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${months[date.getMonth()]} ${date.getDate()}`;
}

// Per-note row extracted into a module-scope memoized component so a single
// state change (activeIndex flip, one note's fileName edit, contextMenu open,
// selection toggle) doesn't re-render every row in the sidebar. Previously
// renderNoteItem was an inline closure inside Sidebar — any state change
// rebuilt all N rows.
//
// All props except `doc` are either primitives, stable callbacks (parent uses
// useCallback + ref-pinned closures so identity doesn't churn on selectMode/
// selectedNoteIds changes), or per-row precomputed booleans. React.memo's
// shallow comparison then skips rendering when the inputs for this specific
// row haven't changed.
interface NoteRowProps {
  doc: NoteDoc;
  originalIndex: number;
  indented: boolean;
  isActive: boolean;
  isSelected: boolean;
  isContextTarget: boolean;
  isEditing: boolean;
  isNew: boolean;
  isSearching: boolean;
  snippet: SearchSnippet | null;
  noDrag: boolean;
  /** Row lives in a flat, drag-inert list, so off-screen rendering can be skipped. */
  skipOffscreen: boolean;
  groupId?: string;
  selectMode: boolean;
  locale: Locale;
  notesSortOrder: NotesSortOrder;
  styles: ReturnType<typeof useStyles>;
  // Editing controls — only used when isEditing
  editingValue: string;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onEditingValueChange: (v: string) => void;
  onCommitRename: () => void;
  onCancelRename: () => void;
  // Stable callbacks (parent pins via ref so selectMode/selectedNoteIds
  // changes don't churn their identity)
  onActivate: (index: number, doc: NoteDoc, shiftKey: boolean) => void;
  onContextMenu: (index: number, doc: NoteDoc, e: React.MouseEvent) => void;
  onMoreClick: (index: number, doc: NoteDoc, e: React.PointerEvent) => void;
  onPointerDown: (e: React.PointerEvent, id: string) => void;
  onCheckboxClick: (id: string, shiftKey: boolean) => void;
}

const NoteRow = memo(function NoteRow(props: NoteRowProps) {
  const {
    doc, originalIndex, indented,
    isActive, isSelected, isContextTarget, isEditing, isNew,
    isSearching, snippet, noDrag, skipOffscreen, groupId, selectMode,
    locale, notesSortOrder, styles,
    editingValue, inputRef, onEditingValueChange, onCommitRename, onCancelRename,
    onActivate, onContextMenu, onMoreClick, onPointerDown, onCheckboxClick,
  } = props;

  return (
    <div
      key={doc.id}
      data-doc-item
      data-note-id={doc.id}
      data-group-id={groupId}
      className={mergeClasses(
        styles.docItemWrapper,
        skipOffscreen && styles.docItemSkippable,
        skipOffscreen && !!snippet && styles.docItemSkippableSnippet,
        selectMode && styles.docItemSelectRow,
        selectMode && isActive && styles.docItemWrapperActive,
        selectMode && !isActive && styles.docItemWrapperHoverable,
        isNew && styles.docItemNew,
      )}
      onPointerDown={noDrag ? undefined : (e) => onPointerDown(e, doc.id)}
      onContextMenu={(e) => onContextMenu(originalIndex, doc, e)}
    >
      <button
        className={mergeClasses(
          styles.selectCheckbox,
          selectMode && styles.selectCheckboxVisible,
          selectMode && isSelected && styles.selectCheckboxChecked,
        )}
        onClick={(e) => { e.stopPropagation(); onCheckboxClick(doc.id, e.shiftKey); }}
        style={selectMode && indented ? { marginLeft: "16px" } : undefined}
      >
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" style={{ opacity: isSelected ? 1 : 0, transition: "opacity var(--motion-fast)" }}>
          <path d="M1.5 5.5L4 8L8.5 2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {isEditing ? (
        <Button
          appearance="subtle"
          icon={<span className={styles.docItemIcon} style={doc.color ? { color: colorHex(doc.color) } : undefined}>{doc.pinned ? <PinRegular /> : <DocumentRegular />}</span>}
          className={mergeClasses(
            isActive ? styles.docItemActive : styles.docItem,
            selectMode && isActive && styles.docItemActiveBgClear,
            selectMode && styles.docItemSelectGap,
            indented && !selectMode && styles.docItemIndented,
          )}
          size="small"
          style={{ pointerEvents: "none" }}
        >
          <input
            ref={inputRef}
            className={styles.renameInput}
            value={editingValue}
            onChange={(e) => onEditingValueChange(e.target.value)}
            onBlur={onCommitRename}
            onKeyDown={(e) => {
              if (e.key === "Enter") { e.preventDefault(); onCommitRename(); }
              if (e.key === "Escape") { e.preventDefault(); onCancelRename(); }
            }}
            style={{ pointerEvents: "auto" }}
          />
        </Button>
      ) : (
        <>
          <Button
            appearance="subtle"
            icon={<span className={styles.docItemIcon} style={doc.color ? { color: colorHex(doc.color) } : undefined}>{doc.pinned ? <PinRegular /> : <DocumentRegular />}</span>}
            className={mergeClasses(
              isActive ? styles.docItemActive : styles.docItem,
              selectMode && isActive && styles.docItemActiveBgClear,
              selectMode && styles.docItemSelectGap,
              indented && !selectMode && styles.docItemIndented,
            )}
            onClick={(e) => onActivate(originalIndex, doc, e.shiftKey)}
            size="small"
          >
            {isSearching && snippet ? (
              <div className={styles.searchResultContent}>
                <span className={styles.docName}>{doc.fileName}</span>
                <span className={styles.searchSnippet}>
                  {snippet.before}<mark className={styles.snippetHighlight}>{snippet.match}</mark>{snippet.after}
                </span>
              </div>
            ) : (
              <span className={styles.docName}>{doc.fileName}</span>
            )}
            <span
              data-doc-trailing
              className={mergeClasses(
                styles.docTrailing,
                isContextTarget && styles.docTrailingHidden,
              )}
            >
              {doc.isDirty && (
                <span className={styles.dirtyDot}>●</span>
              )}
              <span className={styles.docTimestamp}>
                {formatTimestamp(
                  notesSortOrder.startsWith("created") ? doc.createdAt : doc.updatedAt,
                  locale,
                )}
              </span>
            </span>
          </Button>

          <Button
            data-more-btn
            appearance="subtle"
            className={mergeClasses(
              styles.moreBtn,
              isContextTarget && styles.moreBtnActive,
            )}
            onPointerDown={(e) => {
              if (e.pointerType === "mouse" && e.button !== 0) return;
              e.stopPropagation();
              onMoreClick(originalIndex, doc, e);
            }}
            onClick={(e) => e.stopPropagation()}
            size="small"
          >
            <MoreHorizontalRegular fontSize={16} />
          </Button>
        </>
      )}
    </div>
  );
});

interface SidebarProps {
  docs: NoteDoc[];
  activeIndex: number;
  getDocumentContent: (index: number) => string;
  onSwitchDocument: (index: number) => void | Promise<void>;
  onNewNote: () => void;
  onDeleteNote: (index: number) => void;
  onDuplicateNote: (index: number) => void;
  onExportNote: (index: number) => void;
  onRenameNote: (index: number, newName: string) => void;
  onToggleNotePinned: (index: number) => void;
  onSetNoteColor: (index: number, color: NoteColorId | null) => void;
  onSetNotesColor: (noteIds: string[], color: NoteColorId | null) => void;
  onSetNotesPinned: (noteIds: string[], pinned: boolean) => void;
  onImportFile: () => void;
  notesSortOrder: NotesSortOrder;
  locale: Locale;
  onOpenSettings: () => void;
  sidebarSearchOpen: boolean;
  sidebarSearchQuery: string;
  onSidebarSearchQueryChange: (query: string) => void;
  onSidebarSearchClose: () => void;
  groups: NoteGroup[];
  onCreateGroup: (name: string, initialNoteIds?: string[]) => string;
  onRenameGroup: (groupId: string, name: string) => void;
  onDeleteGroup: (groupId: string) => void;
  onUngroupGroup: (groupId: string) => void;
  onAddNoteToGroup: (noteId: string, groupId: string) => void;
  onRemoveNoteFromGroup: (noteId: string) => void;
  onRemoveNotesFromGroups: (noteIds: string[]) => void;
  onMoveNotesToGroup: (noteIds: string[], groupId: string) => void;
  onToggleGroupCollapsed: (groupId: string) => void;
  onReorderGroups: (fromIndex: number, insertionIndex: number) => void;
  onDeleteNotes: (noteIds: string[]) => void;
  onDeleteGroupAndNotes: (groupId: string, noteIds: string[]) => Promise<unknown>;
  selectMode: boolean;
  onSelectModeChange: (mode: boolean) => void;
  pendingRenameGroupId: string | null;
  onPendingRenameGroupIdClear: () => void;
  updateAvailable: boolean;
  isDarkMode: boolean;
  colorFilter: NoteColorId | null;
  onClearColorFilter: () => void;
  deleteUndoToast: { ids: string[]; key: number } | null;
  onUndoDelete: (ids: string[]) => void | Promise<void>;
  onDismissDeleteUndoToast: () => void;
  onDeleteUndoToastHoverStart: () => void;
  onDeleteUndoToastHoverEnd: () => void;
}

// Memoized: App re-renders for reasons unrelated to the sidebar (toolbar
// height on window resize, editor chrome state), and an unmemoized Sidebar
// re-reconciled the full note list on every one of them. All props must stay
// identity-stable in App across such renders for this to hold.
export const Sidebar = memo(function Sidebar({
  docs,
  activeIndex,
  getDocumentContent,
  onSwitchDocument,
  onNewNote,
  onDeleteNote,
  onDuplicateNote,
  onExportNote,
  onRenameNote,
  onToggleNotePinned,
  onSetNoteColor,
  onSetNotesColor,
  onSetNotesPinned,
  onImportFile,
  notesSortOrder,
  locale,
  onOpenSettings,
  sidebarSearchOpen,
  sidebarSearchQuery,
  onSidebarSearchQueryChange,
  onSidebarSearchClose,
  groups,
  onCreateGroup,
  onRenameGroup,
  onDeleteGroup,
  onUngroupGroup,
  onAddNoteToGroup,
  onRemoveNoteFromGroup,
  onRemoveNotesFromGroups,
  onMoveNotesToGroup,
  onToggleGroupCollapsed,
  onReorderGroups,
  onDeleteNotes,
  onDeleteGroupAndNotes,
  selectMode,
  onSelectModeChange,
  pendingRenameGroupId,
  onPendingRenameGroupIdClear,
  updateAvailable,
  isDarkMode,
  colorFilter,
  onClearColorFilter,
  deleteUndoToast,
  onUndoDelete,
  onDismissDeleteUndoToast,
  onDeleteUndoToastHoverStart,
  onDeleteUndoToastHoverEnd,
}: SidebarProps) {
  const styles = useStyles();
  const i = (key: Parameters<typeof t>[0]) => t(key, locale);

  const colorFilterActive = colorFilter != null;

  // Rename targeting is id-based: the sort effect reorders docs on every
  // autosave, so an index captured when editing began can point at a
  // different note by the time the rename commits.
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingValue, setEditingValue] = useState("");
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editingGroupValue, setEditingGroupValue] = useState("");
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [selectedNoteIds, setSelectedNoteIds] = useState<Set<string>>(new Set());
  const [inAllNotes, setInAllNotes] = useState(false);
  const selectionAnchorIdRef = useRef<string | null>(null);
  const visibleNoteIdsRef = useRef<string[]>([]);

  const sidebarBodyRef = useRef<HTMLDivElement>(null);
  const allNotesScrollRef = useRef<HTMLDivElement>(null);
  const [scrollAtTop, setScrollAtTop] = useState(true);
  const [scrollAtBottom, setScrollAtBottom] = useState(true);
  const [allScrollTop, setAllScrollTop] = useState(true);
  const [allScrollBottom, setAllScrollBottom] = useState(true);

  // The fade mask is applied only while visible (styles key off
  // data-mask-active): a permanently masked scroll layer renders through an
  // offscreen target on every repaint. "Visible" includes the pane itself:
  // both panes stay mounted in the sliding viewTrack, and without the
  // inAllNotes term the hidden pane's overflowing list would hold its mask
  // attached indefinitely. Activation is immediate; deactivation waits out
  // the 300ms stop fade-out (and the 250ms pane slide) so the mask does not
  // pop off mid-fade or mid-slide.
  const MASK_FADE_OUT_MS = 320;
  const bodyMaskNeeded = !inAllNotes && (!scrollAtTop || !scrollAtBottom);
  const [bodyMaskActive, setBodyMaskActive] = useState(false);
  useEffect(() => {
    if (bodyMaskNeeded) { setBodyMaskActive(true); return; }
    const timer = window.setTimeout(() => setBodyMaskActive(false), MASK_FADE_OUT_MS);
    return () => window.clearTimeout(timer);
  }, [bodyMaskNeeded]);
  const allMaskNeeded = inAllNotes && (!allScrollTop || !allScrollBottom);
  const [allMaskActive, setAllMaskActive] = useState(false);
  useEffect(() => {
    if (allMaskNeeded) { setAllMaskActive(true); return; }
    const timer = window.setTimeout(() => setAllMaskActive(false), MASK_FADE_OUT_MS);
    return () => window.clearTimeout(timer);
  }, [allMaskNeeded]);

  // Sync the fade masks to a scroll container's true overflow state. The mask
  // is keyed off being parked at an edge, so this must run on mount and after
  // any content/size change — not just on scroll — or a list that overflows on
  // first paint would render with no bottom fade until the user scrolls.
  const measureScrollEdges = useCallback(
    (
      el: HTMLElement | null,
      setTop: (atEdge: boolean) => void,
      setBottom: (atEdge: boolean) => void,
    ) => {
      if (!el) return;
      setTop(el.scrollTop <= 0);
      setBottom(el.scrollTop + el.clientHeight >= el.scrollHeight - 1);
    },
    [],
  );
  const inputRef = useRef<HTMLInputElement>(null);
  const groupInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const groupedNoteIds = useMemo(() => {
    const set = new Set<string>();
    for (const g of groups) for (const id of g.noteIds) set.add(id);
    return set;
  }, [groups]);
  const docIdSet = useMemo(() => new Set(docs.map((doc) => doc.id)), [docs]);

  const { handleDragPointerDown, isDragging } = useSidebarDrag({
    groups,
    docs,
    selectedNoteIds,
    selectMode,
    editingNoteId,
    editingGroupId,
    searchActive: !!sidebarSearchQuery || colorFilterActive,
    sidebarBodyRef,
    onAddNoteToGroup,
    onMoveNotesToGroup,
    onRemoveNotesFromGroups,
    onToggleGroupCollapsed,
  });

  const { handleGroupDragPointerDown, isDraggingGroup } = useSidebarGroupDrag({
    groups,
    searchActive: !!sidebarSearchQuery || colorFilterActive,
    editingNoteId,
    editingGroupId,
    sidebarBodyRef,
    onReorderGroups,
  });

  useEffect(() => {
    if (sidebarSearchOpen) {
      sidebarBodyRef.current?.scrollTo({ top: 0 });
      searchInputRef.current?.focus();
    }
  }, [sidebarSearchOpen]);

  // Last committed render order per section ("" = the ungrouped list,
  // otherwise a group id). The delete animation reads this (via
  // getExitAnchor) to place a removed note's exit ghost at the exact visual
  // slot it occupied — a docs-array index can't express that position, since
  // the rendered list is pinned+sorted and split into group/ungrouped
  // sections. Updated post-commit (see the layout effect further down), so
  // during the deletion commit it still describes the pre-deletion render.
  const renderOrderRef = useRef(new Map<string, string[]>());

  const getExitAnchor = useCallback((removedId: string, survivingIds: Set<string>) => {
    for (const [sectionKey, ids] of renderOrderRef.current) {
      const idx = ids.indexOf(removedId);
      if (idx < 0) continue;
      let beforeId: string | null = null;
      for (let i = idx + 1; i < ids.length; i++) {
        if (survivingIds.has(ids[i])) { beforeId = ids[i]; break; }
      }
      return { groupId: sectionKey === "" ? null : sectionKey, beforeId, orderIndex: idx };
    }
    return null;
  }, []);

  const {
    newDocIds, exitingDocs,
    collapsingGroupIds, removingGroupIds, newGroupIds,
    animateGroupRemoval,
  } = useSidebarAnimations({ docs, groups, getExitAnchor });

  useEffect(() => {
    if (!pendingRenameGroupId) return;
    const group = groups.find((g) => g.id === pendingRenameGroupId);
    if (group) {
      // The root pane is inert while All Notes is open; its name field could
      // not take focus there.
      setInAllNotes(false);
      setEditingGroupId(group.id);
      setEditingGroupValue(group.name);
      onPendingRenameGroupIdClear();
    }
  }, [pendingRenameGroupId, groups, onPendingRenameGroupIdClear]);

  useEffect(() => {
    if (!selectMode) {
      setSelectedNoteIds(new Set());
      selectionAnchorIdRef.current = null;
    }
  }, [selectMode]);

  useEffect(() => {
    setSelectedNoteIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (docIdSet.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
    if (selectionAnchorIdRef.current && !docIdSet.has(selectionAnchorIdRef.current)) {
      selectionAnchorIdRef.current = null;
    }
  }, [docIdSet]);


  const [debouncedQuery, setDebouncedQuery] = useState("");
  useEffect(() => {
    if (!sidebarSearchQuery) { setDebouncedQuery(""); return; }
    const timer = setTimeout(() => setDebouncedQuery(sidebarSearchQuery), 250);
    return () => clearTimeout(timer);
  }, [sidebarSearchQuery]);

  const tagQuery = parseTagQuery(debouncedQuery);
  const tagCacheRef = useRef(new Map<string, { content: string; refs: NoteRefs }>());
  const tagRefs = useMemo(() => {
    const cache = tagCacheRef.current;
    if (tagQuery === null) {
      cache.clear();
      return cache;
    }

    const activeIds = new Set<string>();
    docs.forEach((doc, index) => {
      activeIds.add(doc.id);
      const content = index === activeIndex ? getDocumentContent(index) : doc.content;
      if (cache.get(doc.id)?.content !== content) {
        cache.set(doc.id, { content, refs: extractNoteRefs(content) });
      }
    });
    for (const id of cache.keys()) {
      if (!activeIds.has(id)) cache.delete(id);
    }
    return cache;
  }, [docs, activeIndex, getDocumentContent, tagQuery]);

  // Cache stripped note text, and its lowercase form, by content. `docs` is a
  // new array on every autosave commit, so anything derived per note inside
  // filteredDocs runs about once a second while the user types with the
  // search open; per-note work belongs here, keyed by content, not there.
  const strippedCacheRef = useRef(new Map<string, { content: string; stripped: string; lower: string }>());
  const strippedContentMap = useMemo(() => {
    const cache = strippedCacheRef.current;
    // When search is inactive, filteredDocs short-circuits and never reads this
    // map — so drop the stripped body copies rather than retaining one per note
    // for the rest of the session (a third in-memory copy of every body).
    if (!debouncedQuery || tagQuery !== null) {
      cache.clear();
      return cache;
    }
    const activeIds = new Set<string>();
    for (const doc of docs) {
      activeIds.add(doc.id);
      const cached = cache.get(doc.id);
      if (cached && cached.content === doc.content) continue;
      const stripped = stripMarkdownContent(doc.content);
      const lower = stripped.toLowerCase();
      // Share the string when lowercasing changed nothing, so an all-lowercase
      // library is not held twice.
      cache.set(doc.id, { content: doc.content, stripped, lower: lower === stripped ? stripped : lower });
    }
    for (const id of cache.keys()) {
      if (!activeIds.has(id)) cache.delete(id);
    }
    return cache;
  }, [docs, debouncedQuery, tagQuery]);

  const filteredDocs = useMemo(() => {
    const colorOk = (doc: NoteDoc) => !colorFilter || doc.color === colorFilter;
    if (!debouncedQuery) return docs.map((doc, index) => ({
      doc, originalIndex: index, matchType: "title" as MatchType, snippet: null as SearchSnippet | null,
    })).filter(({ doc }) => colorOk(doc))
      .sort((a, b) => compareNotesForSidebar(a.doc, b.doc, notesSortOrder, locale));
    const q = debouncedQuery.toLowerCase();
    const results: { doc: NoteDoc; originalIndex: number; matchType: MatchType; snippet: SearchSnippet | null }[] = [];

    for (let i = 0; i < docs.length; i++) {
      const doc = docs[i];
      if (!colorOk(doc)) continue;
      if (tagQuery !== null) {
        const cached = tagRefs.get(doc.id);
        const snippet = cached && findTagSnippet(cached.refs, tagQuery);
        if (snippet) results.push({ doc, originalIndex: i, matchType: "body", snippet });
        continue;
      }
      const titleMatch = doc.fileName.toLowerCase().includes(q);
      const cached = strippedContentMap.get(doc.id);
      const bodyMatch = !!cached && cached.lower.includes(q);
      if (!titleMatch && !bodyMatch) continue;

      const matchType: MatchType = titleMatch && bodyMatch ? "both" : titleMatch ? "title" : "body";
      const snippet = bodyMatch && cached ? extractSnippet(cached.stripped, cached.lower, debouncedQuery) : null;
      results.push({ doc, originalIndex: i, matchType, snippet });
    }

    results.sort((a, b) => {
      if (!!a.doc.pinned !== !!b.doc.pinned) return a.doc.pinned ? -1 : 1;
      const matchDiff = MATCH_TYPE_ORDER[a.matchType] - MATCH_TYPE_ORDER[b.matchType];
      if (matchDiff !== 0) return matchDiff;
      return compareNotesForSidebar(a.doc, b.doc, notesSortOrder, locale);
    });
    return results;
  }, [docs, debouncedQuery, tagQuery, tagRefs, strippedContentMap, notesSortOrder, locale, colorFilter]);

  useEffect(() => {
    if (editingNoteId !== null && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editingNoteId]);

  useEffect(() => {
    if (editingGroupId !== null && groupInputRef.current) {
      groupInputRef.current.focus();
      groupInputRef.current.select();
    }
  }, [editingGroupId]);


  // Ref-pinned like the row handlers below: commitRename goes to every
  // NoteRow, so a `docs` dependency here would change its identity on every
  // docs commit (each dirty switch, each background save) and defeat
  // React.memo for all rows in both panes. Reads happen at commit time from
  // .current so they always see the latest state.
  const commitRenameStateRef = useRef({ editingNoteId, editingValue, docs, onRenameNote });
  commitRenameStateRef.current = { editingNoteId, editingValue, docs, onRenameNote };
  const commitRename = useCallback(() => {
    const { editingNoteId, editingValue, docs, onRenameNote } = commitRenameStateRef.current;
    if (editingNoteId !== null) {
      // Resolve the index at commit time — docs may have re-sorted since
      // editing began.
      const index = docs.findIndex((d) => d.id === editingNoteId);
      const trimmed = editingValue.trim();
      if (index >= 0 && trimmed && trimmed !== docs[index].fileName) {
        onRenameNote(index, trimmed);
      }
      setEditingNoteId(null);
    }
  }, []);

  const commitGroupRename = useCallback(() => {
    if (editingGroupId !== null) {
      const trimmed = editingGroupValue.trim();
      if (trimmed) {
        onRenameGroup(editingGroupId, trimmed);
      }
      setEditingGroupId(null);
    }
  }, [editingGroupId, editingGroupValue, onRenameGroup]);

  const handleCreateGroup = useCallback(() => {
    const defaultName = i("sidebar.newGroup");
    const newId = onCreateGroup(defaultName);
    if (newId) {
      setInAllNotes(false);
      setEditingGroupId(newId);
      setEditingGroupValue(defaultName);
    }
  }, [locale, onCreateGroup]);

  const handleDoubleClick = useCallback((index: number) => {
    const doc = docs[index];
    if (!doc) return;
    setEditingNoteId(doc.id);
    setEditingValue(doc.fileName);
  }, [docs]);

  const handleMoreClick = useCallback((index: number, doc: NoteDoc, e: React.MouseEvent) => {
    e.stopPropagation();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setContextMenu((prev) => {
      if (prev && prev.anchorNoteId === doc.id) return null;
      return { type: "note", index, noteId: doc.id, anchorIndex: index, anchorNoteId: doc.id, x: rect.left, y: rect.bottom + 2 };
    });
  }, []);

  const handleGroupMoreClick = useCallback((groupId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setContextMenu({ type: "group", index: -1, groupId, x: rect.left, y: rect.bottom + 2 });
  }, []);

  const handleContextMenu = useCallback((index: number, doc: NoteDoc, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const wrapper = (e.currentTarget as HTMLElement);
    const moreBtn = wrapper.querySelector<HTMLElement>("[data-more-btn]");
    if (moreBtn) {
      const rect = moreBtn.getBoundingClientRect();
      setContextMenu({ type: "note", index, noteId: doc.id, anchorIndex: index, anchorNoteId: doc.id, x: rect.left, y: rect.bottom + 2 });
    } else {
      setContextMenu({ type: "note", index, noteId: doc.id, anchorIndex: index, anchorNoteId: doc.id, x: e.clientX, y: e.clientY });
    }
  }, []);

  const handleGroupContextMenu = useCallback((groupId: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const wrapper = (e.currentTarget as HTMLElement);
    const moreBtn = wrapper.querySelector<HTMLElement>("[data-more-btn]");
    if (moreBtn) {
      const rect = moreBtn.getBoundingClientRect();
      setContextMenu({ type: "group", index: -1, groupId, x: rect.left, y: rect.bottom + 2 });
    } else {
      setContextMenu({ type: "group", index: -1, groupId, x: e.clientX, y: e.clientY });
    }
  }, []);

  const sidebarActiveRef = useRef(false);
  // The note whose row last took the pointer or keyboard focus, or null when
  // the activation landed on sidebar chrome or empty space. Stored as an id,
  // not an index: sorting can move a row between activation and keypress.
  //
  // Shortcuts target this row rather than the open note. With focus alone able
  // to activate the sidebar, Tab-ing to a row and pressing Delete would
  // otherwise delete whatever note happened to be open — the row the user is
  // looking at is the one they mean. Clicking a row outside select mode also
  // opens it, so this changes nothing for mouse users.
  const pointedNoteIdRef = useRef<string | null>(null);
  useEffect(() => {
    // Both pointer and focus activate the sidebar. Tracking mousedown alone
    // left every sidebar shortcut dead for keyboard-only users, who reach the
    // note list with Tab and never emit a mousedown (WCAG 2.1.1).
    const activateFrom = (target: EventTarget | null) => {
      const node = target instanceof Node ? target : null;
      const sidebar = document.querySelector("[data-sidebar]");
      const active = !!node && !!sidebar?.contains(node);
      sidebarActiveRef.current = active;
      const element = node instanceof Element ? node : node?.parentElement ?? null;
      const row = active ? element?.closest("[data-note-id]") ?? null : null;
      pointedNoteIdRef.current = row?.getAttribute("data-note-id") ?? null;
      document.documentElement.dataset.sidebarActive = active ? "1" : "";
    };
    const onMouseDown = (e: MouseEvent) => activateFrom(e.target);
    const onFocusIn = (e: FocusEvent) => {
      // Focus moving out of the sidebar to document.body (e.g. a menu closing)
      // must not silently deactivate a sidebar the user is still working in.
      const sidebar = document.querySelector("[data-sidebar]");
      const node = e.target instanceof Node ? e.target : null;
      if (!node || node === document.body) return;
      if (!sidebar?.contains(node) && !sidebarActiveRef.current) return;
      activateFrom(e.target);
    };
    window.addEventListener("mousedown", onMouseDown, true);
    window.addEventListener("focusin", onFocusIn, true);
    return () => {
      window.removeEventListener("mousedown", onMouseDown, true);
      window.removeEventListener("focusin", onFocusIn, true);
    };
  }, []);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (editingNoteId !== null || editingGroupId !== null) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if ((e.target as HTMLElement)?.isContentEditable) return;
      if (!sidebarActiveRef.current) return;

      if (e.key === "Escape" && inAllNotes) {
        e.preventDefault();
        setInAllNotes(false);
        return;
      }

      // Target precedence: the right-clicked note, else the row the pointer or
      // keyboard focus last landed on, else the open note.
      //
      // While a note context menu is open, its items display these shortcut
      // hints next to actions for the RIGHT-CLICKED note. Acting on
      // activeIndex here would teach the wrong mental model ("Delete │
      // Delete" shown for note B, keypress deletes open note A) — so route
      // the shortcut to the menu's target note and close the menu, exactly
      // as if the item had been clicked. A row that took focus without being
      // opened (Tab traversal, or a click in select mode) has the same
      // problem, so it routes the same way.
      //
      // Ids resolve to indices here, at keypress time: a note whose row was
      // pointed at and has since been deleted or filtered out resolves to
      // nothing, and the shortcut falls back rather than hitting a stale row.
      let targetIndex = activeIndex;
      let viaMenu = false;
      let viaPointedRow = false;
      if (contextMenu?.type === "note" && contextMenu.noteId) {
        const idx = docs.findIndex((d) => d.id === contextMenu.noteId);
        if (idx >= 0) {
          targetIndex = idx;
          viaMenu = true;
        }
      }
      if (!viaMenu && pointedNoteIdRef.current) {
        const idx = docs.findIndex((d) => d.id === pointedNoteIdRef.current);
        if (idx >= 0) {
          targetIndex = idx;
          viaPointedRow = true;
        }
      }
      const closeMenuIfRouted = () => { if (viaMenu) setContextMenu(null); };

      const ctrl = e.ctrlKey || e.metaKey;
      // Match letters case-insensitively like useKeyboardShortcuts does: with
      // CapsLock on, Ctrl+R reports key "R", and a case-sensitive compare here
      // would leave the chord unhandled — the hook deliberately lets Ctrl+R
      // through when the sidebar is active, so nothing would preventDefault
      // and the WebView reload accelerator (which ignores CapsLock) would
      // fire. Shift is excluded explicitly on every branch instead.
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (ctrl && !e.shiftKey && !e.altKey && key === "d") {
        e.preventDefault();
        onDuplicateNote(targetIndex);
        closeMenuIfRouted();
      } else if (ctrl && !e.shiftKey && !e.altKey && key === "e") {
        e.preventDefault();
        onExportNote(targetIndex);
        closeMenuIfRouted();
      } else if ((ctrl && !e.shiftKey && !e.altKey && key === "r") || (key === "F2" && !ctrl && !e.shiftKey && !e.altKey)) {
        e.preventDefault();
        handleDoubleClick(targetIndex);
        closeMenuIfRouted();
      } else if (ctrl && e.altKey && !e.shiftKey && key === "p") {
        e.preventDefault();
        onToggleNotePinned(targetIndex);
        closeMenuIfRouted();
      } else if (ctrl && e.altKey && !e.shiftKey && key === "c") {
        e.preventDefault();
        const content = getDocumentContent(targetIndex);
        navigator.clipboard.writeText(content).catch(() => {});
        closeMenuIfRouted();
      } else if (e.key === "Delete" && !ctrl && !e.altKey && !e.shiftKey) {
        // Deleting is the one shortcut here that destroys work, so it needs a
        // note the user actually pointed at: a right-clicked note (viaMenu) or
        // a row that took the last pointer/focus. Sidebar chrome, empty space,
        // and a pointed row that no longer exists all leave Delete inert
        // instead of falling back to whatever note happens to be open.
        if (!viaMenu && !viaPointedRow) return;
        e.preventDefault();
        onDeleteNote(targetIndex);
        closeMenuIfRouted();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [activeIndex, contextMenu, docs, editingNoteId, editingGroupId, getDocumentContent, onDuplicateNote, onExportNote, onToggleNotePinned, onDeleteNote, handleDoubleClick, inAllNotes]);

  const toggleNoteSelection = useCallback((noteId: string, shiftKey = false) => {
    setSelectedNoteIds((prev) => {
      if (shiftKey && selectionAnchorIdRef.current) {
        const visibleNoteIds = visibleNoteIdsRef.current;
        const anchorIndex = visibleNoteIds.indexOf(selectionAnchorIdRef.current);
        const targetIndex = visibleNoteIds.indexOf(noteId);
        if (anchorIndex >= 0 && targetIndex >= 0) {
          const from = Math.min(anchorIndex, targetIndex);
          const to = Math.max(anchorIndex, targetIndex);
          const next = new Set(prev);
          for (const id of visibleNoteIds.slice(from, to + 1)) next.add(id);
          return next;
        }
      }

      const next = new Set(prev);
      if (next.has(noteId)) next.delete(noteId);
      else next.add(noteId);
      selectionAnchorIdRef.current = noteId;
      return next;
    });
  }, []);

  // Refs pin selectMode / selectedNoteIds / contextMenu / isDragging /
  // handleDrag... callbacks so the row-handler identities below stay stable
  // even when those state slices flip. Without this, every selectMode toggle
  // or every contextMenu open would change the handler refs and force every
  // NoteRow to re-render — defeating React.memo. The reads happen at click
  // time from .current so they always see the latest state.
  const selectModeRef = useRef(selectMode);
  selectModeRef.current = selectMode;
  const selectedNoteIdsRef = useRef(selectedNoteIds);
  selectedNoteIdsRef.current = selectedNoteIds;
  const contextMenuRefForRow = useRef(contextMenu);
  contextMenuRefForRow.current = contextMenu;
  const onSwitchDocumentRef = useRef(onSwitchDocument);
  onSwitchDocumentRef.current = onSwitchDocument;
  const handleDragPointerDownRef = useRef(handleDragPointerDown);
  handleDragPointerDownRef.current = handleDragPointerDown;

  const handleRowActivate = useCallback((index: number, doc: NoteDoc, shiftKey: boolean) => {
    if (isDragging.current) return;
    if (selectModeRef.current) {
      toggleNoteSelection(doc.id, shiftKey);
    } else {
      onSwitchDocumentRef.current(index);
    }
  }, [isDragging, toggleNoteSelection]);

  const handleRowContextMenu = useCallback((index: number, doc: NoteDoc, e: React.MouseEvent) => {
    if (isDragging.current) { e.preventDefault(); return; }
    if (selectModeRef.current) {
      if (!selectedNoteIdsRef.current.has(doc.id)) toggleNoteSelection(doc.id);
      e.preventDefault();
      e.stopPropagation();
      setContextMenu({ type: "empty", index: -3, x: e.clientX, y: e.clientY });
    } else {
      handleContextMenu(index, doc, e);
    }
  }, [handleContextMenu, isDragging, toggleNoteSelection]);

  const handleRowMoreClick = useCallback((index: number, doc: NoteDoc, e: React.PointerEvent) => {
    if (selectModeRef.current) {
      if (contextMenuRefForRow.current?.anchorIndex === index) {
        setContextMenu(null);
        return;
      }
      if (!selectedNoteIdsRef.current.has(doc.id)) toggleNoteSelection(doc.id);
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
      setContextMenu({
        type: "empty",
        index: -3,
        anchorIndex: index,
        x: rect.left,
        y: rect.bottom + 2,
      });
    } else {
      handleMoreClick(index, doc, e);
    }
  }, [handleMoreClick, toggleNoteSelection]);

  const handleRowPointerDown = useCallback((e: React.PointerEvent, id: string) => {
    handleDragPointerDownRef.current(e, id);
  }, []);

  const getGroupForNote = useCallback((noteId: string): NoteGroup | null => {
    return groups.find((g) => g.noteIds.includes(noteId)) ?? null;
  }, [groups]);

  // Re-resolve the note menu's row index from its noteId on every render so
  // menu actions always hit the right-clicked note even after the sort effect
  // reshuffles docs. Resolves to null (and closes) if the note vanished.
  const resolvedContextMenu = useMemo(() => {
    if (!contextMenu || contextMenu.type !== "note" || !contextMenu.noteId) return contextMenu;
    const index = docs.findIndex((d) => d.id === contextMenu.noteId);
    if (index < 0) return null;
    return index === contextMenu.index ? contextMenu : { ...contextMenu, index };
  }, [contextMenu, docs]);

  useEffect(() => {
    if (contextMenu && resolvedContextMenu === null) setContextMenu(null);
  }, [contextMenu, resolvedContextMenu]);


  const isSearching = !!debouncedQuery;
  const flatListMode = isSearching || colorFilterActive;

  // Flat-list mode renders no group rows, so a group rename begun there has no
  // name field to end it, and the sidebar ignores every key while one is open.
  useEffect(() => {
    if (flatListMode && editingGroupId !== null) setEditingGroupId(null);
  }, [flatListMode, editingGroupId]);

  type RenderItem =
    { kind: "note"; doc: NoteDoc; originalIndex: number; indented: boolean; matchType?: MatchType; snippet?: SearchSnippet | null }

  type GroupRender = { group: NoteGroup; notes: { doc: NoteDoc; originalIndex: number }[] };

  const { groupRenderList, noteItems } = useMemo(() => {
    if (flatListMode) {
      return {
        groupRenderList: [] as GroupRender[],
        noteItems: filteredDocs.map(({ doc, originalIndex, matchType, snippet }) => ({
          kind: "note" as const, doc, originalIndex, indented: false, matchType, snippet,
        })) as RenderItem[],
      };
    }

    const docsMap = new Map(docs.map((d, i) => [d.id, { doc: d, originalIndex: i }]));
    const gList: GroupRender[] = [];
    const nItems: RenderItem[] = [];

    const sortGroupNotes = (entries: { doc: NoteDoc; originalIndex: number }[]) => {
      return [...entries].sort((a, b) => compareNotesForSidebar(a.doc, b.doc, notesSortOrder, locale));
    };

    for (const group of groups) {
      const showNotes = !group.collapsed || collapsingGroupIds.has(group.id);
      let notes: { doc: NoteDoc; originalIndex: number }[] = [];
      if (showNotes) {
        const entries: { doc: NoteDoc; originalIndex: number }[] = [];
        for (const noteId of group.noteIds) {
          const entry = docsMap.get(noteId);
          if (entry) entries.push(entry);
        }
        notes = sortGroupNotes(entries);
      }
      gList.push({ group, notes });
    }

    const ungrouped = filteredDocs.filter(({ doc }) => !groupedNoteIds.has(doc.id));
    for (const { doc, originalIndex } of ungrouped) {
      nItems.push({ kind: "note", doc, originalIndex, indented: false });
    }

    return { groupRenderList: gList, noteItems: nItems };
  }, [flatListMode, filteredDocs, docs, groups, groupedNoteIds, notesSortOrder, locale, collapsingGroupIds]);

  const visibleNoteIds = useMemo(() => {
    if (inAllNotes) return filteredDocs.map(({ doc }) => doc.id);
    if (flatListMode) return noteItems.map((item) => item.doc.id);

    const ids: string[] = [];
    for (const { notes } of groupRenderList) {
      for (const { doc } of notes) ids.push(doc.id);
    }
    for (const item of noteItems) ids.push(item.doc.id);
    return ids;
  }, [filteredDocs, flatListMode, groupRenderList, inAllNotes, noteItems]);
  visibleNoteIdsRef.current = visibleNoteIds;

  // Refresh the render-order snapshot after every commit. Deliberately a
  // layout effect declared *after* useSidebarAnimations: on the deletion
  // commit the hook's own layout effect reads the previous (pre-deletion)
  // order first, then this one overwrites it with the new order.
  useLayoutEffect(() => {
    const order = new Map<string, string[]>();
    order.set("", noteItems.map((item) => item.doc.id));
    for (const { group, notes } of groupRenderList) {
      order.set(group.id, notes.map(({ doc }) => doc.id));
    }
    renderOrderRef.current = order;
  });

  // Re-measure the fade masks when the rendered lists or container size change,
  // so an overflowing list always shows its bottom fade — even before any scroll.
  useLayoutEffect(() => {
    const el = sidebarBodyRef.current;
    if (!el) return;
    const measure = () => measureScrollEdges(el, setScrollAtTop, setScrollAtBottom);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [measureScrollEdges, groupRenderList, noteItems, inAllNotes, flatListMode]);

  useLayoutEffect(() => {
    const el = allNotesScrollRef.current;
    if (!el) return;
    const measure = () => measureScrollEdges(el, setAllScrollTop, setAllScrollBottom);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [measureScrollEdges, filteredDocs, inAllNotes]);

  const cancelEditing = useCallback(() => {
    setEditingNoteId(null);
  }, []);

  // Ghost of a just-deleted note: a static replica of its row, left at the
  // exact slot the note occupied so it can fade out and collapse in place
  // (docSlideOut) while the rows below slide up smoothly into the freed slot.
  const renderExitGhost = (ghost: ExitingDoc) => (
    <div
      key={`exit-${ghost.doc.id}`}
      className={mergeClasses(styles.docItemWrapper, styles.docItemExit)}
      aria-hidden="true"
    >
      <Button
        appearance="subtle"
        size="small"
        tabIndex={-1}
        icon={
          <span className={styles.docItemIcon} style={ghost.doc.color ? { color: colorHex(ghost.doc.color) } : undefined}>
            {ghost.doc.pinned ? <PinRegular /> : <DocumentRegular />}
          </span>
        }
        className={mergeClasses(styles.docItem, ghost.groupId !== null && styles.docItemIndented)}
      >
        <span className={styles.docName}>{ghost.doc.fileName}</span>
        <span className={styles.docTrailing}>
          <span className={styles.docTimestamp}>
            {formatTimestamp(
              notesSortOrder.startsWith("created") ? ghost.doc.createdAt : ghost.doc.updatedAt,
              locale,
            )}
          </span>
        </span>
      </Button>
    </div>
  );

  // Exit ghosts anchored to a section slot: the ones that sat right above
  // the surviving note `beforeId` (null = at the end of the section).
  const exitGhostsAt = (sectionGroupId: string | null, beforeId: string | null) =>
    exitingDocs
      .filter((g) => g.groupId === sectionGroupId && g.beforeId === beforeId)
      .sort((a, b) => a.orderIndex - b.orderIndex)
      .map(renderExitGhost);

  const renderNoteItem = (
    doc: NoteDoc,
    originalIndex: number,
    indented: boolean,
    opts: {
      snippet?: SearchSnippet | null;
      noDrag?: boolean;
      skipOffscreen?: boolean;
      paneActive?: boolean;
      groupId?: string;
    } = {},
  ) => {
    const { snippet = null, noDrag = false, skipOffscreen = false, paneActive = true, groupId } = opts;
    const isActive = originalIndex === activeIndex;
    const isSelected = selectedNoteIds.has(doc.id);
    const isContextTarget = contextMenu?.type === "note" && contextMenu.noteId === doc.id;
    const isEditing = editingNoteId === doc.id && paneActive;
    const isNew = newDocIds.has(doc.id);

    return (
      <NoteRow
        key={doc.id}
        doc={doc}
        originalIndex={originalIndex}
        indented={indented}
        isActive={isActive}
        isSelected={isSelected}
        isContextTarget={isContextTarget}
        isEditing={isEditing}
        isNew={isNew}
        isSearching={isSearching}
        snippet={snippet}
        noDrag={noDrag}
        skipOffscreen={skipOffscreen}
        groupId={groupId}
        selectMode={selectMode}
        locale={locale}
        notesSortOrder={notesSortOrder}
        styles={styles}
        editingValue={editingValue}
        inputRef={inputRef}
        onEditingValueChange={setEditingValue}
        onCommitRename={commitRename}
        onCancelRename={cancelEditing}
        onActivate={handleRowActivate}
        onContextMenu={handleRowContextMenu}
        onMoreClick={handleRowMoreClick}
        onPointerDown={handleRowPointerDown}
        onCheckboxClick={toggleNoteSelection}
      />
    );
  };

  const renderGroupHeader = (group: NoteGroup) => {
    const isEditing = editingGroupId === group.id;
    const isContextTarget = contextMenu?.type === "group" && contextMenu.groupId === group.id;
    const noteCount = group.noteIds.filter((id) => docIdSet.has(id)).length;
    const isRemoving = removingGroupIds.has(group.id);
    const activeDocId = docs[activeIndex]?.id ?? null;
    const isActiveGroup =
      !!activeDocId && group.collapsed && group.noteIds.includes(activeDocId);

    return (
      <div
        key={`group-${group.id}`}
        data-group-item
        data-group-id={group.id}
        className={mergeClasses(
          styles.docItemWrapper,
          newGroupIds.has(group.id) && styles.docItemNew,
          isRemoving && styles.groupCollapseOut,
        )}
        onPointerDown={(e) => handleGroupDragPointerDown(e, group.id)}
        onContextMenu={(e) => {
          if (isDraggingGroup.current) { e.preventDefault(); return; }
          handleGroupContextMenu(group.id, e);
        }}
      >
        <Button
          appearance="subtle"
          className={mergeClasses(
            styles.groupHeader,
            isActiveGroup && styles.groupHeaderActive,
          )}
          size="small"
          onClick={() => {
            if (isDraggingGroup.current) return;
            if (!isEditing) onToggleGroupCollapsed(group.id);
          }}
        >
          <span className={mergeClasses(
            styles.groupChevron,
            !group.collapsed && styles.groupChevronExpanded,
          )}>
            <ChevronRightRegular fontSize={12} />
          </span>
          {isEditing ? (
            <input
              ref={groupInputRef}
              className={styles.groupNameInput}
              value={editingGroupValue}
              onChange={(e) => setEditingGroupValue(e.target.value)}
              onBlur={commitGroupRename}
              onKeyDown={(e) => {
                if (e.key === "Enter") { e.preventDefault(); commitGroupRename(); }
                if (e.key === "Escape") { e.preventDefault(); setEditingGroupId(null); }
              }}
              onClick={(e) => e.stopPropagation()}
              style={{ pointerEvents: "auto" }}
            />
          ) : (
            <>
              <span className={styles.groupName}>{group.name}</span>
              <span
                data-doc-trailing
                className={mergeClasses(
                  styles.groupCount,
                  isContextTarget && styles.docTrailingHidden,
                )}
              >{noteCount}</span>
            </>
          )}
        </Button>

        {!isEditing && (
          <Button
            data-more-btn
            appearance="subtle"
            className={mergeClasses(
              styles.moreBtn,
              isContextTarget && styles.moreBtnActive,
            )}
            onClick={(e) => handleGroupMoreClick(group.id, e)}
            size="small"
          >
            <MoreHorizontalRegular fontSize={16} />
          </Button>
        )}
      </div>
    );
  };

  return (
    <div
      className={styles.sidebar}
      data-sidebar
      tabIndex={-1}
      style={{
        outline: "none",
        "--update-dot-color": isDarkMode ? tokens.colorBrandForeground1 : tokens.colorBrandBackground,
      } as React.CSSProperties}
    >
      <div className={styles.sidebarFixed}>
        <div className={mergeClasses(styles.searchBoxWrapper, sidebarSearchOpen && styles.searchBoxWrapperOpen)}>
          <div className={styles.searchBox}>
            <input
              ref={searchInputRef}
              className={styles.searchInput}
              value={sidebarSearchQuery}
              onChange={(e) => onSidebarSearchQueryChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  onSidebarSearchClose();
                }
              }}
              placeholder={i("search.sidebarPlaceholder")}
              spellCheck={false}
              tabIndex={sidebarSearchOpen ? 0 : -1}
            />
            <Button
              appearance="subtle"
              className={styles.searchCloseBtn}
              onClick={onSidebarSearchClose}
              size="small"
              tabIndex={sidebarSearchOpen ? 0 : -1}
            >
              <DismissRegular fontSize={14} />
            </Button>
          </div>
        </div>

        <Button
          appearance="subtle"
          icon={<DocumentAddRegular />}
          className={styles.newDocItem}
          onClick={onNewNote}
          size="small"
        >
          {i("sidebar.newNote")}
          <span className="new-doc-shortcut">Ctrl+N</span>
        </Button>

        {colorFilter && (
          <div className={styles.filterChip} role="status" aria-live="polite">
            <span
              className={styles.filterChipDot}
              style={{ backgroundColor: colorHex(colorFilter) }}
              aria-hidden
            />
            <span className={styles.filterChipText}>
              {i("sidebar.colorFilterChip")}
            </span>
            <Tooltip content={i("sidebar.colorFilterChip.clear")} relationship="label" withArrow>
              <Button
                appearance="subtle"
                size="small"
                className={styles.filterChipClear}
                icon={<DismissRegular fontSize={12} />}
                onClick={onClearColorFilter}
                aria-label={i("sidebar.colorFilterChip.clear")}
              />
            </Tooltip>
          </div>
        )}
      </div>

      <div className={styles.bodyArea}>
        <div className={mergeClasses(styles.viewTrack, inAllNotes && styles.viewTrackShifted)}>
          {/* Root view */}
          <div
            ref={sidebarBodyRef}
            className={styles.body}
            data-sidebar-body
            inert={inAllNotes}
            data-scroll-top={scrollAtTop ? "true" : "false"}
            data-scroll-bottom={scrollAtBottom ? "true" : "false"}
            data-mask-active={bodyMaskActive ? "true" : "false"}
            onScroll={(e) => {
              measureScrollEdges(e.target as HTMLElement, setScrollAtTop, setScrollAtBottom);
            }}
            onContextMenu={(e) => {
              if ((e.target as HTMLElement).closest("[data-doc-item]")) return;
              if ((e.target as HTMLElement).closest("[data-group-item]")) return;
              e.preventDefault();
              e.stopPropagation();
              setContextMenu({ type: "empty", index: -1, x: e.clientX, y: e.clientY });
            }}
          >
            {!flatListMode && docs.length > 0 && groups.length > 0 && (
              <Button
                appearance="subtle"
                size="small"
                icon={<DocumentMultipleRegular />}
                className={styles.allNotesEntry}
                onClick={() => setInAllNotes(true)}
              >
                <span className={styles.allNotesEntryName}>{i("sidebar.allNotes")}</span>
                <span className={styles.allNotesEntryCount}>{docs.length}</span>
                <ChevronRightRegular fontSize={14} className={styles.allNotesEntryChevron} />
              </Button>
            )}
            {groupRenderList.length === 0 && noteItems.length === 0 && exitingDocs.length === 0 ? (
              <span className={styles.empty}>{debouncedQuery ? i("search.noResults") : sidebarSearchQuery ? "" : colorFilterActive ? i("sidebar.colorFilterEmpty") : i("sidebar.empty")}</span>
            ) : (
              <>
                {!flatListMode && (
                  <div
                    data-groups-section
                    className={mergeClasses(styles.groupsSection, groups.length === 0 && styles.groupsSectionHidden)}
                  >
                    <div className={styles.groupsSectionInner}>
                      <span className={styles.sectionLabel}>{i("sidebar.groupsLabel")}</span>
                      {groupRenderList.map(({ group, notes }) => {
                        const collapsed = group.collapsed || removingGroupIds.has(group.id);
                        return (
                          <Fragment key={`grp-${group.id}`}>
                            {renderGroupHeader(group)}
                            <div
                              className={mergeClasses(
                                styles.groupNotesSlide,
                                collapsed && styles.groupNotesSlideCollapsed,
                              )}
                            >
                              <div className={styles.groupNotesSlideInner}>
                                {notes.map(({ doc, originalIndex }) => (
                                  <Fragment key={doc.id}>
                                    {exitGhostsAt(group.id, doc.id)}
                                    {renderNoteItem(doc, originalIndex, true, { paneActive: !inAllNotes, groupId: group.id })}
                                  </Fragment>
                                ))}
                                {exitGhostsAt(group.id, null)}
                              </div>
                            </div>
                          </Fragment>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div data-notes-section className={styles.notesSection}>
                  {!flatListMode && (noteItems.length > 0 || exitingDocs.some((g) => g.groupId === null)) && (
                    <span className={styles.sectionLabel}>{i("sidebar.notesLabel")}</span>
                  )}
                  {noteItems.map((item) => (
                    <Fragment key={item.doc.id}>
                      {exitGhostsAt(null, item.doc.id)}
                      {renderNoteItem(item.doc, item.originalIndex, item.indented, {
                        snippet: item.snippet,
                        // Only the flat variants of this list render every note
                        // at once; the grouped view stays fully laid out so
                        // drag-to-group measurement is unaffected.
                        skipOffscreen: flatListMode,
                        paneActive: !inAllNotes,
                      })}
                    </Fragment>
                  ))}
                  {exitGhostsAt(null, null)}
                </div>
              </>
            )}
          </div>

          {/* All Notes view */}
          <div className={styles.allNotesPane} inert={!inAllNotes}>
            <Button
              appearance="subtle"
              size="small"
              icon={<ChevronLeftRegular className={styles.allNotesHeaderIcon} />}
              className={styles.allNotesHeader}
              onClick={() => setInAllNotes(false)}
            >
              <span className={styles.allNotesHeaderLabel}>{i("sidebar.allNotes")}</span>
            </Button>
            <div
              ref={allNotesScrollRef}
              className={styles.allNotesScroll}
              data-scroll-top={allScrollTop ? "true" : "false"}
              data-scroll-bottom={allScrollBottom ? "true" : "false"}
              data-mask-active={allMaskActive ? "true" : "false"}
              onScroll={(e) => {
                measureScrollEdges(e.target as HTMLElement, setAllScrollTop, setAllScrollBottom);
              }}
              onContextMenu={(e) => {
                if ((e.target as HTMLElement).closest("[data-doc-item]")) return;
                e.preventDefault();
                e.stopPropagation();
                setContextMenu({ type: "empty", index: -1, x: e.clientX, y: e.clientY });
              }}
            >
              {filteredDocs.length === 0 ? (
                <span className={styles.empty}>{debouncedQuery ? i("search.noResults") : colorFilterActive ? i("sidebar.colorFilterEmpty") : i("sidebar.empty")}</span>
              ) : (
                filteredDocs.map(({ doc, originalIndex, snippet }) => (
                  renderNoteItem(doc, originalIndex, false, {
                    snippet,
                    noDrag: true,
                    skipOffscreen: true,
                    paneActive: inAllNotes,
                  })
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {selectMode && (
        <div className={styles.selectToolbar}>
          <span className={styles.selectInfo}>
            {selectedNoteIds.size}{i("sidebar.nSelected")}
          </span>
          <span style={{ flex: 1 }} />
          {selectedNoteIds.size > 0 && groups.length > 0 && (
            <Tooltip content={i("sidebar.moveToGroup")} relationship="label" positioning="above">
              <Button
                appearance="subtle"
                icon={<FolderArrowRightRegular />}
                className={styles.selectActionBtn}
                size="small"
                onClick={(e) => {
                  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                  setContextMenu({ type: "empty", index: -2, x: rect.left, y: rect.top - 4 });
                }}
              />
            </Tooltip>
          )}
          {selectedNoteIds.size > 0 && (
            <Tooltip content={i("sidebar.newGroupFromSelection")} relationship="label" positioning="above">
              <Button
                appearance="subtle"
                icon={<FolderAddRegular />}
                className={styles.selectActionBtn}
                size="small"
                onClick={() => {
                  const ids = Array.from(selectedNoteIds);
                  onCreateGroup(i("sidebar.newGroup"), ids);
                  onSelectModeChange(false);
                }}
              />
            </Tooltip>
          )}
          {selectedNoteIds.size > 0 && Array.from(selectedNoteIds).some((id) => groupedNoteIds.has(id)) && (
            <Tooltip content={i("sidebar.removeFromGroup")} relationship="label" positioning="above">
              <Button
                appearance="subtle"
                icon={<FolderSubtractRegular />}
                className={styles.selectActionBtn}
                size="small"
                onClick={() => {
                  for (const id of selectedNoteIds) onRemoveNoteFromGroup(id);
                  onSelectModeChange(false);
                }}
              />
            </Tooltip>
          )}
          {selectedNoteIds.size > 0 && (
            <Tooltip content={i("sidebar.deleteSelected")} relationship="label" positioning="above">
              <Button
                appearance="subtle"
                icon={<DeleteRegular />}
                className={mergeClasses(styles.selectActionBtn, styles.contextMenuDanger)}
                size="small"
                onClick={() => {
                  onDeleteNotes(docs.filter((d) => selectedNoteIds.has(d.id)).map((d) => d.id));
                  onSelectModeChange(false);
                }}
              />
            </Tooltip>
          )}
          <span style={{ width: "1px", height: "16px", backgroundColor: tokens.colorNeutralStroke2, marginLeft: "2px", marginRight: "2px", flexShrink: 0 }} />
          <Tooltip content={i("sidebar.cancelSelect")} relationship="label" positioning="above">
            <Button
              appearance="subtle"
              icon={<DismissRegular />}
              className={styles.selectActionBtn}
              size="small"
              style={{ opacity: 0.5 }}
              onClick={() => onSelectModeChange(false)}
            />
          </Tooltip>
        </div>
      )}

      {deleteUndoToast && (
        <div
          key={deleteUndoToast.key}
          className={styles.undoToast}
          onMouseEnter={onDeleteUndoToastHoverStart}
          onMouseLeave={onDeleteUndoToastHoverEnd}
        >
          <span className={styles.undoToastText}>
            {deleteUndoToast.ids.length > 1
              ? `${deleteUndoToast.ids.length}${i("sidebar.nNotesDeleted")}`
              : i("sidebar.noteDeleted")}
          </span>
          <Button
            appearance="subtle"
            size="small"
            className={styles.undoToastBtn}
            onClick={() => { void onUndoDelete(deleteUndoToast.ids); }}
          >
            {i("sidebar.undo")}
          </Button>
          <Button
            appearance="subtle"
            size="small"
            icon={<DismissRegular fontSize={12} />}
            className={styles.undoToastDismiss}
            onClick={onDismissDeleteUndoToast}
          />
        </div>
      )}

      {!selectMode && (
        <div className={styles.footer}>
          <Button
            appearance="subtle"
            icon={<SettingsRegular />}
            className={styles.settingsBtn}
            size="small"
            onClick={onOpenSettings}
          >
            {i("sidebar.settings")}
            {updateAvailable && <span className={styles.updateDot} />}
          </Button>
        </div>
      )}

      <SidebarContextMenus
        docs={docs}
        groups={groups}
        groupedNoteIds={groupedNoteIds}
        selectedNoteIds={selectedNoteIds}
        locale={locale}
        contextMenu={resolvedContextMenu}
        onContextMenuChange={setContextMenu}
        onNewNote={onNewNote}
        onDeleteNote={onDeleteNote}
        onDuplicateNote={onDuplicateNote}
        onExportNote={onExportNote}
        onToggleNotePinned={onToggleNotePinned}
        onSetNoteColor={onSetNoteColor}
        onSetNotesColor={onSetNotesColor}
        onSetNotesPinned={onSetNotesPinned}
        onImportFile={onImportFile}
        onCreateGroup={onCreateGroup}
        onDeleteGroup={onDeleteGroup}
        onUngroupGroup={onUngroupGroup}
        onAddNoteToGroup={onAddNoteToGroup}
        onRemoveNoteFromGroup={onRemoveNoteFromGroup}
        onMoveNotesToGroup={onMoveNotesToGroup}
        onDeleteNotes={onDeleteNotes}
        onDeleteGroupAndNotes={onDeleteGroupAndNotes}
        onSelectModeChange={onSelectModeChange}
        getDocumentContent={getDocumentContent}
        getGroupForNote={getGroupForNote}
        animateGroupRemoval={animateGroupRemoval}
        onStartRename={handleDoubleClick}
        onStartGroupRename={(groupId, name) => {
          setEditingGroupId(groupId);
          setEditingGroupValue(name);
        }}
        onCreateGroupAndRename={handleCreateGroup}
        createGroupDisabled={flatListMode}
      />
    </div>
  );
});
