import { describe, expect, it } from "vitest";
import {
  collectTags, extractNoteRefs, findBacklinks, findTagSnippet, forEachProseLine,
  NoteRefIndex, noteHasTag, parseTagQuery, rewriteWikiLinks,
} from "./noteRefs";
import type { NoteDoc, NoteGroup } from "./noteTypes";

function doc(id: string, fileName: string, content: string, extra: Partial<NoteDoc> = {}): NoteDoc {
  return { id, fileName, filePath: `${id}.md`, isDirty: false, content, createdAt: 0, updatedAt: 0, ...extra };
}

function proseLines(markdown: string): string[] {
  const lines: string[] = [];
  forEachProseLine(markdown, (line) => lines.push(line));
  return lines;
}

describe("forEachProseLine", () => {
  it("skips front matter, fences, math blocks and comments", () => {
    const md = [
      "---", "title: x", "---",
      "a",
      "```js", "[[In code]]", "```",
      "> ~~~", "> [[In quoted code]]", "> ~~~",
      "$$", "[[In math]]", "$$",
      "b <!-- [[hidden]] --> c",
      "<!--", "[[In comment]]", "-->",
      "d",
    ].join("\n");
    expect(proseLines(md)).toEqual(["a", "b  c", "d"]);
  });

  it("closes a fence only on a run of its own character at least as long", () => {
    const md = ["````", "```", "~~~~", "x", "````", "after"].join("\n");
    expect(proseLines(md)).toEqual(["after"]);
  });

  it("opens no comment from inside a code span", () => {
    expect(proseLines("`<!--` [[a]]\n[[b]] `-->`")).toEqual([" ".repeat(6) + " [[a]]", "[[b]] " + " ".repeat(5)]);
  });

  it("reads fences and math inside a comment as comment text", () => {
    expect(proseLines(["<!--", "```", "-->", "a", "```", "b"].join("\n"))).toEqual(["a"]);
    expect(proseLines(["<!--", "$$", "-->", "a", "$$"].join("\n"))).toEqual(["a", "$$"]);
  });

  it("reads an unclosed or interrupting $$ as text, as the editor does", () => {
    expect(proseLines(["$$", "a", "", "b", "$$"].join("\n"))).toEqual(["$$", "a", "b", "$$"]);
    expect(proseLines(["$$", "a"].join("\n"))).toEqual(["$$", "a"]);
    expect(proseLines(["text", "$$", "x", "$$"].join("\n"))).toEqual(["text", "$$", "x", "$$"]);
    expect(proseLines(["$$ x $$", "a"].join("\n"))).toEqual(["a"]);
  });

  it("ends an inline comment with its paragraph, and leaves an unclosed one as text", () => {
    expect(proseLines(["a <!-- b", "c --> d", "e"].join("\n"))).toEqual(["a ", " d", "e"]);
    expect(proseLines(["a <!-- b", "", "c --> d"].join("\n"))).toEqual(["a <!-- b", "c --> d"]);
    expect(proseLines(["a <!-- b", "`-->` c"].join("\n"))).toEqual(["a <!-- b", " ".repeat(5) + " c"]);
  });

  it("scans a paragraph of unclosed comment openers in linear time", () => {
    const md = Array.from({ length: 40_000 }, () => "x <!-- y").join("\n");
    const started = performance.now();
    expect(proseLines(md)).toHaveLength(40_000);
    expect(performance.now() - started).toBeLessThan(2_000);
  });

  it("closes a quoted fence when the quote ends", () => {
    expect(proseLines(["> ```", "> code", "after"].join("\n"))).toEqual(["after"]);
  });

  it("reads a fence four spaces in as text outside a list", () => {
    expect(proseLines(["    ```", "a"].join("\n"))).toEqual(["    ```", "a"]);
    expect(proseLines(["- item", "", "      ```", "      code", "      ```", "b"].join("\n"))).toEqual(["- item", "b"]);
  });

  it("keeps a code span open across lines of one paragraph", () => {
    const refs = extractNoteRefs(["before `code", "#inside [[Target]]", "end` #after [[Kept]]"].join("\n"));
    expect(refs.tags).toEqual(["after"]);
    expect(refs.links.map((link) => link.target)).toEqual(["Kept"]);
    // Unclosed in its paragraph, the backtick is literal text.
    expect(extractNoteRefs(["a `b #one", "", "c` #two"].join("\n")).tags).toEqual(["one", "two"]);
    expect(extractNoteRefs(["# Title `x #h", "#body `"].join("\n")).tags).toEqual(["h", "body"]);
  });

  it("scans a paragraph of unclosed backticks in linear time", () => {
    const md = Array.from({ length: 40_000 }, () => "x ` #y").join("\n");
    const started = performance.now();
    expect(extractNoteRefs(md).tags).toEqual(["y"]);
    expect(performance.now() - started).toBeLessThan(2_000);
  });

  it("blanks inline code spans, keeping columns", () => {
    expect(proseLines("a `[[x]]` b ``c ` [[y]]`` [[z]]")).toEqual([
      `a ${" ".repeat(7)} b ${" ".repeat(13)} [[z]]`,
    ]);
  });
});

describe("extractNoteRefs", () => {
  it("reads targets as the tokenizer does and keeps each line as context", () => {
    const refs = extractNoteRefs("See [[ Plan ]] and [[my\\_note]].\n\n- [[Plan]] again");
    expect(refs.links).toEqual([
      { target: "Plan", context: "See Plan and my_note." },
      { target: "my_note", context: "See Plan and my_note." },
      { target: "Plan", context: "Plan again" },
    ]);
  });

  it("ignores links in code", () => {
    expect(extractNoteRefs("`[[a]]`\n```\n[[b]]\n```").links).toEqual([]);
  });

  it("reads Unicode tags and escaped underscores with the required boundaries", () => {
    const body = "#회의 and #project/alpha, C# a#b #1 # H\n" +
      "`#code` [[#x]] #my\\_tag #to-do-";
    expect(extractNoteRefs(body).tags).toEqual(["회의", "project/alpha", "my_tag", "to-do"]);
    expect(extractNoteRefs("## Heading #inner").tags).toEqual(["inner"]);
    expect(extractNoteRefs("](#anchor) http://x/#frag # Heading ## #-- #123_").tags).toEqual([]);
    expect(extractNoteRefs("`a`#no [[a]]#no #yes/").tags).toEqual(["yes"]);
  });

  it("reads tags inside emphasis as the editor shows them", () => {
    expect(extractNoteRefs("**#boldonly** and _#it_ ~~#gone~~ __#under__").tags)
      .toEqual(["boldonly", "it", "gone", "under"]);
    expect(extractNoteRefs("a**#no** x*#no*").tags).toEqual([]);
    expect(extractNoteRefs("#snake\\_case_").tags).toEqual(["snake_case"]);
  });

  it("reads a tag the editor joins across formatting inside it", () => {
    expect(extractNoteRefs("#**project** and **#area**/alpha ~~#x~~y").tags).toEqual(["project", "area/alpha", "xy"]);
    expect(extractNoteRefs("#snake_case and #a\\_b").tags).toEqual(["snake_case", "a_b"]);
    const refs = extractNoteRefs("see **#area**/alpha now");
    expect(findTagSnippet(refs, "area/alpha")).toEqual({ before: "see **", match: "#area/alpha", after: " now" });
  });

  it("ignores links and tags in inline math, but not in prices or code", () => {
    const refs = extractNoteRefs("Equation $x + #ghost [[Target]]$ ends. $5 and #real [[Kept]] $6");
    expect(refs.tags).toEqual(["real"]);
    expect(refs.links.map((link) => link.target)).toEqual(["Kept"]);
    expect(extractNoteRefs("`$a` #b [[C]] `$`").tags).toEqual(["b"]);
    expect(extractNoteRefs("\\$x #esc$").tags).toEqual(["esc"]);
  });

  it("blanks a line dense with math or unclosed dollars in linear time", () => {
    const started = performance.now();
    expect(extractNoteRefs("$a$ ".repeat(100_000) + "#end").tags).toEqual(["end"]);
    expect(extractNoteRefs("$a ".repeat(100_000) + "#end").tags).toEqual(["end"]);
    expect(performance.now() - started).toBeLessThan(2_000);
  });

  it("ignores tags in front matter, fenced code, math blocks and comments", () => {
    const body = [
      "---", 'title: "#yaml"', "---",
      "```js", "#code", "```",
      "> ~~~", "> #quote", "> ~~~",
      "- ```", "  #list", "  ```",
      "$$", "#math", "$$",
      "<!-- #comment -->",
    ].join("\n");
    expect(extractNoteRefs(body).tags).toEqual([]);
  });
});

describe("tag search", () => {
  it("uses the first spelling, folds case and NFC, and counts each tag once per note", () => {
    const docs = [
      doc("a", "A", "#CAFE\u0301 #Café #Zebra #project/Alpha"),
      doc("b", "B", "#café #project/alpha"),
    ];
    const index = new NoteRefIndex();
    expect(collectTags(docs, (d) => index.refsOf(d))).toEqual([
      { tag: "café", label: "CAFE\u0301", count: 2 },
      { tag: "project/alpha", label: "project/Alpha", count: 2 },
      { tag: "zebra", label: "Zebra", count: 1 },
    ]);
  });

  it("recognizes one tag query and uses the first line matching it or a child", () => {
    const refs = extractNoteRefs("#projects #other\nSee #Project/Alpha today\n#project appears later");
    const tag = parseTagQuery("  #PROJECT  ");
    expect(tag).toBe("project");
    expect(noteHasTag(refs, tag!)).toBe(true);
    expect(findTagSnippet(refs, tag!)).toEqual({ before: "See ", match: "#Project/Alpha", after: " today" });
    expect(findTagSnippet(refs, "proj")).toBeNull();
  });

  it("leaves ordinary and multi-token queries for the existing text search", () => {
    for (const query of ["meeting notes", "find #project", "#project alpha", "#1", "# Heading", "#project,"]) {
      expect(parseTagQuery(query)).toBeNull();
    }
  });
});

describe("findBacklinks", () => {
  it("credits a link to the note a click on it would open", () => {
    const target = doc("t", "Plan", "", { createdAt: 2 });
    const twin = doc("u", "plan", "", { createdAt: 1 });
    const inGroup = doc("g", "G", "[[Plan]]", { updatedAt: 5 });
    const outside = doc("o", "O", "[[PLAN]]", { updatedAt: 9 });
    const groups: NoteGroup[] = [{ id: "grp", name: "x", noteIds: ["t", "g"], collapsed: false, createdAt: 0 }];
    const docs = [target, twin, inGroup, outside];
    const index = new NoteRefIndex();
    const refsOf = (d: NoteDoc) => index.refsOf(d);

    // Outside the group the older twin wins; inside it, the same-group note.
    expect(findBacklinks(target, docs, groups, refsOf).map((b) => b.noteId)).toEqual(["g"]);
    expect(findBacklinks(twin, docs, groups, refsOf).map((b) => b.noteId)).toEqual(["o"]);
  });

  it("lists each source once, newest first, without a self-link", () => {
    const target = doc("t", "Plan", "[[Plan]]");
    const a = doc("a", "A", "[[Plan]]\n[[Plan]]", { updatedAt: 1 });
    const b = doc("b", "B", "x [[plan]]", { updatedAt: 2 });
    const index = new NoteRefIndex();
    const links = findBacklinks(target, [target, a, b], [], (d) => index.refsOf(d));
    expect(links).toEqual([
      { noteId: "b", title: "B", contexts: ["x plan"] },
      { noteId: "a", title: "A", contexts: ["Plan"] },
    ]);
  });
});

describe("NoteRefIndex", () => {
  it("rescans a note only when its content changed, and forgets removed notes", () => {
    const index = new NoteRefIndex();
    const a = doc("a", "A", "[[x]]");
    const first = index.refsOf(a);
    expect(index.refsOf({ ...a })).toBe(first);
    expect(index.refsOf({ ...a, content: "[[y]]" })).not.toBe(first);
    index.retain([]);
    expect(index.refsOf({ ...a, content: "[[y]]" }).links[0].target).toBe("y");
  });
});

// The rename rewrite used a raw `[[Old]]` regex, so links backlinks counted
// were left to break, and `[[Old]]` in code, which is not a link, was changed.
describe("rewriteWikiLinks", () => {
  it.each([
    ["a plain link", "see [[Old]] here", "see [[New]] here"],
    ["another casing", "[[old]] and [[OLD]]", "[[New]] and [[New]]"],
    ["padded brackets", "[[ Old ]]", "[[New]]"],
    ["a legacy escape", "[[my\\_note]]", "[[New]]", "my_note"],
    ["a legacy entity", "[[R&amp;D]]", "[[New]]", "R&D"],
    ["a decomposed Hangul spelling", "[[\u1112\u1161\u11ab]]", "[[New]]", "\ud55c"],
    ["a link in a quote and a list", "> - [[Old]]", "> - [[New]]"],
    ["CRLF line endings", "a\r\n[[Old]]\r\nb", "a\r\n[[New]]\r\nb"],
  ])("rewrites %s", (_name, markdown, expected, oldTitle = "Old") => {
    expect(rewriteWikiLinks(markdown, oldTitle, "New")).toBe(expected);
  });

  it.each([
    ["a fenced block", "```\n[[Old]]\n```"],
    ["inline code", "`[[Old]]`"],
    ["front matter", "---\nlink: \"[[Old]]\"\n---\nbody"],
    ["a comment", "<!-- [[Old]] -->"],
    ["another title", "[[Older]]"],
  ])("leaves %s alone", (_name, markdown) => {
    expect(rewriteWikiLinks(markdown, "Old", "New")).toBe(markdown);
  });

  it("rewrites the prose around code it leaves alone", () => {
    expect(rewriteWikiLinks("[[Old]] `[[Old]]` <!-- [[Old]] --> [[Old]]", "Old", "New"))
      .toBe("[[New]] `[[Old]]` <!-- [[Old]] --> [[New]]");
  });

  it("leaves a link holding code or a comment in its brackets as written", () => {
    for (const markdown of ["[[Old`x`]]", "[[Old<!-- k -->]]"]) {
      expect(rewriteWikiLinks(markdown, "Old", "New")).toBe(markdown);
    }
  });

  it("writes a replacement holding $ characters literally", () => {
    expect(rewriteWikiLinks("[[Old]]", "Old", "$& $1")).toBe("[[$& $1]]");
  });
});
