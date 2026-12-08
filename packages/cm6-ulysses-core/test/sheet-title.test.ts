import { describe, expect, it } from "vitest";
import { sanitizeFilenameFromTitle } from "../src/sheet-title.js";

const WINDOWS_RESERVED_STEM_RE = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;

function getStem(name: string): string {
  const dotIdx = name.indexOf(".");
  return (dotIdx === -1 ? name : name.slice(0, dotIdx)).trim();
}

describe("sanitizeFilenameFromTitle Windows reserved device name guard", () => {
  const reservedNames = [
    "CON",
    "con",
    "prn",
    "PRN",
    "Aux",
    "AUX",
    "NUL",
    "nul",
    "COM1",
    "com2",
    "COM3",
    "COM4",
    "COM5",
    "COM6",
    "COM7",
    "COM8",
    "COM9",
    "LPT1",
    "lpt2",
    "LPT3",
    "LPT4",
    "LPT5",
    "LPT6",
    "LPT7",
    "LPT8",
    "LPT9",
  ];

  it("rewrites all Windows reserved device names to safe non-reserved filenames", () => {
    for (const raw of reservedNames) {
      const sanitized = sanitizeFilenameFromTitle(raw);
      expect(sanitized.length).toBeGreaterThan(0);
      expect(sanitized.length).toBeLessThanOrEqual(42);
      expect(WINDOWS_RESERVED_STEM_RE.test(getStem(sanitized))).toBe(false);
    }
  });

  it("handles trailing dots, trailing spaces, and dotted suffixes on reserved names", () => {
    const cases = [
      "CON...",
      "  prn . . ",
      "Aux   ",
      "NUL.",
      "COM1...",
      "LPT9  .",
      "CON.txt",
      "aux.v2",
      "NUL .log",
    ];

    for (const raw of cases) {
      const sanitized = sanitizeFilenameFromTitle(raw);
      expect(sanitized.length).toBeGreaterThan(0);
      expect(sanitized.endsWith(".")).toBe(false);
      expect(WINDOWS_RESERVED_STEM_RE.test(getStem(sanitized))).toBe(false);
    }
  });

  it("respects tight maxLength caps without producing a reserved name", () => {
    for (const maxLength of [3, 4, 5, 8]) {
      for (const raw of ["CON", "COM1", "LPT9", "CON something", "CON.txt"]) {
        const sanitized = sanitizeFilenameFromTitle(raw, maxLength);
        expect(sanitized.length).toBeGreaterThan(0);
        expect(sanitized.length).toBeLessThanOrEqual(maxLength);
        expect(WINDOWS_RESERVED_STEM_RE.test(getStem(sanitized))).toBe(false);
      }
    }
  });

  it("leaves non-reserved titles intact", () => {
    expect(sanitizeFilenameFromTitle("Conference Notes")).toBe("Conference Notes");
    expect(sanitizeFilenameFromTitle("Control")).toBe("Control");
    expect(sanitizeFilenameFromTitle("Auxiliary")).toBe("Auxiliary");
    expect(sanitizeFilenameFromTitle("COM10")).toBe("COM10");
    expect(sanitizeFilenameFromTitle("LPT0")).toBe("LPT0");
  });
});
