import { afterEach, describe, expect, it } from "vitest";
import { Editor, type Extension } from "@tiptap/core";
import { Markdown } from "@tiptap/markdown";
import { NotenStarterKit } from "./CodeSpanFence";
import { createFastMarked } from "./fastMarkdownLexer";
import NoteTagSuggestion, { completeTag, findTagSuggestionMatch } from "./NoteTagSuggestion";
import NoteTags, { escapeTag, noteTagsKey } from "./NoteTags";
import { RawMarkdown } from "./RawMarkdown";
import WikiLink from "./WikiLink";

const editors: Editor[] = [];
afterEach(() => {
  editors.splice(0).forEach((editor) => editor.destroy());
});

function load(markdown: string, ...extra: Extension[]) {
  const editor = new Editor({
    extensions: [
      NotenStarterKit, Markdown.configure({ marked: createFastMarked() }), WikiLink, RawMarkdown, NoteTags, ...extra,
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

describe("escaped tags", () => {
  it("keeps an escaped # from tagging, saved as \\# and read back the same", () => {
    const editor = load("color #06b6d4 and #tag");
    editor.view.dispatch(escapeTag(editor.state, 7));
    expect(decorations(editor)).toEqual([["#tag", "tag"]]);
    expect(editor.state.doc.textContent).toBe("color #06b6d4 and #tag");
    const saved = editor.getMarkdown();
    expect(saved).toBe("color \\#06b6d4 and #tag");
    const reopened = load(saved);
    expect(decorations(reopened)).toEqual([["#tag", "tag"]]);
    expect(reopened.getMarkdown()).toBe(saved);
    expect(findTagSuggestionMatch({ $position: reopened.state.doc.resolve(14) })).toBeNull();
  });

  it("escapes the tag being typed when Esc dismisses its suggestion", () => {
    const editor = load("x #06b6d4", NoteTagSuggestion);
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    editor.commands.insertContent("e");
    const event = new KeyboardEvent("keydown", { key: "Escape" });
    expect(editor.view.someProp("handleKeyDown", (handle) => handle(editor.view, event))).toBe(true);
    expect(decorations(editor)).toEqual([]);
    expect(editor.getMarkdown()).toBe("x \\#06b6d4e");
    editor.commands.undo();
    expect(editor.getMarkdown()).toBe("x #06b6d4e");
    expect(decorations(editor)).toEqual([["#06b6d4e", "06b6d4e"]]);
  });

  it("leaves an existing tag alone when Esc comes with the caret only moved into it", () => {
    const editor = load("see #project here", NoteTagSuggestion);
    editor.commands.setTextSelection(13);
    const event = new KeyboardEvent("keydown", { key: "Escape" });
    editor.view.someProp("handleKeyDown", (handle) => handle(editor.view, event));
    expect(editor.getMarkdown()).toBe("see #project here");
    expect(decorations(editor)).toEqual([["#project", "project"]]);
  });

  it("writes the escape inside a mark that ends on the same #", () => {
    const editor = load("a [#](u) b");
    editor.view.dispatch(escapeTag(editor.state, 3));
    expect(editor.getMarkdown()).toBe("a [\\#](u) b");
    expect(load("a [\\#](u) b").getMarkdown()).toBe("a [\\#](u) b");
    expect(load("\\#abc").getMarkdown()).toBe("\\#abc");
  });

  it("does not tag typed inline math, which reloads as raw Markdown", () => {
    const editor = load("x");
    editor.commands.setContent("<p>x $a #word b$ #tag</p>");
    expect(decorations(editor)).toEqual([["#tag", "tag"]]);
    expect(findTagSuggestionMatch({ $position: editor.state.doc.resolve(11) })).toBeNull();

    expect(decorations(load("$a **bold** #tag b$"))).toEqual([["#tag", "tag"]]);
    expect(decorations(load("$a `code` #tag b$"))).toEqual([["#tag", "tag"]]);
  });

  it("writes the escape inside other marks and only on the #", () => {
    const editor = load("**#a** b");
    editor.view.dispatch(escapeTag(editor.state, 1));
    expect(editor.getMarkdown()).toBe("**\\#a** b");
    expect(load("**\\#a** b").getMarkdown()).toBe("**\\#a** b");
    editor.commands.setTextSelection(2);
    editor.commands.insertContent("x");
    expect(editor.getMarkdown()).toBe("**\\#xa** b");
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
