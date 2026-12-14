import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import type { Settings } from "../hooks/useSettings";
import type { TrashedNote } from "../hooks/useNotesLoader";
import type { UpdaterState } from "../hooks/useUpdater";

vi.mock("@tauri-apps/api/app", () => ({ getVersion: () => Promise.resolve("0.0.0") }));

const { SettingsModal } = await import("./SettingsModal");

afterEach(cleanup);

const baseNote: TrashedNote = {
  id: "n1",
  fileName: "Weekly plan",
  originalFilePath: "C:/notes/n1.md",
  trashFilePath: "C:/notes/.trash/n1.md",
  trashedAt: Date.now(),
  groupId: null,
  createdAt: 0,
  updatedAt: 0,
};

function renderTrashTab(trashed: TrashedNote = baseNote) {
  const onPermanentlyDeleteNote = vi.fn(() => Promise.resolve());
  const onEmptyTrash = vi.fn(() => Promise.resolve());
  render(
    <FluentProvider theme={webLightTheme}>
      <SettingsModal
        open
        onClose={vi.fn()}
        settings={{ locale: "en" } as Settings}
        isDarkMode={false}
        onUpdate={vi.fn()}
        currentNotesDir="C:/notes"
        onChangeNotesDir={vi.fn()}
        onResetNotesDir={vi.fn()}
        trashedNotes={[trashed]}
        onRestoreNote={vi.fn(() => Promise.resolve())}
        onPermanentlyDeleteNote={onPermanentlyDeleteNote}
        onEmptyTrash={onEmptyTrash}
        updaterState={{ status: "idle" } as UpdaterState}
        onCheckForUpdate={vi.fn(() => Promise.resolve())}
        onInstallUpdate={vi.fn(() => Promise.resolve())}
        onRestartApp={vi.fn(() => Promise.resolve())}
      />
    </FluentProvider>,
  );
  fireEvent.click(screen.getByText("Recently Deleted"));
  return { onPermanentlyDeleteNote, onEmptyTrash };
}

describe("SettingsModal trash", () => {
  it("asks before permanently deleting a single note", async () => {
    const { onPermanentlyDeleteNote, onEmptyTrash } = renderTrashTab();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(onPermanentlyDeleteNote).not.toHaveBeenCalled();

    const prompt = await screen.findByText('Permanently delete "Weekly plan"?');
    expect(prompt).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByText('Permanently delete "Weekly plan"?')).toBeNull());
    expect(onPermanentlyDeleteNote).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await screen.findByText('Permanently delete "Weekly plan"?');
    // The row's Delete is behind the modal now; the dialog's is the last one.
    const deletes = screen.getAllByRole("button", { name: "Delete" });
    fireEvent.click(deletes[deletes.length - 1]);
    await waitFor(() => expect(onPermanentlyDeleteNote).toHaveBeenCalledWith("n1"));
    expect(onEmptyTrash).not.toHaveBeenCalled();
  });

  // String.replace reads $& and friends in a plain replacement string.
  it("shows a note name with dollar patterns as written", async () => {
    renderTrashTab({ ...baseNote, fileName: "Q1 $& $' plan" });
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(await screen.findByText(`Permanently delete "Q1 $& $' plan"?`)).toBeTruthy();
  });

  it("still asks before emptying the whole trash", async () => {
    const { onPermanentlyDeleteNote, onEmptyTrash } = renderTrashTab();
    fireEvent.click(screen.getByRole("button", { name: "Empty All" }));
    await screen.findByText("Permanently delete all trashed notes?");
    const deletes = screen.getAllByRole("button", { name: "Delete" });
    fireEvent.click(deletes[deletes.length - 1]);
    await waitFor(() => expect(onEmptyTrash).toHaveBeenCalledTimes(1));
    expect(onPermanentlyDeleteNote).not.toHaveBeenCalled();
  });
});
