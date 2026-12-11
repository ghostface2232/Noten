import { describe, it, expect, afterEach } from "vitest";
import { marked, Lexer } from "marked";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { Markdown } from "@tiptap/markdown";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import { createFastMarked, fastLex, FastLexer } from "./fastMarkdownLexer";
import Underline from "@tiptap/extension-underline";
import WikiLink from "./WikiLink";

// FastLexer must produce byte-identical tokens to stock marked — it only
// changes *how fast* the inline mask is built, never *what* is parsed. These
// tests pin that equivalence (and would fail if a marked upgrade reshaped the
// inline loop we transcribe) and verify the O(n²) blowup is gone.

// marked tokens carry the source `raw`, so deep-equal on the token tree is a
// strict check on parsing behavior.
function stockTokens(md: string) {
  return JSON.parse(JSON.stringify(Lexer.lex(md)));
}
function fastTokens(md: string) {
  return JSON.parse(JSON.stringify(fastLex(md)));
}
function expectEquivalent(md: string) {
  expect(fastTokens(md)).toEqual(stockTokens(md));
}

// Deterministic PRNG so fuzz failures reproduce (Math.random would not).
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Fragments chosen to exercise every masking rule and their adjacencies: the
// block-skip rule (code / links / HTML), escaped punctuation, emphasis,
// strikethrough, autolinks, raw URLs, and boundary cases where one masked span
// abuts the next.
const FRAGMENTS = [
  "plain words ",
  "**bold** ",
  "_em_ ",
  "*em2* ",
  "~~strike~~ ",
  "`code` ",
  "``co`de`` ",
  "[link](http://example.com) ",
  "[ref][1] ",
  "<http://example.com> ",
  "<span class=\"x\">html</span> ",
  "http://raw.example.com/path ",
  "user@example.com ",
  "\\* \\_ \\` \\[ \\] \\( escaped ",
  "a\\*b\\_c ",
  "`code`**bold** ",
  "[a](x)`b`[c](y) ",
  "![img](http://e.com/i.png) ",
  "mix `c` and [l](u) and \\* and <b>t</b> ",
  "trailing backticks ``` ",
  "nested **_bold em_** ",
  "& < > entities ",
  "emoji 😀 and \\😀 ",
  "\n",
  "\n\n",
];

function randomDoc(rand: () => number): string {
  const count = 1 + Math.floor(rand() * 40);
  let out = "";
  for (let i = 0; i < count; i++) {
    out += FRAGMENTS[Math.floor(rand() * FRAGMENTS.length)];
  }
  return out;
}

describe("FastLexer equivalence with stock marked", () => {
  it("matches on a set of hand-picked tricky inputs", () => {
    const cases = [
      "",
      "hello world",
      "**bold** and _em_ and `code` and [link](http://x.io)",
      // adjacency: code span immediately followed by code span (block-skip
      // lookbehind boundary)
      "`a``b``c`",
      "[a](1)[b](2)[c](3)",
      "code `x` then <i>html</i> then [l](u) then \\*esc\\*",
      // a single block dense with escapes (the worst quadratic case, small here)
      "\\*".repeat(200),
      "`x`".repeat(200),
      "[a](b)".repeat(200),
      "<b>".repeat(200),
      "reference [a][a]\n\n[a]: http://example.com",
      "> blockquote with `code` and [link](u)\n> more",
      "- item with **bold**\n- item with `code`",
      "| a | b |\n| - | - |\n| `c` | [l](u) |",
      "line with two spaces  \nhard break",
      "autolink <https://x.io> and url https://y.io/a?b=c#d",
    ];
    for (const md of cases) expectEquivalent(md);
  });

  it("matches stock marked across 3000 randomized documents", () => {
    const rand = mulberry32(0x1234abcd);
    for (let i = 0; i < 3000; i++) {
      const md = randomDoc(rand);
      const fast = fastTokens(md);
      const stock = stockTokens(md);
      // Surface the offending document on failure instead of a giant diff.
      if (JSON.stringify(fast) !== JSON.stringify(stock)) {
        throw new Error(`Divergence on document #${i}:\n${JSON.stringify(md)}`);
      }
    }
  });

  it("matches stock marked on large single-block inputs", () => {
    const block =
      "word `code` and [link](http://example.com) and \\*esc\\* and <b>tag</b> ".repeat(2000);
    expectEquivalent(block);
  });
});

describe("FastLexer performance", () => {
  // The whole point: a huge single block that is dense with masked spans must
  // lex in roughly linear time. Stock marked takes ~10s+ on this input; the
  // fast lexer should be well under a second. Generous threshold to stay stable
  // across CI hardware while still catching a regression to O(n²).
  function giantBlock(approxChars: number, unit: string): string {
    let out = "";
    while (out.length < approxChars) out += unit;
    return out.slice(0, approxChars);
  }

  it.each([
    ["code-span", "a `code` b "],
    ["escape", "a \\* b \\_ "],
  ])("lexes a 1M-char %s block far faster than quadratic", (_name, unit) => {
    const md = giantBlock(1_000_000, unit);
    const start = performance.now();
    fastLex(md);
    const elapsed = performance.now() - start;
    expect(elapsed).toBeLessThan(2000);
  });
});

describe("createFastMarked", () => {
  it("keeps a repeated definition's token without growing the link table", () => {
    const tokens = createFastMarked().lexer("[a]: http://b\n\n[A]: http://c\n\n[a]: http://d\n\n[e]: http://f");

    expect(tokens.filter((token) => token.type === "def").map((token) => token.raw.trim())).toEqual([
      "[a]: http://b",
      "[A]: http://c",
      "[a]: http://d",
      "[e]: http://f",
    ]);
    expect(Object.keys(tokens.links)).toEqual(["a", "e"]);
    expect(tokens.links.a.href).toBe("http://b");
  });

  it("reads a repeated definition under a paragraph as the stock lexer does", () => {
    const markdown = "[a]: http://b\n\ntext\n[a]: http://c";

    expect(createFastMarked().lexer(markdown).map((token) => token.type)).toEqual(
      marked.lexer(markdown).map((token) => token.type),
    );
  });

  it("exposes a FastLexer-derived instance Lexer and routes lexer()", () => {
    const instance = createFastMarked();
    // The instance Lexer is a FastLexer subclass bound to instance.defaults, so
    // the manager's no-arg `new markedInstance.Lexer()` inherits this instance's
    // configuration (GFM task lists etc.) instead of marked's bare globals.
    const LexerClass = (instance as unknown as { Lexer: new () => unknown }).Lexer;
    expect(new LexerClass()).toBeInstanceOf(FastLexer);
    // The injected instance must lex equivalently to the stock singleton.
    const md = "**b** `c` [l](http://x.io) \\* <b>t</b>";
    const viaInstance = JSON.parse(JSON.stringify(instance.lexer(md)));
    const viaStock = JSON.parse(JSON.stringify(marked.lexer(md)));
    expect(viaInstance).toEqual(viaStock);
  });
});

// marked 17 closes a fence at the opening fence followed by any mix of
// backticks and tildes; CommonMark only at the same character. The instance
// takes CommonMark's closer and must otherwise lex every fence as marked does.
describe("fences close on their own character", () => {
  const instance = createFastMarked();
  const lex = (md: string) => JSON.parse(JSON.stringify(instance.lexer(md)));
  const codeTexts = (md: string) =>
    (instance.lexer(md) as { type: string; text?: string }[]).filter((token) => token.type === "code").map((token) => token.text);
  // A line marked would take as a closer but CommonMark would not.
  const MIXED_CLOSER = /^ {0,3}(?:`{3,}[`~]*~|~{3,}[`~]*`)[`~]* *$/m;

  it.each([
    ["```\n```~~~\nx\n```", ["```~~~\nx"]],
    ["```js\n```~\n```", ["```~"]],
    ["~~~\n~~~```\nx\n~~~", ["~~~```\nx"]],
    ["  ```\n  ```~\n  a\n  ```", ["```~\na"]],
    ["```\n```~~~", ["```~~~"]],
  ])("keeps the mixed line of %j as code", (markdown, code) => {
    expect(codeTexts(markdown)).toEqual(code);
  });

  it("lexes every other fence exactly as stock marked (seeded fuzz)", () => {
    const rand = mulberry32(0xfe4ce);
    const lines = ["```", "```js", "````", "~~~", "~~~~", "  ```", "   ~~~", "    ```", "```~~~", "~~~```", "```~", "``` ", "code", "", "- item", "> quote", "`x`"];
    let compared = 0;
    for (let i = 0; i < 3000; i++) {
      const md = Array.from({ length: 1 + Math.floor(rand() * 8) }, () => lines[Math.floor(rand() * lines.length)]).join("\n");
      if (MIXED_CLOSER.test(md)) continue;
      expect(lex(md), JSON.stringify(md)).toEqual(stockTokens(md));
      compared++;
    }
    expect(compared).toBeGreaterThan(1000);
  });

  // Where the override does act: the tokens still cover the input exactly,
  // and no fence ends at a line of the other character unless that line is
  // the block's own last code line (a fence left open at the end).
  it("never closes a fence at a line of the other character (seeded fuzz)", () => {
    const rand = mulberry32(0xc105e);
    const lines = ["```", "```js", "````", "~~~", "  ```", "```~~~", "~~~```", "```~", "   ~~~`", "code", "", "# heading", "- item"];
    const mixed = /^ {0,3}(?:`{3,}[`~]*~|~{3,}[`~]*`)[`~]* *$/;
    let exercised = 0;
    for (let i = 0; i < 3000; i++) {
      const md = Array.from({ length: 1 + Math.floor(rand() * 8) }, () => lines[Math.floor(rand() * lines.length)]).join("\n");
      if (!md.split("\n").some((line) => mixed.test(line))) continue;
      exercised++;
      const tokens = instance.lexer(md) as { type: string; raw: string; text?: string }[];
      expect(tokens.map((token) => token.raw).join(""), JSON.stringify(md)).toBe(md);
      for (const token of tokens.filter((t) => t.type === "code" && /^ {0,3}[`~]{3}/.test(t.raw))) {
        // A one-line block's line is its opening fence (`~~~```` opens with
        // the info string ```), not a closer.
        const rawLines = token.raw.replace(/\n$/, "").split("\n");
        const last = rawLines[rawLines.length - 1];
        if (rawLines.length > 1 && mixed.test(last)) expect(token.text?.split("\n").pop()?.trim(), JSON.stringify(md)).toBe(last.trim());
      }
    }
    expect(exercised).toBeGreaterThan(1000);
  });

  it("leaves a fence the other character does not close open to the end", () => {
    expect(codeTexts("```\na\n```~~~\n\n# H\npara")).toEqual(["a\n```~~~\n\n# H\npara"]);
  });
});

describe("Markdown extension integration", () => {
  let editors: Editor[] = [];
  afterEach(() => {
    editors.forEach((e) => e.destroy());
    editors = [];
  });

  function parseToDoc(md: string, marked?: ReturnType<typeof createFastMarked>) {
    const editor = new Editor({
      extensions: [
        StarterKit,
        marked ? Markdown.configure({ marked }) : Markdown,
        TaskList,
        TaskItem.configure({ nested: true }),
      ],
      content: md,
      contentType: "markdown",
    } as ConstructorParameters<typeof Editor>[0]);
    editors.push(editor);
    return editor.getJSON();
  }

  it("parses markdown through the injected fast marked identically to the default", () => {
    const fast = createFastMarked();
    const cases = [
      "# Heading\n\nA paragraph with **bold**, _em_, `code`, and [a link](http://example.com).",
      "- one\n- two `code`\n- three [l](u)",
      "> quote with \\*escaped\\* and <http://auto.link>",
      "```\ncode block\n```\n\ntext after",
      "Para one with a `span` and a [ref][r].\n\n[r]: http://example.com",
      "Inline html <strong>x</strong> and an escape \\# here.",
      // Task lists must round-trip to a `taskList` node, not degrade to a
      // `bulletList` with raw text in its `listItem` (schema-invalid, crashes
      // on the first edit). Regression guard for the bound-Lexer fix.
      "- [ ] todo\n- [x] done",
      "- [ ] parent\n  - [ ] nested child",
      "- [ ] first line\n  continuation line",
    ];
    for (const md of cases) {
      expect(parseToDoc(md, fast)).toEqual(parseToDoc(md));
    }
  });
});

describe("blockquote ending in an extension-only ordered list", () => {
  // marked's blockquote continues its last list token through the built-in
  // `list` tokenizer, which cannot read the "a." / "iv." lists Tiptap's
  // orderedList extension produces; it returned undefined and marked threw
  // "Cannot read properties of undefined (reading 'raw')", so such a note
  // could not be opened at all.
  let editor: Editor | null = null;
  afterEach(() => {
    editor?.destroy();
    editor = null;
  });

  function makeEditor() {
    editor = new Editor({
      extensions: [StarterKit, Markdown.configure({ marked: createFastMarked() }), TaskList, TaskItem.configure({ nested: true })],
    });
    return editor;
  }

  function textOf(json: unknown): string {
    return JSON.stringify(json).match(/"text":"[^"]*"/g)?.map((t) => t.slice(8, -1)).join("|") ?? "";
  }

  it("parses instead of throwing, keeping every line's text", () => {
    const md = makeEditor().markdown!;
    for (const src of [
      "> quote\na. alpha\n> quote\na. alpha",
      "> quote\niv. roman\n> more\nv. five",
      "> a. alpha\n> quote\nb. beta",
      "> > nested\n> a. alpha\n> > again\nb. beta",
    ]) {
      const doc = md.parse(src);
      for (const word of src.split(/[\s>]+/).filter((w) => /^[a-z]{3,}$/.test(w))) {
        expect(textOf(doc)).toContain(word);
      }
    }
  });

  it("round-trips to a stable document", () => {
    const md = makeEditor().markdown!;
    for (const src of ["> quote\na. alpha\n> quote\nb. beta", "> quote\niv. roman\n> more\nv. five"]) {
      const first = md.parse(src);
      const again = md.parse(md.serialize(first));
      expect(again).toEqual(first);
    }
  });

  it("never throws on randomized quote/list mixtures", () => {
    const md = makeEditor().markdown!;
    const rand = mulberry32(0x5eed);
    const lines = [
      "> quote", "> > deep quote", ">", "a. alpha", "b) beta", "iv. roman", "1. one", "2) two", "- bullet",
      "- [ ] task", "> a. quoted alpha", "> 1. quoted one", "> - quoted bullet", "lazy text", "  indented", "",
    ];
    for (let i = 0; i < 2000; i++) {
      const src = Array.from({ length: 2 + Math.floor(rand() * 8) }, () => lines[Math.floor(rand() * lines.length)]).join("\n");
      expect(() => md.parse(src), JSON.stringify(src)).not.toThrow();
    }
  });
});

describe("remembered inline starts", () => {
  // FastLexer remembers where a firstIndexOf start found its needle instead
  // of rescanning the rest of the paragraph for every text token.
  const editors: Editor[] = [];
  afterEach(() => {
    editors.forEach((e) => e.destroy());
    editors.length = 0;
  });

  function instanceWith(rememberInlineStarts: boolean) {
    const marked = createFastMarked({ rememberInlineStarts });
    editors.push(new Editor({ extensions: [StarterKit, Markdown.configure({ marked }), WikiLink] }));
    return marked;
  }

  it("Tiptap's Underline start is the first index of \"++\", which the lexer substitutes", () => {
    const start = (Underline as unknown as { config: { markdownTokenizer: { start: (src: string) => number } } })
      .config.markdownTokenizer.start;
    const rand = mulberry32(0x2b2b);
    const alphabet = ["+", "++", "a", " ", "\n", "[", "*"];
    for (let i = 0; i < 2000; i++) {
      const src = Array.from({ length: Math.floor(rand() * 30) }, () => alphabet[Math.floor(rand() * alphabet.length)]).join("");
      expect(start(src)).toBe(src.indexOf("++"));
    }
  });

  it("produces the same tokens as asking every start each time", () => {
    const remembered = instanceWith(true);
    const reference = instanceWith(false);
    const rand = mulberry32(0x5717);
    const pieces = ["plain words ", "++under++ ", "+ ", "++", "[[Note]] ", "[[", "]] ", "**b** ", "`c` ", "[l](http://x.io) ", "\\+\\+ ", "\n", "  \n", "_e_ ", "~~s~~ "];
    for (let i = 0; i < 1500; i++) {
      const md = Array.from({ length: 1 + Math.floor(rand() * 40) }, () => pieces[Math.floor(rand() * pieces.length)]).join("");
      const a = JSON.parse(JSON.stringify(remembered.lexer(md)));
      const b = JSON.parse(JSON.stringify(reference.lexer(md)));
      expect(a, JSON.stringify(md)).toEqual(b);
    }
  });

  it("lexes a long paragraph without \"++\" or \"[[\" in near-linear time", () => {
    const remembered = instanceWith(true);
    const reference = instanceWith(false);
    const paragraph = "word **bold** more `code` text ".repeat(12_000);
    const time = (marked: ReturnType<typeof createFastMarked>) => {
      const t = performance.now();
      marked.lexer(paragraph);
      return performance.now() - t;
    };
    time(remembered);
    // Best of three: one sample fell to 2.7 on a busy CI runner, where 7 is usual.
    const best = (marked: ReturnType<typeof createFastMarked>) => Math.min(time(marked), time(marked), time(marked));
    const fast = best(remembered);
    const slow = best(reference);
    // Rescanning is quadratic here; remembering keeps it linear. Relative,
    // so machine speed does not matter.
    expect(slow / fast).toBeGreaterThan(3);
  }, 60_000);
});

// CommonMark's flanking rules read `**"인용"**은` as literal asterisks. Korean puts
// particles straight after a word, and Noten's serializer writes exactly that, so
// a bold phrase came back as text on reload and was escaped by the next save.
describe("emphasis next to CJK text", () => {
  const instance = createFastMarked();
  const inlineTypes = (md: string): string[] => {
    const [paragraph] = instance.lexer(md) as { tokens?: { type: string }[] }[];
    return (paragraph.tokens ?? []).map((token) => token.type);
  };

  it.each([
    ['**"인용"**은', "strong"],
    ["앞**(a)**", "strong"],
    ["앞**(a)**뒤", "strong"],
    ['*"인용"*은', "em"],
    ["앞*(a)*", "em"],
    ["~~(a)~~은", "del"],
    ["앞~~(a)~~", "del"],
    ['**"引用"**是', "strong"],
    ["**「あ」**は", "strong"],
    ['***"인용"***은', "em"],
    ["**😀**가", "strong"],
    ["(**저**는)", "strong"],
    ['"**나**는', "strong"],
    ["`c`**한**글", "strong"],
    ['"*한*글', "em"],
    ['"~~한~~글', "del"],
    ['**"서울"**은~부산', "strong"],
    ["**a😀**가", "strong"],
  ])("reads %j as %s", (markdown, type) => {
    expect(inlineTypes(markdown)).toContain(type);
  });

  it.each([
    "2*(3+4)*5",
    "a**(b)**c",
    '**"quote"**word',
    "한_글_자",
    '"**은',
    "**은 없음",
    "가격 *은",
  ])("leaves %j as CommonMark reads it", (markdown) => {
    const types = inlineTypes(markdown);
    expect(types).not.toContain("strong");
    expect(types).not.toContain("em");
  });

  it("does not let a bold phrase run through the particle after it", () => {
    const [paragraph] = instance.lexer('**"A"**와**"B"**') as { tokens?: { type: string; text?: string }[] }[];
    const tokens = paragraph.tokens ?? [];
    expect(tokens.map((token) => token.type)).toEqual(["strong", "text", "strong"]);
    expect(tokens[1].text).toBe("와");
  });

  it("keeps a mixed run after a bold phrase apart", () => {
    const [paragraph] = instance.lexer('**"A"**가*b*') as { tokens?: { type: string }[] }[];
    expect((paragraph.tokens ?? []).map((token) => token.type)).toEqual(["strong", "text", "em"]);
  });

  it.each(["서울(월)~부산(화)~대구(수)", "월~(화)~수", "1)~가 2)~나", "2024.1.~가 2025.1.~나"])(
    "does not widen a single tilde to strike %j",
    (markdown) => {
      expect(inlineTypes(markdown)).not.toContain("del");
    },
  );

  it.each(["**인용**은", "앞**인용**뒤", "**a** 은", "**인용** 뒤"])("still reads %j as bold", (markdown) => {
    expect(inlineTypes(markdown)).toContain("strong");
  });

  it("leaves underscore emphasis to its own rule", () => {
    expect(inlineTypes("앞_(a)_뒤")).not.toContain("em");
  });

  it.each([
    ['"인용"', "은", "bold", '**"인용"**은'],
    ["(a)", "은", "italic", "*(a)*은"],
    ["(a)", "은", "strike", "~~(a)~~은"],
  ])("keeps %j marked %s across a save and reload", (marked, after, mark, saved) => {
    let markdown = saved;
    for (let round = 0; round < 3; round += 1) {
      const editor = new Editor({
        extensions: [StarterKit, Markdown.configure({ marked: instance })],
        content: markdown,
        contentType: "markdown",
      } as ConstructorParameters<typeof Editor>[0]);
      const nodes: { text?: string; marks?: { type: string }[] }[] = editor.getJSON().content?.[0]?.content ?? [];
      expect(nodes[0]?.text).toBe(marked);
      expect(nodes[0]?.marks?.[0]?.type).toBe(mark);
      expect(nodes[1]?.text).toBe(after);
      markdown = editor.getMarkdown();
      editor.destroy();
      expect(markdown).toBe(saved);
    }
  });

  it("stays linear on a long CJK paragraph full of delimiter runs", () => {
    const lexOnce = (paragraph: string) => {
      const start = performance.now();
      instance.lexer(paragraph);
      return performance.now() - start;
    };
    lexOnce('"**은 '.repeat(100));
    // Best of three: a single sample of the small side is noise-dominated on a
    // shared CI runner.
    const best = (paragraph: string) => Math.min(lexOnce(paragraph), lexOnce(paragraph), lexOnce(paragraph));
    const small = best('"**은 '.repeat(4_000));
    const large = best('"**은 '.repeat(16_000));
    // Four times the text, so about four times the work; quadratic would be 16.
    expect(large / small).toBeLessThan(10);
  }, 60_000);
});
