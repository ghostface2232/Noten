import { describe, it, expect, afterEach } from "vitest";
import { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import { createLowlight, common } from "lowlight";
import { MermaidCodeBlock } from "./MermaidCodeBlock";

let editor: Editor | null = null;
afterEach(() => {
  editor?.destroy();
  editor = null;
});

function mount(): Editor {
  const element = document.createElement("div");
  document.body.append(element);
  editor = new Editor({
    element,
    extensions: [StarterKit.configure({ codeBlock: false }), MermaidCodeBlock.configure({ lowlight: createLowlight(common) })],
    content: '<p>above</p><pre><code class="language-mermaid">flowchart TD\n  A --> B</code></pre><p>below</p>',
  });
  return editor;
}

function sourceCollapsed(): boolean {
  return document.querySelector(".noten-mermaid-code-body")!.classList.contains("is-collapsed");
}

function posOfText(e: Editor, text: string): number {
  let found = -1;
  e.state.doc.descendants((node, pos) => {
    if (found < 0 && node.isText && node.text?.startsWith(text)) found = pos;
  });
  return found;
}

// An existing diagram opens with its source collapsed, and nothing showed it
// when the caret went in, so typing edited text the user could not see.
describe("MermaidCodeBlock collapsed source", () => {
  it("opens collapsed while the caret is elsewhere", () => {
    mount();
    expect(sourceCollapsed()).toBe(true);
  });

  it("expands when the selection moves into the source, as go to line does", () => {
    const e = mount();
    const inside = posOfText(e, "flowchart") + 2;
    e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, inside)));
    expect(sourceCollapsed()).toBe(false);
  });

  it("expands when Backspace at the start of the next paragraph joins it into the source", () => {
    const e = mount();
    const below = posOfText(e, "below");
    e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, below)));
    expect(sourceCollapsed()).toBe(true);
    e.commands.joinBackward();
    expect(e.state.doc.child(1).textContent.endsWith("below")).toBe(true);
    expect(sourceCollapsed()).toBe(false);
  });
});
