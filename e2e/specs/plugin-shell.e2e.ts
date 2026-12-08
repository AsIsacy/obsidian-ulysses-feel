import { browser, expect } from "@wdio/globals";

interface InternalObsidianApp {
  plugins: {
    plugins: Record<
      string,
      {
        settings: Record<string, unknown>;
        saveAndApply: () => Promise<void>;
      }
    >;
    disablePlugin: (id: string) => Promise<void>;
    enablePlugin: (id: string) => Promise<void>;
  };
  setting: {
    open: () => void;
    close: () => void;
    openTabById: (id: string) => void;
    activeTab?: {
      id?: string;
      containerEl: HTMLElement;
      getSettingDefinitions?: () => unknown[];
    };
  };
}

describe("Plugin shell: distraction-free hover, multi-window cleanup & 1.13+ settings", () => {
  it("keeps distraction-free .status-bar hoverable and reveals opacity: 1 on hover", async () => {
    try {
      await browser.executeObsidian(async ({ app }) => {
        const internal = app as unknown as InternalObsidianApp;
        const plugin = internal.plugins.plugins["ulysses-feel"];
        if (!plugin) throw new Error("ulysses-feel plugin not loaded");
        plugin.settings.distractionFreeCanvas = true;
        await plugin.saveAndApply();
      });

      const initial = await browser.executeObsidian(() => {
        const statusBar = document.querySelector(".status-bar");
        if (!(statusBar instanceof HTMLElement)) {
          throw new Error(".status-bar element not found");
        }
        const style = getComputedStyle(statusBar);
        return {
          hasDfClass: document.body.classList.contains("ulysses-feel-distraction-free"),
          pointerEvents: style.pointerEvents,
        };
      });

      expect(initial.hasDfClass).toBe(true);
      expect(initial.pointerEvents).not.toBe("none");

      const statusBar = await browser.$(".status-bar");
      await statusBar.waitForExist({ timeout: 5000 });
      await statusBar.moveTo();

      await browser.waitUntil(
        async () => {
          const opacity = await browser.executeObsidian(() => {
            const el = document.querySelector(".status-bar");
            return el instanceof HTMLElement ? parseFloat(getComputedStyle(el).opacity) : 0;
          });
          return opacity >= 0.99;
        },
        {
          timeout: 5000,
          interval: 50,
          timeoutMsg: "Expected .status-bar opacity to transition to 1 on hover",
        },
      );
    } finally {
      await browser.executeObsidian(async ({ app }) => {
        const internal = app as unknown as InternalObsidianApp;
        const plugin = internal.plugins.plugins["ulysses-feel"];
        if (plugin) {
          plugin.settings.distractionFreeCanvas = false;
          await plugin.saveAndApply();
        }
      });
    }
  });

  it("applies styling to pop-out windows and leaves zero residue on both main and pop-out windows when disabled", async () => {
    const result = await browser.executeObsidian(async ({ app }) => {
      const internal = app as unknown as InternalObsidianApp;
      const popoutReady = new Promise<Window>((resolve, reject) => {
        const timer = window.setTimeout(() => {
          reject(new Error("Timed out waiting for pop-out window-open event"));
        }, 10000);
        const ref = app.workspace.on("window-open", (_wsWin, win) => {
          window.clearTimeout(timer);
          app.workspace.offref(ref);
          resolve(win);
        });
      });

      app.workspace.openPopoutLeaf();
      const popoutWin = await popoutReady;
      const popoutDoc = popoutWin.document;

      // Give synchronous/microtask styling a tick if window-open listeners run in registration order
      await new Promise((r) => window.setTimeout(r, 150));

      const popoutEnabledBeforeDisable =
        popoutDoc.body.classList.contains("ulysses-feel-enabled");
      const popoutMeasureBeforeDisable =
        popoutDoc.body.style.getPropertyValue("--ul-measure-ch");

      // Focus the pop-out window before disabling the plugin
      popoutWin.focus();
      await new Promise((r) => window.setTimeout(r, 100));

      await internal.plugins.disablePlugin("ulysses-feel");
      await new Promise((r) => window.setTimeout(r, 100));

      const getUlyssesClasses = (doc: Document) =>
        Array.from(doc.body.classList).filter((c) => c.startsWith("ulysses-feel-"));
      const getUlyssesVars = (doc: Document) =>
        [
          "--ul-measure-ch",
          "--ul-prose-line-height",
          "--ul-code-line-height",
          "--ul-outdent-width",
          "--ul-inactive-pane-opacity",
        ].filter((v) => doc.body.style.getPropertyValue(v) !== "");

      const mainClassesAfterDisable = getUlyssesClasses(document);
      const popoutClassesAfterDisable = getUlyssesClasses(popoutDoc);
      const mainVarsAfterDisable = getUlyssesVars(document);
      const popoutVarsAfterDisable = getUlyssesVars(popoutDoc);

      popoutWin.close();
      await internal.plugins.enablePlugin("ulysses-feel");
      await new Promise((r) => window.setTimeout(r, 100));

      const mainEnabledAfterReenable =
        document.body.classList.contains("ulysses-feel-enabled");

      return {
        popoutEnabledBeforeDisable,
        popoutMeasureBeforeDisable,
        mainClassesAfterDisable,
        popoutClassesAfterDisable,
        mainVarsAfterDisable,
        popoutVarsAfterDisable,
        mainEnabledAfterReenable,
      };
    });

    expect(result.popoutEnabledBeforeDisable).toBe(true);
    expect(result.popoutMeasureBeforeDisable).not.toBe("");
    expect(result.mainClassesAfterDisable).toEqual([]);
    expect(result.popoutClassesAfterDisable).toEqual([]);
    expect(result.mainVarsAfterDisable).toEqual([]);
    expect(result.popoutVarsAfterDisable).toEqual([]);
    expect(result.mainEnabledAfterReenable).toBe(true);
  });

  it("renders Obsidian 1.13+ Settings tab via getSettingDefinitions() with zero errors", async () => {
    const result = await browser.executeObsidian(async ({ app }) => {
      const internal = app as unknown as InternalObsidianApp;
      const errors: string[] = [];
      const onError = (ev: ErrorEvent) => {
        errors.push(ev.message || String(ev.error));
      };
      const onRejection = (ev: PromiseRejectionEvent) => {
        errors.push(String(ev.reason));
      };
      window.addEventListener("error", onError);
      window.addEventListener("unhandledrejection", onRejection);

      try {
        internal.setting.open();
        internal.setting.openTabById("ulysses-feel");
        await new Promise((r) => window.setTimeout(r, 200));

        const tab = internal.setting.activeTab;
        const hasOwnDisplay = tab
          ? Object.prototype.hasOwnProperty.call(Object.getPrototypeOf(tab), "display")
          : true;
        const defs = tab?.getSettingDefinitions?.() ?? [];
        const container = tab?.containerEl;
        const settingItems = container?.querySelectorAll(".setting-item").length ?? 0;
        const settingGroups = container?.querySelectorAll(".setting-group").length ?? 0;
        const toggles = container?.querySelectorAll(".checkbox-container").length ?? 0;
        const dropdownRows = container
          ? Array.from(container.querySelectorAll(".setting-item")).filter(
              (el) => el.querySelector("select.dropdown") !== null,
            ).length
          : 0;
        const slidersBefore = container
          ? Array.from(container.querySelectorAll("input.slider")).filter(
              (el) => getComputedStyle(el.closest(".setting-item") ?? el).display !== "none",
            ).length
          : 0;

        // Change typewriter mode dropdown from "variable" to "middle" via real DOM event
        const plugin = internal.plugins.plugins["ulysses-feel"];
        const twSelect = container?.querySelector<HTMLSelectElement>("select.dropdown");
        if (twSelect) {
          twSelect.value = "middle";
          twSelect.dispatchEvent(new Event("change", { bubbles: true }));
          await new Promise((r) => window.setTimeout(r, 150));
        }

        const slidersInMiddle = container
          ? Array.from(container.querySelectorAll("input.slider")).filter(
              (el) => getComputedStyle(el.closest(".setting-item") ?? el).display !== "none",
            ).length
          : 0;
        const modeAfterChange = plugin?.settings.typewriterMode ?? null;

        // Restore "variable" mode
        if (twSelect) {
          twSelect.value = "variable";
          twSelect.dispatchEvent(new Event("change", { bubbles: true }));
          await new Promise((r) => window.setTimeout(r, 150));
        }

        const slidersRestored = container
          ? Array.from(container.querySelectorAll("input.slider")).filter(
              (el) => getComputedStyle(el.closest(".setting-item") ?? el).display !== "none",
            ).length
          : 0;

        return {
          tabId: tab?.id ?? null,
          hasOwnDisplay,
          groupCount: defs.length,
          settingGroups,
          settingItems,
          toggles,
          dropdownRows,
          slidersBefore,
          slidersInMiddle,
          slidersRestored,
          modeAfterChange,
          errors,
        };
      } finally {
        internal.setting.close();
        window.removeEventListener("error", onError);
        window.removeEventListener("unhandledrejection", onRejection);
      }
    });

    expect(result.errors).toEqual([]);
    expect(result.tabId).toBe("ulysses-feel");
    expect(result.hasOwnDisplay).toBe(false);
    expect(result.groupCount).toBe(6);
    expect(result.settingGroups).toBe(6);
    expect(result.settingItems).toBeGreaterThanOrEqual(34);
    expect(result.toggles).toBe(24);
    expect(result.dropdownRows).toBe(3);
    expect(result.slidersBefore).toBe(7);
    expect(result.modeAfterChange).toBe("middle");
    expect(result.slidersInMiddle).toBe(4);
    expect(result.slidersRestored).toBe(7);
  });
});
