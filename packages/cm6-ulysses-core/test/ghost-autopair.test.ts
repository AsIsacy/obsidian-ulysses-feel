// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { history, undo } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import {
  DEFAULT_ULYSSES_CONFIG,
  createUlyssesExtension,
  ghostPairField,
  handleGhostInput,
} from "../src/index.js";

const cfg = DEFAULT_ULYSSES_CONFIG.ghostAutoPair;

function createTestView(doc = "", cursor = doc.length) {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const bundle = createUlyssesExtension({
    typewriter: { enabled: false },
    baselineHighlight: { enabled: false },
    hangingOutdent: { enabled: false },
  });
  const state = EditorState.create({
    doc,
    selection: EditorSelection.cursor(cursor),
    extensions: [history(), markdown(), bundle.extension],
  });
  return new EditorView({ state, parent });
}

function typeChar(view: EditorView, ch: string): boolean {
  const { from, to } = view.state.selection.main;
  const handled = handleGhostInput(view, from, to, ch, cfg);
  if (!handled) {
    view.dispatch({
      changes: { from, to, insert: ch },
      selection: EditorSelection.cursor(from + ch.length),
      userEvent: "input.type",
    });
  }
  return handled;
}

function typeText(view: EditorView, text: string): void {
  for (const ch of text) {
    typeChar(view, ch);
  }
}

describe("Ghost Auto-Pair edge cases", () => {
  describe("triple and multi-backtick code fences", () => {
    it("produces exactly three backticks when typing ``` and four when typing ````", () => {
      const view = createTestView("");

      expect(typeChar(view, "`")).toBe(true);
      expect(view.state.doc.toString()).toBe("``");
      expect(view.state.selection.main.head).toBe(1);

      expect(typeChar(view, "`")).toBe(true);
      expect(view.state.doc.toString()).toBe("``");
      expect(view.state.selection.main.head).toBe(2);
      expect(view.state.field(ghostPairField)).toBeNull();

      expect(typeChar(view, "`")).toBe(false);
      expect(view.state.doc.toString()).toBe("```");
      expect(view.state.doc.length).toBe(3);
      expect(view.state.selection.main.head).toBe(3);

      expect(typeChar(view, "`")).toBe(false);
      expect(view.state.doc.toString()).toBe("````");
      expect(view.state.doc.length).toBe(4);
      expect(view.state.selection.main.head).toBe(4);

      view.destroy();
    });

    it("produces ```ts cleanly while preserving inline `code` pairing", () => {
      const view = createTestView("");
      typeText(view, "```ts");
      expect(view.state.doc.toString()).toBe("```ts");
      expect(view.state.selection.main.head).toBe(5);
      view.destroy();

      const inlineView = createTestView("Use ");
      typeText(inlineView, "`code`");
      expect(inlineView.state.doc.toString()).toBe("Use `code`");
      expect(inlineView.state.selection.main.head).toBe(10);
      expect(inlineView.state.field(ghostPairField)).toBeNull();
      inlineView.destroy();
    });
  });

  describe("line-start * bullet safety and ** bold pairing", () => {
    it("skips single-char * auto-pairing at column 0 and after indentation", () => {
      const col0 = createTestView("");
      expect(typeChar(col0, "*")).toBe(false);
      typeText(col0, " item");
      expect(col0.state.doc.toString()).toBe("* item");
      expect(col0.state.selection.main.head).toBe(6);
      col0.destroy();

      const indented = createTestView("  ");
      expect(typeChar(indented, "*")).toBe(false);
      typeText(indented, " nested item");
      expect(indented.state.doc.toString()).toBe("  * nested item");
      indented.destroy();

      const secondLine = createTestView("Heading\n\t");
      expect(typeChar(secondLine, "*")).toBe(false);
      typeText(secondLine, " tabbed item");
      expect(secondLine.state.doc.toString()).toBe("Heading\n\t* tabbed item");
      secondLine.destroy();
    });

    it("still pairs ** at column 0 and after indentation with isolated undo", () => {
      const view = createTestView("");
      expect(typeChar(view, "*")).toBe(false);
      expect(view.state.doc.toString()).toBe("*");

      expect(typeChar(view, "*")).toBe(true);
      expect(view.state.doc.toString()).toBe("****");
      expect(view.state.selection.main.head).toBe(2);
      expect(view.state.field(ghostPairField)).toMatchObject({
        matchedFrom: 0,
        insertedFrom: 2,
        insertedTo: 4,
        open: "**",
        close: "**",
      });

      undo(view);
      expect(view.state.doc.toString()).toBe("**");
      expect(view.state.selection.main.head).toBe(2);
      view.destroy();

      const indented = createTestView("  ");
      expect(typeChar(indented, "*")).toBe(false);
      expect(typeChar(indented, "*")).toBe(true);
      expect(indented.state.doc.toString()).toBe("  ****");
      expect(indented.state.selection.main.head).toBe(4);
      typeText(indented, "bold**");
      expect(indented.state.doc.toString()).toBe("  **bold**");
      expect(indented.state.selection.main.head).toBe(10);
      expect(indented.state.field(ghostPairField)).toBeNull();
      indented.destroy();
    });

    it("still wraps a selection at column 0 with *", () => {
      const view = createTestView("word", 0);
      view.dispatch({ selection: EditorSelection.range(0, 4) });
      expect(handleGhostInput(view, 0, 4, "*", cfg)).toBe(true);
      expect(view.state.doc.toString()).toBe("*word*");
      view.destroy();
    });
  });

  describe("arbitrary-length backslash escape guard", () => {
    it("treats 7 backslashes as escaped and 6 backslashes as unescaped", () => {
      const sevenSlashes = "\\".repeat(7);
      const escapedView = createTestView(sevenSlashes, 7);
      expect(handleGhostInput(escapedView, 7, 7, "*", cfg)).toBe(false);
      escapedView.destroy();

      const sixSlashes = "\\".repeat(6);
      const unescapedView = createTestView(sixSlashes, 6);
      expect(handleGhostInput(unescapedView, 6, 6, "*", cfg)).toBe(true);
      expect(unescapedView.state.doc.toString()).toBe(`${sixSlashes}**`);
      expect(unescapedView.state.selection.main.head).toBe(7);
      unescapedView.destroy();
    });

    it("handles long odd and even backslash runs accurately", () => {
      const oddRun = "\\".repeat(25);
      const oddView = createTestView(oddRun, 25);
      expect(handleGhostInput(oddView, 25, 25, "`", cfg)).toBe(false);
      oddView.destroy();

      const evenRun = "\\".repeat(24);
      const evenView = createTestView(evenRun, 24);
      expect(handleGhostInput(evenView, 24, 24, "`", cfg)).toBe(true);
      expect(evenView.state.doc.toString()).toBe(`${evenRun}\`\``);
      evenView.destroy();
    });
  });

  describe("performance budget", () => {
    it("keeps handleGhostInput scan p95 under 1.0 ms across 2,000 inputs including a 1,000-backslash line", () => {
      const slashLine = "\\".repeat(1000);
      const doc = `Prose line \n${slashLine}\n`;
      const prosePos = 11;
      const slashEndPos = doc.indexOf(slashLine) + slashLine.length;
      const view = createTestView(doc, prosePos);

      for (let i = 0; i < 50; i++) {
        handleGhostInput(view, slashEndPos, slashEndPos, "a", cfg);
      }

      const allDurationsMs: number[] = [];
      const scanDurationsMs: number[] = [];
      for (let i = 0; i < 2000; i++) {
        const useSlashLine = i % 4 === 0;
        const pos = useSlashLine ? slashEndPos : prosePos;
        const ch = i % 10 === 0 ? "*" : i % 10 === 1 ? "`" : "a";

        const t0 = performance.now();
        const handled = handleGhostInput(view, pos, pos, ch, cfg);
        const dt = performance.now() - t0;
        allDurationsMs.push(dt);
        if (!handled) {
          scanDurationsMs.push(dt);
        } else {
          view.dispatch({
            changes: { from: 0, to: view.state.doc.length, insert: doc },
            selection: EditorSelection.cursor(prosePos),
          });
        }
      }

      allDurationsMs.sort((a, b) => a - b);
      scanDurationsMs.sort((a, b) => a - b);
      const scanP95 = scanDurationsMs[Math.floor(scanDurationsMs.length * 0.95)]!;
      const allP50 = allDurationsMs[Math.floor(allDurationsMs.length * 0.5)]!;
      const allP95 = allDurationsMs[Math.floor(allDurationsMs.length * 0.95)]!;
      expect(scanP95).toBeLessThan(1.0);
      expect(allP50).toBeLessThan(1.0);
      expect(allP95).toBeLessThan(5.0);

      view.destroy();
    });
  });
});
