import { afterEach, describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import { Markdown } from "@tiptap/markdown";
import { NotenStarterKit } from "./CodeSpanFence";
import { createFastMarked } from "./fastMarkdownLexer";
import { completeTag, findTagSuggestionMatch } from "./NoteTagSuggestion";
import NoteTags, { noteTagsKey } from "./NoteTags";
import { RawMarkdown } from "./RawMarkdown";
import WikiLink from "./WikiLink";

const editors: Editor[] = [];
afterEach(() => {
  editors.splice(0).forEach((editor) => editor.destroy());
});

function load(markdown: string) {
  const editor = new Editor({
    extensions: [
      NotenStarterKit, Markdown.configure({ marked: createFastMarked() }), WikiLink, RawMarkdown, NoteTags,
    ],
    content: markdown,
    contentType: "markdown",
  });
  editors.push(editor);
  return editor;
}

function decorations(editor: Editor) {
  return [...editor.view.dom.querySelectorAll<HTMLElement>(".noten-tag")].map((span) => [
    span.textContent, span.dataset.tag,
  ]);
}

describe("NoteTags", () => {
  it("decorates tags in prose and ignores code, wiki links and raw Markdown", () => {
    const editor = load(
      "#회의 text #project/alpha `#no` [[#wiki]] $#math$\n\n" +
      "```\n#not-a-tag\n```",
    );
    expect(decorations(editor)).toEqual([["#회의", "회의"], ["#project/alpha", "project/alpha"]]);
  });

  it("remaps decorations in untouched paragraphs without recreating them", () => {
    const editor = load("#here\n\n#untouched");
    const before = noteTagsKey.getState(editor.state)!.find();
    editor.view.dispatch(editor.state.tr.insertText(" ", 6));
    const after = noteTagsKey.getState(editor.state)!.find();
    expect(after[0].spec).not.toBe(before[0].spec);
    expect(after[1].spec).toBe(before[1].spec);
    expect(after[1].from).toBe(before[1].from + 1);
    expect(decorations(editor)).toEqual([["#here", "here"], ["#untouched", "untouched"]]);
  });

  it("updates tags after mark-only changes and across joined or split paragraphs", () => {
    const editor = load("prefix\n\n#Tag");
    const code = editor.schema.marks.code;
    editor.view.dispatch(editor.state.tr.addMark(9, 13, code.create()));
    expect(decorations(editor)).toEqual([]);
    editor.view.dispatch(editor.state.tr.removeMark(9, 13, code));
    expect(decorations(editor)).toEqual([["#Tag", "tag"]]);
    editor.view.dispatch(editor.state.tr.join(8));
    expect(decorations(editor)).toEqual([]);
    editor.view.dispatch(editor.state.tr.split(7));
    expect(decorations(editor)).toEqual([["#Tag", "tag"]]);
  });

  it("round-trips plain tag Markdown with the existing underscore escape", () => {
    const saved = "#tag text #my\\_tag";
    expect(load("#tag text #my_tag").getMarkdown()).toBe(saved);
    const reopened = load(saved);
    expect(reopened.getMarkdown()).toBe(saved);
    expect(decorations(reopened)).toEqual([["#tag", "tag"], ["#my_tag", "my_tag"]]);
  });
});

describe("tag autocomplete matching", () => {
  it("requires a tag character after a whitespace-delimited trigger, even across marks", () => {
    const matchAtEnd = (markdown: string) => {
      const { doc } = load(markdown).state;
      return findTagSuggestionMatch({ $position: doc.resolve(doc.content.size - 1) });
    };
    expect(matchAtEnd("x #")).toBeNull();
    expect(matchAtEnd("a#tag")).toBeNull();
    expect(matchAtEnd("x `#tag`")).toBeNull();
    expect(matchAtEnd("x #**회의**")).toEqual({ range: { from: 3, to: 6 }, query: "회의", text: "#회의" });
    expect(matchAtEnd("x #1")).toMatchObject({ query: "1" });
  });

  it("replaces the whole tag when completing with the caret inside it", () => {
    const editor = load("x #project and");
    // Paragraph content starts at 1: "x #pro|ject".
    const match = findTagSuggestionMatch({ $position: editor.state.doc.resolve(7) })!;
    expect(match).toEqual({ range: { from: 3, to: 11 }, query: "pro", text: "#project" });
    editor.view.dispatch(completeTag(editor.state, match.range, "Projects"));
    expect(editor.state.doc.textContent).toBe("x #Projects and");

    const atEnd = load("x #pro");
    const end = findTagSuggestionMatch({ $position: atEnd.state.doc.resolve(7) })!;
    atEnd.view.dispatch(completeTag(atEnd.state, end.range, "project"));
    expect(atEnd.state.doc.textContent).toBe("x #project ");
  });
});
