import { InputRule } from "@tiptap/core";
import HorizontalRule from "@tiptap/extension-horizontal-rule";
import { inTableCell } from "./NotenTable";

// A table cell cannot hold a rule, and ProseMirror fits one in by closing the
// table around it, splitting the table in two. The command (toolbar, slash
// menu) and the `---` input rule both refuse inside a cell instead.
export const NotenHorizontalRule = HorizontalRule.extend({
  addCommands() {
    const parent = this.parent?.();
    return {
      ...parent,
      setHorizontalRule: () => (props) =>
        !inTableCell(props.state.selection) && (parent?.setHorizontalRule?.()(props) ?? false),
    };
  },

  addInputRules() {
    return (this.parent?.() ?? []).map((rule) => new InputRule({
      find: rule.find,
      handler: (props) => (inTableCell(props.state.selection) ? null : rule.handler(props)),
    }));
  },
});
