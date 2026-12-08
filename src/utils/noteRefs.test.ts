import { describe, expect, it } from "vitest";
import { extractNoteRefs, findBacklinks, forEachProseLine, NoteRefIndex } from "./noteRefs";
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
