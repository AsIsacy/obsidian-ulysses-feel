// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { markdown } from "@codemirror/lang-markdown";
import {
  DEFAULT_ULYSSES_CONFIG,
  isInsideCodeBlock,
  smartBacktabCommand,
  smartEditingExtension,
  smartEnterCommand,
  smartHomeCommand,
} from "../src/index.js";

function createTestView(
  doc: string,
  selection: number | { anchor: number; head: number } = 0,
  extra: Parameters<typeof EditorState.create>[0]["extensions"] = [],
  includeMarkdown = true,
) {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const sel =
    typeof selection === "number"
      ? EditorSelection.cursor(selection)
      : EditorSelection.range(selection.anchor, selection.head);
  const state = EditorState.create({
    doc,
    selection: sel,
    extensions: [...(includeMarkdown ? [markdown()] : []), ...extra],
  });
  return {
    view: new EditorView({ state, parent }),
    cleanup() {
      parent.remove();
    },
  };
}

function createNestedTableCellView(
  doc: string,
  cursor = 0,
  extra: Parameters<typeof EditorState.create>[0]["extensions"] = [],
) {
  const outer = document.createElement("div");
  outer.className = "cm-editor";
  const widget = document.createElement("div");
  widget.className = "cm-embed-block cm-table-widget";
  const table = document.createElement("table");
  const tr = document.createElement("tr");
  const td = document.createElement("td");
  const wrapper = document.createElement("div");
  wrapper.className = "table-cell-wrapper";
  td.appendChild(wrapper);
  tr.appendChild(td);
  table.appendChild(tr);
  widget.appendChild(table);
  outer.appendChild(widget);
  document.body.appendChild(outer);

  const state = EditorState.create({
    doc,
    selection: EditorSelection.cursor(cursor),
    extensions: [markdown(), ...extra],
  });
  const view = new EditorView({ state, parent: wrapper });
  return {
    view,
    cleanup() {
      view.destroy();
      outer.remove();
    },
  };
}

function dispatchBeforeInput(
  view: EditorView,
  init: { inputType: string; data: string | null },
): InputEvent {
  const event = new InputEvent("beforeinput", {
    bubbles: true,
    cancelable: true,
    inputType: init.inputType,
    data: init.data,
  });
  view.contentDOM.dispatchEvent(event);
  return event;
}

describe("Smart Home mac-only Cmd-ArrowLeft keybinding", () => {
  const cfg = DEFAULT_ULYSSES_CONFIG.smartEditing;

  it("binds Cmd-ArrowLeft only on macOS and never binds Mod-ArrowLeft", () => {
    const state = EditorState.create({
      doc: "### Heading",
      extensions: [smartEditingExtension(cfg)],
    });

    const bindings = state.facet(keymap).flat();
    const leftArrowBindings = bindings.filter(
      (b) =>
        b.key?.includes("ArrowLeft") ||
        b.mac?.includes("ArrowLeft") ||
        b.win?.includes("ArrowLeft") ||
        b.linux?.includes("ArrowLeft"),
    );

    expect(leftArrowBindings).toHaveLength(1);
    expect(leftArrowBindings[0]?.mac).toBe("Cmd-ArrowLeft");
    expect(leftArrowBindings[0]?.key).toBeUndefined();
    expect(leftArrowBindings[0]?.win).toBeUndefined();
    expect(leftArrowBindings[0]?.linux).toBeUndefined();

    const homeBinding = bindings.find((b) => b.key === "Home");
    expect(homeBinding).toBeDefined();
    expect(homeBinding?.run).toBeTypeOf("function");
    expect(homeBinding?.shift).toBeTypeOf("function");
  });
});

describe("isInsideCodeBlock (syntaxTree fast path and CommonMark fallback)", () => {
  it("trusts Lezer Markdown syntaxTree when covering pos without O(N) line scanning", () => {
    const lines = [
      "Intro paragraph",
      "````md",
      "```ts",
      "const inside = 1;",
      "```",
      "````",
      "Plain prose after fence",
    ];
    const state = EditorState.create({
      doc: lines.join("\n"),
      extensions: [markdown()],
    });

    const lineSpy = vi.spyOn(state.doc, "line");

    const insidePos = state.doc.line(4).from + 6;
    const afterPos = state.doc.line(7).from + 5;
    lineSpy.mockClear();

    expect(isInsideCodeBlock(state, insidePos)).toBe(true);
    expect(isInsideCodeBlock(state, afterPos)).toBe(false);
    expect(lineSpy).not.toHaveBeenCalled();
  });

  it("follows CommonMark fence rules in the fallback scanner when no Markdown tree is loaded", () => {
    const doc = [
      "Plain before",
      "````markdown",
      "```ts",
      "const nested = true;",
      "```",
      "````ts",
      "still inside 4-backtick block",
      "````   ",
      "Plain after backtick fence",
      "~~~~",
      "```",
      "~~~",
      "~~~~info",
      "still inside tilde fence",
      "~~~~~",
      "Plain after tilde fence",
      "```inline```",
      "Plain after inline backticks",
    ].join("\n");

    const state = EditorState.create({ doc });

    expect(isInsideCodeBlock(state, state.doc.line(1).from + 2)).toBe(false);
    expect(isInsideCodeBlock(state, state.doc.line(3).from + 2)).toBe(true);
    expect(isInsideCodeBlock(state, state.doc.line(4).from + 4)).toBe(true);
    expect(isInsideCodeBlock(state, state.doc.line(5).from + 1)).toBe(true);
    expect(isInsideCodeBlock(state, state.doc.line(6).from + 2)).toBe(true);
    expect(isInsideCodeBlock(state, state.doc.line(7).from + 4)).toBe(true);
    // Closing fence line itself counts as code context
    expect(isInsideCodeBlock(state, state.doc.line(8).from + 2)).toBe(true);
    // Line after valid closing fence is outside
    expect(isInsideCodeBlock(state, state.doc.line(9).from + 2)).toBe(false);

    // Tilde fence checks
    expect(isInsideCodeBlock(state, state.doc.line(11).from + 1)).toBe(true);
    expect(isInsideCodeBlock(state, state.doc.line(12).from + 1)).toBe(true);
    expect(isInsideCodeBlock(state, state.doc.line(13).from + 2)).toBe(true);
    expect(isInsideCodeBlock(state, state.doc.line(14).from + 4)).toBe(true);
    expect(isInsideCodeBlock(state, state.doc.line(15).from + 2)).toBe(true);
    expect(isInsideCodeBlock(state, state.doc.line(16).from + 2)).toBe(false);

    // Inline triple-backtick code on one line does not open a fenced block
    expect(isInsideCodeBlock(state, state.doc.line(18).from + 2)).toBe(false);
  });
});

describe("smartBacktabCommand", () => {
  const cfg = DEFAULT_ULYSSES_CONFIG.smartEditing;

  it("returns false on unindented lines so Shift+Tab is not swallowed", () => {
    const { view, cleanup } = createTestView("plain line", 3);
    expect(smartBacktabCommand(view, cfg)).toBe(false);
    expect(view.state.doc.toString()).toBe("plain line");
    expect(view.state.selection.main.head).toBe(3);
    view.destroy();
    cleanup();
  });

  it("maps multi-line selection [1, 9] cleanly across dedents without crossing line boundaries", () => {
    const { view, cleanup } = createTestView("    aaa\n    bbb", { anchor: 1, head: 9 });
    expect(smartBacktabCommand(view, cfg)).toBe(true);
    expect(view.state.doc.toString()).toBe("aaa\nbbb");
    expect(view.state.selection.main.anchor).toBe(0);
    expect(view.state.selection.main.head).toBe(4);
    view.destroy();
    cleanup();
  });

  it("preserves reversed multi-line selection direction across dedents", () => {
    const { view, cleanup } = createTestView("    aaa\n    bbb", { anchor: 9, head: 1 });
    expect(smartBacktabCommand(view, cfg)).toBe(true);
    expect(view.state.doc.toString()).toBe("aaa\nbbb");
    expect(view.state.selection.main.anchor).toBe(4);
    expect(view.state.selection.main.head).toBe(0);
    view.destroy();
    cleanup();
  });

  it("keeps exact selected text across mixed indented and unindented lines", () => {
    const { view, cleanup } = createTestView("    aaa\nbbb\n    ccc", { anchor: 5, head: 18 });
    expect(view.state.sliceDoc(5, 18)).toBe("aa\nbbb\n    cc");
    expect(smartBacktabCommand(view, cfg)).toBe(true);
    expect(view.state.doc.toString()).toBe("aaa\nbbb\nccc");
    const sel = view.state.selection.main;
    expect(view.state.sliceDoc(sel.from, sel.to)).toBe("aa\nbbb\ncc");
    view.destroy();
    cleanup();
  });
});

describe("exitOrOutdentEmptyListItem (nested ordered list outdent & renumbering)", () => {
  const cfg = DEFAULT_ULYSSES_CONFIG.smartEditing;

  it("outdents empty nested ordered item, assigns parent next number, and renumbers parent siblings", () => {
    const doc = "1. Parent\n\t1. Child\n\t2. \n2. NextParent";
    const cursor = doc.indexOf("\t2. ") + "\t2. ".length;
    const { view, cleanup } = createTestView(doc, cursor);

    expect(smartEnterCommand(view, cfg)).toBe(true);
    expect(view.state.doc.toString()).toBe("1. Parent\n\t1. Child\n2. \n3. NextParent");
    const line3 = view.state.doc.line(3);
    expect(view.state.selection.main.head).toBe(line3.to);
    view.destroy();
    cleanup();
  });

  it("updates current line number to parent next number even when digit count changes", () => {
    const doc = "9. Nine\n\t1. \n10. Ten";
    const cursor = doc.indexOf("\t1. ") + "\t1. ".length;
    const { view, cleanup } = createTestView(doc, cursor);

    expect(smartEnterCommand(view, cfg)).toBe(true);
    expect(view.state.doc.toString()).toBe("9. Nine\n10. \n11. Ten");
    expect(view.state.selection.main.head).toBe(view.state.doc.line(2).to);
    view.destroy();
    cleanup();
  });

  it("renumbers remaining nested items at the old indent from 1 and parent siblings after them", () => {
    const doc = [
      "1. Parent",
      "\t1. ChildA",
      "\t2. ",
      "\t3. ChildB",
      "\t4. ChildC",
      "2. NextParent",
    ].join("\n");
    const cursor = doc.indexOf("\t2. ") + "\t2. ".length;
    const { view, cleanup } = createTestView(doc, cursor);

    expect(smartEnterCommand(view, cfg)).toBe(true);
    expect(view.state.doc.toString()).toBe(
      [
        "1. Parent",
        "\t1. ChildA",
        "2. ",
        "\t1. ChildB",
        "\t2. ChildC",
        "3. NextParent",
      ].join("\n"),
    );
    expect(view.state.selection.main.head).toBe(view.state.doc.line(3).to);
    view.destroy();
    cleanup();
  });

  it("handles 3-level nested ordered list outdent without disturbing outer root numbering", () => {
    const doc = [
      "1. Root",
      "\t1. Child1",
      "\t\t1. Grand",
      "\t\t2. ",
      "\t2. Child2",
      "2. Root2",
    ].join("\n");
    const cursor = doc.indexOf("\t\t2. ") + "\t\t2. ".length;
    const { view, cleanup } = createTestView(doc, cursor);

    expect(smartEnterCommand(view, cfg)).toBe(true);
    expect(view.state.doc.toString()).toBe(
      [
        "1. Root",
        "\t1. Child1",
        "\t\t1. Grand",
        "\t2. ",
        "\t3. Child2",
        "2. Root2",
      ].join("\n"),
    );
    view.destroy();
    cleanup();
  });

  it("restarts numbering at 1 when outdenting a nested ordered item under an unordered parent", () => {
    const doc = "- Bullet\n\t1. Child\n\t2. ";
    const { view, cleanup } = createTestView(doc, doc.length);

    expect(smartEnterCommand(view, cfg)).toBe(true);
    expect(view.state.doc.toString()).toBe("- Bullet\n\t1. Child\n1. ");
    view.destroy();
    cleanup();
  });
});

describe("potentialMarkupGuardHandler & nested sub-editor guards", () => {
  const cfg = DEFAULT_ULYSSES_CONFIG.smartEditing;

  it("allows intentional insertText of CJK/typographic quotes and standalone em-dash inside code blocks", () => {
    const doc = "```ts\nconst msg = ;\n```";
    const pos = doc.indexOf(";");
    const { view, cleanup } = createTestView(doc, pos, [smartEditingExtension(cfg)]);

    for (const ch of ["“", "”", "‘", "’", "—"]) {
      const event = dispatchBeforeInput(view, { inputType: "insertText", data: ch });
      expect(event.defaultPrevented).toBe(false);
    }
    expect(view.state.doc.toString()).toBe(doc);
    view.destroy();
    cleanup();
  });

  it("intercepts insertReplacementText smart quotes/dashes inside code blocks", () => {
    const doc = "```ts\nconst s = ;\n```";
    const pos = doc.indexOf(";");
    const { view, cleanup } = createTestView(doc, pos, [smartEditingExtension(cfg)]);

    const quoteEvent = dispatchBeforeInput(view, {
      inputType: "insertReplacementText",
      data: "“",
    });
    expect(quoteEvent.defaultPrevented).toBe(true);
    expect(view.state.doc.toString()).toBe('```ts\nconst s = ";\n```');

    view.destroy();
    cleanup();
  });

  it("intercepts smart dash replacing a preceding hyphen inside code blocks and near tag prefixes", () => {
    const codeDoc = "```ts\nconst x = -\n```";
    const codePos = codeDoc.indexOf("-") + 1;
    const codeTest = createTestView(codeDoc, codePos, [smartEditingExtension(cfg)]);

    const codeDash = dispatchBeforeInput(codeTest.view, {
      inputType: "insertText",
      data: "—",
    });
    expect(codeDash.defaultPrevented).toBe(true);
    expect(codeTest.view.state.doc.toString()).toBe("```ts\nconst x = --\n```");
    codeTest.view.destroy();
    codeTest.cleanup();

    const proseDoc = "-";
    const proseTest = createTestView(proseDoc, 1, [smartEditingExtension(cfg)]);
    const proseDash = dispatchBeforeInput(proseTest.view, {
      inputType: "insertText",
      data: "—",
    });
    expect(proseDash.defaultPrevented).toBe(true);
    expect(proseTest.view.state.doc.toString()).toBe("--");
    proseTest.view.destroy();
    proseTest.cleanup();
  });

  it("skips both smartHomeCommand and potentialMarkupGuardHandler inside nested table-cell sub-editors", () => {
    const { view, cleanup } = createNestedTableCellView(
      "### Cell Heading",
      "### Cell Heading".length,
      [smartEditingExtension(cfg)],
    );

    expect(smartHomeCommand(view, false, cfg)).toBe(false);
    expect(smartHomeCommand(view, true, cfg)).toBe(false);
    expect(view.state.selection.main.head).toBe("### Cell Heading".length);

    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: "-" },
      selection: EditorSelection.cursor(1),
    });

    const dashEvent = dispatchBeforeInput(view, {
      inputType: "insertText",
      data: "—",
    });
    expect(dashEvent.defaultPrevented).toBe(false);

    const replEvent = dispatchBeforeInput(view, {
      inputType: "insertReplacementText",
      data: "“",
    });
    expect(replEvent.defaultPrevented).toBe(false);

    cleanup();
  });
});
