let activeLanguage = "en";

export function __setMockLanguage(lang: string): void {
  activeLanguage = lang;
}

export function getLanguage(): string {
  return activeLanguage;
}

export function normalizePath(pathStr: string): string {
  return pathStr.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/|\/$/g, "");
}

export function setIcon(el: HTMLElement, iconId: string): void {
  el.dataset.icon = iconId;
}

export class Notice {
  static messages: string[] = [];
  constructor(public readonly message: string) {
    Notice.messages.push(message);
  }
}

export class TAbstractFile {
  constructor(
    public path: string,
    public name: string,
    public parent: TFolder | null = null,
  ) {}
}

export class TFolder extends TAbstractFile {
  children: TAbstractFile[] = [];
  isRoot(): boolean {
    return this.path === "" || this.path === "/";
  }
}

export class TFile extends TAbstractFile {
  basename: string;
  extension: string;
  stat: { ctime: number; mtime: number; size: number };

  constructor(
    path: string,
    parent: TFolder | null = null,
    stat = { ctime: 1, mtime: 1, size: 0 },
  ) {
    const name = path.split("/").pop() ?? path;
    super(path, name, parent);
    const dot = name.lastIndexOf(".");
    this.basename = dot > 0 ? name.slice(0, dot) : name;
    this.extension = dot > 0 ? name.slice(dot + 1) : "";
    this.stat = stat;
  }
}

function attachObsidianDomHelpers(el: HTMLElement): HTMLElement {
  const patched = el as HTMLElement & {
    addClass: (...classes: string[]) => void;
    removeClass: (...classes: string[]) => void;
    toggleClass: (cls: string, force?: boolean) => void;
    setText: (text: string) => void;
  };
  patched.addClass = (...classes: string[]) => {
    el.classList.add(...classes);
  };
  patched.removeClass = (...classes: string[]) => {
    el.classList.remove(...classes);
  };
  patched.toggleClass = (cls: string, force?: boolean) => {
    el.classList.toggle(cls, force);
  };
  patched.setText = (text: string) => {
    el.textContent = text;
  };
  return patched;
}

export class Plugin {
  app: unknown;
  manifest: unknown;
  settings: unknown;

  constructor(app: unknown, manifest: unknown) {
    this.app = app;
    this.manifest = manifest;
  }

  onload(): void | Promise<void> {}
  onunload(): void {}
  async loadData(): Promise<unknown> {
    return null;
  }
  async saveData(_data: unknown): Promise<void> {}
  registerEditorExtension(_ext: unknown): void {}
  registerView(_type: string, _creator: unknown): void {}
  registerEvent(_ref: unknown): void {}
  registerDomEvent(_el: EventTarget, _type: string, _cb: EventListener): void {}
  addRibbonIcon(_icon: string, _title: string, _cb: () => void): HTMLElement {
    return attachObsidianDomHelpers(document.createElement("div"));
  }
  addStatusBarItem(): HTMLElement {
    return attachObsidianDomHelpers(document.createElement("div"));
  }
  addCommand(_cmd: unknown): void {}
  addSettingTab(_tab: unknown): void {}
}

export class PluginSettingTab {
  containerEl: HTMLElement = document.createElement("div");
  settingItems: unknown[] = [];
  updateCalls = 0;
  refreshDomStateCalls = 0;
  constructor(
    public app: unknown,
    public plugin: unknown,
  ) {}
  getSettingDefinitions(): unknown[] {
    return [];
  }
  getControlValue(_key: string): unknown {
    return undefined;
  }
  setControlValue(_key: string, _value: unknown): void | Promise<void> {}
  update(): void {
    this.updateCalls += 1;
    this.settingItems = this.getSettingDefinitions();
  }
  refreshDomState(): void {
    this.refreshDomStateCalls += 1;
  }
  display(): void {}
}

export class Setting {
  constructor(_containerEl: HTMLElement) {}
  setName(_name: string): this {
    return this;
  }
  setDesc(_desc: string): this {
    return this;
  }
  setHeading(): this {
    return this;
  }
  addToggle(_cb: (t: unknown) => void): this {
    return this;
  }
  addDropdown(_cb: (d: unknown) => void): this {
    return this;
  }
  addSlider(_cb: (s: unknown) => void): this {
    return this;
  }
}

export class ItemView {
  app: unknown;
  containerEl: HTMLElement;
  contentEl: HTMLElement;
  constructor(public leaf: { view?: unknown; app?: unknown }) {
    this.app = leaf.app;
    this.containerEl = document.createElement("div");
    this.containerEl.appendChild(document.createElement("div"));
    this.contentEl = document.createElement("div");
    this.containerEl.appendChild(this.contentEl);
  }
  getViewType(): string {
    return "";
  }
  getDisplayText(): string {
    return "";
  }
  getIcon(): string {
    return "";
  }
  async onOpen(): Promise<void> {}
  async onClose(): Promise<void> {}
  registerEvent(_ref: unknown): void {}
}

export class MarkdownView {
  file: TFile | null = null;
  editor: { focus: () => void; setCursor: (pos: { line: number; ch: number }) => void; getValue: () => string } | null = null;
  leaf: unknown;
}

export class Menu {
  items: Array<{ title?: string; onClick?: () => unknown }> = [];
  addItem(cb: (item: { setTitle: (t: string) => unknown; setIcon: (i: string) => unknown; onClick: (fn: () => unknown) => unknown }) => void): this {
    const entry: { title?: string; onClick?: () => unknown } = {};
    const builder = {
      setTitle: (t: string) => {
        entry.title = t;
        return builder;
      },
      setIcon: (_i: string) => builder,
      onClick: (fn: () => unknown) => {
        entry.onClick = fn;
        return builder;
      },
    };
    cb(builder);
    this.items.push(entry);
    return this;
  }
  addSeparator(): this {
    return this;
  }
  showAtMouseEvent(_evt: MouseEvent): void {}
}
