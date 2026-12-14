import type { FileSystem } from "./fs";
import type { TrashedNote } from "./noteTypes";
import { removeNoteAssetDir } from "./imageAssetUtils";
import { readMeta, removeMeta } from "./metadataIO";
import { logNotenError } from "./crashLog";
import { NotenError } from "./notenError";
import { markOwnWrite } from "../hooks/ownWriteTracker";

/**
 * Permanently removes a trashed note's files: the .trash body first, then its
 * assets and sidecar. Returns false when the body is still on disk (a cloud
 * sync client or another process holding it), leaving the assets and sidecar
 * untouched so the entry keeps listing in trash and the delete can be retried.
 *
 * Treating that failure as success used to drop the entry anyway and remove
 * its sidecar — the trash list is built from sidecars, so the body stayed in
 * .trash with nothing pointing at it and nothing ever deleting it.
 *
 * The entry may be stale: a peer window or another machine can restore the
 * note, or trash it again, after this list was built. Restore keeps the id,
 * so it shares this .assets/<id> folder and sidecar, and a missing .trash
 * body is no proof of a purge. So the sidecar is read fresh, before the body
 * goes and again before the assets and sidecar go, and nothing is removed
 * unless it is still this trash incarnation. When it is not, the entry is
 * reported done (this incarnation no longer exists) and no file is touched.
 *
 * With `notesDir` unresolvable the sidecar cannot be read, so nothing is
 * removed and the entry stays for a retry: the .trash path may already hold
 * a newer incarnation of the same id.
 */
export async function purgeTrashedNoteFiles(
  fs: FileSystem,
  notesDir: string | null,
  note: TrashedNote,
): Promise<boolean> {
  if (!notesDir) return false;
  const before = await readTrashIncarnation(fs, notesDir, note);
  if (before === "unknown") return false;
  if (before === "changed") return true;
  try {
    await fs.remove(note.trashFilePath);
  } catch (err) {
    // A missing body is the goal state (already purged, e.g. by a peer).
    // Anything else — including an exists() that itself fails — means the
    // body may still be there.
    let stillThere = true;
    try { stillThere = await fs.exists(note.trashFilePath); } catch { /* unknown: keep */ }
    if (stillThere) {
      void logNotenError(new NotenError(
        "TRASH_PURGE_FAILED",
        "recoverable",
        err instanceof Error ? err.message : String(err),
        { context: { noteId: note.id, filePath: note.trashFilePath }, cause: err },
      ));
      return false;
    }
  }
  // A restore makes the sidecar live before it copies the body out, so a
  // restore that raced the removal above shows up here.
  const after = await readTrashIncarnation(fs, notesDir, note);
  if (after === "unknown") return false;
  if (after === "changed") return true;
  await removeNoteAssetDir(notesDir, note.id);
  await removeMeta(fs, notesDir, note.id);
  return true;
}

/**
 * "current": the sidecar still records this trash incarnation, or is gone
 * (a peer purge removes it last). "changed": it is live or trashed at another
 * time. "unknown": it could not be read, so nothing may be removed.
 */
async function readTrashIncarnation(
  fs: FileSystem,
  notesDir: string,
  note: TrashedNote,
): Promise<"current" | "changed" | "unknown"> {
  try {
    const meta = await readMeta(fs, notesDir, note.id);
    if (meta === null || meta.trashedAt === note.trashedAt) return "current";
    return "changed";
  } catch (err) {
    void logNotenError(new NotenError(
      "TRASH_PURGE_FAILED",
      "recoverable",
      err instanceof Error ? err.message : String(err),
      { context: { noteId: note.id, stage: "purge.readMeta" }, cause: err },
    ));
    return "unknown";
  }
}

/**
 * Removes the .trash copy a restore leaves behind once the root body is in
 * place. A copy that cannot be removed is logged and left alone; the restore
 * itself stands. The next delete of the note overwrites it.
 *
 * There is deliberately no retry or later sweep. A peer window's reconcile
 * can adopt the restored note from disk before this restore publishes, and a
 * delete there writes a fresh trash copy to this same path — indistinguishable
 * from the leftover, so removing it after any delay could lose the note.
 */
export async function removeRestoredTrashCopy(
  fs: FileSystem,
  noteId: string,
  trashPath: string,
): Promise<boolean> {
  markOwnWrite(trashPath);
  try {
    await fs.remove(trashPath);
    return true;
  } catch (err) {
    try {
      if (!await fs.exists(trashPath)) return true;
    } catch { /* unknown: report it */ }
    void logNotenError(new NotenError(
      "TRASH_PURGE_FAILED",
      "recoverable",
      err instanceof Error ? err.message : String(err),
      { context: { stage: "restoreNote", noteId, filePath: trashPath }, cause: err },
    ));
    return false;
  }
}
