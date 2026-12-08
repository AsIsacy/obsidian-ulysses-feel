import { describe, expect, it } from "vitest";
import { __setMockLanguage } from "./obsidian-mock.js";
import { getActiveLocale, t } from "../src/i18n.js";

describe("obsidian-ulysses-feel test harness smoke", () => {
  it("resolves English and Chinese strings through the obsidian mock", () => {
    __setMockLanguage("en");
    expect(getActiveLocale()).toBe("en");
    expect(t("sheetListTitle")).toBe("Ulysses sheets");

    __setMockLanguage("zh-CN");
    expect(getActiveLocale()).toBe("zh");
    expect(t("sheetListTitle")).toBe("Ulysses 文稿");
  });
});
