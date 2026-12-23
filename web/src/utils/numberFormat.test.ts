import { describe, expect, it } from "vitest";
import { applyLanguage } from "../i18n";
import {
  formatCanonicalNumericStringForLocale,
  formatDecimalNumber,
  getDecimalSeparator,
  parseDecimalString,
  resolveActiveLocale,
} from "./numberFormat";

describe("numberFormat utilities", () => {
  it("resolves explicit locale overrides or the active i18n language", async () => {
    expect(resolveActiveLocale("fr-FR")).toBe("fr-FR");
    expect(resolveActiveLocale("  ")).toBe("en");
    await applyLanguage("de");
    expect(resolveActiveLocale()).toBe("de");
  });

  it("derives decimal separators for Tier 1 locales", () => {
    expect(getDecimalSeparator("en")).toBe(".");
    expect(getDecimalSeparator("de")).toBe(",");
    expect(getDecimalSeparator("fr")).toBe(",");
    expect(getDecimalSeparator("es")).toBe(",");
    expect(getDecimalSeparator("nl")).toBe(",");
  });

  it("formats decimals with active locale separator and no grouping", () => {
    expect(formatDecimalNumber(1.5, { locale: "en" })).toBe("1.5");
    expect(formatDecimalNumber(1.5, { locale: "de" })).toBe("1,5");
    expect(formatDecimalNumber(1.5, { locale: "fr" })).toBe("1,5");
    expect(formatDecimalNumber(1.5, { locale: "es" })).toBe("1,5");
    expect(formatDecimalNumber(1.5, { locale: "nl" })).toBe("1,5");
    expect(formatDecimalNumber(1500, { locale: "en" })).toBe("1500");
    expect(formatDecimalNumber(1500, { locale: "de" })).toBe("1500");
    expect(formatDecimalNumber(1.446, { locale: "de", maximumFractionDigits: 2 })).toBe("1,45");
    expect(formatDecimalNumber(-0, { locale: "en" })).toBe("0");
  });

  it("maps canonical dot-decimal strings without changing precision", () => {
    expect(formatCanonicalNumericStringForLocale("", "de")).toBe("");
    expect(formatCanonicalNumericStringForLocale("4.9", "en")).toBe("4.9");
    expect(formatCanonicalNumericStringForLocale("4.9", "de")).toBe("4,9");
    expect(formatCanonicalNumericStringForLocale("10.99", "fr")).toBe("10,99");
    expect(formatCanonicalNumericStringForLocale("1500", "de")).toBe("1500");
  });

  it("parses single-separator decimal strings and rejects ambiguous/malformed inputs", () => {
    expect(parseDecimalString("1,5")).toBe(1.5);
    expect(parseDecimalString("1.5")).toBe(1.5);
    expect(parseDecimalString(" ,5 ")).toBe(0.5);
    expect(parseDecimalString("-0,25")).toBe(-0.25);
    expect(parseDecimalString("10,")).toBe(10);
    expect(parseDecimalString("-0")).toBe(0);

    expect(parseDecimalString("")).toBeNull();
    expect(parseDecimalString("   ")).toBeNull();
    expect(parseDecimalString("1,234.56")).toBeNull();
    expect(parseDecimalString("1.234,56")).toBeNull();
    expect(parseDecimalString("1,2,3")).toBeNull();
    expect(parseDecimalString(".")).toBeNull();
    expect(parseDecimalString(",")).toBeNull();
    expect(parseDecimalString("abc")).toBeNull();
  });
});
