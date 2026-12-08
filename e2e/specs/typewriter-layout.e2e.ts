import { browser, expect } from "@wdio/globals";

interface UlyssesFeelPluginHandle {
  settings: {
    typewriterEnabled: boolean;
    typewriterMode: "off" | "variable" | "top" | "middle" | "bottom";
    typewriterOverscrollPadding: boolean;
    typewriterWheelMovesCaretInFixed: boolean;
  };
  saveAndApply: () => Promise<void>;
}

describe("Typewriter layout & wheel deltaMode in live Obsidian", () => {
  afterEach(async () => {
    await browser.executeObsidian(async ({ app, obsidian }) => {
      const leaves = app.workspace.getLeavesOfType("markdown");
      for (let i = 1; i < leaves.length; i++) {
        leaves[i]?.detach();
      }
      const tempFile = app.vault.getAbstractFileByPath("TypewriterWheelTest.md");
      if (tempFile instanceof obsidian.TFile) {
        await app.vault.delete(tempFile);
      }
    });
  });

  it("sizes --ul-overscroll-top proportionally to a horizontal split pane's clientHeight", async () => {
    await browser.executeObsidian(async ({ app, obsidian, plugins }) => {
      const plugin = (
        (plugins as Record<string, unknown>).ulyssesFeel ??
        (app as unknown as { plugins?: { plugins?: Record<string, unknown> } })
          .plugins?.plugins?.["ulysses-feel"]
      ) as UlyssesFeelPluginHandle | undefined;
      if (!plugin) throw new Error("ulysses-feel plugin not loaded");

      plugin.settings.typewriterEnabled = true;
      plugin.settings.typewriterMode = "middle";
      plugin.settings.typewriterOverscrollPadding = true;
      await plugin.saveAndApply();

      const file = app.vault.getAbstractFileByPath("Welcome.md");
      if (!(file instanceof obsidian.TFile)) {
        throw new Error("Welcome.md fixture not found");
      }

      const topLeaf = app.workspace.getLeaf(false);
      await topLeaf.openFile(file, { state: { mode: "source", source: false } });

      const bottomLeaf = app.workspace.getLeaf("split", "horizontal");
      await bottomLeaf.openFile(file, { state: { mode: "source", source: false } });
      app.workspace.setActiveLeaf(bottomLeaf, { focus: true });
    });

    await browser.waitUntil(
      async () => {
        const val = await browser.executeObsidian(({ app, obsidian }) => {
          const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView);
          const cmEditor = view?.containerEl.querySelector<HTMLElement>(".cm-editor");
          return cmEditor?.style.getPropertyValue("--ul-overscroll-top").trim() ?? "";
        });
        return val.endsWith("px");
      },
      {
        timeout: 10_000,
        timeoutMsg: "Expected container-relative pixel --ul-overscroll-top in horizontal split pane",
      },
    );

    const metrics = await browser.executeObsidian(({ app, obsidian }) => {
      const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView);
      const cmEditor = view?.containerEl.querySelector<HTMLElement>(".cm-editor");
      const scroller = view?.containerEl.querySelector<HTMLElement>(".cm-scroller");
      if (!cmEditor || !scroller) {
        throw new Error("Active CM6 editor DOM not found");
      }
      const rawTop = cmEditor.style.getPropertyValue("--ul-overscroll-top").trim();
      const rawBottom = cmEditor.style.getPropertyValue("--ul-overscroll-bottom").trim();
      return {
        rawTop,
        rawBottom,
        topPx: parseFloat(rawTop),
        bottomPx: parseFloat(rawBottom),
        scrollerHeight: scroller.clientHeight,
        windowHeight: window.innerHeight,
      };
    });

    expect(metrics.rawTop.endsWith("px")).toBe(true);
    expect(metrics.rawBottom.endsWith("px")).toBe(true);
    expect(metrics.scrollerHeight).toBeGreaterThan(0);
    expect(metrics.scrollerHeight).toBeLessThan(metrics.windowHeight);
    expect(metrics.topPx).toBeGreaterThan(0);
    expect(metrics.topPx).toBeLessThan(metrics.scrollerHeight);
    expect(Math.abs(metrics.topPx - Math.round(metrics.scrollerHeight * 0.5))).toBeLessThanOrEqual(4);
  });

  it("advances the caret cleanly on WheelEvent with deltaMode=1 in fixed middle mode", async () => {
    const result = await browser.executeObsidian(async ({ app, obsidian, plugins }) => {
      const plugin = (
        (plugins as Record<string, unknown>).ulyssesFeel ??
        (app as unknown as { plugins?: { plugins?: Record<string, unknown> } })
          .plugins?.plugins?.["ulysses-feel"]
      ) as UlyssesFeelPluginHandle | undefined;
      if (!plugin) throw new Error("ulysses-feel plugin not loaded");

      plugin.settings.typewriterEnabled = true;
      plugin.settings.typewriterMode = "middle";
      plugin.settings.typewriterWheelMovesCaretInFixed = true;
      await plugin.saveAndApply();

      const lines = Array.from({ length: 20 }, (_, i) => `Line ${i + 1} content`).join("\n");
      const existing = app.vault.getAbstractFileByPath("TypewriterWheelTest.md");
      const file =
        existing instanceof obsidian.TFile
          ? existing
          : await app.vault.create("TypewriterWheelTest.md", lines);
      await app.vault.modify(file, lines);

      const leaf = app.workspace.getLeaf(false);
      await leaf.openFile(file, { state: { mode: "source", source: false } });
      app.workspace.setActiveLeaf(leaf, { focus: true });

      const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView);
      if (!view) throw new Error("Active MarkdownView not found");

      view.editor.focus();
      view.editor.setCursor({ line: 0, ch: 0 });
      const beforeLine = view.editor.getCursor().line;

      const scroller = view.containerEl.querySelector<HTMLElement>(".cm-scroller");
      if (!scroller) throw new Error("Active .cm-scroller not found");

      const wheelEvent = new WheelEvent("wheel", {
        deltaY: 1,
        deltaMode: 1,
        bubbles: true,
        cancelable: true,
      });
      scroller.dispatchEvent(wheelEvent);

      const afterLine = view.editor.getCursor().line;
      return {
        defaultPrevented: wheelEvent.defaultPrevented,
        beforeLine,
        afterLine,
      };
    });

    expect(result.defaultPrevented).toBe(true);
    expect(result.beforeLine).toBe(0);
    expect(result.afterLine).toBe(1);
  });
});
