import { browser, expect } from "@wdio/globals";
import { obsidianPage } from "wdio-obsidian-service";

const SYNC_MENU_TITLES = [
  "Sync filename from first line",
  "按正文首行同步文件名",
];

describe("Sheet list sidebar view", () => {
  afterEach(async () => {
    await obsidianPage.resetVault();
  });

  it("shows newly created empty folders and syncs an inactive card via context menu without switching active tab", async () => {
    // 1. Open Sheet List sidebar and open Welcome.md as the active editor tab
    await browser.executeObsidianCommand("ulysses-feel:open-sheet-list-panel");

    await browser.waitUntil(
      async () =>
        browser.executeObsidian(() =>
          Boolean(document.querySelector(".ul-sheet-folder-select")),
        ),
      {
        timeout: 10000,
        timeoutMsg: "Sheet list sidebar did not render .ul-sheet-folder-select",
      },
    );

    await obsidianPage.openFile("Welcome.md");

    // 2. Create a new empty folder and verify it appears in .ul-sheet-folder-select options
    await browser.executeObsidian(async ({ app }) => {
      await app.vault.createFolder("E2E-Empty-Folder");
    });

    await browser.waitUntil(
      async () =>
        browser.executeObsidian(() => {
          const select = document.querySelector<HTMLSelectElement>(
            ".ul-sheet-folder-select",
          );
          if (!select) return false;
          return Array.from(select.options).some(
            (opt) => opt.value === "E2E-Empty-Folder",
          );
        }),
      {
        timeout: 10000,
        timeoutMsg:
          "E2E-Empty-Folder did not appear in .ul-sheet-folder-select options",
      },
    );

    // 3. Create inactive note UL-inactive.md while keeping Welcome.md active
    const beforeSync = await browser.executeObsidian(async ({ app }) => {
      await app.vault.create(
        "UL-inactive.md",
        "# Synced Card Title\n\nInactive sheet body\n",
      );
      return {
        activePath: app.workspace.getActiveFile()?.path ?? null,
      };
    });
    expect(beforeSync.activePath).toBe("Welcome.md");

    await browser.waitUntil(
      async () =>
        browser.executeObsidian(() =>
          Boolean(
            document.querySelector(
              '.ul-sheet-card[data-path="UL-inactive.md"]',
            ),
          ),
        ),
      {
        timeout: 10000,
        timeoutMsg: "UL-inactive.md card did not render in sheet list",
      },
    );

    // 4. Open DOM context menu on UL-inactive.md card and click "Sync filename from first line"
    await browser.executeObsidian(({ app }) => {
      const vaultWithConfig = app.vault as unknown as {
        setConfig?: (key: string, value: unknown) => void;
      };
      vaultWithConfig.setConfig?.("nativeMenus", false);

      const card = document.querySelector<HTMLElement>(
        '.ul-sheet-card[data-path="UL-inactive.md"]',
      );
      if (!card) {
        throw new Error("UL-inactive.md card missing before contextmenu");
      }
      const rect = card.getBoundingClientRect();
      card.dispatchEvent(
        new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          clientX: Math.max(1, rect.left + 10),
          clientY: Math.max(1, rect.top + 10),
        }),
      );
    });

    await browser.waitUntil(
      async () =>
        browser.executeObsidian((_ctx, titles: string[]) => {
          const items = Array.from(
            document.querySelectorAll<HTMLElement>(".menu .menu-item"),
          );
          return items.some((el) => {
            const text =
              el.querySelector(".menu-item-title")?.textContent?.trim() ??
              el.textContent?.trim() ??
              "";
            return titles.includes(text);
          });
        }, SYNC_MENU_TITLES),
      {
        timeout: 10000,
        timeoutMsg: "Sync filename context menu item did not appear",
      },
    );

    await browser.executeObsidian((_ctx, titles: string[]) => {
      const items = Array.from(
        document.querySelectorAll<HTMLElement>(".menu .menu-item"),
      );
      const target = items.find((el) => {
        const text =
          el.querySelector(".menu-item-title")?.textContent?.trim() ??
          el.textContent?.trim() ??
          "";
        return titles.includes(text);
      });
      if (!target) {
        throw new Error("Sync filename menu item not found");
      }
      target.click();
    }, SYNC_MENU_TITLES);

    // 5. Assert Synced Card Title.md exists and active tab is still Welcome.md
    await browser.waitUntil(
      async () =>
        browser.executeObsidian(({ app }) =>
          Boolean(app.vault.getAbstractFileByPath("Synced Card Title.md")),
        ),
      {
        timeout: 10000,
        timeoutMsg: "Synced Card Title.md was not created by context-menu sync",
      },
    );

    const afterSync = await browser.executeObsidian(({ app }) => ({
      syncedExists: Boolean(
        app.vault.getAbstractFileByPath("Synced Card Title.md"),
      ),
      oldExists: Boolean(app.vault.getAbstractFileByPath("UL-inactive.md")),
      activePath: app.workspace.getActiveFile()?.path ?? null,
    }));

    expect(afterSync.syncedExists).toBe(true);
    expect(afterSync.oldExists).toBe(false);
    expect(afterSync.activePath).toBe("Welcome.md");
  });
});
