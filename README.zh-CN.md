# Ulysses Feel for Obsidian

[English](./README.md) | **简体中文**

**让 Obsidian 成为更适合写作的地方。**

Obsidian 让我们自由地组织知识，Ulysses Feel 则专注于改善写作本身。将 Ulysses 式的稳定编辑画布、打字机滚动、精心调整的排版与文稿管理带入现有 Markdown 库，无需改变笔记的组织方式。

打开一篇新文稿，直接开始写。不必在落笔之前先想好文件名，把注意力留给文字。

![中文浅色主题与文稿列表](./screenshots/02-zh-hero-light.png)

[在 Obsidian 社区插件目录安装](https://community.obsidian.md/plugins/ulysses-feel)

## 保持写作的节奏

- **稳定的实时预览。** 隐藏的 Markdown 语法符保留原有位置，光标在格式化文本之间移动时不扰乱阅读布局，同时保留原生表格、图片、Callout 与图表渲染。
- **跟随视线的打字机滚动。** 空白文稿从视口上三分之一附近开始。继续写作时，让光标停留在可调的舒适区域，也可选择固定偏上、居中或偏下模式。
- **专注于正在写的内容。** 按行、句或段淡化其余文字；细胶囊提示当前行，非活动分屏降低视觉干扰。
- **适合长文的排版。** 舒适的阅读列宽、正文行距、标题与引用对齐，以及中英文混排光学间距，让文字更容易阅读。
- **自然的 Markdown 编辑手感。** 单次撤销可仅撤回自动插入的闭合符；上下文感知缩进、智能列表续行和键盘导航，让双手留在键盘上。

![深色主题下的当前句聚焦与专注画布](./screenshots/04-zh-focus-dark.png)

## 从文件到文稿

- **先写，再命名。** 新建无标题文稿后光标直接落在第一行。受管理的未命名笔记可按首行自动命名，手动命名的笔记不受影响。
- **按内容找到文稿。** 文稿列表显示首行标题、摘要和字数，支持文件夹筛选、搜索，以及按日期或标题排序。
- **给文字留出空间。** 可隐藏正文顶部文件名、滚动条及功能区，也可开启极简专注画布，进一步隐藏标签栏、视图标题栏和状态栏。

![分屏与智能 Markdown 编辑](./screenshots/05-en-split-craft-light.png)

## 按自己的习惯写作

支持 Obsidian 默认浅色和深色主题，也可与 Minimal 等社区主题搭配。各项写作功能可独立配置，界面跟随 Obsidian 的中英文语言设置，并针对中文及混合语言的排版、断句和输入法预编辑稳定性做了调整。

![英文浅色主题](./screenshots/01-en-hero-light.png)

![英文深色主题当前句聚焦](./screenshots/03-en-focus-dark.png)

---

## 安装方式

### 方式一：Obsidian 社区插件市场（推荐）
在 **设置 → 第三方插件 → 浏览** 中搜索 **Ulysses Feel** 一键安装，或直接访问 [Obsidian 官方插件页面](https://community.obsidian.md/plugins/ulysses-feel)。

### 方式二：GitHub Release 手动安装
1. 前往最新 [GitHub Release](https://github.com/AsIsacy/obsidian-ulysses-feel/releases) 下载 `main.js`、`manifest.json`、`styles.css` 三个文件。
2. 放入你的库目录 `<你的库>/.obsidian/plugins/ulysses-feel/`。
3. 重启或重载 Obsidian，在 **设置 → 第三方插件** 中启用 **Ulysses Feel**。

### 方式三：通过 BRAT 安装
1. 在 Obsidian 中安装 **BRAT** 插件。
2. 点击 **Add Beta plugin**，粘贴仓库地址：`https://github.com/AsIsacy/obsidian-ulysses-feel`。

### 方式四：源码构建
```bash
pnpm install
pnpm build
# 将 packages/obsidian-ulysses-feel/{main.js,manifest.json,styles.css}
# 复制到 <你的库>/.obsidian/plugins/ulysses-feel/
```

---

## 推荐快捷键与配合设置

- **将 `Cmd+N` / `Ctrl+N` 绑定为无标题开写**：在 **设置 → 快捷键** 中搜索 **`Ulysses Feel: 新建无标题文稿`** 并绑定 `Cmd+N`（macOS）或 `Ctrl+N`（Windows/Linux），按下即可直接在第 1 行开写，彻底告别起文件名焦虑。
- **关闭原生自动配对**：为了体验完整的「按一次 `Cmd+Z` 仅撤销自动闭合符」，建议在 **设置 → 编辑器** 中关闭 **自动配对 Markdown 语法** 与 **自动配对括号**。
- **常用命令面板指令**（搜索 `Ulysses Feel`）：
  - `新建无标题文稿`
  - `打开文稿列表侧边栏`
  - `切换打字机滚动模式`
  - `切换聚焦模式`
  - `开关极简专注画布`
  - `开关零抖动行内语法（Live Preview）`
  - `切换纯源码零跳动模式`
  - `按正文首行同步当前文件名`

---

## 进一步调整编辑器

- **排版：** `64rch` 阅读列宽、`1.6` 正文行距、`1.2` 代码块行距封顶、光学标题字号、x-height 归一化、中英文混排 `text-autospace`，以及标题与引用悬挂外凸。实时预览中采用等宽占位，保持隐藏行内语法符布局稳定。
- **滚动：** 可变模式下空白文稿从视口 `33%` 处开始，默认舒适区间为 `25%–55%`。动画采用 `15ms × √|Δy|` 时长、EaseInEaseOut 缓动与物理像素对齐。固定模式支持滚轮驱动光标。
- **聚焦与基线：** 聚焦模式可选，默认关闭；非焦点正文透明度默认为 `0.20`，非活动分屏为 `0.33`。句级聚焦使用 `Intl.Segmenter` 识别句界。当前行指示为 `fontSize / 6` 的窄胶囊条。
- **键盘：** 支持 Markdown 语法符、括号和引号的幽灵自动配对、独立撤销、分隔符升级、越过折叠、成对退格和选区包裹；Tab / Shift+Tab 按上下文处理缩进，围栏代码块内插入制表符。内置列表／任务／引用智能续行、有序列表重新编号、Smart Home 与标点保护；嵌套编辑器和实时预览表格单元格保留原生导航。
- **文稿：** 受管理的未命名文稿可在停顿（默认 2 秒，可调整）或切换笔记时按首行自动命名，通过 Obsidian 的 `fileManager.renameFile` 完成；手动重命名后停止自动命名。文稿列表支持 1–3 行摘要。
- **画布：** 可独立开关正文标题和滚动条隐藏，收起左侧栏时可联动隐藏功能区。极简专注画布为可选功能，鼠标靠近顶部边缘时显示控件。

---

## 架构与可迁移性

```text
packages/
├── cm6-ulysses-core/        # 纯 CodeMirror 6 扩展包（零 Obsidian 依赖）
│   ├── src/typewriter.ts        # 平方根打字机滚动、护颈舒适区间、固定模式滚轮控光标
│   ├── src/baseline-highlight.ts# fontSize/6 贴列宽胶囊基线指示条
│   ├── src/focus-mode.ts        # 行 / 句（Intl.Segmenter）/ 段聚焦淡化
│   ├── src/ghost-autopair.ts    # 双区间幽灵配对 + isolateHistory 单步撤销
│   ├── src/smart-editing.ts     # 上下文 Tab、有序列表自动重排、Smart Home、标点保护
│   ├── src/hanging-outdent.ts   # 第 0 帧标题/引用悬挂外凸
│   ├── src/zero-jump-syntax.ts  # Phase-2 Live Preview 行内幽灵语法占位
│   ├── src/sheet-title.ts       # 可移植首行标题、摘要与安全文件名提取器
│   └── test/core.test.ts        # Vitest 单元测试
└── obsidian-ulysses-feel/   # 轻量 Obsidian 官方标准适配层
    ├── src/main.ts              # registerEditorExtension + updateOptions + 命令注册
    ├── src/settings.ts          # 标准 PluginSettingTab 设置页
    ├── src/i18n.ts              # 自动跟随 Obsidian 语言切换中/英文
    ├── src/titleless-sheets.ts  # 无标题新建 + iCloud 安全防抖自动命名
    ├── src/sheet-list-view.ts   # Ulysses 风格文稿列表侧边栏视图
    └── styles.css               # 严格收敛在 body.ulysses-feel-enabled 作用域内
```

`@writer/cm6-ulysses-core` 也可直接引入到任何独立的 Web / Electron / Tauri CodeMirror 6 编辑器中复用：

```ts
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createUlyssesExtension } from "@writer/cm6-ulysses-core";

const ulysses = createUlyssesExtension({
  typewriter: { mode: "variable", variableBandTop: 0.25, variableBandBottom: 0.55 },
  focusMode: { enabled: true, mode: "sentence" },
});

const view = new EditorView({
  state: EditorState.create({ doc: "# 你好，Ulysses\n", extensions: [ulysses.extension] }),
  parent: document.body,
});
```

---

## 本地开发与校验

```bash
pnpm install
pnpm build       # 构建核心库与 Obsidian 插件 main.js
pnpm typecheck   # 严格 TypeScript 类型检查
pnpm lint        # 运行 Obsidian 官方 eslint-plugin-obsidianmd 规则检查
pnpm test        # 运行 Vitest 单元测试
```

## 开源协议

[MIT](./LICENSE)
