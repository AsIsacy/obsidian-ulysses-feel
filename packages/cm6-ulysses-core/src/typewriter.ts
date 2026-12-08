import { Extension } from "@codemirror/state";
import { EditorView, ViewPlugin, ViewUpdate } from "@codemirror/view";
import { cursorLineDown, cursorLineUp } from "@codemirror/commands";
import type { TypewriterConfig, TypewriterScrollMode } from "./types.js";
import { isNestedSubEditor } from "./dom-guards.js";

/**
 * Compute perceptual typewriter scroll animation duration:
 *   duration = factorMs * sqrt(|deltaY|)
 * Using a square-root distance curve (default 15ms * sqrt(|deltaY|)) keeps short
 * line steps snappy while smoothing larger vertical jumps.
 */
export function computeSqrtScrollDurationMs(
  deltaY: number,
  factorMs = 15,
  maxDurationMs = 650,
): number {
  const absDelta = Math.abs(deltaY);
  if (absDelta < 0.5) return 0;
  return Math.min(maxDurationMs, factorMs * Math.sqrt(absDelta));
}

/**
 * Snap scroll coordinate to physical backing-store pixels to prevent subpixel blur.
 */
export function snapToDevicePixel(value: number, dpr = 1): number {
  const scale = dpr > 0 ? dpr : 1;
  return Math.round(value * scale) / scale;
}

/**
 * Compute target scrollTop for a caret baseline Y (in document/content coordinates).
 * Returns null if no scrolling is needed (e.g. already inside variable comfort band).
 */
export function computeTypewriterTargetScrollTop(params: {
  mode: TypewriterScrollMode;
  currentScrollTop: number;
  viewportHeight: number;
  caretBaselineDocY: number;
  variableBandTop: number;
  variableBandBottom: number;
  fixedFractions: { top: number; middle: number; bottom: number };
  dpr?: number;
}): number | null {
  const {
    mode,
    currentScrollTop,
    viewportHeight,
    caretBaselineDocY,
    variableBandTop,
    variableBandBottom,
    fixedFractions,
    dpr = 1,
  } = params;

  if (mode === "off" || viewportHeight <= 0) return null;

  let rawTarget: number | null = null;

  if (mode === "variable") {
    // Caret Y relative to visible viewport top
    const relY = caretBaselineDocY - currentScrollTop;
    const topLimit = viewportHeight * variableBandTop;
    const bottomLimit = viewportHeight * variableBandBottom;

    if (relY < topLimit) {
      rawTarget = caretBaselineDocY - topLimit;
    } else if (relY > bottomLimit) {
      rawTarget = caretBaselineDocY - bottomLimit;
    } else {
      return null;
    }
  } else {
    const fraction =
      mode === "top"
        ? fixedFractions.top
        : mode === "bottom"
          ? fixedFractions.bottom
          : fixedFractions.middle;
    rawTarget = caretBaselineDocY - viewportHeight * fraction;
  }

  const clamped = Math.max(0, rawTarget);
  return snapToDevicePixel(clamped, dpr);
}

/** Smooth cubic ease-in-ease-out curve for typewriter scroll transitions */
function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function isFixedMode(mode: TypewriterScrollMode): boolean {
  return mode === "top" || mode === "middle" || mode === "bottom";
}

function getEditorWindow(view: EditorView): Window {
  const viewWithWin = view as EditorView & { win?: Window };
  return viewWithWin.win ?? view.dom.ownerDocument.defaultView ?? window;
}

function clampFraction(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

export function typewriterExtension(config: TypewriterConfig): Extension {
  if (!config.enabled || config.mode === "off") return [];

  let topFraction = clampFraction(config.variableTopMargin);
  let bottomFraction = clampFraction(Math.max(0.55, 1 - config.variableBandBottom + 0.1));
  if (isFixedMode(config.mode)) {
    const frac =
      config.mode === "top"
        ? config.fixedFractions.top
        : config.mode === "bottom"
          ? config.fixedFractions.bottom
          : config.fixedFractions.middle;
    topFraction = clampFraction(frac);
    bottomFraction = clampFraction(1 - topFraction);
  }

  const topVh = Math.round(topFraction * 1000) / 10;
  const bottomVh = Math.round(bottomFraction * 1000) / 10;
  const measuredHeights = new WeakMap<EditorView, number>();

  const overscrollAttrs = config.overscrollPadding
    ? EditorView.editorAttributes.of((view) => {
        if (isNestedSubEditor(view)) return null;
        const measuredHeight = measuredHeights.get(view);
        if (measuredHeight && measuredHeight > 0) {
          const topPx = Math.round(measuredHeight * topFraction);
          const bottomPx = Math.round(measuredHeight * bottomFraction);
          return {
            class: "ul-typewriter-overscroll-top ul-typewriter-overscroll-bottom",
            style: `--ul-overscroll-top: ${topPx}px; --ul-overscroll-bottom: ${bottomPx}px`,
          };
        }
        return {
          class: "ul-typewriter-overscroll-top ul-typewriter-overscroll-bottom",
          style: `--ul-overscroll-top: ${topVh}vh; --ul-overscroll-bottom: ${bottomVh}vh`,
        };
      })
    : [];

  const plugin = ViewPlugin.fromClass(
    class TypewriterController {
      private rafId: number | null = null;
      private isPointerDown = false;
      private wheelAccum = 0;
      private pendingWheelReset: number | null = null;
      private scrollAnimStart = 0;
      private scrollAnimDuration = 0;
      private scrollAnimFrom = 0;
      private scrollAnimTo = 0;
      private boundWin: Window;
      private resizeObserver: ResizeObserver | null = null;
      private lastMeasuredHeight = 0;

      private readonly onPointerDown = () => {
        this.syncWindow();
        this.isPointerDown = true;
        this.cancelAnimation();
      };

      private readonly onPointerUp = () => {
        this.isPointerDown = false;
      };

      private readonly onWheel = (event: WheelEvent) => {
        if (!config.enabled || config.mode === "off") return;
        if (isNestedSubEditor(this.view)) return;
        const win = this.syncWindow();
        this.cancelAnimation();

        // In Fixed modes, wheel scrolling moves the caret up/down line-by-line
        // instead of fighting the vertical focal anchor.
        if (config.wheelMovesCaretInFixed && isFixedMode(config.mode)) {
          const lineStepPx = Math.max(18, this.view.defaultLineHeight || 24);
          const deltaScale =
            event.deltaMode === 1
              ? lineStepPx
              : event.deltaMode === 2
                ? Math.max(lineStepPx, this.view.scrollDOM.clientHeight)
                : 1;
          const deltaY = event.deltaY * deltaScale;
          const deltaX = event.deltaX * deltaScale;

          if (Math.abs(deltaY) < 0.5) return;
          // Ignore pinch-zoom or horizontal scroll
          if (event.ctrlKey || Math.abs(deltaX) > Math.abs(deltaY)) return;

          event.preventDefault();
          this.wheelAccum += deltaY;

          const steps = Math.trunc(this.wheelAccum / lineStepPx);
          if (steps !== 0) {
            this.wheelAccum -= steps * lineStepPx;
            const count = Math.min(Math.abs(steps), 5);
            const cmd = steps > 0 ? cursorLineDown : cursorLineUp;
            for (let i = 0; i < count; i++) {
              cmd(this.view);
            }
          }

          if (this.pendingWheelReset !== null) {
            win.clearTimeout(this.pendingWheelReset);
          }
          this.pendingWheelReset = win.setTimeout(() => {
            this.wheelAccum = 0;
            this.pendingWheelReset = null;
          }, 160);
        }
      };

      constructor(private readonly view: EditorView) {
        this.boundWin = getEditorWindow(this.view);
        this.view.dom.addEventListener("pointerdown", this.onPointerDown, { passive: true });
        this.boundWin.addEventListener("pointerup", this.onPointerUp, { passive: true });
        this.boundWin.addEventListener("pointercancel", this.onPointerUp, { passive: true });
        this.view.scrollDOM.addEventListener("wheel", this.onWheel, { passive: false });

        if (config.overscrollPadding && !isNestedSubEditor(this.view)) {
          this.scheduleOverscrollMeasure();
          const ResizeObserverCtor =
            (this.boundWin as Window & { ResizeObserver?: typeof ResizeObserver })
              .ResizeObserver ??
            (typeof ResizeObserver !== "undefined" ? ResizeObserver : undefined);
          if (ResizeObserverCtor) {
            this.resizeObserver = new ResizeObserverCtor(() => {
              this.scheduleOverscrollMeasure();
            });
            this.resizeObserver.observe(this.view.scrollDOM);
          }
        }
      }

      private syncWindow(): Window {
        const nextWin = getEditorWindow(this.view);
        if (nextWin !== this.boundWin) {
          this.cancelAnimation();
          if (this.pendingWheelReset !== null) {
            this.boundWin.clearTimeout(this.pendingWheelReset);
            this.pendingWheelReset = null;
          }
          this.boundWin.removeEventListener("pointerup", this.onPointerUp);
          this.boundWin.removeEventListener("pointercancel", this.onPointerUp);
          this.boundWin = nextWin;
          this.boundWin.addEventListener("pointerup", this.onPointerUp, { passive: true });
          this.boundWin.addEventListener("pointercancel", this.onPointerUp, { passive: true });
        }
        return this.boundWin;
      }

      private scheduleOverscrollMeasure() {
        if (!config.overscrollPadding || isNestedSubEditor(this.view)) return;
        this.view.requestMeasure({
          key: "ul-typewriter-overscroll",
          read: (view) => {
            if (isNestedSubEditor(view)) return 0;
            return view.scrollDOM.clientHeight;
          },
          write: (height, view) => {
            if (!height || height <= 0) return;
            measuredHeights.set(view, height);
            const topPx = Math.round(height * topFraction);
            const bottomPx = Math.round(height * bottomFraction);
            const topVal = `${topPx}px`;
            const bottomVal = `${bottomPx}px`;
            if (
              this.lastMeasuredHeight === height &&
              view.dom.style.getPropertyValue("--ul-overscroll-top") === topVal &&
              view.dom.style.getPropertyValue("--ul-overscroll-bottom") === bottomVal
            ) {
              return;
            }
            this.lastMeasuredHeight = height;
            view.dom.style.setProperty("--ul-overscroll-top", topVal);
            view.dom.style.setProperty("--ul-overscroll-bottom", bottomVal);
          },
        });
      }

      update(update: ViewUpdate) {
        if (isNestedSubEditor(this.view)) return;
        this.syncWindow();

        if (update.geometryChanged && config.overscrollPadding) {
          this.scheduleOverscrollMeasure();
        }

        if (!update.selectionSet && !update.docChanged) return;
        // Do not yank viewport while user is dragging mouse to select text
        if (this.isPointerDown) return;
        // Skip during IME composition commit churn if selection didn't move
        if (this.view.composing && !update.selectionSet) return;

        // Only scroll the active focused editor
        if (!this.view.hasFocus) return;

        // Avoid fighting non-user programmatic state refreshes
        const isUserOrEdit =
          update.docChanged ||
          update.transactions.some(
            (tr) =>
              tr.isUserEvent("select") ||
              tr.isUserEvent("input") ||
              tr.isUserEvent("delete") ||
              tr.isUserEvent("undo") ||
              tr.isUserEvent("redo") ||
              tr.isUserEvent("move"),
          );

        if (!isUserOrEdit) return;

        this.scheduleCenterCaret();
      }

      private scheduleCenterCaret() {
        this.view.requestMeasure({
          key: "ul-typewriter-scroll",
          read: (view) => {
            const head = view.state.selection.main.head;
            const scroller = view.scrollDOM;
            const viewportHeight = scroller.clientHeight;
            if (viewportHeight <= 0) return null;

            const coords = view.coordsAtPos(head);
            if (!coords) return null;

            const scrollerRect = scroller.getBoundingClientRect();
            const currentScrollTop = scroller.scrollTop;
            // Caret baseline in scrollDOM content coordinates
            const caretBaselineDocY =
              coords.bottom - scrollerRect.top + currentScrollTop;

            const targetScrollTop = computeTypewriterTargetScrollTop({
              mode: config.mode,
              currentScrollTop,
              viewportHeight,
              caretBaselineDocY,
              variableBandTop: config.variableBandTop,
              variableBandBottom: config.variableBandBottom,
              fixedFractions: config.fixedFractions,
              dpr: getEditorWindow(view).devicePixelRatio || 1,
            });

            if (targetScrollTop === null) return null;
            const maxScrollTop = Math.max(0, scroller.scrollHeight - viewportHeight);
            const clampedTarget = Math.min(maxScrollTop, Math.max(0, targetScrollTop));
            const deltaY = clampedTarget - currentScrollTop;
            if (Math.abs(deltaY) < 1) return null;

            return { currentScrollTop, targetScrollTop: clampedTarget, deltaY };
          },
          write: (measure, view) => {
            if (!measure) return;
            const { currentScrollTop, targetScrollTop, deltaY } = measure;

            if (!config.animate) {
              this.cancelAnimation();
              view.scrollDOM.scrollTop = targetScrollTop;
              return;
            }

            const duration = computeSqrtScrollDurationMs(
              deltaY,
              config.sqrtDurationFactorMs,
              config.maxDurationMs,
            );
            if (duration <= 4) {
              this.cancelAnimation();
              view.scrollDOM.scrollTop = targetScrollTop;
              return;
            }

            this.startAnimation(currentScrollTop, targetScrollTop, duration);
          },
        });
      }

      private startAnimation(from: number, to: number, duration: number) {
        const win = this.syncWindow();
        this.cancelAnimation();
        this.scrollAnimFrom = from;
        this.scrollAnimTo = to;
        this.scrollAnimDuration = duration;
        this.scrollAnimStart = (win.performance ?? performance).now();

        const step = (now: number) => {
          const elapsed = Math.max(0, now - this.scrollAnimStart);
          const progress = Math.min(1, elapsed / this.scrollAnimDuration);
          const eased = easeInOutCubic(progress);
          const next =
            this.scrollAnimFrom + (this.scrollAnimTo - this.scrollAnimFrom) * eased;
          const snapped = snapToDevicePixel(next, win.devicePixelRatio || 1);
          this.view.scrollDOM.scrollTop = snapped;

          if (progress < 1) {
            this.rafId = win.requestAnimationFrame(step);
          } else {
            this.rafId = null;
          }
        };

        this.rafId = win.requestAnimationFrame(step);
      }

      private cancelAnimation() {
        if (this.rafId !== null) {
          this.boundWin.cancelAnimationFrame(this.rafId);
          this.rafId = null;
        }
      }

      destroy() {
        this.cancelAnimation();
        if (this.pendingWheelReset !== null) {
          this.boundWin.clearTimeout(this.pendingWheelReset);
          this.pendingWheelReset = null;
        }
        if (this.resizeObserver) {
          this.resizeObserver.disconnect();
          this.resizeObserver = null;
        }
        measuredHeights.delete(this.view);
        this.view.dom.removeEventListener("pointerdown", this.onPointerDown);
        this.boundWin.removeEventListener("pointerup", this.onPointerUp);
        this.boundWin.removeEventListener("pointercancel", this.onPointerUp);
        this.view.scrollDOM.removeEventListener("wheel", this.onWheel);
      }
    },
  );

  return [overscrollAttrs, plugin];
}
