import type { MarkdownRendererHelpers } from "@tiptap/core";
import { Plugin, PluginKey, type Selection } from "@tiptap/pm/state";
import { Fragment, Slice, type Node as ProseMirrorNode, type ResolvedPos } from "@tiptap/pm/model";
import { Table, renderTableToMarkdown } from "@tiptap/extension-table";
import { TableCell } from "@tiptap/extension-table-cell";
import { TableHeader } from "@tiptap/extension-table-header";

// Older serializers wrote an empty table cell as a literal `&nbsp;`. Table's
// parseMarkdown feeds cell tokens straight to parseInline, bypassing the
// paragraph's empty-marker rule, so such a file would load with visible
// "&nbsp;" text and save it back escaped as `&amp;nbsp;`.
//
// Clearing those cells here, on lexer tokens, rather than on the Markdown
// string means block structure is already resolved: a fenced block that draws
// a table never reaches this, and an inline-code `&nbsp;` is a codespan token,
// not text. Only a cell made of nothing but the entity is emptied.
const PLACEHOLDER = /^(?:&nbsp;)+$/;

interface InlineToken {
  type: string;
  raw: string;
}

interface CellToken {
  tokens?: InlineToken[];
}

function isPlaceholderCell(cell: CellToken): boolean {
  const tokens = cell.tokens ?? [];
  return (
    tokens.length > 0 &&
    tokens.every((t) => t.type === "text") &&
    PLACEHOLDER.test(tokens.map((t) => t.raw).join("").trim())
  );
}

// The lexer's tokens may be cached for reuse, so the cleared cell is a copy.
function clearPlaceholder<T extends CellToken>(cell: T): T {
  return isPlaceholderCell(cell) ? { ...cell, tokens: [] } : cell;
}

const parseTableMarkdown = Table.config.parseMarkdown!;

/**
 * Escape every `|` in one cell's rendered Markdown that is not already escaped.
 *
 * GFM splits a table row on each `|` not preceded by a backslash before any
 * inline parsing, so a pipe inside a code span, a link, or plain text still
 * ends the cell there, and it turns `\|` back into `|` before the cell's inline
 * content is parsed. Stock `renderTableToMarkdown` escapes nothing: Tiptap's
 * own table tokenizer reads code spans as atomic, so Noten reloaded the file
 * while GitHub showed a broken table, and a pipe in plain text shifted every
 * later cell of the row even in Noten.
 *
 * A pipe behind an even run of backslashes is unescaped (the backslashes
 * escape each other); an odd run already escapes it. The text renderer doubles
 * every literal backslash, so only code content can reach an odd run, and a
 * literal `\|` inside a code span has no GFM spelling: it reads back as `|`.
 */
export function escapeCellPipes(markdown: string): string {
  if (!markdown.includes("|")) return markdown;
  return markdown.replace(/(\\*)\|/g, (match, run: string) =>
    run.length % 2 === 0 ? `${run}\\|` : match,
  );
}

function withEscapedCellPipes(h: MarkdownRendererHelpers): MarkdownRendererHelpers {
  return {
    ...h,
    renderChildren: (nodes, separator) => escapeCellPipes(h.renderChildren(nodes, separator)),
  };
}

export const NotenTable = Table.extend({
  parseMarkdown(token, helpers) {
    const header = token.header as CellToken[] | undefined;
    const rows = token.rows as CellToken[][] | undefined;
    return parseTableMarkdown.call(
      this,
      {
        ...token,
        header: header?.map(clearPlaceholder),
        rows: rows?.map((row) => row.map(clearPlaceholder)),
      },
      helpers,
    );
  },

  // renderTableToMarkdown renders cell content only through renderChildren, so
  // wrapping it escapes each cell's Markdown before the row is assembled.
  renderMarkdown: (node, h) => renderTableToMarkdown(node, withEscapedCellPipes(h)),

  addProseMirrorPlugins() {
    // transformPasted also runs for drops, where the drop point decides whether
    // the content lands in a cell, not the selection. handleDOMEvents runs
    // ahead of ProseMirror's own drop handler in the same listener, so the
    // point read there holds for exactly that drop.
    let dropInCell: boolean | null = null;
    return [
      ...(this.parent?.() ?? []),
      new Plugin({
        key: new PluginKey("notenTableCellPaste"),
        props: {
          handleDOMEvents: {
            drop: (view, event) => {
              const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
              if (at) {
                dropInCell = posInTableCell(view.state.doc.resolve(at.pos));
                queueMicrotask(() => {
                  dropInCell = null;
                });
              }
              return false;
            },
          },
          // A drop never reaches prosemirror-tables' paste handler, so it keeps no cells.
          transformPasted: (slice, view) => {
            if (dropInCell !== null) return dropInCell ? flattenForCell(slice) : slice;
            return inTableCell(view.state.selection) ? flattenForCell(slice, true) : slice;
          },
        },
      }),
    ];
  },
});

/**
 * Turns pasted or dropped content into what a cell holds: each textblock
 * becomes a paragraph and images stay, everything else is unwrapped. A slice
 * of inline content already fits the cell's paragraph and passes as is. Without
 * this, a list or quote pasted into a cell did not fit, and ProseMirror made
 * room by closing the table around it, splitting the table in two.
 *
 * With `keepCells`, a slice of copied cells or rows, or of exactly one table,
 * keeps its structure, with each cell flattened, so prosemirror-tables still
 * pastes it over the cells. Only a paste that reaches that plugin may keep
 * cells; anything else inserting the table would split the one around it.
 */
export function flattenForCell(slice: Slice, keepCells = false): Slice {
  let fits = true;
  let onlyTable = slice.content.childCount > 0;
  slice.content.forEach((node) => {
    // prosemirror-tables reads cells from rows, cells or one whole table only.
    const role = node.type.spec.tableRole;
    if (!role || (role === "table" && slice.content.childCount > 1)) onlyTable = false;
    if (!node.isInline && node.type.name !== "paragraph" && node.type.name !== "image") fits = false;
  });
  if (keepCells && onlyTable) return new Slice(flattenCells(slice.content), slice.openStart, slice.openEnd);
  if (fits) return slice;
  return sliceOf(cellBlocks(slice.content));
}

function flattenCells(fragment: Fragment): Fragment {
  const children: ProseMirrorNode[] = [];
  fragment.forEach((node) => {
    const role = node.type.spec.tableRole;
    if (role === "cell" || role === "header_cell") {
      const blocks = cellBlocks(node.content);
      children.push(node.copy(Fragment.fromArray(blocks.length > 0 ? blocks : [node.type.schema.nodes.paragraph.create()])));
    } else if (role) {
      children.push(node.copy(flattenCells(node.content)));
    } else {
      children.push(node);
    }
  });
  return Fragment.fromArray(children);
}

function sliceOf(blocks: ProseMirrorNode[]): Slice {
  if (blocks.length === 0) return Slice.empty;
  const fragment = Fragment.fromArray(blocks);
  const open = (node: ProseMirrorNode | null) => (node?.type.name === "paragraph" ? 1 : 0);
  return new Slice(fragment, open(fragment.firstChild), open(fragment.lastChild));
}

function cellBlocks(content: Fragment): ProseMirrorNode[] {
  const blocks: ProseMirrorNode[] = [];
  content.descendants((node) => {
    if (node.type.name === "image") {
      blocks.push(node);
      return false;
    }
    if (!node.isTextblock) return true;
    const { paragraph } = node.type.schema.nodes;
    if (node.type.spec.code) {
      // Code keeps its characters, one paragraph per line, since a paragraph
      // does not draw a newline.
      for (const line of node.textContent.split("\n")) {
        blocks.push(paragraph.create(null, line ? node.type.schema.text(line) : null));
      }
    } else {
      blocks.push(paragraph.create(null, node.content));
    }
    return false;
  });
  return blocks;
}

// A GFM cell is one line of inline content: the serializer joins a cell's
// blocks with <br> and the parser reads each cell back as one paragraph. The
// stock cells take `block+`, so a list, quote, heading or code block made in a
// cell (toolbar, slash menu, input rule, paste) was flattened to text on save,
// and a nested table's text was dropped. Holding cells to what a line can
// carry makes those commands fail in a cell instead. A block image stays
// allowed: it saves as inline <img> and reloads as an inline image, and
// refusing it would make inserting an image split the table.
const CELL_CONTENT = "(paragraph | image)+";
export const NotenTableCell = TableCell.extend({ content: CELL_CONTENT });
export const NotenTableHeader = TableHeader.extend({ content: CELL_CONTENT });

/**
 * Whether the selection starts inside a table cell; a CellSelection (what
 * prosemirror-tables makes of a selected table) starts in its first cell.
 * Commands that insert a block a cell cannot hold check this: ProseMirror
 * would fit the block in by closing the table, splitting it in two.
 */
export function inTableCell(selection: Selection): boolean {
  return posInTableCell(selection.$from);
}

export function posInTableCell($pos: ResolvedPos): boolean {
  for (let depth = $pos.depth; depth > 0; depth--) {
    const role = $pos.node(depth).type.spec.tableRole;
    if (role === "cell" || role === "header_cell") return true;
  }
  return false;
}
