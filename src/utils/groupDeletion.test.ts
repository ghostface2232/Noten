import { describe, it, expect, vi } from "vitest";
import { deleteGroupAndNotes, undoNoteDelete } from "./groupDeletion";

describe("deleteGroupAndNotes", () => {
  it("removes the group after all of its notes are trashed", async () => {
    const order: string[] = [];
    const deleteNotes = vi.fn(async (ids: string[]) => { order.push("notes"); return ids; });
    const deleteGroup = vi.fn(() => { order.push("group"); });

    const result = await deleteGroupAndNotes("g1", ["a", "b"], { deleteNotes, deleteGroup, liveNoteIdsIn: () => [] });

    expect(order).toEqual(["notes", "group"]);
    expect(deleteGroup).toHaveBeenCalledWith("g1");
    expect(result).toEqual({ deletedIds: ["a", "b"], groupDeleted: true });
  });

  // Removing the group first left a note whose delete failed live but
  // ungrouped, in the root list.
  it("keeps the group when a note could not be trashed", async () => {
    const deleteGroup = vi.fn();
    const result = await deleteGroupAndNotes("g1", ["a", "b"], {
      deleteNotes: async () => ["a"],
      deleteGroup,
      liveNoteIdsIn: () => ["b"],
    });

    expect(deleteGroup).not.toHaveBeenCalled();
    expect(result).toEqual({ deletedIds: ["a"], groupDeleted: false });
  });

  // Decided from the ids chosen at the click, a note another window had
  // deleted meanwhile left an empty group behind...
  it("removes the group when a note was already deleted elsewhere", async () => {
    const deleteGroup = vi.fn();
    await deleteGroupAndNotes("g1", ["a", "b"], {
      deleteNotes: async () => ["a"],
      deleteGroup,
      liveNoteIdsIn: () => [],
    });

    expect(deleteGroup).toHaveBeenCalledWith("g1");
  });

  // ...and a note moved into the group meanwhile was ungrouped with it.
  it("keeps the group when a note was moved into it meanwhile", async () => {
    const deleteGroup = vi.fn();
    await deleteGroupAndNotes("g1", ["a", "b"], {
      deleteNotes: async (ids) => ids,
      deleteGroup,
      liveNoteIdsIn: () => ["c"],
    });

    expect(deleteGroup).not.toHaveBeenCalled();
  });
});

describe("undoNoteDelete", () => {
  // Each restore opens its note; the next one would prune an empty one.
  it("keeps the undo's own notes from each other's prune", async () => {
    const restoreNote = vi.fn(async () => {});
    const ids = ["a", "b", "c"];
    await undoNoteDelete(ids, undefined, { restoreNote, isLive: () => true, createGroup: vi.fn() });

    expect(restoreNote.mock.calls).toEqual([["a", ids], ["b", ids], ["c", ids]]);
  });

  it("puts notes deleted with their group back into a group of that name", async () => {
    const order: string[] = [];
    const restoreNote = vi.fn(async (id: string) => { order.push(`restore ${id}`); });
    const createGroup = vi.fn((name: string, ids: string[]) => { order.push(`group ${name} ${ids.join(",")}`); });

    await undoNoteDelete(["a", "b", "c"], { name: "Trip" }, {
      restoreNote,
      isLive: (id) => id !== "b",
      createGroup,
    });

    expect(order).toEqual(["restore a", "restore b", "restore c", "group Trip a,c"]);
  });

  it("only restores notes deleted on their own", async () => {
    const createGroup = vi.fn();
    await undoNoteDelete(["a"], undefined, { restoreNote: async () => {}, isLive: () => true, createGroup });
    expect(createGroup).not.toHaveBeenCalled();
  });

  it("makes no empty group when nothing came back", async () => {
    const createGroup = vi.fn();
    await undoNoteDelete(["a"], { name: "Trip" }, { restoreNote: async () => {}, isLive: () => false, createGroup });
    expect(createGroup).not.toHaveBeenCalled();
  });
});
