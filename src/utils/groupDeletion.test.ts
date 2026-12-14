import { describe, it, expect, vi } from "vitest";
import { deleteGroupAndNotes, undoNoteDelete } from "./groupDeletion";

describe("deleteGroupAndNotes", () => {
  it("removes the group after all of its notes are trashed", async () => {
    const order: string[] = [];
    const deleteNotes = vi.fn(async (ids: string[]) => { order.push("notes"); return ids; });
    const deleteGroup = vi.fn(() => { order.push("group"); });

    const result = await deleteGroupAndNotes("g1", ["a", "b"], { deleteNotes, deleteGroup });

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
    });

    expect(deleteGroup).not.toHaveBeenCalled();
    expect(result).toEqual({ deletedIds: ["a"], groupDeleted: false });
  });
});

describe("undoNoteDelete", () => {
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
