import { describe, it, expect, vi } from "vitest";
import { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { Slice } from "@tiptap/pm/model";
import { CellSelection } from "@tiptap/pm/tables";
import { NotenStarterKit } from "./CodeSpanFence";
import { TableRow } from "@tiptap/extension-table-row";
import { Markdown } from "@tiptap/markdown";
import { NotenTable, NotenTableCell, NotenTableHeader, flattenForCell } from "./NotenTable";
import { NotenImage } from "./NotenImage";
import { insertMermaidCodeBlock } from "./mermaidCommands";
import { t } from "../i18n";

vi.mock("./ImageDrop", () => ({ pickAndInsertImage: vi.fn() }));
const { getSlashItems } = await import("./SlashCommands");

// jsdom has no ClipboardEvent; pasteHTML only needs the constructor.
(globalThis as unknown as { ClipboardEvent: unknown }).ClipboardEvent ??= class extends Event {
  clipboardData = null;
};

function editorWithCaretInCell(): Editor {
  const editor = new Editor({
    extensions: [NotenStarterKit, Markdown, NotenImage, NotenTable, TableRow, NotenTableCell, NotenTableHeader],
    content: "| h1 | h2 |\n| --- | --- |\n| xx | yy |\n",
    contentType: "markdown",
  } as ConstructorParameters<typeof Editor>[0]);
  let pos = -1;
  editor.state.doc.descendants((node, p) => {
    if (node.isText && node.text === "xx") pos = p + 1;
  });
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, pos)));
  return editor;
}

function tableCount(editor: Editor): number {
  let count = 0;
  editor.state.doc.descendants((node) => {
    if (node.type.name === "table") count++;
  });
  return count;
}

// A GFM cell is one line. Blocks made in a cell were flattened to text on
// save, and a nested table's text was dropped.
describe("table cells", () => {
  it.each([
    ["bullet list", (e: Editor) => e.chain().focus().toggleBulletList().run()],
    ["heading", (e: Editor) => e.chain().focus().setHeading({ level: 1 }).run()],
    ["code block", (e: Editor) => e.chain().focus().toggleCodeBlock().run()],
    ["blockquote", (e: Editor) => e.chain().focus().toggleBlockquote().run()],
    ["horizontal rule", (e: Editor) => e.chain().focus().setHorizontalRule().run()],
  ])("refuse a %s", (_name, run) => {
    const editor = editorWithCaretInCell();
    expect(run(editor)).toBe(false);
    expect(tableCount(editor)).toBe(1);
  });

  it("still take an image, which saves as inline HTML", () => {
    const editor = editorWithCaretInCell();
    expect(editor.chain().focus().setImage({ src: "a.png" }).run()).toBe(true);
    expect(tableCount(editor)).toBe(1);
  });

  // Inserting a block a cell cannot hold made ProseMirror close the table
  // around it, splitting the table in two.
  it.each(["slash.hr", "slash.table"] as const)("ignore the %s slash command instead of splitting the table", (key) => {
    const editor = editorWithCaretInCell();
    const item = getSlashItems("en").find((i) => i.title === t(key, "en"));
    expect(item).toBeDefined();
    const at = editor.state.selection.from;
    item!.command({ editor, range: { from: at, to: at } });
    expect(tableCount(editor)).toBe(1);
  });

  // setCodeBlock fails in a cell, but the chain still inserted the template.
  it("ignore the Mermaid insert in an empty cell", () => {
    const editor = editorWithCaretInCell();
    const { from } = editor.state.selection;
    editor.view.dispatch(editor.state.tr.delete(from - 1, from + 1));
    const before = editor.getMarkdown();
    insertMermaidCodeBlock(editor);
    expect(editor.getMarkdown()).toBe(before);
  });

  it.each([
    ["a list", "<ul><li>a</li><li>b</li></ul>", "a<br>b"],
    ["a code block", "<pre><code>let a\nlet b</code></pre>", "let a<br>let b"],
    ["a heading and text", "<h2>Title</h2><p>text</p>", "Title<br>text"],
  ])("flatten %s pasted into a cell into its lines", (_name, html, cellText) => {
    const editor = editorWithCaretInCell();
    editor.view.pasteHTML(html);
    expect(tableCount(editor)).toBe(1);
    expect(editor.getMarkdown()).toContain(cellText);
  });

  // An inline-only slice has no textblock to collect, so flattening it
  // pasted nothing.
  it.each([
    ["plain text", "<span>abc</span>", "xabcx"],
    ["bold text", "<b>abc</b>", "x**abc**x"],
    ["a link", '<a href="u">abc</a>', "x[abc](u)x"],
  ])("paste inline %s into a cell as is", (_name, html, cellText) => {
    const editor = editorWithCaretInCell();
    editor.view.pasteHTML(html);
    expect(tableCount(editor)).toBe(1);
    expect(editor.getMarkdown()).toContain(cellText);
  });

  it("ignore the --- input rule instead of splitting the table", () => {
    const editor = editorWithCaretInCell();
    const { from } = editor.state.selection;
    editor.view.dispatch(editor.state.tr.insertText("--", from - 1, from + 1));
    const at = editor.state.selection.from;
    const handled = editor.view.someProp("handleTextInput", (f) => f(editor.view, at, at, "-", () => editor.state.tr));
    if (!handled) editor.view.dispatch(editor.state.tr.insertText("-", at));
    expect(tableCount(editor)).toBe(1);
  });

  // MarkdownPaste replaces the selection itself, past transformPasted.
  it.each([
    ["a list and a heading", "- one\n- two\n\n# Title", "one<br>two<br>Title"],
    ["a table", "| x | y |\n| --- | --- |\n| 1 | 2 |", "x<br>y<br>1<br>2"],
  ])("flatten pasted Markdown holding %s before it reaches a cell", (_name, markdown, cellText) => {
    const editor = editorWithCaretInCell();
    const parsed = editor.schema.nodeFromJSON(editor.markdown!.parse(markdown));
    editor.view.dispatch(editor.state.tr.replaceSelection(flattenForCell(new Slice(parsed.content, 0, 0))));
    expect(tableCount(editor)).toBe(1);
    expect(editor.getMarkdown()).toContain(cellText);
  });

  // The parser lifts a list or rule out of a pasted cell, so a web table
  // arrives as tables mixed with other blocks; pastedCells reads only a slice
  // that starts with cells.
  it("flatten a pasted table mixed with other blocks", () => {
    const editor = editorWithCaretInCell();
    editor.view.pasteHTML("<table><tr><td colspan=2><ul><li>q</li></ul></td></tr><tr><td><hr></td><td>z</td></tr></table>");
    expect(tableCount(editor)).toBe(1);
  });

  // prosemirror-tables reads only one table's cells, so two tables kept as
  // tables fell through to a plain insert that split the table around them.
  it("flatten two pasted tables into the cell", () => {
    const editor = editorWithCaretInCell();
    editor.view.pasteHTML("<table><tr><td>a</td></tr></table><table><tr><td>b</td></tr></table>");
    expect(tableCount(editor)).toBe(1);
    expect(editor.getMarkdown()).toContain("xa<br>bx");
  });

  // transformPasted also runs for drops, where the drop point, not the caret,
  // decides whether the content lands in a cell.
  describe("dropped content", () => {
    function dropList(caretIn: string, dropOn: string): Editor {
      const editor = new Editor({
        extensions: [NotenStarterKit, Markdown, NotenImage, NotenTable, TableRow, NotenTableCell, NotenTableHeader],
        content: "para\n\n| h1 | h2 |\n| --- | --- |\n| xx | yy |\n",
        contentType: "markdown",
      } as ConstructorParameters<typeof Editor>[0]);
      const textPos = (text: string) => {
        let found = -1;
        editor.state.doc.descendants((node, p) => {
          if (node.isText && node.text === text) found = p + 1;
        });
        return found;
      };
      editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, textPos(caretIn))));
      const at = textPos(dropOn);
      editor.view.posAtCoords = () => ({ pos: at, inside: -1 });
      const html = "<ul><li>a</li><li>b</li></ul>";
      const event = new Event("drop", { bubbles: true, cancelable: true });
      Object.defineProperty(event, "dataTransfer", {
        value: { files: [], types: ["text/html"], getData: (type: string) => (type === "text/html" ? html : "") },
      });
      editor.view.dom.dispatchEvent(event);
      return editor;
    }

    it("keep a list dropped outside the table while the caret is in a cell", () => {
      const editor = dropList("xx", "para");
      expect(tableCount(editor)).toBe(1);
      let lists = 0;
      editor.state.doc.descendants((node) => {
        if (node.type.name === "bulletList") lists++;
      });
      expect(lists).toBe(1);
    });

    it("flatten a list dropped onto a cell while the caret is outside the table", () => {
      const editor = dropList("para", "xx");
      expect(tableCount(editor)).toBe(1);
      expect(editor.getMarkdown()).toContain("xa<br>bx");
    });

    it("leave a later paste to the caret", async () => {
      const editor = dropList("para", "para");
      await Promise.resolve();
      let pos = -1;
      editor.state.doc.descendants((node, p) => {
        if (node.isText && node.text === "yy") pos = p + 1;
      });
      editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, pos)));
      editor.view.pasteHTML("<ul><li>c</li><li>d</li></ul>");
      expect(editor.getMarkdown()).toContain("yc<br>dy");
    });
  });

  // Flattening a copied cell range into paragraphs made prosemirror-tables
  // miss it, and every cell landed in the one cell under the caret.
  it("paste a copied cell range over the cells", () => {
    const editor = new Editor({
      extensions: [NotenStarterKit, Markdown, NotenImage, NotenTable, TableRow, NotenTableCell, NotenTableHeader],
      content: "| h1 | h2 |\n| --- | --- |\n| aa | bb |\n| cc | dd |\n",
      contentType: "markdown",
    } as ConstructorParameters<typeof Editor>[0]);
    const cellPos = (text: string) => {
      let found = -1;
      editor.state.doc.descendants((node, pos) => {
        if (found < 0 && (node.type.name === "tableCell" || node.type.name === "tableHeader") && node.textContent === text) found = pos;
      });
      return found;
    };
    const { dom } = editor.view.serializeForClipboard(CellSelection.create(editor.state.doc, cellPos("aa"), cellPos("bb")).content());
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, cellPos("cc") + 2)));
    editor.view.pasteHTML(dom.innerHTML);
    expect(tableCount(editor)).toBe(1);
    expect(editor.getMarkdown()).toMatch(/\|\s*aa\s*\|\s*bb\s*\|\n\|\s*aa\s*\|\s*bb\s*\|/);
  });
});
