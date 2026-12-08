import { findDocByTitle, undoSavedEscaping } from "../extensions/WikiLink";
import { frontMatterEnd } from "./frontMatter";
import { normalizeNoteTitle, stripMarkdownContent } from "./noteText";
import type { NoteDoc, NoteGroup } from "./noteTypes";

/** A `[[target]]` found in a note, with the line it sits on as plain text. */
export interface WikiLinkRef {
  target: string;
  context: string;
}

export interface NoteRefs {
  links: WikiLinkRef[];
  tags: string[];
  tagDetails: ReadonlyMap<string, { label: string; snippet: TagSnippet }>;
}

interface TagSnippet { before: string; match: string; after: string }

export interface NoteTag {
  tag: string;
  label: string;
  count: number;
}

const WIKI_LINK = /\[\[([^\[\]\n]+)\]\]/g;
const FENCE_OPEN = /^(`{3,}|~{3,})/;
const FENCE_PREFIX = /^(?:\s*(?:>\s?|(?:[-+*]|\d{1,9}[.)])\s+))+\s*/;
const MAX_CONTEXT = 160;
const TAG_CHAR = String.raw`[\p{L}\p{M}\p{N}_/-]`;
const TAG_START = String.raw`(?<!\S)#`;
export const TAG_PATTERN = new RegExp(TAG_START + "(" + TAG_CHAR + "+)", "gu");
export const TAG_SUGGESTION_PATTERN = new RegExp(TAG_PATTERN.source + "$", "u");
const MARKDOWN_TAG_PATTERN = new RegExp(TAG_START + String.raw`((?:${TAG_CHAR}|\\_)+)`, "gu");

export function normalizeTag(tag: string): string {
  return tag.normalize("NFC").toLowerCase().normalize("NFC");
}

export function* matchTags(text: string, markdown = false) {
  for (const match of text.matchAll(markdown ? MARKDOWN_TAG_PATTERN : TAG_PATTERN)) {
    const spelling = match[1].replace(/[/-]+$/, "");
    const label = markdown ? spelling.replace(/\\_/g, "_") : spelling;
    if (/\p{L}/u.test(label)) {
      yield { tag: normalizeTag(label), label, from: match.index, to: match.index + 1 + spelling.length };
    }
  }
}

export function parseTagQuery(query: string): string | null {
  const text = query.trim();
  const match = TAG_SUGGESTION_PATTERN.exec(text);
  if (match?.index !== 0 || !/\p{L}/u.test(match[1])) return null;
  return normalizeTag(match[1].replace(/[/-]+$/, ""));
}

function matchesTag(candidate: string, tag: string): boolean {
  return candidate === tag || candidate.startsWith(tag + "/");
}

export function noteHasTag(refs: NoteRefs, tag: string): boolean {
  const wanted = normalizeTag(tag);
  return refs.tags.some((candidate) => matchesTag(candidate, wanted));
}

export function findTagSnippet(refs: NoteRefs, tag: string): TagSnippet | null {
  for (const [candidate, { snippet }] of refs.tagDetails) {
    if (matchesTag(candidate, tag)) return snippet;
  }
  return null;
}

export function collectTags(docs: readonly NoteDoc[], refsOf: (doc: NoteDoc) => NoteRefs): NoteTag[] {
  const tags = new Map<string, NoteTag>();
  for (const doc of docs) {
    for (const [tag, { label }] of refsOf(doc).tagDetails) {
      const entry = tags.get(tag);
      if (entry) entry.count++;
      else tags.set(tag, { tag, label, count: 1 });
    }
  }
  return [...tags.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

// Replaces each inline code span, delimiters included, with filler of the same
// length, so nothing inside it reads as a link and later columns stay put.
function blankCodeSpans(line: string, placeholder: string): string {
  if (!line.includes("`")) return line;
  let out = "";
  let i = 0;
  while (i < line.length) {
    if (line[i] !== "`") {
      out += line[i++];
      continue;
    }
    let run = 1;
    while (line[i + run] === "`") run++;
    const fence = "`".repeat(run);
    let close = line.indexOf(fence, i + run);
    // A closing run must be exactly as long as the opening one.
    while (close >= 0 && line[close + run] === "`") {
      let skip = close;
      while (line[skip] === "`") skip++;
      close = line.indexOf(fence, skip);
    }
    if (close < 0) {
      out += fence;
      i += run;
      continue;
    }
    out += placeholder.repeat(close + run - i);
    i = close + run;
  }
  return out;
}

/**
 * Calls `visit` with every line of `markdown` that holds prose, with inline
 * code blanked out: front matter, fenced code, `$$` math blocks and HTML
 * comments are skipped, as the editor keeps them as source. Indented code
 * blocks are not recognised; their lines read as prose.
 */
export function forEachProseLine(
  markdown: string,
  visit: (line: string, original: string) => void,
  codePlaceholder = " ",
): void {
  let pos = frontMatterEnd(markdown);
  let fence: { char: string; length: number } | null = null;
  let inMath = false;
  let inComment = false;
  while (pos <= markdown.length) {
    const newline = markdown.indexOf("\n", pos);
    const end = newline === -1 ? markdown.length : newline;
    let line = markdown.slice(pos, end).replace(/\r$/, "");
    pos = end + 1;

    // Fences and math also open inside quotes and list items.
    const body = line.replace(/^(?:\s*>)*\s*/, "");
    if (fence) {
      const run = /^(`+|~+)\s*$/.exec(body)?.[1];
      if (run && run[0] === fence.char && run.length >= fence.length) fence = null;
      continue;
    }
    if (inMath) {
      if (body.trimEnd().endsWith("$$")) inMath = false;
      continue;
    }
    const opener = body.replace(FENCE_PREFIX, "");
    const open = FENCE_OPEN.exec(opener);
    if (open) {
      // A backtick fence's info string cannot hold a backtick.
      if (open[1][0] !== "`" || !opener.slice(open[1].length).includes("`")) {
        fence = { char: open[1][0], length: open[1].length };
        continue;
      }
    }
    if (body.startsWith("$$")) {
      const rest = body.slice(2).trimEnd();
      if (!rest.endsWith("$$")) inMath = true;
      continue;
    }

    if (inComment || line.includes("<!--")) {
      let kept = "";
      let i = 0;
      while (i < line.length) {
        if (inComment) {
          const close = line.indexOf("-->", i);
          if (close < 0) { i = line.length; break; }
          inComment = false;
          i = close + 3;
        } else {
          const openAt = line.indexOf("<!--", i);
          if (openAt < 0) { kept += line.slice(i); break; }
          kept += line.slice(i, openAt);
          inComment = true;
          i = openAt + 4;
        }
      }
      line = kept;
    }
    if (line.trim()) visit(blankCodeSpans(line, codePlaceholder), line);
  }
}

function contextOf(line: string): string {
  // Plain text for display: the serializer's backslash escapes go too.
  const plain = stripMarkdownContent(line).replace(/\\([!-/:-@[-`{-~])/g, "$1");
  return plain.length > MAX_CONTEXT ? `${plain.slice(0, MAX_CONTEXT - 1)}…` : plain;
}

/** The references a note's Markdown makes, read the way the editor parses them. */
export function extractNoteRefs(markdown: string): NoteRefs {
  const links: WikiLinkRef[] = [];
  const tagDetails = new Map<string, { label: string; snippet: TagSnippet }>();
  forEachProseLine(markdown, (line, original) => {
    let context: string | null = null;
    const masked = line.replace(WIKI_LINK, (span, body: string) => {
      // The tokenizer's own reading of a target (WikiLink.ts).
      const target = undoSavedEscaping(body.replace(/\ufffc/g, " ").trim());
      if (!target) return span;
      context ??= contextOf(line.replace(/\ufffc/g, " "));
      links.push({ target, context });
      return "\ufffc".repeat(span.length);
    });
    for (const { tag, label, from, to } of matchTags(masked, true)) {
      if (tagDetails.has(tag)) continue;
      const half = Math.max(0, Math.floor((80 - (to - from)) / 2));
      const start = Math.max(0, from - half);
      const end = Math.min(original.length, to + half);
      tagDetails.set(tag, {
        label,
        snippet: {
          before: (start > 0 ? "..." : "") + original.slice(start, from),
          match: "#" + label,
          after: original.slice(to, end) + (end < original.length ? "..." : ""),
        },
      });
    }
  }, "\ufffc");
  return { links, tags: [...tagDetails.keys()], tagDetails };
}

/**
 * Extracted references per note, recomputed only for a note whose content
 * changed. `docs` is a new array on every autosave, so the per-note scan must
 * not run for the whole library each time.
 */
export class NoteRefIndex {
  private cache = new Map<string, { content: string; refs: NoteRefs }>();

  refsOf(doc: NoteDoc): NoteRefs {
    const cached = this.cache.get(doc.id);
    if (cached && cached.content === doc.content) return cached.refs;
    const refs = extractNoteRefs(doc.content);
    this.cache.set(doc.id, { content: doc.content, refs });
    return refs;
  }

  /** Drops notes no longer in the library, so their bodies are not retained. */
  retain(docs: readonly NoteDoc[]): void {
    if (!this.cache.size) return;
    const live = new Set(docs.map((doc) => doc.id));
    for (const id of this.cache.keys()) if (!live.has(id)) this.cache.delete(id);
  }
}

export interface Backlink {
  noteId: string;
  title: string;
  /** Plain text of each line in the source note that links here. */
  contexts: string[];
}

/**
 * Notes whose wiki links resolve to `target`. Each link is resolved from its
 * own note, by the rule a click on it uses (`findDocByTitle`), so a title
 * shared by two notes is credited to the one the link would open.
 */
export function findBacklinks(
  target: NoteDoc,
  docs: NoteDoc[],
  groups: readonly NoteGroup[],
  refsOf: (doc: NoteDoc) => NoteRefs,
): Backlink[] {
  const wanted = normalizeNoteTitle(target.fileName);
  if (!wanted) return [];
  const result: (Backlink & { updatedAt: number })[] = [];
  for (const source of docs) {
    if (source.id === target.id) continue;
    let contexts: string[] | null = null;
    for (const link of refsOf(source).links) {
      if (normalizeNoteTitle(link.target) !== wanted) continue;
      const resolved = findDocByTitle(docs, link.target, { fromNoteId: source.id, groups });
      if (resolved?.id !== target.id) continue;
      contexts ??= [];
      if (link.context && !contexts.includes(link.context)) contexts.push(link.context);
    }
    if (contexts) {
      result.push({ noteId: source.id, title: source.fileName, contexts, updatedAt: source.updatedAt });
    }
  }
  result.sort((a, b) => b.updatedAt - a.updatedAt);
  return result.map(({ noteId, title, contexts }) => ({ noteId, title, contexts }));
}
