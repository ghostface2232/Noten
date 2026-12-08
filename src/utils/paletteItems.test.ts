import { describe, expect, it } from "vitest";
import { buildPaletteItems, type PaletteCommand } from "./paletteItems";
import type { NoteDoc } from "./noteTypes";

function doc(id: string, fileName: string, updatedAt: number): NoteDoc {
  return { id, fileName, filePath: `${id}.md`, isDirty: false, content: "", createdAt: 0, updatedAt };
}

const docs = [doc("a", "회의록", 3), doc("b", "Meeting plan", 1), doc("c", "Shopping", 2)];
const commands: PaletteCommand[] = [
  { id: "new", label: "New note", run: () => {} },
  { id: "focus", label: "Focus mode", run: () => {} },
];

describe("buildPaletteItems", () => {
  it("lists recently updated notes other than the open one for an empty query", () => {
    const items = buildPaletteItems("", docs, "a", commands);
    expect(items.map((item) => item.key)).toEqual(["note:c", "note:b"]);
  });

  it("matches titles fuzzily and offers to create a missing title", () => {
    const items = buildPaletteItems("ㅎㅇ", docs, null, commands);
    expect(items[0]).toMatchObject({ kind: "note", noteId: "a" });
    expect(items[items.length - 1]).toEqual({ kind: "create", key: "create", title: "ㅎㅇ" });
  });

  it("does not offer to create a title that already exists, whatever its case", () => {
    const items = buildPaletteItems("  meeting PLAN ", docs, null, commands);
    expect(items.some((item) => item.kind === "create")).toBe(false);
  });

  it("lists commands after the > prefix, in declared order when unfiltered", () => {
    expect(buildPaletteItems(">", docs, null, commands).map((item) => item.key))
      .toEqual(["command:new", "command:focus"]);
    expect(buildPaletteItems(">foc", docs, null, commands).map((item) => item.key))
      .toEqual(["command:focus"]);
  });
});
