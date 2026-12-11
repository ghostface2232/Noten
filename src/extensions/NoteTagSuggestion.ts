import { Extension } from "@tiptap/core";
import type { ResolvedPos } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import type { Range } from "@tiptap/core";
import Suggestion, { type SuggestionProps } from "@tiptap/suggestion";
import { fuzzyMatch } from "../utils/fuzzyMatch";
import { TAG_REST_PATTERN, TAG_SUGGESTION_PATTERN, type NoteTag } from "../utils/noteRefs";
import { escapeTag, tagText } from "./NoteTags";
import "../styles/slash-command.css";

const noteTagSuggestionKey = new PluginKey("noteTagSuggestion");

/**
 * Whether the last change was an edit rather than a caret move, so Esc
 * escapes only a tag being typed. A caret resting in an existing tag also
 * activates the suggestion, and an Esc meant for the find bar must not
 * untag it.
 */
const tagTypingKey = new PluginKey<boolean>("noteTagTyping");
const tagTyping = new Plugin<boolean>({
  key: tagTypingKey,
  state: {
    init: () => false,
    apply: (tr, typing) => tr.docChanged || (!tr.selectionSet && typing),
  },
});

export function findTagSuggestionMatch({ $position }: { $position: ResolvedPos }) {
  const { parent, parentOffset, nodeBefore, pos } = $position;
  if (!parent.isTextblock || parent.type.spec.code || !nodeBefore?.isText) return null;
  if (nodeBefore.marks.some((mark) => mark.type.spec.code)) return null;

  const text = tagText(parent);
  const match = TAG_SUGGESTION_PATTERN.exec(text.slice(0, parentOffset));
  if (!match || match.index + match[0].length !== parentOffset) return null;
  // With the caret inside a tag, the range covers the whole tag, so
  // completing replaces it rather than leaving its tail after the caret.
  const rest = TAG_REST_PATTERN.exec(text.slice(parentOffset))![0];
  return { range: { from: pos - match[0].length, to: pos + rest.length }, query: match[1], text: match[0] + rest };
}

/** Replaces the tag in `range` with `label`, adding a space unless one follows. */
export function completeTag(state: EditorState, range: { from: number; to: number }, label: string) {
  const next = state.doc.textBetween(range.to, Math.min(range.to + 1, state.doc.content.size));
  const tail = next && /^\s/.test(next) ? "" : " ";
  return state.tr.insertText("#" + label + tail, range.from, range.to);
}

function renderTagSuggestions() {
  let menu: HTMLDivElement | undefined;
  let unmount: (() => void) | undefined;
  let selected = 0;
  let buttons: HTMLButtonElement[] = [];

  function select(index: number, scroll: boolean) {
    buttons[selected]?.classList.remove("is-selected");
    buttons[selected]?.setAttribute("aria-selected", "false");
    selected = index;
    buttons[index].classList.add("is-selected");
    buttons[index].setAttribute("aria-selected", "true");
    if (scroll) buttons[index].scrollIntoView({ block: "nearest" });
  }

  function close() {
    unmount?.();
    menu = undefined;
    unmount = undefined;
    buttons = [];
  }

  function update(props: SuggestionProps<NoteTag, NoteTag>) {
    if (!props.items.length) {
      close();
      return;
    }
    const isNew = !menu;
    menu ??= document.createElement("div");
    menu.className = "slash-command-menu";
    menu.style.zIndex = "50";
    menu.setAttribute("role", "listbox");
    buttons = props.items.map((item, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.tabIndex = -1;
      button.className = "slash-command-item";
      button.setAttribute("role", "option");
      button.setAttribute("aria-selected", "false");
      const title = document.createElement("span");
      title.className = "slash-command-title";
      title.textContent = "#" + item.label;
      button.append(title);
      button.onmousedown = (event) => event.preventDefault();
      button.onmouseenter = () => select(index, false);
      button.onclick = () => props.command(item);
      return button;
    });
    menu.replaceChildren(...buttons);
    select(0, false);
    if (isNew) unmount = props.mount(menu);
  }

  return {
    onStart: update,
    onUpdate: update,
    onExit: close,
    onKeyDown: ({ view, event, range }: { view: EditorView; event: KeyboardEvent; range: Range }) => {
      if (event.isComposing) return false;
      // Esc keeps the text as typed, such as a colour code. The suggestion
      // plugin dismisses itself after this returns.
      if (event.key === "Escape") {
        if (!tagTypingKey.getState(view.state)) return false;
        view.dispatch(escapeTag(view.state, range.from));
        return true;
      }
      if (!buttons.length) return false;
      if (event.key === "ArrowUp" || event.key === "ArrowDown") {
        const step = event.key === "ArrowUp" ? -1 : 1;
        select((selected + step + buttons.length) % buttons.length, true);
        return true;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        buttons[selected].click();
        return true;
      }
      return false;
    },
  };
}

export default Extension.create({
  name: "noteTagSuggestion",

  addProseMirrorPlugins() {
    return [Suggestion<NoteTag, NoteTag>({
      editor: this.editor,
      pluginKey: noteTagSuggestionKey,
      char: "#",
      container: "#portal-root",
      findSuggestionMatch: findTagSuggestionMatch,
      items: ({ query, editor }) => {
        const matches = [];
        for (const item of editor.storage.noteTags.getTags?.() ?? []) {
          const match = fuzzyMatch(query, item.label);
          if (match) matches.push({ item, score: match.score });
        }
        return matches.sort((a, b) => b.score - a.score).slice(0, 20).map(({ item }) => item);
      },
      command: ({ editor, range, props }) => {
        editor.view.dispatch(completeTag(editor.state, range, props.label));
      },
      render: renderTagSuggestions,
    }), tagTyping];
  },
});
