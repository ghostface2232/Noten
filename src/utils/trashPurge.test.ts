import { describe, it, expect, beforeEach, vi } from "vitest";
import { createInMemoryFileSystem } from "./fs.test-utils";
import { wrapWithFaults } from "./fs.fault.test-utils";
import type { TrashedNote } from "./noteTypes";

vi.mock("./crashLog", () => ({
  logNotenError: vi.fn(() => Promise.resolve()),
}));

vi.mock("./imageAssetUtils", () => ({
  removeNoteAssetDir: vi.fn(async () => {}),
}));

import { purgeTrashedNoteFiles, removeRestoredTrashCopy } from "./trashPurge";
import { logNotenError } from "./crashLog";
import { removeNoteAssetDir } from "./imageAssetUtils";

const logMock = logNotenError as ReturnType<typeof vi.fn>;
const removeAssetsMock = removeNoteAssetDir as ReturnType<typeof vi.fn>;

const NOTES = "/notes";
const BODY = "/notes/.trash/t1.md";
const META = "/notes/.meta/t1.json";

const trashed: TrashedNote = {
  id: "t1",
  fileName: "Note",
  originalFilePath: "/notes/t1.md",
  trashFilePath: BODY,
  trashedAt: 2000,
  groupId: null,
  createdAt: 1000,
  updatedAt: 1500,
};

function sidecar(trashedAt: number | null): string {
  return JSON.stringify({
    version: 2, id: "t1", fileName: "Note", customName: true, createdAt: 1000, updatedAt: 1500,
    groupId: "g1", pinned: true, color: "red", trashedAt, trashedFromPath: trashedAt === null ? null : "/notes/t1.md",
  });
}

function setup() {
  const fs = wrapWithFaults(createInMemoryFileSystem());
  fs.seedDir(NOTES);
  fs.seedDir("/notes/.trash");
  fs.seedDir("/notes/.meta");
  fs.seedTextFile(BODY, "body");
  fs.seedTextFile(META, sidecar(trashed.trashedAt));
  return fs;
}

describe("purgeTrashedNoteFiles", () => {
  beforeEach(() => {
    logMock.mockClear();
    removeAssetsMock.mockClear();
  });

  it("removes the body, assets and sidecar", async () => {
    const fs = setup();
    expect(await purgeTrashedNoteFiles(fs, NOTES, trashed)).toBe(true);
    expect(await fs.exists(BODY)).toBe(false);
    expect(await fs.exists(META)).toBe(false);
    expect(removeAssetsMock).toHaveBeenCalledWith(NOTES, "t1");
  });

  // A cloud sync client or another process holding the body makes remove()
  // throw. Dropping the sidecar anyway left the body in .trash with nothing
  // listing it and nothing ever deleting it.
  it("keeps the sidecar and assets when the body cannot be removed", async () => {
    const fs = setup();
    fs.injectFault({ op: "remove", path: BODY, throwError: new Error("os error 32") });

    expect(await purgeTrashedNoteFiles(fs, NOTES, trashed)).toBe(false);
    expect(await fs.exists(BODY)).toBe(true);
    expect(await fs.exists(META)).toBe(true);
    expect(removeAssetsMock).not.toHaveBeenCalled();
    expect(logMock).toHaveBeenCalledWith(expect.objectContaining({ code: "TRASH_PURGE_FAILED" }));
  });

  it("treats a body that is already gone as purged", async () => {
    const fs = setup();
    await fs.remove(BODY);

    expect(await purgeTrashedNoteFiles(fs, NOTES, trashed)).toBe(true);
    expect(await fs.exists(META)).toBe(false);
    expect(logMock).not.toHaveBeenCalled();
  });

  it("fails closed when the existence check itself fails", async () => {
    const fs = setup();
    fs.injectFault({ op: "remove", path: BODY, throwError: new Error("network") });
    fs.injectFault({ op: "exists", path: BODY, throwError: new Error("network") });

    expect(await purgeTrashedNoteFiles(fs, NOTES, trashed)).toBe(false);
    expect(fs.callCount("remove", META)).toBe(0);
  });

  // The entry can be stale: a peer window or another machine restored the
  // note after this list was built. Restore keeps the id, so the assets and
  // sidecar are the live note's now, and a missing .trash body is what a
  // restore leaves behind, not proof of a purge.
  it("leaves a note restored since the entry was listed alone", async () => {
    const fs = setup();
    await fs.remove(BODY);
    fs.seedTextFile("/notes/t1.md", "body");
    fs.seedTextFile(META, sidecar(null));

    expect(await purgeTrashedNoteFiles(fs, NOTES, trashed)).toBe(true);
    expect(await fs.readTextFile(META)).toBe(sidecar(null));
    expect(removeAssetsMock).not.toHaveBeenCalled();
  });

  it("leaves a newer trash incarnation of the same note alone", async () => {
    const fs = setup();
    fs.seedTextFile(META, sidecar(9000));

    expect(await purgeTrashedNoteFiles(fs, NOTES, trashed)).toBe(true);
    expect(await fs.exists(BODY)).toBe(true);
    expect(await fs.exists(META)).toBe(true);
    expect(removeAssetsMock).not.toHaveBeenCalled();
  });

  // Restore writes the live sidecar before copying the body out of .trash,
  // so a restore that lands while the body is being removed is caught by the
  // second read.
  it("keeps the assets and sidecar when a restore lands during the body removal", async () => {
    const fs = setup();
    const remove = fs.remove.bind(fs);
    fs.remove = async (path, options) => {
      if (path === BODY) fs.seedTextFile(META, sidecar(null));
      return remove(path, options);
    };

    expect(await purgeTrashedNoteFiles(fs, NOTES, trashed)).toBe(true);
    expect(await fs.readTextFile(META)).toBe(sidecar(null));
    expect(removeAssetsMock).not.toHaveBeenCalled();
  });

  it("removes nothing when the sidecar cannot be read", async () => {
    const fs = setup();
    fs.seedTextFile(META, "{not json");

    expect(await purgeTrashedNoteFiles(fs, NOTES, trashed)).toBe(false);
    expect(await fs.exists(BODY)).toBe(true);
    expect(await fs.exists(META)).toBe(true);
    expect(removeAssetsMock).not.toHaveBeenCalled();
    expect(logMock).toHaveBeenCalledWith(expect.objectContaining({ code: "TRASH_PURGE_FAILED" }));
  });

  // A peer purge removes the sidecar last, so a missing one is not a restore.
  it("purges when the sidecar is already gone", async () => {
    const fs = setup();
    await fs.remove(META);

    expect(await purgeTrashedNoteFiles(fs, NOTES, trashed)).toBe(true);
    expect(await fs.exists(BODY)).toBe(false);
    expect(removeAssetsMock).toHaveBeenCalledWith(NOTES, "t1");
  });

  // Without the notes dir the sidecar cannot be read, and the .trash path may
  // already hold a newer incarnation of the same id.
  it("removes nothing when the notes dir is unknown", async () => {
    const fs = setup();
    expect(await purgeTrashedNoteFiles(fs, null, trashed)).toBe(false);
    expect(await fs.exists(BODY)).toBe(true);
    expect(removeAssetsMock).not.toHaveBeenCalled();
  });
});

// A restore leaves the .trash copy behind. A failed removal used to be
// swallowed silently; it must at least be reported.
describe("removeRestoredTrashCopy", () => {
  beforeEach(() => {
    logMock.mockClear();
  });

  it("removes the copy", async () => {
    const fs = setup();
    expect(await removeRestoredTrashCopy(fs, "t1", BODY)).toBe(true);
    expect(await fs.exists(BODY)).toBe(false);
  });

  // No retry: a peer delete may have written a fresh copy to this path by
  // the time a retry ran, and removing that would lose the note.
  it("logs a held copy once and leaves it", async () => {
    const fs = setup();
    fs.injectFault({ op: "remove", path: BODY, throwError: new Error("os error 32") });

    expect(await removeRestoredTrashCopy(fs, "t1", BODY)).toBe(false);
    expect(fs.callCount("remove", BODY)).toBe(1);
    expect(await fs.exists(BODY)).toBe(true);
    expect(logMock).toHaveBeenCalledWith(expect.objectContaining({ code: "TRASH_PURGE_FAILED" }));
  });

  it("treats a copy that is already gone as removed", async () => {
    const fs = setup();
    await fs.remove(BODY);

    expect(await removeRestoredTrashCopy(fs, "t1", BODY)).toBe(true);
    expect(logMock).not.toHaveBeenCalled();
  });
});
