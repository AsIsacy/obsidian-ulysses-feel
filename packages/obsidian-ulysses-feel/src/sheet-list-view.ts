import {
  ItemView,
  MarkdownView,
  Menu,
  TFile,
  TFolder,
  WorkspaceLeaf,
  setIcon,
} from "obsidian";
import {
  SheetSummary,
  extractSheetSummary,
  isUntitledLikeBasename,
} from "@writer/cm6-ulysses-core";
import type UlyssesFeelPlugin from "./main.js";
import { getActiveLocale, t } from "./i18n.js";

export const VIEW_TYPE_ULYSSES_SHEETS = "ulysses-sheet-list";

const SUMMARY_READ_CONCURRENCY = 12;
const RENDER_BATCH_SIZE = 80;
const SCROLL_LOAD_THRESHOLD_PX = 240;
const MODIFY_DEBOUNCE_MS = 260;

type SortMode = "mtime" | "ctime" | "title";

interface CachedSummaryEntry {
  mtime: number;
  previewLines: number;
  summary: SheetSummary;
}

interface SheetListItem {
  file: TFile;
  displayTitle: string;
  preview: string;
  wordCount: number;
  isEmpty: boolean;
  folderLabel: string;
}

/**
 * Ulysses-style Sheet List Sidebar View:
 * Displays notes by their live first-line content + multi-line excerpt + word count + relative time,
 * freeing the writer from filename friction while staying 100% native to Obsidian's Markdown vault.
 */
export class UlyssesSheetListView extends ItemView {
  private summaryCache = new Map<string, CachedSummaryEntry>();
  private selectedFolderPath = "__ALL__";
  private sortMode: SortMode = "mtime";
  private searchQuery = "";
  private renderTimer: number | null = null;
  private modifyTimer: number | null = null;
  private pendingModifiedFiles = new Set<TFile>();
  private renderSeq = 0;

  private orderedFiles: TFile[] = [];
  private readyItems: SheetListItem[] = [];
  private lazyMode = false;
  private renderedCount = 0;
  private isAppendingBatch = false;
  private cardByPath = new Map<string, HTMLElement>();
  private itemByPath = new Map<string, SheetListItem>();

  private folderSelectEl: HTMLSelectElement | null = null;
  private sortBtnEl: HTMLButtonElement | null = null;
  private listEl: HTMLElement | null = null;
  private countEl: HTMLElement | null = null;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly plugin: UlyssesFeelPlugin,
  ) {
    super(leaf);
  }

  override getViewType(): string {
    return VIEW_TYPE_ULYSSES_SHEETS;
  }

  override getDisplayText(): string {
    return t("sheetListTitle");
  }

  override getIcon(): string {
    return "sheets-in-box";
  }

  override async onOpen(): Promise<void> {
    const container = this.containerEl.children[1] as HTMLElement | undefined;
    const root = container ?? this.containerEl;
    root.empty();
    root.addClass("ul-sheet-list-root");

    // --- Header Bar (Folder scope + Sort + New Titleless Sheet `+`) ---
    const header = root.createDiv({ cls: "ul-sheet-header" });

    this.folderSelectEl = header.createEl("select", {
      cls: "ul-sheet-folder-select dropdown",
      attr: { "aria-label": t("sheetFolderFilterAria") },
    });
    this.folderSelectEl.addEventListener("change", () => {
      this.selectedFolderPath = this.folderSelectEl?.value ?? "__ALL__";
      this.scheduleRender(0);
    });

    const actions = header.createDiv({ cls: "ul-sheet-header-actions" });

    this.sortBtnEl = actions.createEl("button", {
      cls: "clickable-icon ul-sheet-icon-btn",
      attr: { "aria-label": t("sheetSortMtimeAria") },
    });
    setIcon(this.sortBtnEl, "arrow-down-wide-narrow");
    this.sortBtnEl.addEventListener("click", () => {
      this.sortMode =
        this.sortMode === "mtime"
          ? "ctime"
          : this.sortMode === "ctime"
            ? "title"
            : "mtime";
      this.updateSortTooltip();
      this.scheduleRender(0);
    });

    const newBtn = actions.createEl("button", {
      cls: "clickable-icon ul-sheet-icon-btn ul-sheet-new-btn",
      attr: { "aria-label": t("sheetNewAria") },
    });
    setIcon(newBtn, "square-pen");
    newBtn.addEventListener("click", () => {
      const folder = this.getSelectedFolder();
      void this.plugin.titlelessSheets.createTitlelessSheet(folder);
    });

    // --- Quick Filter Search Box ---
    const searchRow = root.createDiv({ cls: "ul-sheet-search-row" });
    const searchInput = searchRow.createEl("input", {
      type: "search",
      cls: "ul-sheet-search-input",
      placeholder: t("sheetSearchPlaceholder"),
    });
    searchInput.addEventListener("input", () => {
      this.searchQuery = searchInput.value.trim().toLowerCase();
      this.scheduleRender(120);
    });

    this.countEl = root.createDiv({ cls: "ul-sheet-meta-bar" });
    this.listEl = root.createDiv({ cls: "ul-sheet-cards" });
    this.listEl.addEventListener("scroll", () => {
      this.maybeAppendMoreOnScroll();
    });

    // --- Live Vault & Workspace Event Wiring ---
    this.registerEvent(
      this.app.vault.on("modify", (file) => {
        if (file instanceof TFile && file.extension === "md") {
          this.summaryCache.delete(file.path);
          this.scheduleModifyUpdate(file);
        }
      }),
    );

    this.registerEvent(
      this.app.vault.on("create", (file) => {
        if (file instanceof TFolder) {
          this.populateFolderDropdown();
          return;
        }
        if (file instanceof TFile && file.extension === "md") {
          this.scheduleRender(120);
        }
      }),
    );

    this.registerEvent(
      this.app.vault.on("delete", (file) => {
        this.summaryCache.delete(file.path);
        if (file instanceof TFolder) {
          this.evictFolderCache(file.path);
          this.populateFolderDropdown();
          this.scheduleRender(120);
          return;
        }
        if (file instanceof TFile && file.extension === "md") {
          this.scheduleRender(120);
        }
      }),
    );

    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        this.summaryCache.delete(oldPath);
        if (file instanceof TFolder) {
          this.evictFolderCache(oldPath);
          const oldPrefix = `${oldPath}/`;
          if (this.selectedFolderPath === oldPath) {
            this.selectedFolderPath = file.path;
          } else if (this.selectedFolderPath.startsWith(oldPrefix)) {
            this.selectedFolderPath = `${file.path}/${this.selectedFolderPath.slice(oldPrefix.length)}`;
          }
          this.populateFolderDropdown();
          this.scheduleRender(120);
          return;
        }
        if (file instanceof TFile) {
          this.summaryCache.delete(file.path);
          if (file.extension === "md" || oldPath.endsWith(".md")) {
            this.scheduleRender(120);
          }
        }
      }),
    );

    this.registerEvent(
      this.app.workspace.on("active-leaf-change", () => {
        this.updateActiveCardHighlight();
      }),
    );

    this.populateFolderDropdown();
    this.updateSortTooltip();
    await this.renderSheets();
  }

  override async onClose(): Promise<void> {
    this.renderSeq++;
    if (this.renderTimer !== null) {
      window.clearTimeout(this.renderTimer);
      this.renderTimer = null;
    }
    this.clearPendingModifyTimer();
    this.summaryCache.clear();
    this.orderedFiles = [];
    this.readyItems = [];
    this.renderedCount = 0;
    this.isAppendingBatch = false;
    this.cardByPath.clear();
    this.itemByPath.clear();
  }

  refresh(): void {
    this.summaryCache.clear();
    this.populateFolderDropdown();
    this.scheduleRender(0);
  }

  private updateSortTooltip(): void {
    if (!this.sortBtnEl) return;
    const label =
      this.sortMode === "mtime"
        ? t("sheetSortMtimeAria")
        : this.sortMode === "ctime"
          ? t("sheetSortCtimeAria")
          : t("sheetSortTitleAria");
    this.sortBtnEl.setAttribute("aria-label", label);
  }

  private getSelectedFolder(): TFolder | null {
    if (this.selectedFolderPath === "__ALL__") return null;
    if (this.selectedFolderPath === "__ROOT__") return this.app.vault.getRoot();
    const af = this.app.vault.getAbstractFileByPath(this.selectedFolderPath);
    return af instanceof TFolder ? af : null;
  }

  private matchesSelectedFolder(file: TFile): boolean {
    if (this.selectedFolderPath === "__ALL__") return true;
    if (this.selectedFolderPath === "__ROOT__") {
      return !file.parent || file.parent.isRoot();
    }
    const prefix = `${this.selectedFolderPath}/`;
    return (
      file.parent?.path === this.selectedFolderPath ||
      file.path.startsWith(prefix)
    );
  }

  private getScopedMarkdownFiles(): TFile[] {
    const files = this.app.vault.getMarkdownFiles();
    if (this.selectedFolderPath === "__ALL__") return files;
    return files.filter((f) => this.matchesSelectedFolder(f));
  }

  private evictFolderCache(folderPath: string): void {
    const prefix = `${folderPath}/`;
    for (const key of this.summaryCache.keys()) {
      if (key.startsWith(prefix)) {
        this.summaryCache.delete(key);
      }
    }
  }

  private populateFolderDropdown(): void {
    const select = this.folderSelectEl;
    if (!select) return;

    const prev = this.selectedFolderPath;
    select.empty();

    select.createEl("option", { value: "__ALL__", text: t("sheetAllNotes") });
    select.createEl("option", { value: "__ROOT__", text: t("sheetRootFolder") });

    const folders: TFolder[] = [];
    for (const af of this.app.vault.getAllLoadedFiles()) {
      if (af instanceof TFolder && !af.isRoot()) {
        folders.push(af);
      }
    }
    const sortLocale = getActiveLocale() === "zh" ? "zh-CN" : "en";
    folders.sort((a, b) => a.path.localeCompare(b.path, sortLocale));

    for (const f of folders) {
      select.createEl("option", { value: f.path, text: f.path });
    }

    const stillExists =
      prev === "__ALL__" ||
      prev === "__ROOT__" ||
      folders.some((f) => f.path === prev);
    this.selectedFolderPath = stillExists ? prev : "__ALL__";
    select.value = this.selectedFolderPath;
  }

  private scheduleRender(delayMs: number): void {
    this.clearPendingModifyTimer();
    if (this.renderTimer !== null) {
      window.clearTimeout(this.renderTimer);
    }
    this.renderTimer = window.setTimeout(() => {
      this.renderTimer = null;
      void this.renderSheets();
    }, delayMs);
  }

  private clearPendingModifyTimer(): void {
    if (this.modifyTimer !== null) {
      window.clearTimeout(this.modifyTimer);
      this.modifyTimer = null;
    }
    this.pendingModifiedFiles.clear();
  }

  private scheduleModifyUpdate(file: TFile): void {
    this.pendingModifiedFiles.add(file);
    if (this.modifyTimer !== null) {
      window.clearTimeout(this.modifyTimer);
    }
    this.modifyTimer = window.setTimeout(() => {
      this.modifyTimer = null;
      void this.flushPendingModifications();
    }, MODIFY_DEBOUNCE_MS);
  }

  private async getSummary(file: TFile, seq: number): Promise<SheetSummary | null> {
    if (seq !== this.renderSeq) return null;

    const previewLines = this.plugin.settings.sheetListPreviewLines;
    const cached = this.summaryCache.get(file.path);
    if (
      cached &&
      cached.mtime === file.stat.mtime &&
      cached.previewLines === previewLines
    ) {
      return cached.summary;
    }

    const raw = await this.app.vault.cachedRead(file);
    if (seq !== this.renderSeq) return null;

    const summary = extractSheetSummary(raw, {
      maxTitleLength: 64,
      maxPreviewLength: previewLines * 70,
      previewLines,
    });
    this.summaryCache.set(file.path, {
      mtime: file.stat.mtime,
      previewLines,
      summary,
    });
    return summary;
  }

  private buildSheetItem(file: TFile, summary: SheetSummary): SheetListItem {
    const displayTitle = summary.title
      ? summary.title
      : isUntitledLikeBasename(file.basename)
        ? t("sheetUntitledFallback")
        : file.basename;
    const folderLabel =
      file.parent && !file.parent.isRoot() ? file.parent.path : "";
    return {
      file,
      displayTitle,
      preview: summary.preview,
      wordCount: summary.wordCount,
      isEmpty: summary.isEmpty,
      folderLabel,
    };
  }

  private async buildItemsWithBoundedConcurrency(
    files: TFile[],
    seq: number,
  ): Promise<SheetListItem[] | null> {
    if (files.length === 0) return [];
    const results = new Array<SheetListItem>(files.length);
    let nextIndex = 0;
    let aborted = false;

    const workerCount = Math.min(SUMMARY_READ_CONCURRENCY, files.length);
    const workers: Promise<void>[] = [];

    for (let w = 0; w < workerCount; w++) {
      workers.push(
        (async () => {
          while (!aborted) {
            if (seq !== this.renderSeq) {
              aborted = true;
              return;
            }
            const idx = nextIndex++;
            if (idx >= files.length) return;
            const file = files[idx]!;
            const summary = await this.getSummary(file, seq);
            if (!summary || seq !== this.renderSeq) {
              aborted = true;
              return;
            }
            results[idx] = this.buildSheetItem(file, summary);
          }
        })(),
      );
    }

    await Promise.all(workers);
    if (aborted || seq !== this.renderSeq) return null;
    return results;
  }

  private updateCountText(count: number): void {
    if (!this.countEl) return;
    const sortLabel =
      this.sortMode === "mtime"
        ? t("sheetSortMtimeShort")
        : this.sortMode === "ctime"
          ? t("sheetSortCtimeShort")
          : t("sheetSortTitleShort");
    this.countEl.setText(`${count} ${t("sheetCountSuffix")} · ${sortLabel}`);
  }

  private hasMoreToRender(): boolean {
    const total = this.lazyMode ? this.orderedFiles.length : this.readyItems.length;
    return this.renderedCount < total;
  }

  private maybeAppendMoreOnScroll(): void {
    const listEl = this.listEl;
    if (!listEl || !this.hasMoreToRender() || this.isAppendingBatch) return;
    const remaining = listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight;
    if (remaining <= SCROLL_LOAD_THRESHOLD_PX) {
      void this.appendNextBatch(this.renderSeq);
    }
  }

  private async appendNextBatch(seq: number): Promise<void> {
    const listEl = this.listEl;
    if (!listEl || this.isAppendingBatch || !this.hasMoreToRender() || seq !== this.renderSeq) {
      return;
    }

    this.isAppendingBatch = true;
    try {
      const start = this.renderedCount;
      const end = start + RENDER_BATCH_SIZE;
      let nextItems: SheetListItem[];

      if (this.lazyMode) {
        const nextFiles = this.orderedFiles.slice(start, end);
        const loaded = await this.buildItemsWithBoundedConcurrency(nextFiles, seq);
        if (!loaded || seq !== this.renderSeq) return;
        nextItems = loaded;
      } else {
        nextItems = this.readyItems.slice(start, end);
      }

      if (seq !== this.renderSeq || !this.listEl) return;
      const activePath = this.app.workspace.getActiveFile()?.path ?? null;
      this.appendCards(listEl, nextItems, activePath);
      this.renderedCount += nextItems.length;
    } finally {
      if (seq === this.renderSeq) {
        this.isAppendingBatch = false;
      }
    }
  }

  private async flushPendingModifications(): Promise<void> {
    if (this.pendingModifiedFiles.size === 0) return;
    if (!this.listEl) {
      this.pendingModifiedFiles.clear();
      return;
    }
    if (this.renderTimer !== null) {
      this.pendingModifiedFiles.clear();
      return;
    }
    if (this.isAppendingBatch) {
      this.modifyTimer = window.setTimeout(() => {
        this.modifyTimer = null;
        void this.flushPendingModifications();
      }, 50);
      return;
    }

    const files = Array.from(this.pendingModifiedFiles);
    this.pendingModifiedFiles.clear();

    if (!this.lazyMode || this.searchQuery || this.sortMode === "title") {
      await this.renderSheets();
      return;
    }

    const seq = this.renderSeq;
    for (const file of files) {
      if (seq !== this.renderSeq) return;
      await this.updateModifiedFileInPlace(file, seq);
    }
  }

  private async updateModifiedFileInPlace(file: TFile, seq: number): Promise<void> {
    const listEl = this.listEl;
    if (!listEl || seq !== this.renderSeq || !this.matchesSelectedFolder(file)) {
      return;
    }

    const existingCard = this.cardByPath.get(file.path);
    if (existingCard) {
      const summary = await this.getSummary(file, seq);
      if (!summary || seq !== this.renderSeq || !this.listEl) return;

      const item = this.buildSheetItem(file, summary);
      const activePath = this.app.workspace.getActiveFile()?.path ?? null;
      this.itemByPath.set(file.path, item);
      this.populateCard(existingCard, item, activePath);

      if (this.sortMode === "mtime") {
        const oldIdx = this.orderedFiles.indexOf(file);
        if (oldIdx >= 0 && oldIdx < this.renderedCount) {
          const needsMoveUp =
            oldIdx > 0 && file.stat.mtime > this.orderedFiles[oldIdx - 1]!.stat.mtime;
          const needsMoveDown =
            oldIdx + 1 < this.renderedCount &&
            file.stat.mtime < this.orderedFiles[oldIdx + 1]!.stat.mtime;

          if (needsMoveUp || needsMoveDown) {
            this.orderedFiles.splice(oldIdx, 1);
            let newIdx = 0;
            while (
              newIdx < this.renderedCount - 1 &&
              this.orderedFiles[newIdx]!.stat.mtime >= file.stat.mtime
            ) {
              newIdx++;
            }
            this.orderedFiles.splice(newIdx, 0, file);

            const refCard =
              newIdx < this.renderedCount - 1
                ? this.cardByPath.get(this.orderedFiles[newIdx + 1]!.path) ?? null
                : null;
            if (refCard !== existingCard) {
              listEl.insertBefore(existingCard, refCard);
            }
          }
        }
      }
      return;
    }

    if (this.sortMode !== "mtime") {
      return;
    }

    const lastRendered =
      this.renderedCount > 0
        ? (this.orderedFiles[this.renderedCount - 1] ?? null)
        : null;
    const entersWindow =
      this.renderedCount === 0 ||
      this.renderedCount < RENDER_BATCH_SIZE ||
      (lastRendered !== null && file.stat.mtime >= lastRendered.stat.mtime);

    const existingIdx = this.orderedFiles.indexOf(file);

    if (!entersWindow) {
      if (existingIdx >= this.renderedCount) {
        this.orderedFiles.splice(existingIdx, 1);
        let tailIdx = this.renderedCount;
        while (
          tailIdx < this.orderedFiles.length &&
          this.orderedFiles[tailIdx]!.stat.mtime >= file.stat.mtime
        ) {
          tailIdx++;
        }
        this.orderedFiles.splice(tailIdx, 0, file);
      }
      return;
    }

    const summary = await this.getSummary(file, seq);
    if (!summary || seq !== this.renderSeq || !this.listEl) return;

    const item = this.buildSheetItem(file, summary);
    const activePath = this.app.workspace.getActiveFile()?.path ?? null;

    const racedCard = this.cardByPath.get(file.path);
    if (racedCard) {
      this.itemByPath.set(file.path, item);
      this.populateCard(racedCard, item, activePath);
      const oldIdx = this.orderedFiles.indexOf(file);
      if (oldIdx >= 0 && oldIdx < this.renderedCount) {
        const needsMoveUp =
          oldIdx > 0 && file.stat.mtime > this.orderedFiles[oldIdx - 1]!.stat.mtime;
        const needsMoveDown =
          oldIdx + 1 < this.renderedCount &&
          file.stat.mtime < this.orderedFiles[oldIdx + 1]!.stat.mtime;
        if (needsMoveUp || needsMoveDown) {
          this.orderedFiles.splice(oldIdx, 1);
          let newIdx = 0;
          while (
            newIdx < this.renderedCount - 1 &&
            this.orderedFiles[newIdx]!.stat.mtime >= file.stat.mtime
          ) {
            newIdx++;
          }
          this.orderedFiles.splice(newIdx, 0, file);
          const refCard =
            newIdx < this.renderedCount - 1
              ? this.cardByPath.get(this.orderedFiles[newIdx + 1]!.path) ?? null
              : null;
          if (refCard !== racedCard) {
            listEl.insertBefore(racedCard, refCard);
          }
        }
      }
      return;
    }

    if (this.renderedCount === 0) {
      listEl.empty();
    }

    const currentIdx = this.orderedFiles.indexOf(file);
    const wasTracked = currentIdx >= 0;
    if (currentIdx >= this.renderedCount) {
      this.orderedFiles.splice(currentIdx, 1);
    }

    let insertIdx = 0;
    while (
      insertIdx < this.renderedCount &&
      this.orderedFiles[insertIdx]!.stat.mtime >= file.stat.mtime
    ) {
      insertIdx++;
    }
    this.orderedFiles.splice(insertIdx, 0, file);
    this.renderedCount++;

    const card = this.createCardElement(listEl, item, activePath);
    const refCard =
      insertIdx < this.renderedCount - 1
        ? this.cardByPath.get(this.orderedFiles[insertIdx + 1]!.path) ?? null
        : null;
    if (refCard) {
      listEl.insertBefore(card, refCard);
    }

    if (!wasTracked) {
      this.updateCountText(this.orderedFiles.length);
    }
  }

  private async renderSheets(): Promise<void> {
    const listEl = this.listEl;
    if (!listEl) return;
    this.clearPendingModifyTimer();
    const seq = ++this.renderSeq;

    let files = this.getScopedMarkdownFiles();

    // Pre-sort by mtime/ctime before reading content so UI feels snappy
    if (this.sortMode === "mtime") {
      files = [...files].sort((a, b) => b.stat.mtime - a.stat.mtime);
    } else if (this.sortMode === "ctime") {
      files = [...files].sort((a, b) => b.stat.ctime - a.stat.ctime);
    }

    const canLazyWindow = !this.searchQuery && this.sortMode !== "title";

    if (canLazyWindow) {
      const initialFiles = files.slice(0, RENDER_BATCH_SIZE);
      const initialItems = await this.buildItemsWithBoundedConcurrency(initialFiles, seq);
      if (!initialItems || seq !== this.renderSeq) return;

      this.lazyMode = true;
      this.orderedFiles = files;
      this.readyItems = [];
      this.renderedCount = 0;
      this.isAppendingBatch = false;
      this.cardByPath.clear();
      this.itemByPath.clear();

      this.updateCountText(files.length);
      listEl.empty();

      if (files.length === 0) {
        const empty = listEl.createDiv({ cls: "ul-sheet-empty" });
        empty.setText(t("sheetEmptyFolder"));
        return;
      }

      const activePath = this.app.workspace.getActiveFile()?.path ?? null;
      this.appendCards(listEl, initialItems, activePath);
      this.renderedCount = initialItems.length;
      return;
    }

    const allItems = await this.buildItemsWithBoundedConcurrency(files, seq);
    if (!allItems || seq !== this.renderSeq) return;

    let filtered = allItems;
    if (this.searchQuery) {
      const q = this.searchQuery;
      filtered = allItems.filter(
        (it) =>
          it.displayTitle.toLowerCase().includes(q) ||
          it.preview.toLowerCase().includes(q) ||
          it.file.basename.toLowerCase().includes(q),
      );
    }

    if (this.sortMode === "title") {
      const sortLocale = getActiveLocale() === "zh" ? "zh-CN" : "en";
      filtered.sort((a, b) =>
        a.displayTitle.localeCompare(b.displayTitle, sortLocale),
      );
    }

    this.lazyMode = false;
    this.orderedFiles = [];
    this.readyItems = filtered;
    this.renderedCount = 0;
    this.isAppendingBatch = false;
    this.cardByPath.clear();
    this.itemByPath.clear();

    this.updateCountText(filtered.length);
    listEl.empty();

    if (filtered.length === 0) {
      const empty = listEl.createDiv({ cls: "ul-sheet-empty" });
      empty.setText(this.searchQuery ? t("sheetEmptySearch") : t("sheetEmptyFolder"));
      return;
    }

    const activePath = this.app.workspace.getActiveFile()?.path ?? null;
    const firstBatch = filtered.slice(0, RENDER_BATCH_SIZE);
    this.appendCards(listEl, firstBatch, activePath);
    this.renderedCount = firstBatch.length;
  }

  private appendCards(
    listEl: HTMLElement,
    items: SheetListItem[],
    activePath: string | null,
  ): void {
    for (const item of items) {
      if (this.cardByPath.has(item.file.path)) continue;
      this.createCardElement(listEl, item, activePath);
    }
  }

  private createCardElement(
    listEl: HTMLElement,
    item: SheetListItem,
    activePath: string | null,
  ): HTMLElement {
    const card = listEl.createDiv({
      cls: "ul-sheet-card",
      attr: { "data-path": item.file.path },
    });
    this.cardByPath.set(item.file.path, card);
    this.itemByPath.set(item.file.path, item);
    this.populateCard(card, item, activePath);

    card.addEventListener("click", (evt) => {
      const current = this.itemByPath.get(card.dataset.path ?? "") ?? item;
      const openInNewTab = evt.metaKey || evt.ctrlKey;
      const leaf = this.app.workspace.getLeaf(openInNewTab);
      void leaf.openFile(current.file).then(() => {
        if (leaf.view instanceof MarkdownView && leaf.view.editor) {
          leaf.view.editor.focus();
        }
      });
    });

    card.addEventListener("contextmenu", (evt) => {
      evt.preventDefault();
      const current = this.itemByPath.get(card.dataset.path ?? "") ?? item;
      const menu = new Menu();
      menu.addItem((mi) =>
        mi
          .setTitle(t("sheetMenuOpenNewTab"))
          .setIcon("file-plus")
          .onClick(() => {
            void this.app.workspace.getLeaf(true).openFile(current.file);
          }),
      );
      menu.addItem((mi) =>
        mi
          .setTitle(t("sheetMenuSyncFilename"))
          .setIcon("pencil")
          .onClick(async () => {
            await this.plugin.titlelessSheets.syncFileFromFirstLine(current.file);
          }),
      );
      menu.addSeparator();
      menu.addItem((mi) =>
        mi
          .setTitle(t("sheetMenuTrash"))
          .setIcon("trash")
          .onClick(() => {
            void this.app.fileManager.trashFile(current.file);
          }),
      );
      menu.showAtMouseEvent(evt);
    });

    return card;
  }

  private populateCard(
    card: HTMLElement,
    item: SheetListItem,
    activePath: string | null,
  ): void {
    const previewLineClamp = String(this.plugin.settings.sheetListPreviewLines);
    card.dataset.path = item.file.path;
    card.classList.toggle("is-active", item.file.path === activePath);
    card.classList.toggle("is-empty-sheet", item.isEmpty);
    card.empty();

    const titleEl = card.createDiv({ cls: "ul-sheet-card-title" });
    titleEl.setText(item.displayTitle);

    if (item.preview) {
      const previewEl = card.createDiv({
        cls: `ul-sheet-card-preview ul-clamp-${previewLineClamp}`,
      });
      previewEl.setText(item.preview);
    }

    const footer = card.createDiv({ cls: "ul-sheet-card-meta" });
    footer.createSpan({
      cls: "ul-sheet-card-time",
      text: formatRelativeTime(item.file.stat.mtime),
    });

    if (this.selectedFolderPath === "__ALL__" && item.folderLabel) {
      footer.createSpan({
        cls: "ul-sheet-card-folder",
        text: item.folderLabel,
      });
    }

    footer.createSpan({
      cls: "ul-sheet-card-words",
      text: `${item.wordCount} ${t("sheetWordsSuffix")}`,
    });
  }

  private updateActiveCardHighlight(): void {
    if (!this.listEl) return;
    const activePath = this.app.workspace.getActiveFile()?.path ?? null;
    const cards = this.listEl.querySelectorAll<HTMLElement>(".ul-sheet-card");
    for (const card of cards) {
      card.classList.toggle("is-active", card.dataset.path === activePath);
    }
  }
}

function formatRelativeTime(mtime: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - mtime) / 1000));
  if (diffSec < 60) return t("timeJustNow");
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}${t("timeMinAgo")}`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}${t("timeHrAgo")}`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay === 1) return t("timeYesterday");
  if (diffDay < 7) return `${diffDay}${t("timeDayAgo")}`;
  const d = new Date(mtime);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
