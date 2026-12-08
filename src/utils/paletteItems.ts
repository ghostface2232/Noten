import { fuzzyMatch } from "./fuzzyMatch";
import { normalizeNoteTitle } from "./noteText";
import type { NoteDoc } from "./noteTypes";
import type { NoteTag } from "./noteRefs";

export const COMMAND_PREFIX = ">";
export const TAG_PREFIX = "#";
const MAX_RESULTS = 50;

export interface PaletteCommand {
  id: string;
  label: string;
  shortcut?: string;
  run: () => void;
}

export type PaletteItem =
  | { kind: "note"; key: string; noteId: string; title: string; indices: number[] }
  | { kind: "create"; key: string; title: string }
  | ({ kind: "tag"; key: string; indices: number[] } & NoteTag)
  | { kind: "command"; key: string; command: PaletteCommand; indices: number[] };

export type PaletteMode = "notes" | "commands" | "tags";

export function paletteMode(query: string): PaletteMode {
  if (query.startsWith(COMMAND_PREFIX)) return "commands";
  return query.startsWith(TAG_PREFIX) ? "tags" : "notes";
}

interface Scored<T> {
  item: T;
  score: number;
  updatedAt: number;
}

function byScore<T>(a: Scored<T>, b: Scored<T>): number {
  return b.score - a.score || b.updatedAt - a.updatedAt;
}

/**
 * The palette's rows for a query. Note titles are matched fuzzily (with
 * Korean initial consonants); a query starting with `>` lists commands
 * instead. With no query, the most recently updated notes other than the
 * open one are listed. A query no title equals offers to create that note.
 */
export function buildPaletteItems(
  query: string,
  docs: readonly NoteDoc[],
  activeNoteId: string | null,
  commands: readonly PaletteCommand[],
  tags: readonly NoteTag[] = [],
): PaletteItem[] {
  const mode = paletteMode(query);
  if (mode === "tags") {
    const needle = query.slice(TAG_PREFIX.length);
    const scored: { item: PaletteItem; score: number; count: number; label: string }[] = [];
    for (const tag of tags) {
      const match = fuzzyMatch(needle, tag.label);
      if (!match) continue;
      const item: PaletteItem = { ...tag, kind: "tag", key: `tag:${tag.tag}`, indices: match.indices };
      scored.push({ item, score: match.score, count: tag.count, label: tag.label });
    }
    return scored.sort((a, b) => b.score - a.score || b.count - a.count || a.label.localeCompare(b.label))
      .slice(0, MAX_RESULTS).map(({ item }) => item);
  }
  if (mode === "commands") {
    const needle = query.slice(COMMAND_PREFIX.length);
    const scored: Scored<PaletteItem>[] = [];
    commands.forEach((command, index) => {
      const match = fuzzyMatch(needle, command.label);
      if (!match) return;
      scored.push({
        item: { kind: "command", key: `command:${command.id}`, command, indices: match.indices },
        score: match.score,
        // Keep the declared order among equal scores (an empty query).
        updatedAt: -index,
      });
    });
    return scored.sort(byScore).map((entry) => entry.item);
  }

  const trimmed = query.trim();
  if (!trimmed) {
    return docs
      .filter((doc) => doc.id !== activeNoteId)
      .slice()
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_RESULTS)
      .map((doc) => ({ kind: "note", key: `note:${doc.id}`, noteId: doc.id, title: doc.fileName, indices: [] }));
  }

  const scored: Scored<PaletteItem>[] = [];
  const wanted = normalizeNoteTitle(trimmed);
  let exactExists = false;
  for (const doc of docs) {
    if (normalizeNoteTitle(doc.fileName) === wanted) exactExists = true;
    const match = fuzzyMatch(trimmed, doc.fileName);
    if (!match) continue;
    scored.push({
      item: { kind: "note", key: `note:${doc.id}`, noteId: doc.id, title: doc.fileName, indices: match.indices },
      score: match.score,
      updatedAt: doc.updatedAt,
    });
  }
  const items = scored.sort(byScore).slice(0, MAX_RESULTS).map((entry) => entry.item);
  if (!exactExists) items.push({ kind: "create", key: "create", title: trimmed });
  return items;
}
