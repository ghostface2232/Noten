import { inlineMathSpans } from "../extensions/RawMarkdown";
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
const MAX_CONTEXT = 160;
const TAG_CHAR = String.raw`[\p{L}\p{M}\p{N}_/-]`;
const TAG_START = String.raw`(?<!\S)#`;
export const TAG_PATTERN = new RegExp(TAG_START + "(" + TAG_CHAR + "+)", "gu");
export const TAG_SUGGESTION_PATTERN = new RegExp(TAG_PATTERN.source + "$", "u");
/** The rest of a tag after a point inside it. */
export const TAG_REST_PATTERN = new RegExp("^" + TAG_CHAR + "*", "u");
export function normalizeTag(tag: string): string {
  return tag.normalize("NFC").toLowerCase().normalize("NFC");
}

export function* matchTags(text: string) {
  for (const match of text.matchAll(TAG_PATTERN)) {
    const spelling = match[1].replace(/[/-]+$/, "");
    if (/\p{L}/u.test(spelling)) {
      yield { tag: normalizeTag(spelling), label: spelling, from: match.index, to: match.index + 1 + spelling.length };
    }
  }
}

const WORD_CHAR = /[\p{L}\p{M}\p{N}]/u;

/**
 * Tags in a line of saved Markdown, read from the text the editor shows:
 * emphasis delimiters are dropped, since the editor joins text across marks
 * (`#**a**` reads as `#a`), and `\_` is an underscore. A raw `_` run counts as
 * a delimiter only at a word's edge, as intraword underscores stay literal.
 * `from` and `to` are columns of `line`.
 */
export function* matchMarkdownTags(line: string) {
  let visible = "";
  const columns: number[] = [];
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === "\\" && line[i + 1] === "_") {
      columns.push(i);
      visible += "_";
      i++;
      continue;
    }
    if (char === "*" || char === "_" || (char === "~" && line[i + 1] === "~")) {
      let end = i;
      while (line[end] === char) end++;
      const atEdge = char !== "_" || !WORD_CHAR.test(line[i - 1] ?? "") || !WORD_CHAR.test(line[end] ?? "");
      if (atEdge) {
        i = end - 1;
        continue;
      }
    }
    columns.push(i);
    visible += char;
  }
  columns.push(line.length);
  for (const match of matchTags(visible)) {
    yield { ...match, from: columns[match.from], to: columns[match.to - 1] + (line[columns[match.to - 1]] === "\\" ? 2 : 1) };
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

// The column after the first backtick run of exactly `run` in `line` at or
// after `from`, or -1.
function closingRunEnd(line: string, run: number, from: number): number {
  const fence = "`".repeat(run);
  let close = line.indexOf(fence, from);
  while (close >= 0 && line[close + run] === "`") {
    let skip = close;
    while (line[skip] === "`") skip++;
    close = line.indexOf(fence, skip);
  }
  return close < 0 ? -1 : close + run;
}

/**
 * A code span still open at the end of a line, and how to ask whether a run
 * closes later in the paragraph, since a code span may continue across lines.
 */
interface CodeSpanCarry {
  open: number;
  closesLater: (run: number) => boolean;
}

// Replaces each inline code span, delimiters included, with filler of the same
// length, so nothing inside it reads as a link and later columns stay put.
function blankCodeSpans(line: string, placeholder: string, carry: CodeSpanCarry): string {
  let out = "";
  let i = 0;
  if (carry.open) {
    const end = closingRunEnd(line, carry.open, 0);
    if (end < 0) return placeholder.repeat(line.length);
    out = placeholder.repeat(end);
    i = end;
    carry.open = 0;
  }
  if (!line.includes("`", i)) return out + line.slice(i);
  while (i < line.length) {
    if (line[i] !== "`") {
      out += line[i++];
      continue;
    }
    let run = 1;
    while (line[i + run] === "`") run++;
    const end = closingRunEnd(line, run, i + run);
    if (end >= 0) {
      out += placeholder.repeat(end - i);
      i = end;
    } else if (carry.closesLater(run)) {
      carry.open = run;
      return out + placeholder.repeat(line.length - i);
    } else {
      out += "`".repeat(run);
      i += run;
    }
  }
  return out;
}

const NO_CARRY: CodeSpanCarry = { open: 0, closesLater: () => false };

// Blanks code spans and inline math. Math is read on the line as written: its
// body stops at a backtick, so a span never crosses a code span's edge.
function blankInlineSource(line: string, placeholder: string, carry: CodeSpanCarry): string {
  const blanked = blankCodeSpans(line, placeholder, carry);
  if (!line.includes("$")) return blanked;
  let out = "";
  let at = 0;
  for (const [from, to] of inlineMathSpans(line)) {
    out += blanked.slice(at, from) + placeholder.repeat(to - from);
    at = to;
  }
  return out + blanked.slice(at);
}

const QUOTE_PREFIX = /^(?:[ \t]{0,3}>)*/;
const MATH_OPEN = /^\s*\$\$/;
const HEADING = /^\s{0,3}#{1,6}(?:\s|$)/;

function quoteDepth(line: string): { depth: number; body: string } {
  const prefix = QUOTE_PREFIX.exec(line)![0];
  let depth = 0;
  for (const char of prefix) if (char === ">") depth++;
  const rest = line.slice(prefix.length);
  return { depth, body: depth ? rest.replace(/^ /, "") : rest };
}

/**
 * Calls `visit` with every line of `markdown` that holds prose, with inline
 * code blanked out: front matter, fenced code, `$$` math blocks and HTML
 * comments are skipped, as the editor keeps them as source. Indented code
 * blocks are not recognised; their lines read as prose.
 *
 * `at.masked` is the whole line with code and comments blanked, so its offsets
 * are the line's own, and `at.index` counts lines from the end of any front
 * matter, split on `\n`.
 */
export function forEachProseLine(
  markdown: string,
  visit: (line: string, original: string, at: { masked: string; index: number }) => void,
  codePlaceholder = " ",
): void {
  const lines = markdown.slice(frontMatterEnd(markdown)).split("\n").map((line) => line.replace(/\r$/, ""));
  let fence: { char: string; length: number; depth: number } | null = null;
  let blockComment = false;
  let inlineComment = false;
  // Math and block comments never interrupt a paragraph in the editor.
  let inParagraph = false;
  let inList = false;

  // Lines before this index hold no `-->` up to their paragraph's end, so a
  // paragraph of unclosed `<!--` lines is searched once, not once per line.
  let noCloseBefore = -1;
  let lineIndex = 0;
  // A failed search needs no cache: it means no later line of the paragraph
  // holds a run of that length, so no later opener can ask for it again.
  const codeSpan: CodeSpanCarry = {
    open: 0,
    closesLater: (run) => {
      if (HEADING.test(quoteDepth(lines[lineIndex]).body)) return false;
      for (let j = lineIndex + 1; j < lines.length; j++) {
        // A blank line, a heading or a fence ends the paragraph.
        const body = quoteDepth(lines[j]).body;
        if (!body.trim() || HEADING.test(body) || FENCE_OPEN.test(body.trimStart())) return false;
        if (lines[j].includes("`") && closingRunEnd(lines[j], run, 0) >= 0) return true;
      }
      return false;
    },
  };
  // Whether a `-->` outside code closes an inline comment before the paragraph ends.
  const closesInParagraph = (blanked: string, from: number, column: number): boolean => {
    if (blanked.indexOf("-->", column) >= 0) return true;
    if (from < noCloseBefore) return false;
    let j = from + 1;
    for (; j < lines.length && quoteDepth(lines[j]).body.trim(); j++) {
      if (lines[j].includes("-->") && blankCodeSpans(lines[j], " ", NO_CARRY).includes("-->")) return true;
    }
    noCloseBefore = j;
    return false;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    lineIndex = i;
    const { depth, body } = quoteDepth(line);
    const blank = !body.trim();

    if (blockComment) {
      if (line.includes("-->")) blockComment = false;
      continue;
    }
    if (fence) {
      // A fence in a quote ends with the quote; fenced code has no lazy lines.
      if (depth >= fence.depth) {
        const run = /^\s*(`+|~+)\s*$/.exec(body)?.[1];
        if (run && run[0] === fence.char && run.length >= fence.length) fence = null;
        continue;
      }
      fence = null;
    }
    if (blank) {
      inParagraph = false;
      inlineComment = false;
      codeSpan.open = 0;
      continue;
    }
    if (!inlineComment) {
      const markers = /^((?:\s*(?:[-+*]|\d{1,9}[.)])\s+)*)(\s*)/.exec(body)!;
      if (markers[1]) inList = true;
      else if (!/^\s/.test(body)) inList = inList && inParagraph;
      const opener = body.slice(markers[0].length);
      const open = FENCE_OPEN.exec(opener);
      // Four spaces in is indented code, unless the fence sits in a list item.
      const indented = markers[2].length > 3 && !markers[1] && !inList;
      // A backtick fence's info string cannot hold a backtick.
      if (open && !indented && (open[1][0] !== "`" || !opener.slice(open[1].length).includes("`"))) {
        fence = { char: open[1][0], length: open[1].length, depth };
        inParagraph = false;
        codeSpan.open = 0;
        continue;
      }
      if (!inParagraph && MATH_OPEN.test(body)) {
        const end = mathBlockEnd(lines, i);
        if (end >= 0) {
          i = end;
          continue;
        }
      }
      if (!inParagraph && /^\s{0,3}<!--/.test(body)) {
        if (!line.includes("-->", line.indexOf("<!--") + 4)) blockComment = true;
        continue;
      }
    }

    // Code spans and inline math first, so a `<!--` inside one opens nothing.
    const blanked = blankInlineSource(line, codePlaceholder, codeSpan);
    let kept = "";
    let original = "";
    let masked = "";
    let at = 0;
    while (at < blanked.length) {
      if (inlineComment) {
        const close = blanked.indexOf("-->", at);
        const end = close < 0 ? blanked.length : close + 3;
        masked += codePlaceholder.repeat(end - at);
        at = end;
        if (close < 0) break;
        inlineComment = false;
        continue;
      }
      const openAt = blanked.indexOf("<!--", at);
      const opens = openAt >= 0 && closesInParagraph(blanked, i, openAt + 4);
      const stop = opens ? openAt : blanked.length;
      kept += blanked.slice(at, stop);
      masked += blanked.slice(at, stop);
      original += line.slice(at, stop);
      if (!opens) break;
      inlineComment = true;
      masked += codePlaceholder.repeat(4);
      at = openAt + 4;
    }
    inParagraph = !HEADING.test(body);
    // A heading is one line; a code span cannot run on past it.
    if (!inParagraph) codeSpan.open = 0;
    if (kept.trim()) visit(kept, original, { masked, index: i });
  }
}

// The last line of a `$$` block opening at `start`, or -1 when it is text:
// the editor's `fencedMathLength`, which a blank line or the note's end stops.
function mathBlockEnd(lines: readonly string[], start: number): number {
  const first = quoteDepth(lines[start]).body.trim();
  if (first.endsWith("$$") && first.slice(2, -2).trim()) return start;
  for (let j = start + 1; j < lines.length; j++) {
    const body = quoteDepth(lines[j]).body.trimEnd();
    if (!body.trim()) return -1;
    if (body.endsWith("$$")) return j;
  }
  return -1;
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
    for (const { tag, label, from, to } of matchMarkdownTags(masked)) {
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
 * Rewrites every wiki link in `markdown` whose target reads as `oldTitle` to
 * point at `newTitle`. A link is found and read exactly as `extractNoteRefs`
 * reads it (and so as backlinks count it): `[[ Old ]]`, a decomposed Hangul
 * spelling and a legacy-escaped `[[my\_note]]` are rewritten, and text in
 * code, math, comments or front matter, which is not a link, is left alone.
 */
export function rewriteWikiLinks(markdown: string, oldTitle: string, newTitle: string): string {
  const wanted = normalizeNoteTitle(oldTitle);
  if (!wanted || !markdown.includes("[[")) return markdown;
  const head = frontMatterEnd(markdown);
  const lines = markdown.slice(head).split("\n");
  let changed = false;
  forEachProseLine(markdown, (_line, _original, { masked, index }) => {
    const raw = lines[index];
    let out = "";
    let last = 0;
    for (const match of masked.matchAll(WIKI_LINK)) {
      // Placeholders are kept in the body, unlike extractNoteRefs, so a link
      // holding code or a comment never matches: replacing it would drop them.
      const target = undoSavedEscaping(match[1].trim());
      if (normalizeNoteTitle(target) !== wanted) continue;
      out += raw.slice(last, match.index) + `[[${newTitle}]]`;
      last = match.index + match[0].length;
    }
    if (last === 0) return;
    lines[index] = out + raw.slice(last);
    changed = true;
  }, "\ufffc");
  return changed ? markdown.slice(0, head) + lines.join("\n") : markdown;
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
