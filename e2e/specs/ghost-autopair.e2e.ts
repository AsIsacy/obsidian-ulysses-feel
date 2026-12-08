import { browser, expect } from "@wdio/globals";

interface VaultConfigApi {
  getConfig?: (key: string) => unknown;
  setConfig?: (key: string, value: unknown) => void;
}

interface WorkspaceOptionsApi {
  updateOptions?: () => void;
}

async function openLivePreviewNote(filePath: string, content: string): Promise<void> {
  await browser.executeObsidian(
    async ({ app, obsidian }, path, text) => {
      const existing = app.vault.getAbstractFileByPath(path);
      const file =
        existing instanceof obsidian.TFile
          ? (await app.vault.modify(existing, text), existing)
          : await app.vault.create(path, text);

      const leaf = app.workspace.getLeaf(false);
      await leaf.openFile(file, {
        state: { mode: "source", source: false },
        active: true,
      });

      const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView);
      if (!view) {
        throw new Error(`Expected active MarkdownView for ${path}`);
      }
      view.editor.setValue(text);
      view.editor.setCursor({ line: 0, ch: 0 });
      view.editor.focus();
    },
    filePath,
    content,
  );

  await browser.waitUntil(
    async () =>
      browser.executeObsidian(({ app, obsidian }) => {
        const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView);
        return Boolean(view?.editor?.hasFocus());
      }),
    { timeout: 5000, timeoutMsg: `Editor did not receive focus for ${filePath}` },
  );
}

async function typeKeystrokes(text: string): Promise<void> {
  for (const ch of text) {
    await browser.keys(ch);
  }
}

async function getEditorSnapshot(): Promise<{ text: string; cursor: { line: number; ch: number } }> {
  return browser.executeObsidian(({ app, obsidian }) => {
    const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView);
    if (!view) throw new Error("Missing active MarkdownView");
    return {
      text: view.editor.getValue(),
      cursor: view.editor.getCursor(),
    };
  });
}

describe("Ghost Auto-Pair in Obsidian Live Preview", () => {
  let prevAutoPairMarkdown: unknown;
  let prevAutoPairBrackets: unknown;

  before(async () => {
    const prev = await browser.executeObsidian(({ app }) => {
      const vault = app.vault as unknown as VaultConfigApi;
      const workspace = app.workspace as unknown as WorkspaceOptionsApi;
      const saved = {
        autoPairMarkdown: vault.getConfig?.("autoPairMarkdown"),
        autoPairBrackets: vault.getConfig?.("autoPairBrackets"),
      };
      vault.setConfig?.("autoPairMarkdown", false);
      vault.setConfig?.("autoPairBrackets", false);
      workspace.updateOptions?.();
      return saved;
    });
    prevAutoPairMarkdown = prev.autoPairMarkdown;
    prevAutoPairBrackets = prev.autoPairBrackets;
  });

  after(async () => {
    await browser.executeObsidian(
      ({ app }, savedMarkdown, savedBrackets) => {
        const vault = app.vault as unknown as VaultConfigApi;
        const workspace = app.workspace as unknown as WorkspaceOptionsApi;
        if (savedMarkdown !== undefined) {
          vault.setConfig?.("autoPairMarkdown", savedMarkdown);
        }
        if (savedBrackets !== undefined) {
          vault.setConfig?.("autoPairBrackets", savedBrackets);
        }
        workspace.updateOptions?.();
      },
      prevAutoPairMarkdown,
      prevAutoPairBrackets,
    );
  });

  it("produces ```ts without an extra fourth backtick when typing a fenced code block", async () => {
    await openLivePreviewNote("ghost-autopair-fence.md", "");
    await typeKeystrokes("```ts");

    const result = await getEditorSnapshot();
    expect(result.text).toBe("```ts");
    expect(result.cursor).toEqual({ line: 0, ch: 5 });
  });

  it("keeps * first bullet clean at line start with no stray trailing asterisk", async () => {
    await openLivePreviewNote("ghost-autopair-bullet.md", "");
    await typeKeystrokes("* first bullet");

    const result = await getEditorSnapshot();
    expect(result.text).toBe("* first bullet");
    expect(result.cursor).toEqual({ line: 0, ch: 14 });
  });

  it("pairs **bold** cleanly at line start and overtype-collapses the closing markers", async () => {
    await openLivePreviewNote("ghost-autopair-bold.md", "");

    await typeKeystrokes("**");
    const afterOpen = await getEditorSnapshot();
    expect(afterOpen.text).toBe("****");
    expect(afterOpen.cursor).toEqual({ line: 0, ch: 2 });

    await typeKeystrokes("bold**");
    const afterClose = await getEditorSnapshot();
    expect(afterClose.text).toBe("**bold**");
    expect(afterClose.cursor).toEqual({ line: 0, ch: 8 });
  });
});
