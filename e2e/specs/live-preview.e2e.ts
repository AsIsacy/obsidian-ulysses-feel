import { browser, expect } from "@wdio/globals";
import { obsidianPage } from "wdio-obsidian-service";

const LIVE_PREVIEW_FIXTURE = [
  "# Heading One",
  "",
  "## Heading Two",
  "",
  "### Heading Three",
  "",
  "> > > > > > > Deeply nested blockquote line",
  "",
  "- item",
  "  ```ts",
  "  const x = 1;",
  "  ```",
].join("\n");

describe("Obsidian Live Preview heading outdent, deep quote & indented fence", () => {
  it("applies heading outdent cleanly and renders zero ghost widgets on indented code fences", async () => {
    const notePath = "LivePreviewFixture.md";
    await obsidianPage.write(notePath, LIVE_PREVIEW_FIXTURE);
    await obsidianPage.openFile(notePath);

    // Ensure active MarkdownView is in Live Preview mode with cursor on line 0
    await browser.executeObsidian(async ({ app, obsidian }) => {
      const leaf = app.workspace.getMostRecentLeaf();
      if (!leaf) throw new Error("No active workspace leaf");
      const viewState = leaf.getViewState();
      await leaf.setViewState({
        ...viewState,
        type: "markdown",
        state: {
          ...(viewState.state ?? {}),
          mode: "source",
          source: false,
        },
      });
      if (leaf.view instanceof obsidian.MarkdownView) {
        leaf.view.editor.setCursor({ line: 0, ch: 2 });
      }
    });

    await browser.waitUntil(
      async () =>
        browser.executeObsidian(() => {
          const lp = document.querySelector(".markdown-source-view.is-live-preview");
          if (!lp) return false;
          return lp.querySelectorAll(".ul-outdent-heading").length >= 3;
        }),
      {
        timeout: 10000,
        timeoutMsg: "Expected 3 .ul-outdent-heading lines in Live Preview",
      },
    );

    const result = await browser.executeObsidian(() => {
      const lp = document.querySelector(".markdown-source-view.is-live-preview");
      if (!lp) {
        return {
          inLivePreview: false,
          headingLevels: [] as string[],
          deepQuoteFound: false,
          deepQuoteHasLiveOutdent: true,
          fenceLineCount: 0,
          indentedFenceGhostCount: -1,
          totalGhostCount: -1,
        };
      }

      const headingLevels = Array.from(lp.querySelectorAll(".ul-outdent-heading")).map(
        (el) => el.getAttribute("data-ul-heading") ?? "",
      );

      const lines = Array.from(lp.querySelectorAll(".cm-line"));
      const deepQuoteLine = lines.find((el) =>
        el.textContent?.includes("Deeply nested blockquote line"),
      );
      const deepQuoteFound = Boolean(deepQuoteLine);
      const deepQuoteHasLiveOutdent = Boolean(
        deepQuoteLine?.classList.contains("ul-outdent-live-prefix"),
      );

      const fenceLines = lines.filter(
        (el) =>
          el.classList.contains("HyperMD-codeblock") ||
          el.textContent?.includes("```") ||
          el.textContent?.includes("const x = 1;"),
      );
      const indentedFenceGhostCount = fenceLines.reduce(
        (sum, el) => sum + el.querySelectorAll(".ul-ghost-syntax").length,
        0,
      );
      const totalGhostCount = lp.querySelectorAll(".ul-ghost-syntax").length;

      return {
        inLivePreview: true,
        headingLevels,
        deepQuoteFound,
        deepQuoteHasLiveOutdent,
        fenceLineCount: fenceLines.length,
        indentedFenceGhostCount,
        totalGhostCount,
      };
    });

    expect(result.inLivePreview).toBe(true);
    expect(result.headingLevels).toEqual(["#", "##", "###"]);
    expect(result.deepQuoteFound).toBe(true);
    expect(result.deepQuoteHasLiveOutdent).toBe(false);
    expect(result.fenceLineCount).toBeGreaterThan(0);
    expect(result.indentedFenceGhostCount).toBe(0);
    expect(result.totalGhostCount).toBe(0);
  });
});
