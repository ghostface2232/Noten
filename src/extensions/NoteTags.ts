import { Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, type Transaction } from "@tiptap/pm/state";
import { AddMarkStep, RemoveMarkStep } from "@tiptap/pm/transform";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { matchTags, type NoteTag } from "../utils/noteRefs";

export interface NoteTagsStorage {
  getTags?: () => readonly NoteTag[];
  onTagClick?: (tag: string) => void;
}

export const noteTagsKey = new PluginKey<DecorationSet>("noteTags");

export function tagText(block: ProseMirrorNode): string {
  const parts: string[] = [];
  block.forEach((node) => {
    if (node.type.name === "hardBreak") parts.push(" ");
    else if (node.isText && !node.marks.some((mark) => mark.type.spec.code)) parts.push(node.text ?? "");
    else parts.push("\ufffc".repeat(node.nodeSize));
  });
  return parts.join("");
}

function decorateBlock(node: ProseMirrorNode, pos: number, decorations: Decoration[]): void {
  if (node.type.spec.code) return;
  for (const { tag, from, to } of matchTags(tagText(node))) {
    decorations.push(Decoration.inline(
      pos + 1 + from,
      pos + 1 + to,
      { class: "noten-tag", "data-tag": tag },
      { tag },
    ));
  }
}

function updateDecorations(transaction: Transaction, previous: DecorationSet): DecorationSet {
  const { doc, mapping } = transaction;
  const mapped = previous.map(mapping, doc);
  const blocks = new Map<number, ProseMirrorNode>();
  transaction.steps.forEach((step, index) => {
    const rest = mapping.slice(index + 1);
    const visit = (start: number, end: number) => {
      // Include both sides of a deletion or join, including an empty step range.
      const from = Math.max(0, rest.map(start, -1) - 1);
      const to = Math.min(doc.content.size, rest.map(end, 1) + 1);
      doc.nodesBetween(from, to, (node, pos) => {
        if (!node.isTextblock) return;
        blocks.set(pos, node);
        return false;
      });
    };
    mapping.maps[index].forEach((_oldStart, _oldEnd, start, end) => visit(start, end));
    // Adding or removing a code-like mark changes matching without moving text.
    if (step instanceof AddMarkStep || step instanceof RemoveMarkStep) visit(step.from, step.to);
  });

  const stale: Decoration[] = [];
  const fresh: Decoration[] = [];
  for (const [pos, node] of blocks) {
    for (const decoration of mapped.find(pos + 1, pos + node.nodeSize - 1)) stale.push(decoration);
    decorateBlock(node, pos, fresh);
  }
  return mapped.remove(stale).add(doc, fresh);
}

export default Extension.create<object, NoteTagsStorage>({
  name: "noteTags",

  addStorage() {
    return {};
  },

  addProseMirrorPlugins() {
    const storage = this.storage;
    return [new Plugin<DecorationSet>({
      key: noteTagsKey,
      state: {
        init: (_, state) => {
          const decorations: Decoration[] = [];
          state.doc.descendants((node, pos) => {
            if (!node.isTextblock) return;
            decorateBlock(node, pos, decorations);
            return false;
          });
          return DecorationSet.create(state.doc, decorations);
        },
        apply: (tr, previous) => tr.docChanged ? updateDecorations(tr, previous) : previous,
      },
      props: {
        decorations: (state) => noteTagsKey.getState(state),
        handleClick: (_view, _pos, event) => {
          if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
          const tag = event.target instanceof Element
            ? event.target.closest<HTMLElement>(".noten-tag")?.dataset.tag
            : undefined;
          if (!tag || !storage.onTagClick) return false;
          storage.onTagClick(tag);
          return true;
        },
      },
    })];
  },
});
