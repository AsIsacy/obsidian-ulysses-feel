// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorSelection, EditorState, RangeSetBuilder } from "@codemirror/state";
import {
  Decoration,
  DecorationSet,
  EditorView,
  ViewPlugin,
  WidgetType,
} from "@codemirror/view";
import {
  collectHiddenInlineReplacements,
  createUlyssesExtension,
} from "../src/index.js";

function flushFramesAndMicrotasks(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(() => {
      Promise.resolve().then(resolve);
    }, 30);
  });
}

function createLivePreviewView(
  doc: string,
  cursor: number,
  extra: Parameters<typeof EditorState.create>[0]["extensions"],
) {
  const wrapper = document.createElement("div");
  wrapper.className = "markdown-source-view is-live-preview";
  document.body.appendChild(wrapper);
  const state = EditorState.create({
    doc,
    selection: EditorSelection.cursor(cursor),
    extensions: extra,
  });
  const view = new EditorView({ state, parent: wrapper });
  return {
    view,
    cleanup: () => {
      view.destroy();
      wrapper.remove();
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.classList.remove("theme-dark");
});

describe("PR-5 Live Preview shared scan, deep quotes, fence guard & outdent cache invalidation", () => {
  it("shares EditorView.decorations scan across hanging-outdent and zero-jump-syntax (2.00 reads/update)", async () => {
    let providerCalls = 0;

    const lines = Array.from({ length: 40 }, (_, i) =>
      i % 2 === 0 ? `## Heading ${i}` : `Line ${i} with **bold** and \`code\``,
    );
    const doc = lines.join("\n");

    const mockLivePreview = ViewPlugin.fromClass(
      class {
        decorations: DecorationSet;
        constructor(view: EditorView) {
          this.decorations = this.build(view);
        }
        update(u: { view: EditorView; docChanged: boolean; selectionSet: boolean }) {
          if (u.docChanged || u.selectionSet) this.decorations = this.build(u.view);
        }
        build(view: EditorView): DecorationSet {
          const activeLine = view.state.doc.lineAt(view.state.selection.main.head).number;
          const b = new RangeSetBuilder<Decoration>();
          for (let n = 1; n <= view.state.doc.lines; n++) {
            if (n === activeLine) continue;
            const line = view.state.doc.line(n);
            if (line.text.startsWith("## ")) {
              b.add(line.from, line.from + 3, Decoration.replace({}));
            } else {
              const boldStart = line.text.indexOf("**");
              if (boldStart >= 0) {
                b.add(line.from + boldStart, line.from + boldStart + 2, Decoration.replace({}));
                const boldEnd = line.text.indexOf("**", boldStart + 2);
                if (boldEnd >= 0) {
                  b.add(line.from + boldEnd, line.from + boldEnd + 2, Decoration.replace({}));
                }
              }
            }
          }
          return b.finish();
        }
      },
      {
        decorations: (v) => {
          providerCalls++;
          return v.decorations;
        },
      },
    );

    const bundle = createUlyssesExtension({
      typewriter: { enabled: false },
      baselineHighlight: { enabled: false },
      hangingOutdent: { enabled: true, zeroJumpInlineSyntax: true },
    });

    const { view, cleanup } = createLivePreviewView(doc, 0, [
      mockLivePreview,
      bundle.extension,
    ]);

    try {
      providerCalls = 0;
      const updates = 40;
      for (let i = 0; i < updates; i++) {
        const line = view.state.doc.line((i % view.state.doc.lines) + 1);
        view.dispatch({ selection: EditorSelection.cursor(line.from) });
      }
      // 1 CM6 native read + 1 shared scan (instead of 2 separate scans) = 2.00 reads/update
      expect(providerCalls / updates).toBe(2);

      // Verify microtask clears per-pass cache so a fresh async read still runs
      await Promise.resolve();
      const beforeAsyncRead = providerCalls;
      collectHiddenInlineReplacements(view);
      expect(providerCalls).toBe(beforeAsyncRead + 1);
    } finally {
      cleanup();
    }
  });

  it("detects a 7-level blockquote prefix (> > > > > > > , 14 chars) as hidden and skips negative outdent", () => {
    const deepQuote = "> > > > > > > Deeply nested blockquote";
    const doc = `${deepQuote}\nPlain trailing line`;
    const prefixLen = 14; // "> > > > > > > "

    const mockLivePreview = ViewPlugin.fromClass(
      class {
        decorations: DecorationSet;
        constructor(view: EditorView) {
          this.decorations = this.build(view);
        }
        update(u: { view: EditorView; docChanged: boolean; selectionSet: boolean }) {
          if (u.docChanged || u.selectionSet) this.decorations = this.build(u.view);
        }
        build(view: EditorView): DecorationSet {
          const activeLine = view.state.doc.lineAt(view.state.selection.main.head).number;
          if (activeLine === 1) return Decoration.none;
          const b = new RangeSetBuilder<Decoration>();
          b.add(0, prefixLen, Decoration.replace({}));
          return b.finish();
        }
      },
      { decorations: (v) => v.decorations },
    );

    const bundle = createUlyssesExtension({
      typewriter: { enabled: false },
      baselineHighlight: { enabled: false },
      hangingOutdent: { enabled: true, zeroJumpInlineSyntax: true },
    });

    // Cursor on line 2 -> 14-char blockquote prefix is hidden by Live Preview
    const line2Start = deepQuote.length + 1;
    const { view, cleanup } = createLivePreviewView(doc, line2Start, [
      mockLivePreview,
      bundle.extension,
    ]);

    try {
      const hidden = collectHiddenInlineReplacements(view);
      expect(hidden).toHaveLength(1);
      expect(hidden[0]?.text).toBe("> > > > > > > ");

      // No negative outdent when host hides the 14-char prefix
      expect(view.contentDOM.querySelector(".ul-outdent-quote")).toBeNull();

      // Move cursor to line 1 -> host reveals prefix -> outdent applies cleanly
      view.dispatch({ selection: EditorSelection.cursor(0) });
      const quoteLine = view.contentDOM.querySelector(".ul-outdent-quote.ul-outdent-live-prefix");
      expect(quoteLine).not.toBeNull();
      expect(quoteLine?.getAttribute("style")).toContain("--ul-line-outdent: -");
    } finally {
      cleanup();
    }
  });

  it("still skips giant folded blocks (> 64 chars) in collectHiddenInlineReplacements", () => {
    const longFold = "x".repeat(80);
    const mockFold = ViewPlugin.fromClass(
      class {
        decorations: DecorationSet;
        constructor() {
          const b = new RangeSetBuilder<Decoration>();
          b.add(0, 80, Decoration.replace({}));
          this.decorations = b.finish();
        }
      },
      { decorations: (v) => v.decorations },
    );

    const { view, cleanup } = createLivePreviewView(longFold, 0, [mockFold]);
    try {
      expect(collectHiddenInlineReplacements(view)).toEqual([]);
    } finally {
      cleanup();
    }
  });

  it("renders zero ghost widgets on indented and quoted code fences while keeping inline ghosts on prose", () => {
    const doc = [
      "- item",
      "  ```ts",
      "  const x = 1;",
      "  ```",
      "> ```ts",
      "> const y = 2;",
      "> ```",
      "Prose **bold** and `code`",
    ].join("\n");

    const mockLivePreview = ViewPlugin.fromClass(
      class {
        decorations: DecorationSet;
        constructor(view: EditorView) {
          this.decorations = this.build(view);
        }
        build(view: EditorView): DecorationSet {
          const b = new RangeSetBuilder<Decoration>();
          const d = view.state.doc;

          // Hide backticks on indented opening/closing fences (lines 2 & 4)
          const l2 = d.line(2);
          b.add(l2.from + 2, l2.from + 5, Decoration.replace({}));
          const l4 = d.line(4);
          b.add(l4.from + 2, l4.from + 5, Decoration.replace({}));

          // Hide backticks on quoted opening/closing fences (lines 5 & 7)
          const l5 = d.line(5);
          b.add(l5.from + 2, l5.from + 5, Decoration.replace({}));
          const l7 = d.line(7);
          b.add(l7.from + 2, l7.from + 5, Decoration.replace({}));

          // Hide inline delimiters on prose line 8
          const l8 = d.line(8);
          const b1 = l8.text.indexOf("**");
          const b2 = l8.text.indexOf("**", b1 + 2);
          const c1 = l8.text.indexOf("`");
          const c2 = l8.text.indexOf("`", c1 + 1);
          b.add(l8.from + b1, l8.from + b1 + 2, Decoration.replace({}));
          b.add(l8.from + b2, l8.from + b2 + 2, Decoration.replace({}));
          b.add(l8.from + c1, l8.from + c1 + 1, Decoration.replace({}));
          b.add(l8.from + c2, l8.from + c2 + 1, Decoration.replace({}));

          return b.finish();
        }
      },
      { decorations: (v) => v.decorations },
    );

    const bundle = createUlyssesExtension({
      typewriter: { enabled: false },
      baselineHighlight: { enabled: false },
      hangingOutdent: { enabled: true, zeroJumpInlineSyntax: true },
    });

    const { view, cleanup } = createLivePreviewView(doc, 0, [
      mockLivePreview,
      bundle.extension,
    ]);

    try {
      const domLines = Array.from(view.contentDOM.querySelectorAll(".cm-line"));
      // Indented fences (lines 2, 4) and quoted fences (lines 5, 7) must have 0 ghosts
      for (const idx of [1, 3, 4, 6]) {
        expect(domLines[idx]?.querySelectorAll(".ul-ghost-syntax").length).toBe(0);
      }

      // Prose line 8 retains its 4 inline ghost markers (**, **, `, `)
      const proseGhosts = Array.from(
        domLines[7]?.querySelectorAll(".ul-ghost-syntax") ?? [],
      ).map((el) => el.textContent?.replace(/\u2060/g, ""));
      expect(proseGhosts).toEqual(["**", "**", "`", "`"]);
    } finally {
      cleanup();
    }
  });

  it("invalidates prefixWidthCache when contentDOM fontSize or theme class changes", async () => {
    let mockedHeaderWidth = 34;

    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      const isFmt = this.classList?.contains("cm-formatting-header");
      const width = isFmt ? mockedHeaderWidth : 0;
      return {
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        right: width,
        bottom: 20,
        width,
        height: 20,
        toJSON: () => ({}),
      } as DOMRect;
    });

    const doc = "## Heading Two\nPlain paragraph";
    const line2Start = "## Heading Two\n".length;

    const mockLivePreview = ViewPlugin.fromClass(
      class {
        decorations: DecorationSet;
        constructor(view: EditorView) {
          this.decorations = this.build(view);
        }
        update(u: { view: EditorView; docChanged: boolean; selectionSet: boolean }) {
          if (u.docChanged || u.selectionSet) this.decorations = this.build(u.view);
        }
        build(view: EditorView): DecorationSet {
          const activeLine = view.state.doc.lineAt(view.state.selection.main.head).number;
          const b = new RangeSetBuilder<Decoration>();
          if (activeLine === 1) {
            b.add(0, 3, Decoration.mark({ class: "cm-formatting-header" }));
          } else {
            b.add(0, 3, Decoration.replace({}));
          }
          return b.finish();
        }
      },
      { decorations: (v) => v.decorations },
    );

    const bundle = createUlyssesExtension({
      typewriter: { enabled: false },
      baselineHighlight: { enabled: false },
      hangingOutdent: { enabled: true, zeroJumpInlineSyntax: true },
    });

    const { view, cleanup } = createLivePreviewView(doc, 0, [
      mockLivePreview,
      bundle.extension,
    ]);

    try {
      view.contentDOM.style.fontSize = "16px";
      view.contentDOM.style.fontFamily = "serif";

      // Trigger measure while line 1 is active so h2:##  caches 34.0px
      view.dispatch({ selection: EditorSelection.cursor(2) });
      await flushFramesAndMicrotasks();

      const h2Initial = view.contentDOM.querySelector(".ul-outdent-heading");
      expect(h2Initial?.getAttribute("style")).toBe("--ul-line-outdent: -34.0px;");

      // Move away to line 2 and wait so livePrefixWidths drops line 1, while prefixWidthCache retains 34.0px
      view.dispatch({ selection: EditorSelection.cursor(line2Start) });
      await flushFramesAndMicrotasks();

      // Re-entering line 1 hits prefixWidthCache on Frame 0 before measure runs
      view.dispatch({ selection: EditorSelection.cursor(2) });
      expect(
        view.contentDOM.querySelector(".ul-outdent-heading")?.getAttribute("style"),
      ).toBe("--ul-line-outdent: -34.0px;");

      // 1) Change contentDOM fontSize while on plain line -> must clear prefixWidthCache
      view.dispatch({ selection: EditorSelection.cursor(line2Start) });
      await flushFramesAndMicrotasks();

      view.contentDOM.style.fontSize = "24px";
      view.dispatch({ selection: EditorSelection.cursor(line2Start + 1) });
      await flushFramesAndMicrotasks();

      // Frame 0 on re-entering line 1 must NOT use stale -34.0px (falls back to -3ch)
      view.dispatch({ selection: EditorSelection.cursor(2) });
      expect(
        view.contentDOM.querySelector(".ul-outdent-heading")?.getAttribute("style"),
      ).toBe("--ul-line-outdent: -3ch;");

      // Let new measure cache 48.0px under 24px font
      mockedHeaderWidth = 48;
      await flushFramesAndMicrotasks();
      expect(
        view.contentDOM.querySelector(".ul-outdent-heading")?.getAttribute("style"),
      ).toBe("--ul-line-outdent: -48.0px;");

      // 2) Switch theme class (theme-dark) while on plain line -> must clear prefixWidthCache
      view.dispatch({ selection: EditorSelection.cursor(line2Start) });
      await flushFramesAndMicrotasks();

      document.body.classList.add("theme-dark");
      view.dispatch({ selection: EditorSelection.cursor(line2Start + 2) });
      await flushFramesAndMicrotasks();

      // Frame 0 on re-entering line 1 must NOT use stale -48.0px (falls back to -3ch)
      view.dispatch({ selection: EditorSelection.cursor(2) });
      expect(
        view.contentDOM.querySelector(".ul-outdent-heading")?.getAttribute("style"),
      ).toBe("--ul-line-outdent: -3ch;");
    } finally {
      cleanup();
    }
  });

  it("treats widget-replaced blockquote prefixes as hidden for outdent while skipping inline ghost widgets", () => {
    class MockQuoteWidget extends WidgetType {
      override toDOM(): HTMLElement {
        const span = document.createElement("span");
        span.className = "cm-blockquote-border";
        return span;
      }
    }

    const prefix = "> > > > > > > ";
    const doc = `${prefix}Deep quote\nPlain line`;
    const line2Start = doc.indexOf("Plain line");

    const mockLivePreview = ViewPlugin.fromClass(
      class {
        decorations: DecorationSet;
        constructor(view: EditorView) {
          this.decorations = this.build(view);
        }
        update(u: { view: EditorView; docChanged: boolean; selectionSet: boolean }) {
          if (u.docChanged || u.selectionSet) this.decorations = this.build(u.view);
        }
        build(view: EditorView) {
          const b = new RangeSetBuilder<Decoration>();
          const line1 = view.state.doc.line(1);
          b.add(
            line1.from,
            line1.from + prefix.length,
            Decoration.replace({ widget: new MockQuoteWidget() }),
          );
          return b.finish();
        }
      },
      { decorations: (v) => v.decorations },
    );

    const bundle = createUlyssesExtension({
      typewriter: { enabled: false },
      baselineHighlight: { enabled: false },
      hangingOutdent: { enabled: true, zeroJumpInlineSyntax: true },
    });

    const { view, cleanup } = createLivePreviewView(doc, line2Start, [
      mockLivePreview,
      bundle.extension,
    ]);

    try {
      const hidden = collectHiddenInlineReplacements(view);
      expect(hidden).toHaveLength(1);
      expect(hidden[0]?.hasWidget).toBe(true);

      const lineEls = view.contentDOM.querySelectorAll(".cm-line");
      expect(lineEls[0]?.classList.contains("ul-outdent-live-prefix")).toBe(false);
      expect(view.contentDOM.querySelectorAll(".ul-ghost-syntax").length).toBe(0);
    } finally {
      cleanup();
    }
  });

  it("keeps inline ghost markers on lines starting with bold-italic ***prose*** while still skipping standalone *** HR", () => {
    const doc = "***Important*** and **more**\n***\nPlain cursor line";
    const line3Start = doc.indexOf("Plain cursor line");

    const mockLivePreview = ViewPlugin.fromClass(
      class {
        decorations: DecorationSet;
        constructor(view: EditorView) {
          this.decorations = this.build(view);
        }
        update(u: { view: EditorView; docChanged: boolean; selectionSet: boolean }) {
          if (u.docChanged || u.selectionSet) this.decorations = this.build(u.view);
        }
        build(view: EditorView) {
          const b = new RangeSetBuilder<Decoration>();
          const line1 = view.state.doc.line(1);
          const boldOpen = line1.from + line1.text.indexOf("**more**");
          const boldClose = boldOpen + 6;
          b.add(boldOpen, boldOpen + 2, Decoration.replace({}));
          b.add(boldClose, boldClose + 2, Decoration.replace({}));

          const line2 = view.state.doc.line(2);
          b.add(line2.from, line2.from + 2, Decoration.replace({}));
          return b.finish();
        }
      },
      { decorations: (v) => v.decorations },
    );

    const bundle = createUlyssesExtension({
      typewriter: { enabled: false },
      baselineHighlight: { enabled: false },
      hangingOutdent: { enabled: true, zeroJumpInlineSyntax: true },
    });

    const { view, cleanup } = createLivePreviewView(doc, line3Start, [
      mockLivePreview,
      bundle.extension,
    ]);

    try {
      const lineEls = view.contentDOM.querySelectorAll(".cm-line");
      expect(lineEls[0]?.querySelectorAll(".ul-ghost-syntax").length).toBe(2);
      expect(lineEls[1]?.querySelectorAll(".ul-ghost-syntax").length).toBe(0);
    } finally {
      cleanup();
    }
  });
});
