import { browser, expect } from "@wdio/globals";

describe("Obsidian desktop plugin smoke", () => {
  it("loads ulysses-feel with body classes and registered commands", async () => {
    const state = await browser.executeObsidian(({ app }) => {
      const hasBodyClass = document.body.classList.contains("ulysses-feel-enabled");
      const cmdRegistry = (app as unknown as {
        commands?: { commands?: Record<string, unknown> };
      }).commands?.commands;
      const hasSheetCommand = Boolean(cmdRegistry?.["ulysses-feel:open-sheet-list-panel"]);
      return { hasBodyClass, hasSheetCommand };
    });

    expect(state.hasBodyClass).toBe(true);
    expect(state.hasSheetCommand).toBe(true);
  });
});
