import { browser, expect } from "@wdio/globals";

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

describe("Smart Editing in Obsidian Live Preview", () => {
  it("outdents an empty nested ordered list item on Enter and renumbers parent siblings without duplicates", async () => {
    const initial = "1. Parent\n\t1. Child\n\t2. \n2. NextParent";
    await openLivePreviewNote("smart-editing-list.md", initial);

    await browser.executeObsidian(({ app, obsidian }) => {
      const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView);
      if (!view) throw new Error("Missing active MarkdownView");
      view.editor.setCursor({ line: 2, ch: 4 });
      view.editor.focus();
    });

    await browser.keys("Enter");

    const result = await browser.executeObsidian(({ app, obsidian }) => {
      const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView);
      if (!view) throw new Error("Missing active MarkdownView");
      return {
        text: view.editor.getValue(),
        cursor: view.editor.getCursor(),
      };
    });

    expect(result.text).toBe("1. Parent\n\t1. Child\n2. \n3. NextParent");
    expect(result.cursor).toEqual({ line: 2, ch: 3 });
  });

  it("does not swallow Shift+Tab on an unindented line", async () => {
    await openLivePreviewNote("smart-editing-backtab.md", "Unindented line");

    await browser.executeObsidian(({ app, obsidian }) => {
      const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView);
      if (!view) throw new Error("Missing active MarkdownView");

      interface CmEditorLike {
        dispatch: (spec: { effects: unknown }) => void;
      }
      interface CmStateModule {
        Compartment: new () => {
          of: (ext: unknown) => unknown;
          reconfigure: (ext: unknown) => unknown;
        };
        StateEffect: {
          appendConfig: { of: (ext: unknown) => unknown };
        };
      }
      interface CmViewModule {
        keymap: {
          of: (bindings: Array<{ key: string; run: () => boolean }>) => unknown;
        };
      }

      const globalWin = window as unknown as {
        require?: (id: string) => unknown;
        __ulyssesBacktabProbe?: {
          downstreamHandled: boolean;
          cleanup: () => void;
        };
      };

      const cm = (view.editor as unknown as { cm?: CmEditorLike }).cm;
      const cmState = globalWin.require?.("@codemirror/state") as CmStateModule | undefined;
      const cmView = globalWin.require?.("@codemirror/view") as CmViewModule | undefined;

      const probe = {
        downstreamHandled: false,
        cleanup: () => {},
      };

      if (cm && cmState && cmView) {
        const compartment = new cmState.Compartment();
        cm.dispatch({
          effects: cmState.StateEffect.appendConfig.of(
            compartment.of(
              cmView.keymap.of([
                {
                  key: "Shift-Tab",
                  run: () => {
                    probe.downstreamHandled = true;
                    return true;
                  },
                },
              ]),
            ),
          ),
        });
        probe.cleanup = () => {
          cm.dispatch({ effects: compartment.reconfigure([]) });
        };
      }

      globalWin.__ulyssesBacktabProbe = probe;
      view.editor.setCursor({ line: 0, ch: 5 });
      view.editor.focus();
    });

    await browser.keys(["Shift", "Tab"]);

    const result = await browser.executeObsidian(({ app, obsidian }) => {
      const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView);
      if (!view) throw new Error("Missing active MarkdownView");

      const globalWin = window as unknown as {
        __ulyssesBacktabProbe?: {
          downstreamHandled: boolean;
          cleanup: () => void;
        };
      };
      const probe = globalWin.__ulyssesBacktabProbe;
      const downstreamHandled = Boolean(probe?.downstreamHandled);
      probe?.cleanup();
      delete globalWin.__ulyssesBacktabProbe;

      return {
        downstreamHandled,
        text: view.editor.getValue(),
      };
    });

    expect(result.downstreamHandled).toBe(true);
    expect(result.text).toBe("Unindented line");
  });

  it("preserves native Ctrl+ArrowLeft word navigation on non-macOS", async function () {
    if (process.platform === "darwin") {
      this.skip();
    }

    await openLivePreviewNote("smart-editing-home.md", "### Alpha Beta Gamma");

    await browser.executeObsidian(({ app, obsidian }) => {
      const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView);
      if (!view) throw new Error("Missing active MarkdownView");
      view.editor.setCursor({ line: 0, ch: 20 });
      view.editor.focus();
    });

    await browser.keys(["Control", "ArrowLeft"]);

    const cursor = await browser.executeObsidian(({ app, obsidian }) => {
      const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView);
      if (!view) throw new Error("Missing active MarkdownView");
      return view.editor.getCursor();
    });

    expect(cursor.line).toBe(0);
    expect(cursor.ch).toBe(15);
  });
});
