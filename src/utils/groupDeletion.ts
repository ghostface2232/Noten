/** What an undo needs to bring back a group deleted together with its notes. */
export interface DeletedGroup {
  name: string;
}

/**
 * Trashes a group's notes, then removes the group only if no live note is
 * left in it. A note whose delete failed keeps its group instead of landing
 * ungrouped in the root list. Asked of the library as it is after the delete,
 * not of the ids chosen at the click: another window may have deleted one of
 * them, or moved a note into the group, in the meantime.
 */
export async function deleteGroupAndNotes(
  groupId: string,
  noteIds: string[],
  deps: {
    deleteNotes: (noteIds: string[]) => Promise<string[]>;
    deleteGroup: (groupId: string) => void;
    liveNoteIdsIn: (groupId: string) => string[];
  },
): Promise<{ deletedIds: string[]; groupDeleted: boolean }> {
  const deletedIds = await deps.deleteNotes(noteIds);
  const groupDeleted = deps.liveNoteIdsIn(groupId).length === 0;
  if (groupDeleted) deps.deleteGroup(groupId);
  return { deletedIds, groupDeleted };
}

/**
 * Restores deleted notes and, when they were deleted with their group, puts
 * the ones that came back into a group of the same name. It gets a new id:
 * the old one is tombstoned, and a tombstone wins every merge across windows
 * and machines, so the old group could never come back.
 */
export async function undoNoteDelete(
  noteIds: string[],
  group: DeletedGroup | undefined,
  deps: {
    restoreNote: (noteId: string, keepLeaving: boolean) => Promise<void>;
    isLive: (noteId: string) => boolean;
    createGroup: (name: string, noteIds: string[]) => void;
  },
): Promise<void> {
  // Sequential: each restore commits the doc list before the next runs, and
  // the last restored note ends up active. Each restore opens its note, so
  // the next would prune an empty one as a note being left: only the note
  // open before the undo may be.
  for (const [index, id] of noteIds.entries()) await deps.restoreNote(id, index > 0);
  if (!group) return;
  const restored = noteIds.filter(deps.isLive);
  if (restored.length > 0) deps.createGroup(group.name, restored);
}
