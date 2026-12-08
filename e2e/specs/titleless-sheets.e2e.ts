import { browser, expect } from "@wdio/globals";
import { obsidianPage } from "wdio-obsidian-service";

interface TitlelessSheetsPluginApi {
  titlelessSheets: {
    syncFileFromFirstLine(file: unknown): Promise<void>;
  };
}

const WINDOWS_RESERVED_STEM_RE = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i;

describe("Titleless sheets cross-platform safety", () => {
  afterEach(async () => {
    await obsidianPage.resetVault();
  });

  it("renames a # CON sheet to a valid non-reserved markdown file", async () => {
    const result = await browser.executeObsidian(async ({ app, plugins }) => {
      const plugin = plugins.ulyssesFeel as unknown as TitlelessSheetsPluginApi | undefined;
      if (!plugin?.titlelessSheets) {
        throw new Error("ulysses-feel plugin is not loaded");
      }

      const file = await app.vault.create(
        "UL-e2e-con.md",
        "# CON\n\nCross-platform reserved name body\n",
      );
      await plugin.titlelessSheets.syncFileFromFirstLine(file);

      return {
        path: file.path,
        basename: file.basename,
        exists: Boolean(app.vault.getAbstractFileByPath(file.path)),
        content: await app.vault.read(file),
      };
    });

    expect(result.exists).toBe(true);
    expect(result.path.endsWith(".md")).toBe(true);
    expect(WINDOWS_RESERVED_STEM_RE.test(result.basename)).toBe(false);
    expect(result.basename).toBe("CON note");
    expect(result.content).toBe("# CON\n\nCross-platform reserved name body\n");
  });

  it("renames colliding # Meeting sheets to Meeting.md and Meeting 2.md", async () => {
    const result = await browser.executeObsidian(async ({ app, plugins }) => {
      const plugin = plugins.ulyssesFeel as unknown as TitlelessSheetsPluginApi | undefined;
      if (!plugin?.titlelessSheets) {
        throw new Error("ulysses-feel plugin is not loaded");
      }

      const first = await app.vault.create(
        "UL-e2e-meeting-1.md",
        "# Meeting\n\nFirst agenda\n",
      );
      const second = await app.vault.create(
        "UL-e2e-meeting-2.md",
        "# Meeting\n\nSecond agenda\n",
      );

      await plugin.titlelessSheets.syncFileFromFirstLine(first);
      await plugin.titlelessSheets.syncFileFromFirstLine(second);

      return {
        firstPath: first.path,
        secondPath: second.path,
        firstExists: Boolean(app.vault.getAbstractFileByPath("Meeting.md")),
        secondExists: Boolean(app.vault.getAbstractFileByPath("Meeting 2.md")),
        firstContent: await app.vault.read(first),
        secondContent: await app.vault.read(second),
      };
    });

    expect(result.firstPath).toBe("Meeting.md");
    expect(result.secondPath).toBe("Meeting 2.md");
    expect(result.firstExists).toBe(true);
    expect(result.secondExists).toBe(true);
    expect(result.firstContent).toBe("# Meeting\n\nFirst agenda\n");
    expect(result.secondContent).toBe("# Meeting\n\nSecond agenda\n");
  });
});
