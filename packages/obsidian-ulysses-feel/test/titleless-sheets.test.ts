import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MarkdownView,
  Notice,
  TFile,
  TFolder,
  normalizePath,
  __setMockLanguage,
} from "./obsidian-mock.js";
import { TitlelessSheetManager } from "../src/titleless-sheets.js";
import { DEFAULT_SETTINGS, type UlyssesFeelSettings } from "../src/settings.js";
import type UlyssesFeelPlugin from "../src/main.js";
import type { App } from "obsidian";

type EventHandler = (...args: unknown[]) => void;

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
  const files = new Map<string, TFile>();
  const contents = new Map<string, string>();
  const cachedContents = new Map<string, string>();
  const markdownLeaves: Array<{ view: MarkdownView; openFile: ReturnType<typeof vi.fn> }> = [];

  let activeFile: TFile | null = null;
  let activeMarkdownView: MarkdownView | null = null;

  const addFile = (path: string, content: string, cachedContent = content): TFile => {
    const normalized = normalizePath(path);
    const file = new TFile(normalized, root);
    files.set(normalized, file);
    contents.set(normalized, content);
    cachedContents.set(normalized, cachedContent);
    return file;
  };

  const applyRename = (file: TFile, newPath: string): void => {
    const oldPath = file.path;
    const normalized = normalizePath(newPath);
    const diskContent = contents.get(oldPath) ?? "";
    const cached = cachedContents.get(oldPath) ?? diskContent;

    files.delete(oldPath);
    contents.delete(oldPath);
    cachedContents.delete(oldPath);

    file.path = normalized;
    file.name = normalized.split("/").pop() ?? normalized;
    const dot = file.name.lastIndexOf(".");
    file.basename = dot > 0 ? file.name.slice(0, dot) : file.name;
    file.extension = dot > 0 ? file.name.slice(dot + 1) : "";

    files.set(normalized, file);
    contents.set(normalized, diskContent);
    cachedContents.set(normalized, cached);

    vaultEvents.emit("rename", file, oldPath);
  };

  const readSpy = vi.fn(async (file: TFile) => contents.get(file.path) ?? "");
  const cachedReadSpy = vi.fn(async (file: TFile) => cachedContents.get(file.path) ?? "");
  const renameFileSpy = vi.fn(async (file: TFile, newPath: string) => {
    applyRename(file, newPath);
  });
  const getLeafSpy = vi.fn(() => ({ openFile: vi.fn(async () => {}) }));

  const app = {
    vault: {
      on: (event: string, cb: EventHandler) => vaultEvents.on(event, cb),
      getRoot: () => root,
      getAbstractFileByPath: (p: string) => files.get(normalizePath(p)) ?? null,
      read: readSpy,
      cachedRead: cachedReadSpy,
      create: vi.fn(async (p: string, data: string) => addFile(p, data)),
    },
    workspace: {
      on: (event: string, cb: EventHandler) => workspaceEvents.on(event, cb),
      getActiveFile: () => activeFile,
      getActiveViewOfType: (ctor: unknown) =>
        ctor === MarkdownView ? activeMarkdownView : null,
      getLeavesOfType: (type: string) => (type === "markdown" ? markdownLeaves : []),
      getLeaf: getLeafSpy,
    },
    fileManager: {
      renameFile: renameFileSpy,
      getNewFileParent: () => root,
    },
  };

  const settings: UlyssesFeelSettings = {
    ...DEFAULT_SETTINGS,
    autoTitleDebounceMs: 1000,
    ...settingsOverrides,
  };

  const plugin = {
    settings,
    registerEvent: vi.fn(),
  };

  const manager = new TitlelessSheetManager(
    app as unknown as App,
    plugin as unknown as UlyssesFeelPlugin,
  );
  manager.register();

  return {
    app,
    plugin,
    manager,
    vaultEvents,
    workspaceEvents,
    files,
    contents,
    cachedContents,
    markdownLeaves,
    addFile,
    applyRename,
    readSpy,
    cachedReadSpy,
    renameFileSpy,
    getLeafSpy,
    setActiveFile(file: TFile | null) {
      activeFile = file;
    },
    setActiveMarkdownView(view: MarkdownView | null) {
      activeMarkdownView = view;
    },
  };
}

function makeMarkdownLeaf(file: TFile, editorText: string) {
  const view = new MarkdownView();
  view.file = file;
  view.editor = {
    focus: vi.fn(),
    setCursor: vi.fn(),
    getValue: () => editorText,
  };
  const leaf = { view, openFile: vi.fn(async () => {}) };
  view.leaf = leaf;
  return leaf;
}

describe("TitlelessSheetManager safety and atomic renames", () => {
  beforeEach(() => {
    __setMockLanguage("en");
    Notice.messages = [];
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("serializes overlapping scheduleRename timer expiry and flushRename via per-file lock", async () => {
    vi.useFakeTimers();
    const h = createHarness({ autoTitleDebounceMs: 1000 });

    const sheet = h.addFile("UL-20260423-120000.md", "# Overlapping Title\n\nBody");
    const sheetLeaf = makeMarkdownLeaf(sheet, "# Overlapping Title\n\nBody");
    h.markdownLeaves.push(sheetLeaf);

    const other = h.addFile("Other.md", "# Other");
    const otherLeaf = makeMarkdownLeaf(other, "# Other");
    h.markdownLeaves.push(otherLeaf);

    const renameGate = createDeferred<void>();
    h.renameFileSpy.mockImplementation(async (file: TFile, newPath: string) => {
      await renameGate.promise;
      h.applyRename(file, newPath);
    });

    // Activate sheet so it is tracked as lastActiveFilePath and managed
    h.setActiveFile(sheet);
    h.setActiveMarkdownView(sheetLeaf.view);
    h.workspaceEvents.emit("active-leaf-change", sheetLeaf);

    // First modification schedules a timer, then timer expires and starts renameFile (now in-flight)
    h.vaultEvents.emit("modify", sheet);
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.renameFileSpy).toHaveBeenCalledTimes(1);

    // While first renameFile is still in flight, another modify schedules a timer
    // and switching away triggers flushRename for the same file path
    h.vaultEvents.emit("modify", sheet);
    h.setActiveFile(other);
    h.setActiveMarkdownView(otherLeaf.view);
    h.workspaceEvents.emit("active-leaf-change", otherLeaf);

    await Promise.resolve();
    await Promise.resolve();
    expect(h.renameFileSpy).toHaveBeenCalledTimes(1);

    // Release in-flight rename and confirm no second rename fires
    renameGate.resolve();
    await vi.runAllTimersAsync();
    expect(h.renameFileSpy).toHaveBeenCalledTimes(1);
    expect(sheet.path).toBe("Overlapping Title.md");

    h.manager.dispose();
  });

  it("releases the in-flight lock in finally when renameFile rejects", async () => {
    const h = createHarness();
    const sheet = h.addFile("UL-20260423-120099.md", "# Retryable Title");

    h.renameFileSpy
      .mockRejectedValueOnce(new Error("transient EBUSY"))
      .mockImplementationOnce(async (file: TFile, newPath: string) => {
        h.applyRename(file, newPath);
      });

    await h.manager.syncFileFromFirstLine(sheet);
    expect(sheet.path).toBe("UL-20260423-120099.md");

    await h.manager.syncFileFromFirstLine(sheet);
    expect(h.renameFileSpy).toHaveBeenCalledTimes(2);
    expect(sheet.path).toBe("Retryable Title.md");

    h.manager.dispose();
  });

  it("resolves filename collisions to Meeting 2.md and reports Meeting 2 in Notice", async () => {
    const h = createHarness();
    h.addFile("Meeting.md", "# Meeting\n\nExisting");
    const second = h.addFile("UL-20260423-120001.md", "# Meeting\n\nSecond");

    await h.manager.syncFileFromFirstLine(second);

    expect(h.renameFileSpy).toHaveBeenCalledTimes(1);
    expect(h.renameFileSpy).toHaveBeenCalledWith(second, "Meeting 2.md");
    expect(second.path).toBe("Meeting 2.md");
    expect(Notice.messages).toContain('Renamed to "Meeting 2"');

    h.manager.dispose();
  });

  it("reads open MarkdownView.editor.getValue() ahead of stale disk/cache during flush", async () => {
    vi.useFakeTimers();
    const h = createHarness({ autoTitleDebounceMs: 1000 });

    const sheet = h.addFile(
      "UL-20260423-120002.md",
      "# Stale Disk Title",
      "# Stale Cached Title",
    );
    const sheetLeaf = makeMarkdownLeaf(sheet, "# Fresh Editor Title\n\nLive buffer");
    h.markdownLeaves.push(sheetLeaf);

    const other = h.addFile("Other.md", "# Other");
    const otherLeaf = makeMarkdownLeaf(other, "# Other");
    h.markdownLeaves.push(otherLeaf);

    h.setActiveFile(sheet);
    h.setActiveMarkdownView(sheetLeaf.view);
    h.workspaceEvents.emit("active-leaf-change", sheetLeaf);

    // Schedule pending rename, then switch to another leaf before timer fires -> flushRename
    h.vaultEvents.emit("modify", sheet);
    h.setActiveFile(other);
    h.setActiveMarkdownView(otherLeaf.view);
    h.workspaceEvents.emit("active-leaf-change", otherLeaf);

    await vi.runAllTimersAsync();

    expect(h.renameFileSpy).toHaveBeenCalledWith(sheet, "Fresh Editor Title.md");
    expect(h.readSpy).not.toHaveBeenCalled();
    expect(h.cachedReadSpy).not.toHaveBeenCalled();

    h.manager.dispose();
  });

  it("falls back to vault.read (not cachedRead) when no open MarkdownView holds the file", async () => {
    const h = createHarness();
    const sheet = h.addFile(
      "UL-20260423-120003.md",
      "# Fresh Disk Title",
      "# Stale Cached Title",
    );

    await h.manager.syncFileFromFirstLine(sheet);

    expect(h.readSpy).toHaveBeenCalledWith(sheet);
    expect(h.cachedReadSpy).not.toHaveBeenCalled();
    expect(h.renameFileSpy).toHaveBeenCalledWith(sheet, "Fresh Disk Title.md");

    h.manager.dispose();
  });

  it("syncFileFromFirstLine renames the target file directly without touching the active leaf", async () => {
    const h = createHarness();
    const activeNote = h.addFile("ActiveNote.md", "# Active Note");
    const activeLeaf = makeMarkdownLeaf(activeNote, "# Active Note");
    h.markdownLeaves.push(activeLeaf);
    h.setActiveFile(activeNote);
    h.setActiveMarkdownView(activeLeaf.view);

    const backgroundNote = h.addFile("BackgroundDraft.md", "# Renamed Directly\n\nBody");

    await h.manager.syncFileFromFirstLine(backgroundNote);

    expect(h.renameFileSpy).toHaveBeenCalledTimes(1);
    expect(h.renameFileSpy).toHaveBeenCalledWith(backgroundNote, "Renamed Directly.md");
    expect(backgroundNote.path).toBe("Renamed Directly.md");
    expect(h.getLeafSpy).not.toHaveBeenCalled();
    expect(activeLeaf.openFile).not.toHaveBeenCalled();
    expect(h.app.workspace.getActiveFile()).toBe(activeNote);
    expect(Notice.messages).toContain('Renamed to "Renamed Directly"');

    h.manager.dispose();
  });
});
