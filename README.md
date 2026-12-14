<p>
  <img src="public/Noten_icon.png" alt="Noten" width="128" height="128" />
</p>

# Noten

<img width="1440" alt="Noten_Screenshot" src="https://github.com/user-attachments/assets/7b3f3e64-81b4-49bb-898f-a24f7764050b" />


[![License](https://img.shields.io/github/license/ghostface2232/Noten?style=flat-square)](LICENSE)
[![Release](https://img.shields.io/github/v/release/ghostface2232/Noten?style=flat-square)](https://github.com/ghostface2232/Noten/releases)
![Platform](https://img.shields.io/badge/platform-Windows-blue?style=flat-square)

A clean, fast and modern local-first Markdown note-taking app for Windows.
Powered by [Tiptap](https://tiptap.dev/), edited as WYSIWYM with Markdown as the on-disk format.

## Download

Download `noten-setup.exe` from [GitHub Releases](https://github.com/ghostface2232/Noten/releases) for a fresh installation.


## Features
- **WYSIWYM Markdown editor** - A persistent Tiptap surface that becomes editable when a document is ready, backed by Markdown on disk
- **Local-first autosave** - Notes stay on disk and save automatically; choose the app directory or a local/cloud-synced folder
- **Command palette** - `Ctrl+P` jumps to any note by fuzzy title match, including Korean initial consonants (`ㅎㅇㄹ` finds 회의록), or creates a new note; `Ctrl+Shift+P` (or `>`) runs app commands
- **Slash commands** - Type `/` to insert headings, lists, code blocks, images, tables, Mermaid diagrams, and more
- **Wiki links** - Type `[[` to link or create notes; links keep following notes when they are renamed, and when the first line of a note without a manual name changes its title (updated once you leave the note)
- **Backlinks** - The Backlinks tab in the right-hand panel lists every note with a wiki link to the current one, showing the line where each link appears
- **Inline tags** - Type `#tag` in a note and click it to filter the sidebar; search by tag with `#` in the command palette, or filter by `#project` to include nested tags like `#project/alpha`
- **Anchor links** - Link to a heading in the same note with `[text](#heading-slug)`; typing `#` in the link editor suggests headings, additional `#` characters filter by heading depth, clicking jumps to the target, and a broken target shows a notice
- **Table of contents** - Toggleable heading outline panel with click-to-jump, current-heading highlight, and keyboard navigation
- **Focus mode** - Dim everything except the block you are writing, with the editor chrome tucked away
- **Lists** - Bullet, numbered, and task lists, plus letter (`a.`, `A.`) and roman (`i.`, `I.`) numbered lists from the toolbar, `/`, or by typing `a. `; nested lists keep their own style
- **Tables** - Insert with a grid picker, resize columns in-place, and edit rows/columns from the table bubble toolbar
- **Mermaid diagrams** - Render Mermaid code blocks inline, collapse source, and export diagrams as SVG or PNG
- **Image support** - Drag & drop, paste, resize with corner handles, and drag to reorder
- **Note management** - Sidebar with grouping, pinned notes, color labels/filtering, multi-select, drag-and-drop group assignment, group reordering, full-text search, and context menus
- **Recently deleted** - Soft-delete with immediate undo, restore, and 14-day retention
- **File import** - Import Markdown and text files as managed Noten notes
- **Shared folder sync** - Use OneDrive, Dropbox, or another synced folder to share notes across PCs with metadata merge and conflict backups
- **Multi-window** - Open notes in separate windows with real-time cross-window sync
- **Customizable writing** - Light, dark, or system theme; font, wrapping, spacing, spellcheck, sorting, and optional pinned editor chrome
- **Mica theme** - Native Windows 11 Mica material
- **Automatic updates** - Checks once after each Windows sign-in and installs on its own while you are away from the keyboard and mouse (a full minute when Noten is the active window), only after every window's edits are saved or kept for recovery; turn it off in Settings > About
- **One app, many windows** - Launching Noten while it is running opens a new window in the running app
- **Export** - Save notes as Markdown or PDF; save Mermaid diagrams as SVG or PNG

## Tech Stack

### Core
- [Tauri v2](https://v2.tauri.app/) - Rust backend, WebView frontend
- [React 19](https://react.dev/) - UI framework
- [TypeScript](https://www.typescriptlang.org/) + [Vite](https://vite.dev/) - Frontend language and build tooling

### Editor
- [Tiptap](https://tiptap.dev/) v3 with `@tiptap/markdown` - WYSIWYM editor over Markdown

### Design
- [Fluent UI v9](https://react.fluentui.dev/) - Component library & design tokens
- [Pretendard JP](https://github.com/orioncactus/pretendard) - Primary typeface
- [Noto Serif](https://fonts.google.com/noto/specimen/Noto+Serif) - Serif typeface
- [JetBrains Mono](https://www.jetbrains.com/lp/mono/) - Monospace typeface

## Keyboard Shortcuts

### Global
| Action | Shortcut |
|---|---|
| New note | `Ctrl+N` |
| Go to note / create note | `Ctrl+P` |
| Run a command | `Ctrl+Shift+P` |
| New window | `Ctrl+Shift+N` |
| Import Markdown/text files | `Ctrl+O` |
| Show toolbar / status bar | `Click editor` / scroll up / top of document |
| Find in document | `Ctrl+F` |
| Find and replace | `Ctrl+H` |
| Go to line | `Ctrl+G` |
| Table of contents | `Ctrl+Shift+O` |
| Focus mode | `F8` |
| Undo / redo | `Ctrl+Z` / `Ctrl+Y` |
| Edit link | `Ctrl+K` |
| Strike-through | `Ctrl+Shift+X` |

### Find bar (when the find bar is open)
| Action | Shortcut |
|---|---|
| Next / previous match | `Enter` / `Shift+Enter` |
| Replace current match | `Enter` (in the replace field) |
| Replace all | `Ctrl+Enter` |
| Match case on / off | `Alt+C` |
| Return focus to the find / replace field | `Ctrl+F` / `Ctrl+H` |
| Close | `Esc` |

### Sidebar (when sidebar is focused)
| Action | Shortcut |
|---|---|
| Rename | `Ctrl+R` / `F2` |
| Duplicate | `Ctrl+D` |
| Export | `Ctrl+E` |
| Pin / unpin | `Ctrl+Alt+P` |
| Copy content | `Ctrl+Alt+C` |
| Delete | `Delete` |

## Development

Development requires Windows, Node.js 24 (the CI version), and the stable Rust toolchain.

```powershell
npm ci
npm run tauri:dev
npm run check
```

`npm run tauri:dev` prepares `maintenance-helper.exe` in Tauri resources and then starts `tauri dev`. `npm run check` runs typecheck and tests.

Treat `.\scripts\build-release.ps1` as a local smoke test only. Real release installers are built and signed by GitHub Actions after a `v*` tag is pushed.

## Documentation

- [Source layout and architecture](docs/architecture.md)
- [`AGENTS.md`](AGENTS.md) - contributor principles, dev workflow, quality gates and release workflow,
  plus a map to the per-directory `AGENTS.md` files that hold the implementation invariants

## License
MIT

© 2026 Mingwan Bae
