import { describe, expect, it } from "vitest";
import { applyLanguage } from "../i18n";
import {
  computeItemPriceMinorUnits,
  formatCurrencyOptionLabel,
  formatMinorUnits,
  formatUnitLabel,
  formatUnitPrice,
  getCurrencyMinorUnits,
  minorUnitsToInputString,
  normalizeCurrencyCode,
  parsePriceInputToMinorUnits,
  resolvePriceDraftOnBlur,
  SUPPORTED_CURRENCIES,
} from "./currency";

describe("currency utilities", () => {
  it("formats two-decimal and zero-decimal currencies", () => {
    expect(formatMinorUnits(499, "USD")).toContain("4.99");
    expect(formatMinorUnits(0, "USD")).toContain("0.00");
    expect(formatMinorUnits(1250, "JPY")).toMatch(/1,?250/);
    expect(formatMinorUnits(1250, "JPY")).not.toContain(".");
  });

  it("formats currencies using explicit locale overrides", () => {
    expect(formatMinorUnits(1299, "EUR", "en")).toContain("12.99");
    const deFormatted = formatMinorUnits(1299, "EUR", "de");
    expect(deFormatted).toContain("12,99");
    expect(deFormatted).toContain("€");
    expect(formatUnitPrice(250, "kg", "EUR", "de")).toContain("2,50");
  });

  it("formats unit labels and normalized unit prices cleanly", () => {
    expect(formatUnitLabel("fl_oz")).toBe("fl oz");
    expect(formatUnitLabel("100g")).toBe("100 g");
    expect(formatUnitLabel("100ml")).toBe("100 ml");
    expect(formatUnitLabel("short_ton")).toBe("short ton");
    expect(formatUnitLabel("lb")).toBe("lb");
    expect(formatUnitLabel("gal")).toBe("gal");
    expect(formatUnitLabel("kg")).toBe("kg");
    expect(formatUnitLabel("ct")).toBe("ct");

    expect(formatUnitPrice(25, "oz", "USD")).toBe("$0.25 / oz");
    expect(formatUnitPrice(749, "lb", "USD")).toBe("$7.49 / lb");
    expect(formatUnitPrice(419, "gal", "USD")).toBe("$4.19 / gal");
    expect(formatUnitPrice(10, "fl_oz", "USD")).toBe("$0.10 / fl oz");
    expect(formatUnitPrice(60, "100g", "USD")).toBe("$0.60 / 100 g");
    expect(formatUnitPrice(25, "ct", "USD")).toBe("$0.25 / ct");
    expect(formatUnitPrice(500, "short_ton", "USD")).toBe("$5.00 / short ton");
    expect(formatUnitPrice(0.4, "oz", "USD")).toBe("$0.004 / oz");
  });

  it("parses decimal strings into integer minor units without float drift", () => {
    expect(parsePriceInputToMinorUnits("", "USD")).toBeNull();
    expect(parsePriceInputToMinorUnits("   ", "USD")).toBeNull();
    expect(parsePriceInputToMinorUnits("19.99", "USD")).toBe(1999);
    expect(parsePriceInputToMinorUnits("4.9", "USD")).toBe(490);
    expect(parsePriceInputToMinorUnits(".50", "USD")).toBe(50);
    expect(parsePriceInputToMinorUnits("5", "USD")).toBe(500);
    expect(parsePriceInputToMinorUnits("0", "USD")).toBe(0);
    expect(parsePriceInputToMinorUnits("-1.00", "USD")).toBe("invalid");
    expect(parsePriceInputToMinorUnits("1.234", "USD")).toBe("invalid");
    expect(parsePriceInputToMinorUnits("abc", "USD")).toBe("invalid");

    // Zero-decimal currency
    expect(parsePriceInputToMinorUnits("500", "JPY")).toBe(500);
    expect(parsePriceInputToMinorUnits("500.5", "JPY")).toBe("invalid");
  });

  it("converts minor units back to editable input strings", () => {
    expect(minorUnitsToInputString(null, "USD")).toBe("");
    expect(minorUnitsToInputString(499, "USD")).toBe("4.99");
    expect(minorUnitsToInputString(500, "USD")).toBe("5.00");
    expect(minorUnitsToInputString(500, "JPY")).toBe("500");
  });

  it("evaluates non-negative arithmetic expressions and rejects invalid or negative math", () => {
    expect(parsePriceInputToMinorUnits("9.99 / 3", "USD")).toBe(333);
    expect(parsePriceInputToMinorUnits("2.50 + 1.49", "USD")).toBe(399);
    expect(parsePriceInputToMinorUnits("(1.50 + 0.50) * 3", "USD")).toBe(600);
    expect(parsePriceInputToMinorUnits("1000 ÷ 3", "JPY")).toBe(333);
    expect(parsePriceInputToMinorUnits("10 / 0", "USD")).toBe("invalid");
    expect(parsePriceInputToMinorUnits("2 - 5", "USD")).toBe("invalid");
    expect(parsePriceInputToMinorUnits("9.99 / ", "USD")).toBe("invalid");
    expect(parsePriceInputToMinorUnits("(-2) + 5", "USD")).toBe(300);
    // Strict decimal validation still applies to plain numbers
    expect(parsePriceInputToMinorUnits("1.234", "USD")).toBe("invalid");
    expect(parsePriceInputToMinorUnits("500.5", "JPY")).toBe("invalid");
  });

  it("computes per-item minor units in Each and Total modes", () => {
    expect(computeItemPriceMinorUnits(null, "total", 3)).toBeNull();
    expect(computeItemPriceMinorUnits(999, "each", 3)).toBe(999);
    expect(computeItemPriceMinorUnits(999, "total", 3)).toBe(333);
    expect(computeItemPriceMinorUnits(1000, "total", 3)).toBe(333);
    expect(computeItemPriceMinorUnits(1001, "total", 3)).toBe(334);
    expect(computeItemPriceMinorUnits(499, "total", 1)).toBe(499);
    expect(computeItemPriceMinorUnits(499, "total", 0)).toBe(499);
  });

  it("resolves valid math drafts on blur and preserves plain decimals or invalid drafts", () => {
    expect(resolvePriceDraftOnBlur("9.99 / 3", "USD")).toBe("3.33");
    expect(resolvePriceDraftOnBlur("2.50 + 1.49", "USD")).toBe("3.99");
    expect(resolvePriceDraftOnBlur("1000 / 4", "JPY")).toBe("250");
    expect(resolvePriceDraftOnBlur("10 / 0", "USD")).toBe("10 / 0");
    expect(resolvePriceDraftOnBlur("9.99 / ", "USD")).toBe("9.99 / ");
    expect(resolvePriceDraftOnBlur("4.9", "USD")).toBe("4.9");
  });

  it("accepts comma decimals and rejects thousands separators in price parsing", () => {
    expect(parsePriceInputToMinorUnits("10,99", "EUR")).toBe(1099);
    expect(parsePriceInputToMinorUnits("4,9", "EUR")).toBe(490);
    expect(parsePriceInputToMinorUnits(",50", "EUR")).toBe(50);
    expect(parsePriceInputToMinorUnits("10,", "EUR")).toBe(1000);
    expect(parsePriceInputToMinorUnits("19,98/2", "EUR")).toBe(999);
    expect(parsePriceInputToMinorUnits("2,50 + 1,49", "EUR")).toBe(399);

    expect(parsePriceInputToMinorUnits("1,234.56", "USD")).toBe("invalid");
    expect(parsePriceInputToMinorUnits("1.234,56", "EUR")).toBe("invalid");
    expect(parsePriceInputToMinorUnits("1,2,3", "EUR")).toBe("invalid");
    expect(parsePriceInputToMinorUnits("1,234", "USD")).toBe("invalid");
    expect(parsePriceInputToMinorUnits("1,234", "EUR")).toBe("invalid");
    expect(parsePriceInputToMinorUnits("500,5", "JPY")).toBe("invalid");
    expect(parsePriceInputToMinorUnits(",", "EUR")).toBe("invalid");
  });

  it("formats editable price drafts and normalizes blur drafts using active locale", async () => {
    expect(minorUnitsToInputString(1099, "EUR", "de")).toBe("10,99");
    expect(minorUnitsToInputString(1099, "EUR", "fr")).toBe("10,99");
    expect(minorUnitsToInputString(1099, "EUR", "en")).toBe("10.99");
    expect(minorUnitsToInputString(500, "JPY", "de")).toBe("500");

    expect(resolvePriceDraftOnBlur("19,98 / 2", "EUR", "de")).toBe("9,99");
    expect(resolvePriceDraftOnBlur("10.99", "EUR", "de")).toBe("10,99");
    expect(resolvePriceDraftOnBlur("4.9", "EUR", "de")).toBe("4,9");
    expect(resolvePriceDraftOnBlur("4,9", "USD", "en")).toBe("4.9");
    expect(resolvePriceDraftOnBlur("1,234.56", "EUR", "de")).toBe("1,234.56");

    await applyLanguage("de");
    expect(minorUnitsToInputString(1099, "EUR")).toBe("10,99");
    expect(resolvePriceDraftOnBlur("19,98 / 2", "EUR")).toBe("9,99");
    expect(resolvePriceDraftOnBlur("10.99", "EUR")).toBe("10,99");
  });

  it("supports PLN, CZK, CNY, TWD, and TRY as two-decimal currencies", () => {
    for (const code of ["PLN", "CZK", "CNY", "TWD", "TRY"]) {
      expect(normalizeCurrencyCode(` ${code.toLowerCase()} `)).toBe(code);
      expect(getCurrencyMinorUnits(code)).toBe(2);
      expect(parsePriceInputToMinorUnits("12,50", code)).toBe(1250);
      expect(formatMinorUnits(1250, code, "en")).toContain("12.50");
    }
  });

  it("localizes currency dropdown labels via Intl.DisplayNames with fallback", () => {
    const pln = SUPPORTED_CURRENCIES.find((c) => c.code === "PLN")!;
    const jpy = SUPPORTED_CURRENCIES.find((c) => c.code === "JPY")!;
    expect(formatCurrencyOptionLabel(pln, "en")).toBe("PLN (zł) — Polish Zloty");
    expect(formatCurrencyOptionLabel(pln, "pl")).toMatch(/^PLN \(zł\) — /);
    expect(formatCurrencyOptionLabel(pln, "pl")).not.toBe("PLN (zł) — Polish Zloty");
    expect(formatCurrencyOptionLabel(jpy, "ja")).toBe("JPY (¥) — 日本円");
  });
});
