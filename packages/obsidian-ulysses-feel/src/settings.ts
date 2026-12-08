import {
  App,
  PluginSettingTab,
  type SettingDefinitionItem,
} from "obsidian";
import type {
  FocusModeKind,
  TypewriterScrollMode,
} from "@writer/cm6-ulysses-core";
import type UlyssesFeelPlugin from "./main.js";
import { t } from "./i18n.js";

export interface UlyssesFeelSettings {
  // Typewriter scrolling
  typewriterEnabled: boolean;
  typewriterMode: TypewriterScrollMode;
  typewriterBandTop: number;
  typewriterBandBottom: number;
  typewriterVariableTopMargin: number;
  typewriterAnimate: boolean;
  typewriterSqrtFactorMs: number;
  typewriterOverscrollPadding: boolean;
  typewriterWheelMovesCaretInFixed: boolean;

  // Baseline capsule highlight
  baselineHighlightEnabled: boolean;

  // Focus mode
  focusMode: FocusModeKind;
  focusUnfocusedOpacity: number;
  focusDesaturate: boolean;

  // Ghost auto-pairing
  ghostAutoPairEnabled: boolean;
  ghostIsolateUndo: boolean;

  // Smart Keyboard Ergonomics
  contextAwareTab: boolean;
  smartListContinuation: boolean;
  autoRenumberOrderedLists: boolean;
  smartHome: boolean;
  protectPotentialMarkup: boolean;

  // Hanging Outdent & Optical Typography
  hangingOutdentEnabled: boolean;
  outdentWidthCh: number;
  showInactiveHeadingMarkers: boolean;
  mutedSyntax: boolean;
  zeroJumpInlineSyntax: boolean;

  typographyEnabled: boolean;
  measureCh: number;
  proseLineHeight: number;
  codeLineHeight: number;
  normalizeXHeight: boolean;
  ulyssesHeadingScale: boolean;
  cjkOpticalSpacing: boolean;
  dimInactivePanes: boolean;
  inactivePaneOpacity: number;

  // Standalone Ulysses Canvas (Zero-dependency Chrome & Scrollbar Hygiene)
  hideInlineTitle: boolean;
  hideScrollbars: boolean;
  hideRibbonWhenCollapsed: boolean;
  distractionFreeCanvas: boolean;

  // Titleless Sheets & Sheet List (Ulysses Sheet workflow)
  autoTitleUntitledSheets: boolean;
  autoTitleDebounceMs: number;
  autoTitleMaxLength: number;
  sheetListPreviewLines: number;

  // UI
  showStatusBar: boolean;
}

export const DEFAULT_SETTINGS: UlyssesFeelSettings = {
  typewriterEnabled: true,
  typewriterMode: "variable",
  typewriterBandTop: 0.25,
  typewriterBandBottom: 0.55,
  typewriterVariableTopMargin: 0.33,
  typewriterAnimate: true,
  typewriterSqrtFactorMs: 15,
  typewriterOverscrollPadding: true,
  typewriterWheelMovesCaretInFixed: true,

  baselineHighlightEnabled: true,

  focusMode: "off",
  focusUnfocusedOpacity: 0.2,
  focusDesaturate: true,

  ghostAutoPairEnabled: true,
  ghostIsolateUndo: true,

  contextAwareTab: true,
  smartListContinuation: true,
  autoRenumberOrderedLists: true,
  smartHome: true,
  protectPotentialMarkup: true,

  hangingOutdentEnabled: true,
  outdentWidthCh: 8,
  showInactiveHeadingMarkers: true,
  mutedSyntax: true,
  zeroJumpInlineSyntax: true,

  typographyEnabled: true,
  measureCh: 64,
  proseLineHeight: 1.6,
  codeLineHeight: 1.2,
  normalizeXHeight: true,
  ulyssesHeadingScale: true,
  cjkOpticalSpacing: true,
  dimInactivePanes: true,
  inactivePaneOpacity: 0.33,

  hideInlineTitle: true,
  hideScrollbars: true,
  hideRibbonWhenCollapsed: true,
  distractionFreeCanvas: false,

  autoTitleUntitledSheets: true,
  autoTitleDebounceMs: 2000,
  autoTitleMaxLength: 42,
  sheetListPreviewLines: 2,

  showStatusBar: true,
};

const VALID_TYPEWRITER_MODES = new Set<TypewriterScrollMode>([
  "off",
  "variable",
  "top",
  "middle",
  "bottom",
]);

const VALID_FOCUS_MODES = new Set<FocusModeKind>([
  "off",
  "line",
  "sentence",
  "paragraph",
]);

const BAND_MIN_GAP = 0.05;

function readBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function clampNumber(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
  integer = false,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  const normalized = integer ? Math.round(value) : value;
  return Math.min(max, Math.max(min, normalized));
}

function readTypewriterMode(
  value: unknown,
  fallback: TypewriterScrollMode,
): TypewriterScrollMode {
  return typeof value === "string" &&
    VALID_TYPEWRITER_MODES.has(value as TypewriterScrollMode)
    ? (value as TypewriterScrollMode)
    : fallback;
}

function readFocusMode(
  value: unknown,
  fallback: FocusModeKind,
): FocusModeKind {
  return typeof value === "string" &&
    VALID_FOCUS_MODES.has(value as FocusModeKind)
    ? (value as FocusModeKind)
    : fallback;
}

/**
 * Validate and clamp untrusted persisted settings (e.g. data.json) into a
 * safe UlyssesFeelSettings object with all invariants enforced.
 */
export function sanitizeSettings(raw: unknown): UlyssesFeelSettings {
  const obj: Record<string, unknown> =
    raw !== null && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};

  const typewriterMode = readTypewriterMode(
    obj.typewriterMode,
    DEFAULT_SETTINGS.typewriterMode,
  );
  const rawTypewriterEnabled = readBoolean(
    obj.typewriterEnabled,
    DEFAULT_SETTINGS.typewriterEnabled,
  );
  const typewriterEnabled =
    typewriterMode === "off" ? false : rawTypewriterEnabled;

  const typewriterBandBottom = clampNumber(
    obj.typewriterBandBottom,
    DEFAULT_SETTINGS.typewriterBandBottom,
    0.45,
    0.85,
  );
  const typewriterBandTop = Math.min(
    clampNumber(
      obj.typewriterBandTop,
      DEFAULT_SETTINGS.typewriterBandTop,
      0.1,
      0.45,
    ),
    typewriterBandBottom - BAND_MIN_GAP,
  );

  return {
    typewriterEnabled,
    typewriterMode,
    typewriterBandTop,
    typewriterBandBottom,
    typewriterVariableTopMargin: clampNumber(
      obj.typewriterVariableTopMargin,
      DEFAULT_SETTINGS.typewriterVariableTopMargin,
      0.05,
      0.5,
    ),
    typewriterAnimate: readBoolean(
      obj.typewriterAnimate,
      DEFAULT_SETTINGS.typewriterAnimate,
    ),
    typewriterSqrtFactorMs: clampNumber(
      obj.typewriterSqrtFactorMs,
      DEFAULT_SETTINGS.typewriterSqrtFactorMs,
      0,
      100,
    ),
    typewriterOverscrollPadding: readBoolean(
      obj.typewriterOverscrollPadding,
      DEFAULT_SETTINGS.typewriterOverscrollPadding,
    ),
    typewriterWheelMovesCaretInFixed: readBoolean(
      obj.typewriterWheelMovesCaretInFixed,
      DEFAULT_SETTINGS.typewriterWheelMovesCaretInFixed,
    ),

    baselineHighlightEnabled: readBoolean(
      obj.baselineHighlightEnabled,
      DEFAULT_SETTINGS.baselineHighlightEnabled,
    ),

    focusMode: readFocusMode(obj.focusMode, DEFAULT_SETTINGS.focusMode),
    focusUnfocusedOpacity: clampNumber(
      obj.focusUnfocusedOpacity,
      DEFAULT_SETTINGS.focusUnfocusedOpacity,
      0.1,
      0.6,
    ),
    focusDesaturate: readBoolean(
      obj.focusDesaturate,
      DEFAULT_SETTINGS.focusDesaturate,
    ),

    ghostAutoPairEnabled: readBoolean(
      obj.ghostAutoPairEnabled,
      DEFAULT_SETTINGS.ghostAutoPairEnabled,
    ),
    ghostIsolateUndo: readBoolean(
      obj.ghostIsolateUndo,
      DEFAULT_SETTINGS.ghostIsolateUndo,
    ),

    contextAwareTab: readBoolean(
      obj.contextAwareTab,
      DEFAULT_SETTINGS.contextAwareTab,
    ),
    smartListContinuation: readBoolean(
      obj.smartListContinuation,
      DEFAULT_SETTINGS.smartListContinuation,
    ),
    autoRenumberOrderedLists: readBoolean(
      obj.autoRenumberOrderedLists,
      DEFAULT_SETTINGS.autoRenumberOrderedLists,
    ),
    smartHome: readBoolean(obj.smartHome, DEFAULT_SETTINGS.smartHome),
    protectPotentialMarkup: readBoolean(
      obj.protectPotentialMarkup,
      DEFAULT_SETTINGS.protectPotentialMarkup,
    ),

    hangingOutdentEnabled: readBoolean(
      obj.hangingOutdentEnabled,
      DEFAULT_SETTINGS.hangingOutdentEnabled,
    ),
    outdentWidthCh: clampNumber(
      obj.outdentWidthCh,
      DEFAULT_SETTINGS.outdentWidthCh,
      2,
      20,
    ),
    showInactiveHeadingMarkers: readBoolean(
      obj.showInactiveHeadingMarkers,
      DEFAULT_SETTINGS.showInactiveHeadingMarkers,
    ),
    mutedSyntax: readBoolean(obj.mutedSyntax, DEFAULT_SETTINGS.mutedSyntax),
    zeroJumpInlineSyntax: readBoolean(
      obj.zeroJumpInlineSyntax,
      DEFAULT_SETTINGS.zeroJumpInlineSyntax,
    ),

    typographyEnabled: readBoolean(
      obj.typographyEnabled,
      DEFAULT_SETTINGS.typographyEnabled,
    ),
    measureCh: clampNumber(
      obj.measureCh,
      DEFAULT_SETTINGS.measureCh,
      48,
      84,
      true,
    ),
    proseLineHeight: clampNumber(
      obj.proseLineHeight,
      DEFAULT_SETTINGS.proseLineHeight,
      1.0,
      2.5,
    ),
    codeLineHeight: clampNumber(
      obj.codeLineHeight,
      DEFAULT_SETTINGS.codeLineHeight,
      1.0,
      2.0,
    ),
    normalizeXHeight: readBoolean(
      obj.normalizeXHeight,
      DEFAULT_SETTINGS.normalizeXHeight,
    ),
    ulyssesHeadingScale: readBoolean(
      obj.ulyssesHeadingScale,
      DEFAULT_SETTINGS.ulyssesHeadingScale,
    ),
    cjkOpticalSpacing: readBoolean(
      obj.cjkOpticalSpacing,
      DEFAULT_SETTINGS.cjkOpticalSpacing,
    ),
    dimInactivePanes: readBoolean(
      obj.dimInactivePanes,
      DEFAULT_SETTINGS.dimInactivePanes,
    ),
    inactivePaneOpacity: clampNumber(
      obj.inactivePaneOpacity,
      DEFAULT_SETTINGS.inactivePaneOpacity,
      0.1,
      1.0,
    ),

    hideInlineTitle: readBoolean(
      obj.hideInlineTitle,
      DEFAULT_SETTINGS.hideInlineTitle,
    ),
    hideScrollbars: readBoolean(
      obj.hideScrollbars,
      DEFAULT_SETTINGS.hideScrollbars,
    ),
    hideRibbonWhenCollapsed: readBoolean(
      obj.hideRibbonWhenCollapsed,
      DEFAULT_SETTINGS.hideRibbonWhenCollapsed,
    ),
    distractionFreeCanvas: readBoolean(
      obj.distractionFreeCanvas,
      DEFAULT_SETTINGS.distractionFreeCanvas,
    ),

    autoTitleUntitledSheets: readBoolean(
      obj.autoTitleUntitledSheets,
      DEFAULT_SETTINGS.autoTitleUntitledSheets,
    ),
    autoTitleDebounceMs: clampNumber(
      obj.autoTitleDebounceMs,
      DEFAULT_SETTINGS.autoTitleDebounceMs,
      800,
      5000,
      true,
    ),
    autoTitleMaxLength: clampNumber(
      obj.autoTitleMaxLength,
      DEFAULT_SETTINGS.autoTitleMaxLength,
      20,
      80,
      true,
    ),
    sheetListPreviewLines: clampNumber(
      obj.sheetListPreviewLines,
      DEFAULT_SETTINGS.sheetListPreviewLines,
      1,
      3,
      true,
    ),

    showStatusBar: readBoolean(
      obj.showStatusBar,
      DEFAULT_SETTINGS.showStatusBar,
    ),
  };
}

type BooleanSettingKey =
  | "typewriterAnimate"
  | "typewriterOverscrollPadding"
  | "typewriterWheelMovesCaretInFixed"
  | "baselineHighlightEnabled"
  | "ghostAutoPairEnabled"
  | "contextAwareTab"
  | "smartListContinuation"
  | "smartHome"
  | "protectPotentialMarkup"
  | "hangingOutdentEnabled"
  | "showInactiveHeadingMarkers"
  | "zeroJumpInlineSyntax"
  | "mutedSyntax"
  | "typographyEnabled"
  | "ulyssesHeadingScale"
  | "cjkOpticalSpacing"
  | "dimInactivePanes"
  | "hideInlineTitle"
  | "hideScrollbars"
  | "hideRibbonWhenCollapsed"
  | "distractionFreeCanvas"
  | "autoTitleUntitledSheets"
  | "showStatusBar";

const SIMPLE_BOOLEAN_KEYS = new Set<string>([
  "typewriterAnimate",
  "typewriterOverscrollPadding",
  "typewriterWheelMovesCaretInFixed",
  "baselineHighlightEnabled",
  "ghostAutoPairEnabled",
  "contextAwareTab",
  "smartListContinuation",
  "smartHome",
  "protectPotentialMarkup",
  "hangingOutdentEnabled",
  "showInactiveHeadingMarkers",
  "zeroJumpInlineSyntax",
  "mutedSyntax",
  "typographyEnabled",
  "ulyssesHeadingScale",
  "cjkOpticalSpacing",
  "dimInactivePanes",
  "hideInlineTitle",
  "hideScrollbars",
  "hideRibbonWhenCollapsed",
  "distractionFreeCanvas",
  "autoTitleUntitledSheets",
  "showStatusBar",
]);

function isSimpleBooleanKey(key: string): key is BooleanSettingKey {
  return SIMPLE_BOOLEAN_KEYS.has(key);
}

export class UlyssesFeelSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly ulyssesPlugin: UlyssesFeelPlugin,
  ) {
    super(app, ulyssesPlugin);
  }

  override getSettingDefinitions(): SettingDefinitionItem[] {
    const isVariableMode = () =>
      this.ulyssesPlugin.settings.typewriterMode === "variable";

    return [
      {
        type: "group",
        heading: t("secTypewriter"),
        items: [
          {
            name: t("setTwEnableName"),
            desc: t("setTwEnableDesc"),
            control: {
              type: "toggle",
              key: "typewriterEnabled",
              defaultValue: DEFAULT_SETTINGS.typewriterEnabled,
            },
          },
          {
            name: t("setTwModeName"),
            desc: t("setTwModeDesc"),
            control: {
              type: "dropdown",
              key: "typewriterMode",
              defaultValue: DEFAULT_SETTINGS.typewriterMode,
              options: {
                variable: t("optTwVariable"),
                middle: t("optTwMiddle"),
                top: t("optTwTop"),
                bottom: t("optTwBottom"),
                off: t("optTwOff"),
              },
            },
          },
          {
            name: t("setTwTopStartName"),
            desc: t("setTwTopStartDesc"),
            visible: isVariableMode,
            control: {
              type: "slider",
              key: "typewriterVariableTopMargin",
              min: 5,
              max: 50,
              step: 1,
              defaultValue: Math.round(
                DEFAULT_SETTINGS.typewriterVariableTopMargin * 100,
              ),
            },
          },
          {
            name: t("setTwBandTopName"),
            desc: t("setTwBandTopDesc"),
            visible: isVariableMode,
            control: {
              type: "slider",
              key: "typewriterBandTop",
              min: 10,
              max: 45,
              step: 5,
              defaultValue: Math.round(DEFAULT_SETTINGS.typewriterBandTop * 100),
            },
          },
          {
            name: t("setTwBandBottomName"),
            desc: t("setTwBandBottomDesc"),
            visible: isVariableMode,
            control: {
              type: "slider",
              key: "typewriterBandBottom",
              min: 45,
              max: 85,
              step: 5,
              defaultValue: Math.round(
                DEFAULT_SETTINGS.typewriterBandBottom * 100,
              ),
            },
          },
          {
            name: t("setTwAnimateName"),
            desc: t("setTwAnimateDesc"),
            control: {
              type: "toggle",
              key: "typewriterAnimate",
              defaultValue: DEFAULT_SETTINGS.typewriterAnimate,
            },
          },
          {
            name: t("setTwOverscrollName"),
            desc: t("setTwOverscrollDesc"),
            control: {
              type: "toggle",
              key: "typewriterOverscrollPadding",
              defaultValue: DEFAULT_SETTINGS.typewriterOverscrollPadding,
            },
          },
          {
            name: t("setTwWheelName"),
            desc: t("setTwWheelDesc"),
            control: {
              type: "toggle",
              key: "typewriterWheelMovesCaretInFixed",
              defaultValue: DEFAULT_SETTINGS.typewriterWheelMovesCaretInFixed,
            },
          },
          {
            name: t("setBaselineName"),
            desc: t("setBaselineDesc"),
            control: {
              type: "toggle",
              key: "baselineHighlightEnabled",
              defaultValue: DEFAULT_SETTINGS.baselineHighlightEnabled,
            },
          },
        ],
      },
      {
        type: "group",
        heading: t("secFocus"),
        items: [
          {
            name: t("setFocusModeName"),
            desc: t("setFocusModeDesc"),
            control: {
              type: "dropdown",
              key: "focusMode",
              defaultValue: DEFAULT_SETTINGS.focusMode,
              options: {
                off: t("optFocusOff"),
                line: t("optFocusLine"),
                sentence: t("optFocusSentence"),
                paragraph: t("optFocusParagraph"),
              },
            },
          },
          {
            name: t("setFocusOpacityName"),
            desc: t("setFocusOpacityDesc"),
            control: {
              type: "slider",
              key: "focusUnfocusedOpacity",
              min: 0.1,
              max: 0.6,
              step: 0.05,
              defaultValue: DEFAULT_SETTINGS.focusUnfocusedOpacity,
            },
          },
        ],
      },
      {
        type: "group",
        heading: t("secTyping"),
        items: [
          {
            name: t("setGhostPairName"),
            desc: t("setGhostPairDesc"),
            control: {
              type: "toggle",
              key: "ghostAutoPairEnabled",
              defaultValue: DEFAULT_SETTINGS.ghostAutoPairEnabled,
            },
          },
          {
            name: t("setContextTabName"),
            desc: t("setContextTabDesc"),
            control: {
              type: "toggle",
              key: "contextAwareTab",
              defaultValue: DEFAULT_SETTINGS.contextAwareTab,
            },
          },
          {
            name: t("setSmartListName"),
            desc: t("setSmartListDesc"),
            control: {
              type: "toggle",
              key: "smartListContinuation",
              defaultValue: DEFAULT_SETTINGS.smartListContinuation,
            },
          },
          {
            name: t("setSmartHomeName"),
            desc: t("setSmartHomeDesc"),
            control: {
              type: "toggle",
              key: "smartHome",
              defaultValue: DEFAULT_SETTINGS.smartHome,
            },
          },
          {
            name: t("setProtectMarkupName"),
            desc: t("setProtectMarkupDesc"),
            control: {
              type: "toggle",
              key: "protectPotentialMarkup",
              defaultValue: DEFAULT_SETTINGS.protectPotentialMarkup,
            },
          },
        ],
      },
      {
        type: "group",
        heading: t("secTypography"),
        items: [
          {
            name: t("setOutdentName"),
            desc: t("setOutdentDesc"),
            control: {
              type: "toggle",
              key: "hangingOutdentEnabled",
              defaultValue: DEFAULT_SETTINGS.hangingOutdentEnabled,
            },
          },
          {
            name: t("setInactiveMarkersName"),
            desc: t("setInactiveMarkersDesc"),
            control: {
              type: "toggle",
              key: "showInactiveHeadingMarkers",
              defaultValue: DEFAULT_SETTINGS.showInactiveHeadingMarkers,
            },
          },
          {
            name: t("setZeroJumpName"),
            desc: t("setZeroJumpDesc"),
            control: {
              type: "toggle",
              key: "zeroJumpInlineSyntax",
              defaultValue: DEFAULT_SETTINGS.zeroJumpInlineSyntax,
            },
          },
          {
            name: t("setMutedSyntaxName"),
            desc: t("setMutedSyntaxDesc"),
            control: {
              type: "toggle",
              key: "mutedSyntax",
              defaultValue: DEFAULT_SETTINGS.mutedSyntax,
            },
          },
          {
            name: t("setTypographyName"),
            desc: t("setTypographyDesc"),
            control: {
              type: "toggle",
              key: "typographyEnabled",
              defaultValue: DEFAULT_SETTINGS.typographyEnabled,
            },
          },
          {
            name: t("setMeasureName"),
            desc: t("setMeasureDesc"),
            control: {
              type: "slider",
              key: "measureCh",
              min: 48,
              max: 84,
              step: 2,
              defaultValue: DEFAULT_SETTINGS.measureCh,
            },
          },
          {
            name: t("setHeadingScaleName"),
            desc: t("setHeadingScaleDesc"),
            control: {
              type: "toggle",
              key: "ulyssesHeadingScale",
              defaultValue: DEFAULT_SETTINGS.ulyssesHeadingScale,
            },
          },
          {
            name: t("setCjkSpacingName"),
            desc: t("setCjkSpacingDesc"),
            control: {
              type: "toggle",
              key: "cjkOpticalSpacing",
              defaultValue: DEFAULT_SETTINGS.cjkOpticalSpacing,
            },
          },
          {
            name: t("setDimInactiveName"),
            desc: t("setDimInactiveDesc"),
            control: {
              type: "toggle",
              key: "dimInactivePanes",
              defaultValue: DEFAULT_SETTINGS.dimInactivePanes,
            },
          },
        ],
      },
      {
        type: "group",
        heading: t("secCanvas"),
        items: [
          {
            name: t("setHideInlineTitleName"),
            desc: t("setHideInlineTitleDesc"),
            control: {
              type: "toggle",
              key: "hideInlineTitle",
              defaultValue: DEFAULT_SETTINGS.hideInlineTitle,
            },
          },
          {
            name: t("setHideScrollbarsName"),
            desc: t("setHideScrollbarsDesc"),
            control: {
              type: "toggle",
              key: "hideScrollbars",
              defaultValue: DEFAULT_SETTINGS.hideScrollbars,
            },
          },
          {
            name: t("setHideCollapsedRibbonName"),
            desc: t("setHideCollapsedRibbonDesc"),
            control: {
              type: "toggle",
              key: "hideRibbonWhenCollapsed",
              defaultValue: DEFAULT_SETTINGS.hideRibbonWhenCollapsed,
            },
          },
          {
            name: t("setDistractionFreeName"),
            desc: t("setDistractionFreeDesc"),
            control: {
              type: "toggle",
              key: "distractionFreeCanvas",
              defaultValue: DEFAULT_SETTINGS.distractionFreeCanvas,
            },
          },
        ],
      },
      {
        type: "group",
        heading: t("secTitleless"),
        items: [
          {
            name: t("setAutoTitleName"),
            desc: t("setAutoTitleDesc"),
            control: {
              type: "toggle",
              key: "autoTitleUntitledSheets",
              defaultValue: DEFAULT_SETTINGS.autoTitleUntitledSheets,
            },
          },
          {
            name: t("setAutoTitleDelayName"),
            desc: t("setAutoTitleDelayDesc"),
            control: {
              type: "slider",
              key: "autoTitleDebounceMs",
              min: 800,
              max: 5000,
              step: 200,
              defaultValue: DEFAULT_SETTINGS.autoTitleDebounceMs,
            },
          },
          {
            name: t("setAutoTitleMaxLenName"),
            desc: t("setAutoTitleMaxLenDesc"),
            control: {
              type: "slider",
              key: "autoTitleMaxLength",
              min: 20,
              max: 80,
              step: 2,
              defaultValue: DEFAULT_SETTINGS.autoTitleMaxLength,
            },
          },
          {
            name: t("setPreviewLinesName"),
            desc: t("setPreviewLinesDesc"),
            control: {
              type: "dropdown",
              key: "sheetListPreviewLines",
              defaultValue: String(DEFAULT_SETTINGS.sheetListPreviewLines),
              options: {
                "1": t("optPreview1"),
                "2": t("optPreview2"),
                "3": t("optPreview3"),
              },
            },
          },
          {
            name: t("setStatusBarName"),
            desc: t("setStatusBarDesc"),
            control: {
              type: "toggle",
              key: "showStatusBar",
              defaultValue: DEFAULT_SETTINGS.showStatusBar,
            },
          },
        ],
      },
    ];
  }

  override getControlValue(key: string): unknown {
    const s = this.ulyssesPlugin.settings;
    switch (key) {
      case "typewriterVariableTopMargin":
        return Math.round(s.typewriterVariableTopMargin * 100);
      case "typewriterBandTop":
        return Math.round(s.typewriterBandTop * 100);
      case "typewriterBandBottom":
        return Math.round(s.typewriterBandBottom * 100);
      case "sheetListPreviewLines":
        return String(s.sheetListPreviewLines);
      case "typewriterEnabled":
        return s.typewriterEnabled;
      case "typewriterMode":
        return s.typewriterMode;
      case "focusMode":
        return s.focusMode;
      case "focusUnfocusedOpacity":
        return s.focusUnfocusedOpacity;
      case "measureCh":
        return s.measureCh;
      case "autoTitleDebounceMs":
        return s.autoTitleDebounceMs;
      case "autoTitleMaxLength":
        return s.autoTitleMaxLength;
      default:
        return isSimpleBooleanKey(key) ? s[key] : undefined;
    }
  }

  override async setControlValue(key: string, value: unknown): Promise<void> {
    const s = this.ulyssesPlugin.settings;

    switch (key) {
      case "typewriterEnabled": {
        const nextEnabled = Boolean(value);
        const prevMode = s.typewriterMode;
        s.typewriterEnabled = nextEnabled;
        if (nextEnabled && s.typewriterMode === "off") {
          s.typewriterMode = "variable";
        }
        await this.ulyssesPlugin.saveAndApply();
        if (s.typewriterMode !== prevMode) {
          this.update();
        } else {
          this.refreshDomState();
        }
        return;
      }

      case "typewriterMode": {
        const nextMode = readTypewriterMode(value, s.typewriterMode);
        const prevEnabled = s.typewriterEnabled;
        const prevWasVariable = s.typewriterMode === "variable";
        s.typewriterMode = nextMode;
        s.typewriterEnabled = nextMode !== "off";
        await this.ulyssesPlugin.saveAndApply();
        if (s.typewriterEnabled !== prevEnabled) {
          this.update();
        } else if ((nextMode === "variable") !== prevWasVariable) {
          this.refreshDomState();
        }
        return;
      }

      case "typewriterVariableTopMargin": {
        const pct = typeof value === "number" ? value : Number(value);
        s.typewriterVariableTopMargin = clampNumber(
          pct / 100,
          s.typewriterVariableTopMargin,
          0.05,
          0.5,
        );
        await this.ulyssesPlugin.saveAndApply();
        return;
      }

      case "typewriterBandTop": {
        const pct = typeof value === "number" ? value : Number(value);
        const unclamped = clampNumber(pct / 100, s.typewriterBandTop, 0.1, 0.45);
        const clamped = Math.min(unclamped, s.typewriterBandBottom - BAND_MIN_GAP);
        s.typewriterBandTop = clamped;
        await this.ulyssesPlugin.saveAndApply();
        if (clamped !== unclamped) {
          this.update();
        }
        return;
      }

      case "typewriterBandBottom": {
        const pct = typeof value === "number" ? value : Number(value);
        const unclamped = clampNumber(
          pct / 100,
          s.typewriterBandBottom,
          0.45,
          0.85,
        );
        const clamped = Math.max(unclamped, s.typewriterBandTop + BAND_MIN_GAP);
        s.typewriterBandBottom = clamped;
        await this.ulyssesPlugin.saveAndApply();
        if (clamped !== unclamped) {
          this.update();
        }
        return;
      }

      case "focusMode": {
        s.focusMode = readFocusMode(value, s.focusMode);
        await this.ulyssesPlugin.saveAndApply();
        return;
      }

      case "focusUnfocusedOpacity": {
        s.focusUnfocusedOpacity = clampNumber(
          typeof value === "number" ? value : Number(value),
          s.focusUnfocusedOpacity,
          0.1,
          0.6,
        );
        await this.ulyssesPlugin.saveAndApply();
        return;
      }

      case "measureCh": {
        s.measureCh = clampNumber(
          typeof value === "number" ? value : Number(value),
          s.measureCh,
          48,
          84,
          true,
        );
        await this.ulyssesPlugin.saveAndApply();
        return;
      }

      case "autoTitleDebounceMs": {
        s.autoTitleDebounceMs = clampNumber(
          typeof value === "number" ? value : Number(value),
          s.autoTitleDebounceMs,
          800,
          5000,
          true,
        );
        await this.ulyssesPlugin.saveAndApply();
        return;
      }

      case "autoTitleMaxLength": {
        s.autoTitleMaxLength = clampNumber(
          typeof value === "number" ? value : Number(value),
          s.autoTitleMaxLength,
          20,
          80,
          true,
        );
        await this.ulyssesPlugin.saveAndApply();
        return;
      }

      case "sheetListPreviewLines": {
        const parsed =
          typeof value === "number" ? value : parseInt(String(value), 10);
        s.sheetListPreviewLines = clampNumber(
          parsed,
          s.sheetListPreviewLines,
          1,
          3,
          true,
        );
        await this.ulyssesPlugin.saveAndApply();
        this.ulyssesPlugin.refreshSheetLists();
        return;
      }

      default: {
        if (isSimpleBooleanKey(key)) {
          s[key] = Boolean(value);
          await this.ulyssesPlugin.saveAndApply();
        }
      }
    }
  }
}
