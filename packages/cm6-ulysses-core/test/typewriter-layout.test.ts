// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { JSDOM } from "jsdom";
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  DEFAULT_ULYSSES_CONFIG,
  baselineHighlightExtension,
  createUlyssesExtension,
  mergeUlyssesConfig,
  typewriterExtension,
} from "../src/index.js";

function flushMeasures(view: EditorView) {
  (view as EditorView & { measure: (force?: boolean) => void }).measure(true);
}

function mockScrollMetrics(
  view: EditorView,
  opts: { clientHeight: number; scrollHeight?: number; caretBottom?: number },
) {
  const { clientHeight, scrollHeight = 4000, caretBottom = 1200 } = opts;
  Object.defineProperty(view.scrollDOM, "clientHeight", {
    configurable: true,
    get: () => clientHeight,
  });
  Object.defineProperty(view.scrollDOM, "scrollHeight", {
    configurable: true,
    get: () => scrollHeight,
  });
  view.scrollDOM.getBoundingClientRect = () =>
    ({
      top: 0,
      left: 0,
      bottom: clientHeight,
      right: 800,
      width: 800,
      height: clientHeight,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
  vi.spyOn(view, "coordsAtPos").mockReturnValue({
    top: caretBottom - 20,
    bottom: caretBottom,
    left: 10,
    right: 12,
  });
}

describe("Typewriter pop-out window, wheel deltaMode, programmatic selection, and overscroll", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("clears pointer-down lock via the pop-out window's pointerup listener and uses its rAF", () => {
    const popoutDom = new JSDOM("<!doctype html><html><body></body></html>", {
      pretendToBeVisual: true,
    });
    const popoutWin = popoutDom.window as unknown as Window;
    const parent = popoutDom.window.document.createElement("div");
    popoutDom.window.document.body.appendChild(parent);

    const rafCallbacks: FrameRequestCallback[] = [];
    const popoutRaf = vi.fn((cb: FrameRequestCallback) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    const popoutCancelRaf = vi.fn();
    popoutWin.requestAnimationFrame = popoutRaf;
    popoutWin.cancelAnimationFrame = popoutCancelRaf;

    const mainRafSpy = vi.spyOn(window, "requestAnimationFrame");

    const state = EditorState.create({
      doc: "line 1\nline 2\nline 3\nline 4",
      selection: EditorSelection.cursor(0),
      extensions: [
        typewriterExtension({
          ...DEFAULT_ULYSSES_CONFIG.typewriter,
          enabled: true,
          mode: "middle",
          animate: true,
          overscrollPadding: false,
        }),
      ],
    });
    const view = new EditorView({ state, parent });
    Object.defineProperty(view, "hasFocus", { configurable: true, get: () => true });
    mockScrollMetrics(view, { clientHeight: 600, scrollHeight: 4000, caretBottom: 900 });
    flushMeasures(view);

    // Pointer down inside the pop-out editor locks scrolling
    view.dom.dispatchEvent(new popoutWin.Event("pointerdown", { bubbles: true }));
    view.dispatch({
      selection: EditorSelection.cursor(7),
      userEvent: "select",
    });
    popoutRaf.mockClear();
    rafCallbacks.length = 0;
    flushMeasures(view);
    expect(popoutRaf).not.toHaveBeenCalled();
    expect(view.scrollDOM.scrollTop).toBe(0);

    // Main window pointerup must NOT clear the pop-out editor's pointer lock
    window.dispatchEvent(new Event("pointerup"));
    view.dispatch({
      selection: EditorSelection.cursor(10),
      userEvent: "select",
    });
    popoutRaf.mockClear();
    rafCallbacks.length = 0;
    flushMeasures(view);
    expect(popoutRaf).not.toHaveBeenCalled();
    expect(view.scrollDOM.scrollTop).toBe(0);

    // Pointer up on the pop-out window clears isPointerDown cleanly
    popoutWin.dispatchEvent(new popoutWin.Event("pointerup"));

    view.dispatch({
      selection: EditorSelection.cursor(14),
      userEvent: "select",
    });
    popoutRaf.mockClear();
    mainRafSpy.mockClear();
    rafCallbacks.length = 0;
    flushMeasures(view);

    expect(popoutRaf).toHaveBeenCalledTimes(1);
    expect(mainRafSpy).not.toHaveBeenCalled();

    // Step animation to completion and verify scrollTop reaches target (900 - 300 = 600)
    const finalTime = (popoutWin.performance?.now() ?? performance.now()) + 10_000;
    rafCallbacks[0]?.(finalTime);
    expect(view.scrollDOM.scrollTop).toBe(600);

    view.destroy();
    popoutDom.window.close();
  });

  it("normalizes WheelEvent deltaMode=1 (DOM_DELTA_LINE) and deltaMode=2 (DOM_DELTA_PAGE) in fixed mode", () => {
    const parent = document.createElement("div");
    document.body.appendChild(parent);

    const doc = Array.from({ length: 12 }, (_, i) => `Line ${i + 1}`).join("\n");
    const state = EditorState.create({
      doc,
      selection: EditorSelection.cursor(0),
      extensions: [
        typewriterExtension({
          ...DEFAULT_ULYSSES_CONFIG.typewriter,
          enabled: true,
          mode: "middle",
          animate: false,
          wheelMovesCaretInFixed: true,
          overscrollPadding: false,
        }),
      ],
    });
    const view = new EditorView({ state, parent });

    // jsdom has no layout geometry for moveVertically, so simulate logical line movement
    vi.spyOn(view, "moveVertically").mockImplementation((start, forward) => {
      const curLine = view.state.doc.lineAt(start.head);
      const nextNum = forward
        ? Math.min(view.state.doc.lines, curLine.number + 1)
        : Math.max(1, curLine.number - 1);
      return EditorSelection.cursor(view.state.doc.line(nextNum).from);
    });

    // DOM_DELTA_LINE (deltaMode: 1) with deltaY: 1 must move cursor 1 line down (not 0)
    // and trigger typewriter scroll because cursorLineDown emits userEvent: "select"
    Object.defineProperty(view, "hasFocus", { configurable: true, get: () => true });
    mockScrollMetrics(view, { clientHeight: 480, scrollHeight: 2000, caretBottom: 600 });
    const lineWheel = new WheelEvent("wheel", {
      deltaY: 1,
      deltaMode: 1,
      cancelable: true,
    });
    view.scrollDOM.dispatchEvent(lineWheel);
    expect(lineWheel.defaultPrevented).toBe(true);
    expect(view.state.doc.lineAt(view.state.selection.main.head).number).toBe(2);

    // DOM_DELTA_PAGE (deltaMode: 2) with deltaY: 1 moves up to the 5-line per-event cap
    const pageWheel = new WheelEvent("wheel", {
      deltaY: 1,
      deltaMode: 2,
      cancelable: true,
    });
    view.scrollDOM.dispatchEvent(pageWheel);
    expect(pageWheel.defaultPrevented).toBe(true);
    expect(view.state.doc.lineAt(view.state.selection.main.head).number).toBe(7);

    // Verify wheel-triggered cursorLineDown scrolled the viewport in fixed mode
    const origGetClientRects = Range.prototype.getClientRects;
    const origGetBoundingClientRect = Range.prototype.getBoundingClientRect;
    Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList;
    Range.prototype.getBoundingClientRect = () =>
      ({ top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    try {
      flushMeasures(view);
      expect(view.scrollDOM.scrollTop).toBe(360);
    } finally {
      Range.prototype.getClientRects = origGetClientRects;
      Range.prototype.getBoundingClientRect = origGetBoundingClientRect;
    }

    view.destroy();
    parent.remove();
  });

  it("ignores programmatic selection dispatches without userEvent, while scrolling for userEvent='select'", () => {
    const parent = document.createElement("div");
    document.body.appendChild(parent);

    const state = EditorState.create({
      doc: "alpha\nbeta\ngamma",
      selection: EditorSelection.cursor(0),
      extensions: [
        typewriterExtension({
          ...DEFAULT_ULYSSES_CONFIG.typewriter,
          enabled: true,
          mode: "middle",
          animate: false,
          overscrollPadding: false,
        }),
      ],
    });
    const view = new EditorView({ state, parent });
    Object.defineProperty(view, "hasFocus", { configurable: true, get: () => true });
    mockScrollMetrics(view, { clientHeight: 600, scrollHeight: 4000, caretBottom: 900 });

    // Programmatic selection refresh without userEvent must NOT scroll
    view.dispatch({ selection: EditorSelection.cursor(6) });
    flushMeasures(view);
    expect(view.scrollDOM.scrollTop).toBe(0);

    // Explicit user selection MUST scroll to center (900 - 300 = 600)
    view.dispatch({ selection: EditorSelection.cursor(11), userEvent: "select" });
    flushMeasures(view);
    expect(view.scrollDOM.scrollTop).toBe(600);

    view.destroy();
    parent.remove();
  });

  it("computes container-relative pixel overscroll from scrollDOM.clientHeight and cleans up ResizeObserver", () => {
    const observers: Array<{
      cb: ResizeObserverCallback;
      targets: Element[];
      disconnect: ReturnType<typeof vi.fn>;
    }> = [];

    class MockResizeObserver implements ResizeObserver {
      private readonly entry: (typeof observers)[number];
      constructor(cb: ResizeObserverCallback) {
        this.entry = { cb, targets: [], disconnect: vi.fn() };
        observers.push(this.entry);
      }
      observe = (target: Element) => {
        this.entry.targets.push(target);
      };
      unobserve = vi.fn();
      disconnect = () => {
        this.entry.disconnect();
      };
    }

    const origResizeObserver = globalThis.ResizeObserver;
    globalThis.ResizeObserver = MockResizeObserver;

    try {
      const parent = document.createElement("div");
      document.body.appendChild(parent);

      let paneHeight = 400;
      const state = EditorState.create({
        doc: "Split pane document",
        selection: EditorSelection.cursor(0),
        extensions: [
          typewriterExtension({
            ...DEFAULT_ULYSSES_CONFIG.typewriter,
            enabled: true,
            mode: "middle",
            overscrollPadding: true,
          }),
        ],
      });
      const view = new EditorView({ state, parent });
      Object.defineProperty(view.scrollDOM, "clientHeight", {
        configurable: true,
        get: () => paneHeight,
      });

      const scrollerObservers = observers.filter((o) =>
        o.targets.includes(view.scrollDOM),
      );
      expect(scrollerObservers.length).toBeGreaterThanOrEqual(1);

      flushMeasures(view);
      expect(view.dom.style.getPropertyValue("--ul-overscroll-top")).toBe("200px");
      expect(view.dom.style.getPropertyValue("--ul-overscroll-bottom")).toBe("200px");

      // Simulate horizontal split shrinking pane height to 280px
      paneHeight = 280;
      for (const obs of scrollerObservers) {
        obs.cb([], {} as ResizeObserver);
      }
      flushMeasures(view);
      expect(view.dom.style.getPropertyValue("--ul-overscroll-top")).toBe("140px");
      expect(view.dom.style.getPropertyValue("--ul-overscroll-bottom")).toBe("140px");

      view.destroy();
      for (const obs of scrollerObservers) {
        expect(obs.disconnect).toHaveBeenCalledTimes(1);
      }
      parent.remove();
    } finally {
      globalThis.ResizeObserver = origResizeObserver;
    }
  });
});

describe("Config deep-merge and boundary clamping", () => {
  it("preserves previously configured fixedFractions anchors on partial reconfigureEffect", () => {
    const bundle = createUlyssesExtension({
      typewriter: {
        fixedFractions: { top: 0.2, middle: 0.45, bottom: 0.8 },
      },
    });

    bundle.reconfigureEffect({
      typewriter: {
        fixedFractions: { top: 0.25 },
      },
    });

    expect(bundle.getConfig().typewriter.fixedFractions).toEqual({
      top: 0.25,
      middle: 0.45,
      bottom: 0.8,
    });
  });

  it("clamps invalid numeric config boundaries in mergeUlyssesConfig", () => {
    const clamped = mergeUlyssesConfig({
      baselineHighlight: { heightDivisor: 0 },
      typewriter: {
        variableBandTop: 0.8,
        variableBandBottom: 0.2,
        sqrtDurationFactorMs: -10,
        maxDurationMs: -50,
      },
      hangingOutdent: { outdentWidthCh: -4 },
      focusMode: { unfocusedOpacity: 2.5 },
    });

    expect(clamped.baselineHighlight.heightDivisor).toBe(1);
    expect(clamped.typewriter.variableBandTop).toBe(0.8);
    expect(clamped.typewriter.variableBandBottom).toBeCloseTo(0.85, 6);
    expect(clamped.typewriter.sqrtDurationFactorMs).toBe(0);
    expect(clamped.typewriter.maxDurationMs).toBe(0);
    expect(clamped.hangingOutdent.outdentWidthCh).toBe(0);
    expect(clamped.focusMode.unfocusedOpacity).toBe(1);

    const lowClamp = mergeUlyssesConfig({
      typewriter: { variableBandTop: -1, variableBandBottom: -1 },
      focusMode: { unfocusedOpacity: -0.5 },
    });
    expect(lowClamp.typewriter.variableBandTop).toBe(0.05);
    expect(lowClamp.typewriter.variableBandBottom).toBeCloseTo(0.1, 6);
    expect(lowClamp.focusMode.unfocusedOpacity).toBe(0);
  });

  it("guards baselineHighlightExtension against heightDivisor <= 0 even when invoked directly", () => {
    const parent = document.createElement("div");
    document.body.appendChild(parent);

    const state = EditorState.create({
      doc: "Hello world",
      selection: EditorSelection.cursor(0),
      extensions: [
        baselineHighlightExtension({
          ...DEFAULT_ULYSSES_CONFIG.baselineHighlight,
          enabled: true,
          heightDivisor: 0,
          fadeOnBlur: false,
        }),
      ],
    });
    const view = new EditorView({ state, parent });
    mockScrollMetrics(view, { clientHeight: 400, scrollHeight: 400, caretBottom: 24 });
    flushMeasures(view);

    const pill = view.scrollDOM.querySelector(".ul-baseline-highlight") as HTMLElement | null;
    expect(pill).not.toBeNull();
    const heightPx = parseFloat(pill!.style.height);
    expect(Number.isFinite(heightPx)).toBe(true);
    expect(heightPx).toBeGreaterThanOrEqual(2);
    expect(heightPx).toBeLessThanOrEqual(32);

    view.destroy();
    parent.remove();
  });
});
