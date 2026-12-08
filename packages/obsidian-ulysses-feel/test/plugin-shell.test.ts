import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { App, SettingDefinitionControl, SettingDefinitionGroup } from "obsidian";
import UlyssesFeelPlugin from "../src/main.js";
import {
  DEFAULT_SETTINGS,
  UlyssesFeelSettingTab,
  sanitizeSettings,
} from "../src/settings.js";

const ALL_BODY_CLASSES = [
  "ulysses-feel-enabled",
  "ulysses-feel-typography",
  "ulysses-feel-xheight",
  "ulysses-feel-heading-scale",
  "ulysses-feel-cjk-spacing",
  "ulysses-feel-outdent",
  "ulysses-feel-dim-inactive",
  "ulysses-feel-hide-inline-title",
  "ulysses-feel-hide-scrollbars",
  "ulysses-feel-hide-collapsed-ribbon",
  "ulysses-feel-left-collapsed",
  "ulysses-feel-distraction-free",
] as const;

const ALL_CSS_VARS = [
  "--ul-measure-ch",
  "--ul-prose-line-height",
  "--ul-code-line-height",
  "--ul-outdent-width",
  "--ul-inactive-pane-opacity",
] as const;

interface MockLeaf {
  view: { containerEl: HTMLElement; refresh?: () => void };
}

function createMockApp(options?: { leftCollapsed?: boolean; leaves?: MockLeaf[] }) {
  const workspaceListeners = new Map<string, Array<(...args: unknown[]) => void>>();
  const vaultListeners = new Map<string, Array<(...args: unknown[]) => void>>();
  const leaves: MockLeaf[] = options?.leaves ?? [];
  const leftSplit = { collapsed: options?.leftCollapsed ?? false };
  const updateOptions = vi.fn();

  const workspace = {
    leftSplit,
    updateOptions,
    onLayoutReady(cb: () => void) {
      cb();
    },
    on(event: string, cb: (...args: unknown[]) => void) {
      const list = workspaceListeners.get(event) ?? [];
      list.push(cb);
      workspaceListeners.set(event, list);
      return { event, cb };
    },
    trigger(event: string, ...args: unknown[]) {
      for (const cb of workspaceListeners.get(event) ?? []) {
        cb(...args);
      }
    },
    iterateAllLeaves(cb: (leaf: MockLeaf) => void) {
      for (const leaf of leaves) {
        cb(leaf);
      }
    },
    getLeavesOfType: vi.fn(() => []),
    getActiveViewOfType: vi.fn(() => null),
  };

  const vault = {
    on(event: string, cb: (...args: unknown[]) => void) {
      const list = vaultListeners.get(event) ?? [];
      list.push(cb);
      vaultListeners.set(event, list);
      return { event, cb };
    },
  };

  const app = { workspace, vault } as unknown as App;
  return { app, workspace, leftSplit, leaves, updateOptions };
}

function setGlobalActiveDocument(doc: Document | undefined): void {
  (globalThis as unknown as { activeDocument?: Document }).activeDocument = doc;
}

describe("PR-8 plugin shell: multi-window lifecycle, validation & declarative settings", () => {
  const originalActiveDocument = (
    globalThis as unknown as { activeDocument?: Document }
  ).activeDocument;

  beforeEach(() => {
    document.body.className = "";
    document.body.removeAttribute("style");
    setGlobalActiveDocument(document);
  });

  afterEach(() => {
    document.body.className = "";
    document.body.removeAttribute("style");
    setGlobalActiveDocument(originalActiveDocument);
  });

  describe("multi-window body styling and onunload cleanup", () => {
    it("applies styling to main and pop-out windows and leaves zero residue when unloaded while pop-out is focused", async () => {
      const popoutDoc = document.implementation.createHTMLDocument("popout");
      const preExistingLeafDoc = document.implementation.createHTMLDocument("existing-popout");
      const leafContainer = preExistingLeafDoc.createElement("div");
      preExistingLeafDoc.body.appendChild(leafContainer);

      const { app, workspace, leftSplit } = createMockApp({
        leftCollapsed: true,
        leaves: [{ view: { containerEl: leafContainer } }],
      });

      const plugin = new UlyssesFeelPlugin(app, {
        id: "ulysses-feel",
        name: "Ulysses Feel",
        version: "1.0.1",
        minAppVersion: "1.13.0",
        description: "",
        author: "",
      });

      await plugin.onload();

      // Main document and pre-existing leaf pop-out document are styled immediately
      expect(document.body.classList.contains("ulysses-feel-enabled")).toBe(true);
      expect(document.body.classList.contains("ulysses-feel-left-collapsed")).toBe(true);
      expect(document.body.style.getPropertyValue("--ul-measure-ch")).not.toBe("");

      expect(preExistingLeafDoc.body.classList.contains("ulysses-feel-enabled")).toBe(true);
      expect(preExistingLeafDoc.body.style.getPropertyValue("--ul-measure-ch")).not.toBe("");

      // Simulate opening a new pop-out window after onload
      workspace.trigger("window-open", {}, { document: popoutDoc });
      expect(popoutDoc.body.classList.contains("ulysses-feel-enabled")).toBe(true);
      expect(popoutDoc.body.classList.contains("ulysses-feel-typography")).toBe(true);
      expect(popoutDoc.body.style.getPropertyValue("--ul-prose-line-height")).toBe(
        String(DEFAULT_SETTINGS.proseLineHeight),
      );

      // Toggling distraction-free & left split propagates to every open window
      plugin.settings.distractionFreeCanvas = true;
      await plugin.saveAndApply();
      expect(document.body.classList.contains("ulysses-feel-distraction-free")).toBe(true);
      expect(popoutDoc.body.classList.contains("ulysses-feel-distraction-free")).toBe(true);

      leftSplit.collapsed = false;
      workspace.trigger("layout-change");
      expect(document.body.classList.contains("ulysses-feel-left-collapsed")).toBe(false);
      expect(popoutDoc.body.classList.contains("ulysses-feel-left-collapsed")).toBe(false);

      // Focus the pop-out window so activeDocument !== main document, then unload
      setGlobalActiveDocument(popoutDoc);
      plugin.onunload();

      for (const doc of [document, popoutDoc, preExistingLeafDoc]) {
        for (const cls of ALL_BODY_CLASSES) {
          expect(doc.body.classList.contains(cls)).toBe(false);
        }
        for (const prop of ALL_CSS_VARS) {
          expect(doc.body.style.getPropertyValue(prop)).toBe("");
        }
      }
    });

    it("cleans a closing pop-out window without removing classes from the main window", async () => {
      const popoutDoc = document.implementation.createHTMLDocument("closing-popout");
      const { app, workspace } = createMockApp();
      const plugin = new UlyssesFeelPlugin(app, {
        id: "ulysses-feel",
        name: "Ulysses Feel",
        version: "1.0.1",
        minAppVersion: "1.13.0",
        description: "",
        author: "",
      });

      await plugin.onload();
      workspace.trigger("window-open", {}, { document: popoutDoc });
      expect(popoutDoc.body.classList.contains("ulysses-feel-enabled")).toBe(true);

      workspace.trigger("window-close", {}, { document: popoutDoc });
      for (const cls of ALL_BODY_CLASSES) {
        expect(popoutDoc.body.classList.contains(cls)).toBe(false);
      }
      for (const prop of ALL_CSS_VARS) {
        expect(popoutDoc.body.style.getPropertyValue(prop)).toBe("");
      }
      // Main window remains intact
      expect(document.body.classList.contains("ulysses-feel-enabled")).toBe(true);
      expect(document.body.style.getPropertyValue("--ul-measure-ch")).not.toBe("");

      plugin.onunload();
    });
  });

  describe("data.json validation, clamping & typewriter invariant", () => {
    it("falls back to DEFAULT_SETTINGS for null, primitive, or array data", () => {
      expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
      expect(sanitizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
      expect(sanitizeSettings("corrupt")).toEqual(DEFAULT_SETTINGS);
      expect(sanitizeSettings(["bad"])).toEqual(DEFAULT_SETTINGS);
    });

    it("validates enum fields and clamps all numeric fields from corrupt data.json", async () => {
      const { app } = createMockApp();
      const plugin = new UlyssesFeelPlugin(app, {
        id: "ulysses-feel",
        name: "Ulysses Feel",
        version: "1.0.1",
        minAppVersion: "1.13.0",
        description: "",
        author: "",
      });

      plugin.loadData = vi.fn(async () => ({
        typewriterEnabled: "yes",
        typewriterMode: "sideways",
        typewriterBandTop: 0.99,
        typewriterBandBottom: 0.1,
        typewriterVariableTopMargin: -2,
        typewriterSqrtFactorMs: 9999,
        focusMode: "galaxy",
        focusUnfocusedOpacity: 5,
        outdentWidthCh: -4,
        measureCh: 500,
        proseLineHeight: 0.1,
        codeLineHeight: Number.NaN,
        inactivePaneOpacity: Number.POSITIVE_INFINITY,
        autoTitleDebounceMs: 10,
        autoTitleMaxLength: 999,
        sheetListPreviewLines: 17,
        distractionFreeCanvas: "nope",
      }));

      await plugin.loadSettings();
      const s = plugin.settings;

      expect(s.typewriterEnabled).toBe(DEFAULT_SETTINGS.typewriterEnabled);
      expect(s.typewriterMode).toBe(DEFAULT_SETTINGS.typewriterMode);
      expect(s.typewriterBandBottom).toBe(0.45);
      expect(s.typewriterBandTop).toBeCloseTo(0.4, 5);
      expect(s.typewriterBandTop).toBeLessThanOrEqual(s.typewriterBandBottom - 0.05);
      expect(s.typewriterVariableTopMargin).toBe(0.05);
      expect(s.typewriterSqrtFactorMs).toBe(100);
      expect(s.focusMode).toBe(DEFAULT_SETTINGS.focusMode);
      expect(s.focusUnfocusedOpacity).toBe(0.6);
      expect(s.outdentWidthCh).toBe(2);
      expect(s.measureCh).toBe(84);
      expect(s.proseLineHeight).toBe(1.0);
      expect(s.codeLineHeight).toBe(DEFAULT_SETTINGS.codeLineHeight);
      expect(s.inactivePaneOpacity).toBe(DEFAULT_SETTINGS.inactivePaneOpacity);
      expect(s.autoTitleDebounceMs).toBe(800);
      expect(s.autoTitleMaxLength).toBe(80);
      expect(s.sheetListPreviewLines).toBe(3);
      expect(s.distractionFreeCanvas).toBe(DEFAULT_SETTINGS.distractionFreeCanvas);
    });

    it("enforces typewriterEnabled = false when loaded typewriterMode is off", () => {
      const sanitized = sanitizeSettings({
        typewriterMode: "off",
        typewriterEnabled: true,
      });
      expect(sanitized.typewriterMode).toBe("off");
      expect(sanitized.typewriterEnabled).toBe(false);
    });
  });

  describe("UlyssesFeelSettingTab declarative getSettingDefinitions() API", () => {
    function setupTab() {
      const { app } = createMockApp();
      const plugin = new UlyssesFeelPlugin(app, {
        id: "ulysses-feel",
        name: "Ulysses Feel",
        version: "1.0.1",
        minAppVersion: "1.13.0",
        description: "",
        author: "",
      });
      plugin.saveData = vi.fn(async () => {});
      const refreshSheetListsSpy = vi.spyOn(plugin, "refreshSheetLists");
      const tab = new UlyssesFeelSettingTab(app, plugin);
      return { plugin, tab, refreshSheetListsSpy };
    }

    it("drops legacy display() and returns 6 declarative groups with all 34 controls", () => {
      expect(
        Object.prototype.hasOwnProperty.call(UlyssesFeelSettingTab.prototype, "display"),
      ).toBe(false);

      const { tab } = setupTab();
      const defs = tab.getSettingDefinitions();
      expect(defs).toHaveLength(6);

      const groups = defs as SettingDefinitionGroup[];
      const controls: SettingDefinitionControl[] = [];
      for (const group of groups) {
        expect(group.type).toBe("group");
        expect(group.heading).toBeTruthy();
        expect(group.items?.length).toBeGreaterThan(0);
        for (const item of group.items ?? []) {
          if ("control" in item && item.control) {
            controls.push(item);
          }
        }
      }

      expect(controls).toHaveLength(34);
      const keys = controls.map((c) => c.control.key);
      expect(new Set(keys).size).toBe(34);
    });

    it("hides variable-mode sliders when typewriterMode is not variable", () => {
      const { plugin, tab } = setupTab();
      const group0 = tab.getSettingDefinitions()[0] as SettingDefinitionGroup;
      const variableItems = (group0.items ?? []).filter(
        (item): item is SettingDefinitionControl =>
          "control" in item &&
          Boolean(item.control) &&
          [
            "typewriterVariableTopMargin",
            "typewriterBandTop",
            "typewriterBandBottom",
          ].includes(item.control.key),
      );
      expect(variableItems).toHaveLength(3);

      const evalVisible = (item: SettingDefinitionControl) =>
        typeof item.visible === "function" ? item.visible() : item.visible !== false;

      plugin.settings.typewriterMode = "variable";
      expect(variableItems.every(evalVisible)).toBe(true);

      plugin.settings.typewriterMode = "middle";
      expect(variableItems.every((i) => !evalVisible(i))).toBe(true);

      plugin.settings.typewriterMode = "off";
      expect(variableItems.every((i) => !evalVisible(i))).toBe(true);
    });

    it("maintains typewriterEnabled / typewriterMode invariant via setControlValue", async () => {
      const { plugin, tab } = setupTab();
      const mockTab = tab as unknown as { updateCalls: number; refreshDomStateCalls: number };

      // Pick "off" -> disables typewriterEnabled and triggers update()
      await tab.setControlValue("typewriterMode", "off");
      expect(plugin.settings.typewriterMode).toBe("off");
      expect(plugin.settings.typewriterEnabled).toBe(false);
      expect(tab.getControlValue("typewriterEnabled")).toBe(false);
      expect(mockTab.updateCalls).toBe(1);

      // Re-enable toggle while mode is "off" -> switches mode to "variable" and triggers update()
      await tab.setControlValue("typewriterEnabled", true);
      expect(plugin.settings.typewriterEnabled).toBe(true);
      expect(plugin.settings.typewriterMode).toBe("variable");
      expect(tab.getControlValue("typewriterMode")).toBe("variable");
      expect(mockTab.updateCalls).toBe(2);

      // Switch variable -> middle while already enabled -> calls refreshDomState()
      await tab.setControlValue("typewriterMode", "middle");
      expect(plugin.settings.typewriterEnabled).toBe(true);
      expect(plugin.settings.typewriterMode).toBe("middle");
      expect(mockTab.refreshDomStateCalls).toBe(1);

      // Disable toggle, then pick "bottom" -> re-enables typewriterEnabled
      await tab.setControlValue("typewriterEnabled", false);
      expect(plugin.settings.typewriterEnabled).toBe(false);
      await tab.setControlValue("typewriterMode", "bottom");
      expect(plugin.settings.typewriterEnabled).toBe(true);
      expect(plugin.settings.typewriterMode).toBe("bottom");
    });

    it("round-trips sliders, band clamping, dropdowns, and toggles through getControlValue/setControlValue", async () => {
      const { plugin, tab, refreshSheetListsSpy } = setupTab();

      // Percentage sliders
      await tab.setControlValue("typewriterVariableTopMargin", 28);
      expect(plugin.settings.typewriterVariableTopMargin).toBeCloseTo(0.28, 5);
      expect(tab.getControlValue("typewriterVariableTopMargin")).toBe(28);

      // Band clamping: set bottom to 45%, then attempt top = 45% -> clamps top to 40%
      await tab.setControlValue("typewriterBandBottom", 45);
      expect(tab.getControlValue("typewriterBandBottom")).toBe(45);
      await tab.setControlValue("typewriterBandTop", 45);
      expect(plugin.settings.typewriterBandTop).toBeCloseTo(0.4, 5);
      expect(tab.getControlValue("typewriterBandTop")).toBe(40);

      // Numeric sliders
      await tab.setControlValue("measureCh", 72);
      expect(tab.getControlValue("measureCh")).toBe(72);
      await tab.setControlValue("focusUnfocusedOpacity", 0.35);
      expect(tab.getControlValue("focusUnfocusedOpacity")).toBe(0.35);
      await tab.setControlValue("autoTitleDebounceMs", 1600);
      expect(tab.getControlValue("autoTitleDebounceMs")).toBe(1600);
      await tab.setControlValue("autoTitleMaxLength", 60);
      expect(tab.getControlValue("autoTitleMaxLength")).toBe(60);

      // Dropdowns
      await tab.setControlValue("focusMode", "sentence");
      expect(tab.getControlValue("focusMode")).toBe("sentence");

      await tab.setControlValue("sheetListPreviewLines", "3");
      expect(plugin.settings.sheetListPreviewLines).toBe(3);
      expect(tab.getControlValue("sheetListPreviewLines")).toBe("3");
      expect(refreshSheetListsSpy).toHaveBeenCalledTimes(1);

      // Toggles
      await tab.setControlValue("distractionFreeCanvas", true);
      expect(tab.getControlValue("distractionFreeCanvas")).toBe(true);
      expect(document.body.classList.contains("ulysses-feel-distraction-free")).toBe(true);
    });
  });
});
