# Ulysses Feel for Obsidian

**English** | [简体中文](./README.zh-CN.md)

**A calmer way to write in Obsidian.**

Obsidian is a powerful place to keep your thoughts. Ulysses Feel makes it a more comfortable place to write them. Inspired by Ulysses, it brings a steady editing canvas, smooth typewriter scrolling, thoughtful typography, and a sheet-based writing workflow into your existing Markdown vault.

Open a new sheet and start typing. Stay focused on the words in front of you without having to name a file before you've written a sentence.

![Ulysses Feel in light mode with the Sheet List](./screenshots/01-en-hero-light.png)

[Install from the Obsidian Community directory](https://community.obsidian.md/plugins/ulysses-feel)

## Write without breaking your flow

- **Stable Live Preview.** Hidden Markdown markers reserve their space, so moving the caret around formatted text does not disrupt the reading layout. Keep native Live Preview tables, images, callouts, and diagrams.
- **Typewriter scrolling that follows you.** Start fresh sheets near the upper third of the editor. Keep the caret within an adjustable comfort zone, or at a fixed top, middle, or bottom position.
- **Focus where it matters.** Dim everything except the current line, sentence, or paragraph. A subtle capsule marks the active line, and inactive split panes fade into the background.
- **Typography built for long-form writing.** A comfortable reading width, balanced spacing, aligned headings and blockquotes, and CJK optical spacing make prose easier to read.
- **Natural Markdown editing.** Ghost auto-pairing lets you undo an inserted closing delimiter without undoing what you typed. Context-aware indentation, smart list continuation, and keyboard navigation keep your hands on the keyboard.

![Sentence focus and distraction-free canvas in dark mode](./screenshots/03-en-focus-dark.png)

## From files to sheets

- **Start writing before naming.** Create a blank titleless sheet and begin on the first line. Managed untitled notes can take their filename from the first line; manually named notes are respected.
- **Find notes by their content.** The Sheet List displays first-line titles, short previews, and word counts, with folder filters, search, and sorting by title or date.
- **Make room for the page.** Hide inline titles, scrollbars, and the ribbon. Optionally remove the tab bar, view header, and status bar with the distraction-free canvas.

![Split panes and smart Markdown editing](./screenshots/05-en-split-craft-light.png)

## Make it your own

Use Obsidian's Default theme in light or dark mode, or combine Ulysses Feel with community themes such as Minimal. Configure individual features in settings. The UI follows Obsidian's English or Chinese language setting, with CJK typography and input-method composition stability in mind.

![Chinese interface and CJK typography](./screenshots/02-zh-hero-light.png)

![Chinese sentence focus in dark mode](./screenshots/04-zh-focus-dark.png)

---

## Installation

### From Obsidian Community Plugins (Recommended)
Search for **Ulysses Feel** in **Settings → Community plugins → Browse**, or open the [Obsidian Community Directory listing](https://community.obsidian.md/plugins/ulysses-feel).

### From GitHub Releases
1. Download `main.js`, `manifest.json`, and `styles.css` from the latest [GitHub Release](https://github.com/AsIsacy/obsidian-ulysses-feel/releases).
2. Copy them into `<YourVault>/.obsidian/plugins/ulysses-feel/`.
3. Reload Obsidian and enable **Ulysses Feel** in **Settings → Community plugins**.

### Via BRAT
1. Install the **BRAT** plugin in Obsidian.
2. Select **Add Beta plugin** and paste: `https://github.com/AsIsacy/obsidian-ulysses-feel`.

### Build from Source
```bash
pnpm install
pnpm build
# Copy packages/obsidian-ulysses-feel/{main.js,manifest.json,styles.css}
# into <YourVault>/.obsidian/plugins/ulysses-feel/
```

---

## Recommended Setup & Hotkeys

- **Bind `Cmd+N` / `Ctrl+N` to Titleless Sheets**: In **Settings → Hotkeys**, bind **`Ulysses Feel: New titleless sheet`** to `Cmd+N` (macOS) or `Ctrl+N` (Windows/Linux) to start writing immediately on line 1 without filename friction.
- **Native Auto-Pair**: For single-step `Cmd+Z` undo of auto-inserted closing delimiters, turn off **Settings → Editor → Auto pair Markdown syntax** and **Auto pair brackets**.
- **Command Palette Commands** (search `Ulysses Feel`):
  - `New titleless sheet`
  - `Open sheet list sidebar`
  - `Cycle typewriter scroll mode`
  - `Cycle focus mode`
  - `Toggle distraction-free canvas`
  - `Toggle zero-jump inline syntax (Live Preview)`
  - `Toggle pure source mode`
  - `Sync current filename from first line`

---

## Fine-tune your editor

- **Layout:** `64rch` reading measure, `1.6` prose line height, `1.2` code-block line-height cap, optical heading scale, x-height normalization, CJK `text-autospace`, and hanging outdent for headings and blockquotes. Same-width ghost widgets preserve hidden inline delimiters in Live Preview.
- **Scrolling:** new sheets start at `33%` of the editor height in variable mode; the default comfort band is `25%–55%`. Motion uses `15ms × √|Δy|` timing, EaseInEaseOut, and backing-pixel snapping. Fixed modes support wheel-to-caret control.
- **Focus and baseline:** optional focus mode defaults to off; unfocused text defaults to `0.20` opacity, and inactive split panes to `0.33`. Sentence boundaries use `Intl.Segmenter`. The active-line indicator is a narrow `fontSize / 6` capsule.
- **Keyboard:** ghost auto-pairing supports Markdown delimiters, brackets, quotes, isolated undo, delimiter upgrades, overtyping, paired backspace, and selection wrapping. Tab / Shift+Tab are context-aware, with literal tabs in fenced code blocks. Smart list/task/blockquote continuation, ordered-list renumbering, Smart Home, and punctuation protection are built in. Embedded editors and Live Preview table cells preserve native navigation.
- **Sheets:** first-line auto-naming applies to managed untitled notes after a configurable pause (default 2 seconds) or when leaving the note, through Obsidian's `fileManager.renameFile`. Manual renaming stops auto-naming. The Sheet List supports 1–3 preview lines.
- **Canvas:** inline-title and scrollbar hiding can be toggled. The ribbon can hide when the left sidebar collapses. Optional distraction-free canvas reveals controls when hovering near the top edge.

---

## Architecture & Portability

```text
packages/
├── cm6-ulysses-core/        # Pure CodeMirror 6 extensions (ZERO Obsidian dependency)
│   ├── src/typewriter.ts        # Sqrt perceptual scroll, comfort band, fixed wheel control
│   ├── src/baseline-highlight.ts# fontSize/6 column-aligned capsule bar
│   ├── src/focus-mode.ts        # Line / Sentence (Intl.Segmenter) / Paragraph dimming
│   ├── src/ghost-autopair.ts    # Dual-range ghost pairs + isolateHistory single-step undo
│   ├── src/smart-editing.ts     # Context Tab, ordered list renumbering, Smart Home, markup guard
│   ├── src/hanging-outdent.ts   # Frame-0 text-indent outdent for headings & blockquotes
│   ├── src/zero-jump-syntax.ts  # Phase-2 Live Preview hidden-delimiter ghost mirroring
│   ├── src/sheet-title.ts       # Portable first-line title, excerpt & safe filename extractor
│   └── test/core.test.ts        # Vitest unit test suite
└── obsidian-ulysses-feel/   # Thin standard Obsidian plugin adapter
    ├── src/main.ts              # registerEditorExtension + updateOptions + commands
    ├── src/settings.ts          # Native PluginSettingTab
    ├── src/i18n.ts              # Automatic en / zh UI localization
    ├── src/titleless-sheets.ts  # Titleless creation + iCloud-safe debounced auto-renaming
    ├── src/sheet-list-view.ts   # Ulysses-style Sheet List ItemView sidebar
    └── styles.css               # Scoped strictly under body.ulysses-feel-enabled
```

You can also embed `@writer/cm6-ulysses-core` directly in any standalone Web, Electron, or Tauri CodeMirror 6 editor:

```ts
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createUlyssesExtension } from "@writer/cm6-ulysses-core";

const ulysses = createUlyssesExtension({
  typewriter: { mode: "variable", variableBandTop: 0.25, variableBandBottom: 0.55 },
  focusMode: { enabled: true, mode: "sentence" },
});

const view = new EditorView({
  state: EditorState.create({ doc: "# Hello Ulysses\n", extensions: [ulysses.extension] }),
  parent: document.body,
});
```

---

## Development

```bash
pnpm install
pnpm build       # Build @writer/cm6-ulysses-core & Obsidian main.js bundle
pnpm typecheck   # Strict TypeScript check across all packages
pnpm lint        # Run official eslint-plugin-obsidianmd rules
pnpm test        # Run Vitest unit tests
```

## License

[MIT](./LICENSE)
