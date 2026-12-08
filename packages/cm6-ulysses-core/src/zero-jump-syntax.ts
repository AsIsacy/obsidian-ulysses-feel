import { Extension, Prec, RangeSetBuilder } from "@codemirror/state";
import {
  Decoration,
  DecorationSet,
  EditorView,
  WidgetType,
} from "@codemirror/view";
import type { HangingOutdentConfig } from "./types.js";
import { isNestedSubEditor } from "./dom-guards.js";

export interface HiddenReplacementRange {
  from: number;
  to: number;
  text: string;
  hasWidget?: boolean;
}

/**
 * Reentrancy guard per EditorView so reading `EditorView.decorations` from inside
 * our ViewPlugins never triggers infinite recursion when CM6 calls our own getter.
 */
const activeFacetReads = new WeakSet<EditorView>();

const MAX_HIDDEN_REPLACEMENT_LEN = 64;

interface HiddenReplacementCacheEntry {
  state: EditorView["state"];
  visSig: string;
  hasFocus: boolean;
  ranges: HiddenReplacementRange[];
}

const scanCache = new WeakMap<EditorView, HiddenReplacementCacheEntry>();
const pendingCacheClear = new WeakSet<EditorView>();

function visibleRangesSignature(view: EditorView): string {
  const ranges = view.visibleRanges;
  let sig = "";
  for (let i = 0; i < ranges.length; i++) {
    const r = ranges[i]!;
    sig += `${r.from}:${r.to},`;
  }
  return sig;
}

export function isReadingDecorationsFacet(view: EditorView): boolean {
  return activeFacetReads.has(view);
}

/**
 * Read currently active non-block inline replacement ranges (both widget-less
 * `Decoration.replace({})` and widget-backed `Decoration.replace({ widget })`,
 * flagged via `hasWidget`) from official CodeMirror 6 `EditorView.decorations`
 * across visible ranges.
 *
 * Results are shared across consumers within the same synchronous CM6 update pass
 * and cleared on the next microtask so subsequent cycles always observe fresh state.
 *
 * Works portably across Obsidian Live Preview and any other CM6 live-preview host,
 * using 100% public CM6 APIs (zero private internals or monkey-patching).
 */
export function collectHiddenInlineReplacements(
  view: EditorView,
): HiddenReplacementRange[] {
  if (activeFacetReads.has(view)) return [];

  const state = view.state;
  const visSig = visibleRangesSignature(view);
  const hasFocus = view.hasFocus;
  const cached = scanCache.get(view);
  if (
    cached &&
    cached.state === state &&
    cached.visSig === visSig &&
    cached.hasFocus === hasFocus
  ) {
    return cached.ranges;
  }

  activeFacetReads.add(view);

  const results: HiddenReplacementRange[] = [];
  const seen = new Set<string>();
  const doc = state.doc;

  try {
    const providers = state.facet(EditorView.decorations);
    for (const src of providers) {
      let set: DecorationSet | undefined;
      try {
        set = typeof src === "function" ? src(view) : src;
      } catch {
        continue;
      }
      if (!set || typeof set.between !== "function") continue;

      for (const { from: visFrom, to: visTo } of view.visibleRanges) {
        set.between(visFrom, visTo, (a, b, val) => {
          if (a >= b || !val.point) return;
          const spec = val.spec as { widget?: unknown; block?: boolean } | undefined;
          if (spec?.block) return;

          const key = `${a}:${b}`;
          if (seen.has(key)) return;
          seen.add(key);

          // Allow long line-prefix replacements (e.g. deep blockquote chains) while skipping giant folds
          if (b - a > MAX_HIDDEN_REPLACEMENT_LEN) return;
          results.push({
            from: a,
            to: b,
            text: doc.sliceString(a, b),
            hasWidget: Boolean(spec?.widget),
          });
        });
      }
    }
  } finally {
    activeFacetReads.delete(view);
  }

  results.sort((x, y) => x.from - y.from || x.to - y.to);
  scanCache.set(view, { state, visSig, hasFocus, ranges: results });
  if (!pendingCacheClear.has(view)) {
    pendingCacheClear.add(view);
    queueMicrotask(() => {
      pendingCacheClear.delete(view);
      scanCache.delete(view);
    });
  }
  return results;
}

const INLINE_SYNTAX_DELIM_RE = /^(\*\*|\*|__|_|`+|~~|==)$/;
const BLOCK_FENCE_OR_HR_RE =
  /^\s*(?:>\s*)*(?:(?:`{3,}|~{3,})|(?:\*{3,}|-{3,}|_{3,})\s*$)/;

function classifyGhostSyntax(text: string): string {
  if (text.startsWith("`")) {
    return "ul-ghost-syntax ul-ghost-code cm-formatting cm-formatting-code";
  }
  if (text === "**" || text === "__") {
    return "ul-ghost-syntax ul-ghost-strong cm-formatting cm-formatting-strong";
  }
  if (text === "*" || text === "_") {
    return "ul-ghost-syntax ul-ghost-em cm-formatting cm-formatting-em";
  }
  if (text === "~~") {
    return "ul-ghost-syntax ul-ghost-strike cm-formatting cm-formatting-strikethrough";
  }
  if (text === "==") {
    return "ul-ghost-syntax ul-ghost-highlight cm-formatting cm-formatting-highlight";
  }
  return "ul-ghost-syntax cm-formatting";
}

class GhostSyntaxWidget extends WidgetType {
  constructor(
    readonly text: string,
    readonly className: string,
    readonly isOpener: boolean,
  ) {
    super();
  }

  override eq(other: GhostSyntaxWidget): boolean {
    return (
      this.text === other.text &&
      this.className === other.className &&
      this.isOpener === other.isOpener
    );
  }

  override toDOM(view: EditorView): HTMLElement {
    const span = view.dom.ownerDocument.createElement("span");
    span.className = this.className;
    // Zero-width U+2060 Word Joiner keeps opening delimiters attached to the following word
    // and closing delimiters attached to the preceding word, matching real inline wrapping!
    span.textContent = this.isOpener ? `${this.text}\u2060` : `\u2060${this.text}`;
    span.setAttribute("aria-hidden", "true");
    return span;
  }

  override ignoreEvent(): boolean {
    // Allow clicks on ghost syntax markers to pass naturally into CM6 hit-testing
    return false;
  }
}

interface PendingWidget {
  pos: number;
  side: number;
  deco: Decoration;
}

/**
 * Zero-Jump Live Preview for inline Markdown syntax (`**`, `*`, `__`, `_`, `` ` ``, `~~`, `==`):
 *
 * Whenever a Live Preview host hides an inline delimiter via `Decoration.replace({})`,
 * this extension renders a muted ghost widget with the exact same glyph width & font metrics.
 * The instant the cursor enters the span and the host reveals the real delimiter, our ghost
 * widget vanishes in the exact same CM6 transaction (Frame 0) -> 0.0px horizontal shift,
 * zero line-wrap reflow, while preserving all Live Preview tables, callouts, images & diagrams!
 */
export function zeroJumpInlineSyntaxExtension(
  config: HangingOutdentConfig,
): Extension {
  if (!config.enabled || !config.zeroJumpInlineSyntax) return [];

  interface CacheEntry {
    doc: EditorView["state"]["doc"];
    sig: string;
    decos: DecorationSet;
  }
  const cache = new WeakMap<EditorView, CacheEntry>();

  const buildForView = (view: EditorView): DecorationSet => {
    if (isReadingDecorationsFacet(view)) return Decoration.none;
    if (!view.dom.isConnected || isNestedSubEditor(view)) return Decoration.none;

    const hidden = collectHiddenInlineReplacements(view);
    if (hidden.length === 0) {
      cache.delete(view);
      return Decoration.none;
    }

    const doc = view.state.doc;
    // Fast signature check to reuse DecorationSet across no-op redraws
    let sig = "";
    for (let i = 0; i < hidden.length; i++) {
      const h = hidden[i]!;
      if (h.hasWidget) continue;
      sig += `${h.from}:${h.to}:${h.text}|`;
    }
    const prev = cache.get(view);
    if (prev && prev.doc === doc && prev.sig === sig) return prev.decos;

    const pending: PendingWidget[] = [];
    let currentLineNum = -1;
    const openCounts = new Map<string, number>();

    for (const item of hidden) {
      if (item.hasWidget) continue;
      if (!INLINE_SYNTAX_DELIM_RE.test(item.text)) continue;

      const line = doc.lineAt(item.from);
      if (BLOCK_FENCE_OR_HR_RE.test(line.text)) {
        continue;
      }

      if (line.number !== currentLineNum) {
        currentLineNum = line.number;
        openCounts.clear();
      }

      const count = openCounts.get(item.text) ?? 0;
      const isOpener = count % 2 === 0;
      openCounts.set(item.text, count + 1);

      const pos = isOpener ? item.from : item.to;
      const side = isOpener ? -1 : 1;
      const cls = classifyGhostSyntax(item.text);

      pending.push({
        pos,
        side,
        deco: Decoration.widget({
          widget: new GhostSyntaxWidget(item.text, cls, isOpener),
          side,
        }),
      });
    }

    if (pending.length === 0) {
      cache.set(view, { doc, sig, decos: Decoration.none });
      return Decoration.none;
    }

    pending.sort((a, b) => a.pos - b.pos || a.side - b.side);

    const builder = new RangeSetBuilder<Decoration>();
    for (const entry of pending) {
      builder.add(entry.pos, entry.pos, entry.deco);
    }
    const decos = builder.finish();
    cache.set(view, { doc, sig, decos });
    return decos;
  };

  // Run at lowest precedence inside CM6's Phase 2 decoration collection (after all
  // ViewPlugins including Obsidian Live Preview have finished updating, before DOM paint!)
  return Prec.lowest(EditorView.decorations.of(buildForView));
}
