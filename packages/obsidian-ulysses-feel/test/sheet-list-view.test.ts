import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  Menu,
  TAbstractFile,
  TFile,
  TFolder,
  normalizePath,
  __setMockLanguage,
} from "./obsidian-mock.js";
import { UlyssesSheetListView } from "../src/sheet-list-view.js";
import { DEFAULT_SETTINGS, type UlyssesFeelSettings } from "../src/settings.js";
import type UlyssesFeelPlugin from "../src/main.js";
import type { WorkspaceLeaf } from "obsidian";

type EventHandler = (...args: unknown[]) => void;

interface DomCreateOptions {
  cls?: string | string[];
  text?: string;
  attr?: Record<string, string | number | boolean | null>;
  type?: string;
  placeholder?: string;
  value?: string;
}

function installObsidianDomHelpers(): void {
  const proto = HTMLElement.prototype as unknown as Record<string, unknown>;

  if (typeof proto.empty !== "function") {
    proto.empty = function empty(this: HTMLElement) {
      while (this.firstChild) {
        this.removeChild(this.firstChild);
      }
    };
  }

  if (typeof proto.addClass !== "function") {
    proto.addClass = function addClass(this: HTMLElement, ...classes: string[]) {
      for (const cls of classes) {
        for (const token of cls.split(/\s+/)) {
          if (token) this.classList.add(token);
        }
      }
    };
  }

  if (typeof proto.setText !== "function") {
    proto.setText = function setText(this: HTMLElement, text: string) {
      this.textContent = text;
    };
  }

  if (typeof proto.createEl !== "function") {
    proto.createEl = function createEl<K extends keyof HTMLElementTagNameMap>(
      this: HTMLElement,
      tag: K,
      opts?: DomCreateOptions,
    ): HTMLElementTagNameMap[K] {
      const el = document.createElement(tag);
      if (opts?.cls) {
        const list = Array.isArray(opts.cls) ? opts.cls : [opts.cls];
        for (const entry of list) {
          for (const token of entry.split(/\s+/)) {
            if (token) el.classList.add(token);
          }
        }
      }
      if (opts?.text !== undefined) {
        el.textContent = opts.text;
      }
      if (opts?.attr) {
        for (const [k, v] of Object.entries(opts.attr)) {
          if (v !== null) el.setAttribute(k, String(v));
        }
      }
      if (opts?.type !== undefined && "type" in el) {
        (el as HTMLInputElement).type = opts.type;
      }
      if (opts?.placeholder !== undefined && "placeholder" in el) {
        (el as HTMLInputElement).placeholder = opts.placeholder;
      }
      if (opts?.value !== undefined && "value" in el) {
        (el as HTMLOptionElement).value = opts.value;
      }
      this.appendChild(el);
      return el;
    };
  }

  if (typeof proto.createDiv !== "function") {
    proto.createDiv = function createDiv(this: HTMLElement, opts?: DomCreateOptions) {
      return (this as unknown as { createEl: (t: "div", o?: DomCreateOptions) => HTMLDivElement }).createEl(
        "div",
        opts,
      );
    };
  }

  if (typeof proto.createSpan !== "function") {
    proto.createSpan = function createSpan(this: HTMLElement, opts?: DomCreateOptions) {
      return (this as unknown as { createEl: (t: "span", o?: DomCreateOptions) => HTMLSpanElement }).createEl(
        "span",
        opts,
      );
    };
  }
}

class MockEventBus {
  private listeners = new Map<string, Set<EventHandler>>();

  on(event: string, cb: EventHandler): { event: string; cb: EventHandler } {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(cb);
    return { event, cb };
  }

  emit(event: string, ...args: unknown[]): void {
    for (const cb of this.listeners.get(event) ?? []) {
      cb(...args);
    }
  }
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T | PromiseLike<T>) => void;
  reject: (reason?: unknown) => void;
}

function createDeferred<T = void>(): Deferred<T> {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createHarness(settingsOverrides: Partial<UlyssesFeelSettings> = {}) {
  const vaultEvents = new MockEventBus();
  const workspaceEvents = new MockEventBus();
  const root = new TFolder("", "");
  const folders = new Map<string, TFolder>([["", root]]);
  const files = new Map<string, TFile>();
  const contents = new Map<string, string>();
  let activeFile: TFile | null = null;

  const ensureFolder = (folderPath: string): TFolder => {
    const normalized = normalizePath(folderPath);
    if (!normalized) return root;
    const existing = folders.get(normalized);
    if (existing) return existing;
    const parts = normalized.split("/");
    const name = parts.pop() ?? normalized;
    const parentPath = parts.join("/");
    const parent = parentPath ? ensureFolder(parentPath) : root;
    const folder = new TFolder(normalized, name, parent);
    folders.set(normalized, folder);
    return folder;
  };

  const addFile = (
    filePath: string,
    content: string,
    stat?: { ctime?: number; mtime?: number; size?: number },
  ): TFile => {
    const normalized = normalizePath(filePath);
    const slash = normalized.lastIndexOf("/");
    const parent = slash > 0 ? ensureFolder(normalized.slice(0, slash)) : root;
    const file = new TFile(normalized, parent, {
      ctime: stat?.ctime ?? 1000,
      mtime: stat?.mtime ?? 1000,
      size: stat?.size ?? content.length,
    });
    files.set(normalized, file);
    contents.set(normalized, content);
    return file;
  };

  const getAllLoadedFilesSpy = vi.fn((): TAbstractFile[] => [
    ...folders.values(),
    ...files.values(),
  ]);
  const cachedReadSpy = vi.fn(async (file: TFile) => contents.get(file.path) ?? "");
  const openFileSpy = vi.fn(async () => {});
  const getLeafSpy = vi.fn(() => ({ openFile: openFileSpy, view: null }));
  const trashFileSpy = vi.fn(async () => {});

  const syncFileFromFirstLineSpy = vi.fn(async (_file: TFile) => {});
  const syncActiveFileFromFirstLineSpy = vi.fn(async () => {});
  const createTitlelessSheetSpy = vi.fn(async () => {});

  const app = {
    vault: {
      on: (event: string, cb: EventHandler) => vaultEvents.on(event, cb),
      getRoot: () => root,
      getAbstractFileByPath: (p: string) => {
        const norm = normalizePath(p);
        return files.get(norm) ?? folders.get(norm) ?? null;
      },
      getAllLoadedFiles: getAllLoadedFilesSpy,
      getMarkdownFiles: () =>
        Array.from(files.values()).filter((f) => f.extension === "md"),
      cachedRead: cachedReadSpy,
    },
    workspace: {
      on: (event: string, cb: EventHandler) => workspaceEvents.on(event, cb),
      getActiveFile: () => activeFile,
      getLeaf: getLeafSpy,
    },
    fileManager: {
      trashFile: trashFileSpy,
    },
  };

  const settings: UlyssesFeelSettings = {
    ...DEFAULT_SETTINGS,
    ...settingsOverrides,
  };

  const plugin = {
    settings,
    titlelessSheets: {
      syncFileFromFirstLine: syncFileFromFirstLineSpy,
      syncActiveFileFromFirstLine: syncActiveFileFromFirstLineSpy,
      createTitlelessSheet: createTitlelessSheetSpy,
    },
  };

  const leaf = { app } as unknown as WorkspaceLeaf;
  const view = new UlyssesSheetListView(leaf, plugin as unknown as UlyssesFeelPlugin);

  return {
    app,
    plugin,
    view,
    vaultEvents,
    workspaceEvents,
    root,
    folders,
    files,
    contents,
    ensureFolder,
    addFile,
    getAllLoadedFilesSpy,
    cachedReadSpy,
    getLeafSpy,
    openFileSpy,
    trashFileSpy,
    syncFileFromFirstLineSpy,
    syncActiveFileFromFirstLineSpy,
    setActiveFile(file: TFile | null) {
      activeFile = file;
    },
  };
}

describe("UlyssesSheetListView scaling, sync, folder hygiene, and cancellation", () => {
  beforeAll(() => {
    installObsidianDomHelpers();
  });

  beforeEach(() => {
    __setMockLanguage("en");
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("syncs filename directly from context menu without opening the file or switching tabs", async () => {
    const h = createHarness();
    const activeNote = h.addFile("Welcome.md", "# Welcome\n\nActive note", {
      mtime: 2000,
    });
    const inactiveNote = h.addFile("UL-inactive.md", "# Synced Card Title\n\nBody", {
      mtime: 1000,
    });
    h.setActiveFile(activeNote);

    let capturedMenu: Menu | null = null;
    vi.spyOn(Menu.prototype, "showAtMouseEvent").mockImplementation(function (this: Menu) {
      capturedMenu = this;
    });

    await h.view.onOpen();

    const inactiveCard = h.view.containerEl.querySelector<HTMLElement>(
      '.ul-sheet-card[data-path="UL-inactive.md"]',
    );
    expect(inactiveCard).not.toBeNull();

    inactiveCard!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    expect(capturedMenu).not.toBeNull();

    const syncItem = capturedMenu!.items.find(
      (item) => item.title === "Sync filename from first line",
    );
    expect(syncItem?.onClick).toBeDefined();

    await syncItem!.onClick!();

    expect(h.syncFileFromFirstLineSpy).toHaveBeenCalledTimes(1);
    expect(h.syncFileFromFirstLineSpy).toHaveBeenCalledWith(inactiveNote);
    expect(h.syncActiveFileFromFirstLineSpy).not.toHaveBeenCalled();
    expect(h.getLeafSpy).not.toHaveBeenCalled();
    expect(h.openFileSpy).not.toHaveBeenCalled();
    expect(h.app.workspace.getActiveFile()).toBe(activeNote);

    await h.view.onClose();
  });

  it("cancels in-flight renderSheets on onClose so summaryCache and DOM stay empty", async () => {
    const h = createHarness();
    h.addFile("SlowNote.md", "# Slow Note\n\nDeferred body", { mtime: 2000 });
    h.addFile("SecondNote.md", "# Second Note\n\nAlso deferred", { mtime: 1000 });

    const gate = createDeferred<string>();
    h.cachedReadSpy.mockImplementation(() => gate.promise);

    const openPromise = h.view.onOpen();

    // Wait a microtask so onOpen has entered renderSheets() and started cachedRead
    await Promise.resolve();
    expect(h.cachedReadSpy).toHaveBeenCalled();

    // Close the view while reads are still in flight
    await h.view.onClose();

    // Now resolve the in-flight reads and finish openPromise
    gate.resolve("# Late Content\n\nShould never be cached or rendered");
    await openPromise;

    const summaryCache = (
      h.view as unknown as { summaryCache: Map<string, unknown> }
    ).summaryCache;
    expect(summaryCache.size).toBe(0);
    expect(h.view.containerEl.querySelectorAll(".ul-sheet-card").length).toBe(0);
  });

  it("rebuilds folder dropdown on TFolder events but not on .md file create, delete, or rename", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const h = createHarness();
    h.ensureFolder("Existing");
    const note = h.addFile("Note.md", "# Note", { mtime: 1000 });

    await h.view.onOpen();

    const selectEl = h.view.containerEl.querySelector<HTMLSelectElement>(
      ".ul-sheet-folder-select",
    );
    expect(selectEl).not.toBeNull();
    expect(Array.from(selectEl!.options).map((o) => o.value)).toEqual([
      "__ALL__",
      "__ROOT__",
      "Existing",
    ]);

    const initialAllOption = selectEl!.options[0];
    const initialExistingOption = selectEl!.options[2];
    const initialLoadedCalls = h.getAllLoadedFilesSpy.mock.calls.length;

    // 1. Plain .md create -> MUST NOT rebuild <select>
    const createdMd = h.addFile("Fresh.md", "# Fresh", { mtime: 2000 });
    h.vaultEvents.emit("create", createdMd);
    expect(h.getAllLoadedFilesSpy.mock.calls.length).toBe(initialLoadedCalls);
    expect(selectEl!.options[0]).toBe(initialAllOption);
    expect(selectEl!.options[2]).toBe(initialExistingOption);

    // 2. Plain .md rename -> MUST NOT rebuild <select>
    const oldPath = createdMd.path;
    h.files.delete(oldPath);
    createdMd.path = "Renamed.md";
    createdMd.name = "Renamed.md";
    createdMd.basename = "Renamed";
    h.files.set(createdMd.path, createdMd);
    h.contents.set(createdMd.path, "# Fresh");
    h.vaultEvents.emit("rename", createdMd, oldPath);
    expect(h.getAllLoadedFilesSpy.mock.calls.length).toBe(initialLoadedCalls);
    expect(selectEl!.options[0]).toBe(initialAllOption);

    // 3. Plain .md delete -> MUST NOT rebuild <select>
    h.files.delete(note.path);
    h.vaultEvents.emit("delete", note);
    expect(h.getAllLoadedFilesSpy.mock.calls.length).toBe(initialLoadedCalls);
    expect(selectEl!.options[0]).toBe(initialAllOption);

    // 4. TFolder create -> MUST update <select> options immediately
    const emptyFolder = h.ensureFolder("New-Empty-Folder");
    h.vaultEvents.emit("create", emptyFolder);
    expect(h.getAllLoadedFilesSpy.mock.calls.length).toBe(initialLoadedCalls + 1);
    expect(Array.from(selectEl!.options).map((o) => o.value)).toEqual([
      "__ALL__",
      "__ROOT__",
      "Existing",
      "New-Empty-Folder",
    ]);

    // 5. TFolder delete -> MUST update <select> options
    h.folders.delete(emptyFolder.path);
    h.vaultEvents.emit("delete", emptyFolder);
    expect(Array.from(selectEl!.options).map((o) => o.value)).toEqual([
      "__ALL__",
      "__ROOT__",
      "Existing",
    ]);

    await h.view.onClose();
  });

  it("scales cleanly to 2,000 notes: bounded concurrency <= 16, windowed DOM <= 100, and <20ms single-file modify", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const h = createHarness();
    const TOTAL_NOTES = 2000;
    const baseTime = Date.now() - TOTAL_NOTES * 1000;
    const createdFiles: TFile[] = [];

    for (let i = 0; i < TOTAL_NOTES; i++) {
      const mtime = baseTime + i * 1000;
      const file = h.addFile(
        `Notes/sheet-${String(i).padStart(4, "0")}.md`,
        `# Sheet ${i}\n\nExcerpt body for note number ${i}.`,
        { ctime: mtime, mtime },
      );
      createdFiles.push(file);
    }

    let inFlight = 0;
    let maxConcurrent = 0;
    h.cachedReadSpy.mockImplementation(async (file: TFile) => {
      inFlight++;
      if (inFlight > maxConcurrent) {
        maxConcurrent = inFlight;
      }
      await Promise.resolve();
      const text = h.contents.get(file.path) ?? "";
      inFlight--;
      return text;
    });

    const initialStart = performance.now();
    await h.view.onOpen();
    const initialMs = performance.now() - initialStart;

    const listEl = h.view.containerEl.querySelector<HTMLElement>(".ul-sheet-cards");
    expect(listEl).not.toBeNull();
    const initialCards = listEl!.querySelectorAll<HTMLElement>(".ul-sheet-card");

    expect(maxConcurrent).toBeGreaterThan(0);
    expect(maxConcurrent).toBeLessThanOrEqual(16);
    expect(initialCards.length).toBeGreaterThan(0);
    expect(initialCards.length).toBeLessThanOrEqual(100);
    expect(h.view.containerEl.querySelector(".ul-sheet-meta-bar")?.textContent).toContain(
      "2000 sheets",
    );

    // Verify scroll-triggered progressive loading appends the next batch without exceeding concurrency
    Object.defineProperty(listEl!, "scrollHeight", { value: 4000, configurable: true });
    Object.defineProperty(listEl!, "clientHeight", { value: 600, configurable: true });
    Object.defineProperty(listEl!, "scrollTop", { value: 3300, configurable: true });
    listEl!.dispatchEvent(new Event("scroll"));
    // Flush async batch read
    for (let tick = 0; tick < 30; tick++) {
      await Promise.resolve();
    }
    expect(listEl!.querySelectorAll(".ul-sheet-card").length).toBe(initialCards.length * 2);
    expect(maxConcurrent).toBeLessThanOrEqual(16);

    // Single-file modify on a rendered card: <= 1 cachedRead, < 20ms, in-place DOM update without rebuilding
    const topBeforeModify = listEl!.children[0] as HTMLElement;
    const secondBeforeModify = listEl!.children[1] as HTMLElement;
    const fifthPath = (listEl!.children[4] as HTMLElement).dataset.path!;
    const fifthCardBefore = listEl!.children[4] as HTMLElement;
    const fifthFile = h.files.get(fifthPath)!;

    h.cachedReadSpy.mockClear();
    h.contents.set(fifthFile.path, "# Edited In Place\n\nUpdated preview line.");
    fifthFile.stat.mtime = Date.now() + 60_000;

    const modifyStart = performance.now();
    h.vaultEvents.emit("modify", fifthFile);
    await vi.advanceTimersByTimeAsync(300);
    const modifyMs = performance.now() - modifyStart;

    expect(h.cachedReadSpy).toHaveBeenCalledTimes(1);
    expect(h.cachedReadSpy).toHaveBeenCalledWith(fifthFile);
    expect(modifyMs).toBeLessThan(20);

    // Exact same DOM nodes preserved; modified card moved to index 0 with updated title
    expect(listEl!.children[0]).toBe(fifthCardBefore);
    expect(listEl!.children[1]).toBe(topBeforeModify);
    expect(listEl!.children[2]).toBe(secondBeforeModify);
    expect(
      fifthCardBefore.querySelector(".ul-sheet-card-title")?.textContent,
    ).toBe("Edited In Place");

    // Modifying an unrendered tail file with a newer mtime promotes it to top in 1 read and < 20ms
    const tailFile = createdFiles[5]!;
    expect(
      listEl!.querySelector(`.ul-sheet-card[data-path="${tailFile.path}"]`),
    ).toBeNull();
    h.cachedReadSpy.mockClear();
    h.contents.set(tailFile.path, "# Promoted From Tail\n\nFreshly edited.");
    tailFile.stat.mtime = Date.now() + 120_000;

    const tailModifyStart = performance.now();
    h.vaultEvents.emit("modify", tailFile);
    await vi.advanceTimersByTimeAsync(300);
    const tailModifyMs = performance.now() - tailModifyStart;

    expect(h.cachedReadSpy).toHaveBeenCalledTimes(1);
    expect(h.cachedReadSpy).toHaveBeenCalledWith(tailFile);
    expect(tailModifyMs).toBeLessThan(20);
    expect((listEl!.children[0] as HTMLElement).dataset.path).toBe(tailFile.path);
    expect(listEl!.children[1]).toBe(fifthCardBefore);

    // Also verify bounded concurrency <= 16 when all 2,000 files are scanned (e.g. search filter)
    maxConcurrent = 0;
    const searchInput = h.view.containerEl.querySelector<HTMLInputElement>(
      ".ul-sheet-search-input",
    );
    expect(searchInput).not.toBeNull();
    searchInput!.value = "excerpt body";
    searchInput!.dispatchEvent(new Event("input"));
    await vi.advanceTimersByTimeAsync(150);

    expect(maxConcurrent).toBeGreaterThan(0);
    expect(maxConcurrent).toBeLessThanOrEqual(16);
    expect(listEl!.querySelectorAll(".ul-sheet-card").length).toBeLessThanOrEqual(100);
    expect(initialMs).toBeGreaterThanOrEqual(0);

    await h.view.onClose();
  });

  it("preserves nested selectedFolderPath when an ancestor folder is renamed", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const h = createHarness();
    const projects = h.ensureFolder("Projects");
    const sub = h.ensureFolder("Projects/Specs");
    h.addFile("Projects/Specs/note.md", "# Spec Note");

    await h.view.onOpen();

    const select = h.view.containerEl.querySelector<HTMLSelectElement>(
      ".ul-sheet-folder-select",
    )!;
    select.value = "Projects/Specs";
    select.dispatchEvent(new Event("change"));
    await vi.advanceTimersByTimeAsync(10);

    h.folders.delete("Projects");
    h.folders.delete("Projects/Specs");
    projects.path = "Archive";
    projects.name = "Archive";
    sub.path = "Archive/Specs";
    h.folders.set("Archive", projects);
    h.folders.set("Archive/Specs", sub);

    h.vaultEvents.emit("rename", projects, "Projects");

    expect(select.value).toBe("Archive/Specs");
    await h.view.onClose();
  });

  it("does not duplicate a tail card if scroll batching renders it while modify awaits getSummary", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const h = createHarness();
    const baseTime = Date.now() - 1_000_000;
    const files: TFile[] = [];
    for (let i = 0; i < 100; i++) {
      files.push(
        h.addFile(`Note-${String(i).padStart(3, "0")}.md`, `# Note ${i}`, {
          mtime: baseTime + i * 1000,
          ctime: baseTime + i * 1000,
        }),
      );
    }

    await h.view.onOpen();
    const listEl = h.view.containerEl.querySelector<HTMLElement>(".ul-sheet-cards")!;
    expect(listEl.querySelectorAll(".ul-sheet-card").length).toBe(80);

    const tailFile = files[5]!;
    let releaseTailRead: ((text: string) => void) | null = null;
    h.cachedReadSpy.mockImplementation((file: TFile) => {
      if (file.path === tailFile.path && releaseTailRead === null) {
        return new Promise<string>((resolve) => {
          releaseTailRead = resolve;
        });
      }
      return Promise.resolve(h.contents.get(file.path) ?? "");
    });

    h.contents.set(tailFile.path, "# Raced Tail Title");
    tailFile.stat.mtime = Date.now() + 50_000;
    h.vaultEvents.emit("modify", tailFile);
    await vi.advanceTimersByTimeAsync(300);

    Object.defineProperty(listEl, "scrollHeight", { value: 2000, configurable: true });
    Object.defineProperty(listEl, "clientHeight", { value: 600, configurable: true });
    Object.defineProperty(listEl, "scrollTop", { value: 1350, configurable: true });
    listEl.dispatchEvent(new Event("scroll"));
    for (let tick = 0; tick < 20; tick++) {
      await Promise.resolve();
    }

    releaseTailRead?.("# Raced Tail Title");
    for (let tick = 0; tick < 20; tick++) {
      await Promise.resolve();
    }

    const matchingCards = listEl.querySelectorAll(
      `.ul-sheet-card[data-path="${tailFile.path}"]`,
    );
    expect(matchingCards.length).toBe(1);
    expect((listEl.children[0] as HTMLElement).dataset.path).toBe(tailFile.path);

    await h.view.onClose();
  });
});
