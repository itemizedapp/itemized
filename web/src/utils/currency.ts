import i18n from "../i18n";
import { evaluateMathExpression } from "../components/NumberInput";
import { getDecimalSeparator, resolveActiveLocale } from "./numberFormat";

export interface CurrencyOption {
  code: string;
  label: string;
  minorUnits: number;
}

export const DEFAULT_CURRENCY_CODE = "USD";

export const SUPPORTED_CURRENCIES: CurrencyOption[] = [
  { code: "USD", label: "USD ($) — US Dollar", minorUnits: 2 },
  { code: "EUR", label: "EUR (€) — Euro", minorUnits: 2 },
  { code: "GBP", label: "GBP (£) — British Pound", minorUnits: 2 },
  { code: "CAD", label: "CAD ($) — Canadian Dollar", minorUnits: 2 },
  { code: "AUD", label: "AUD ($) — Australian Dollar", minorUnits: 2 },
  { code: "NZD", label: "NZD ($) — New Zealand Dollar", minorUnits: 2 },
  { code: "CHF", label: "CHF — Swiss Franc", minorUnits: 2 },
  { code: "SEK", label: "SEK — Swedish Krona", minorUnits: 2 },
  { code: "NOK", label: "NOK — Norwegian Krone", minorUnits: 2 },
  { code: "DKK", label: "DKK — Danish Krone", minorUnits: 2 },
  { code: "MXN", label: "MXN ($) — Mexican Peso", minorUnits: 2 },
  { code: "BRL", label: "BRL (R$) — Brazilian Real", minorUnits: 2 },
  { code: "INR", label: "INR (₹) — Indian Rupee", minorUnits: 2 },
  { code: "SGD", label: "SGD ($) — Singapore Dollar", minorUnits: 2 },
  { code: "HKD", label: "HKD ($) — Hong Kong Dollar", minorUnits: 2 },
  { code: "PLN", label: "PLN (zł) — Polish Zloty", minorUnits: 2 },
  { code: "CZK", label: "CZK (Kč) — Czech Koruna", minorUnits: 2 },
  { code: "CNY", label: "CNY (¥) — Chinese Yuan", minorUnits: 2 },
  { code: "TWD", label: "TWD (NT$) — New Taiwan Dollar", minorUnits: 2 },
  { code: "TRY", label: "TRY (₺) — Turkish Lira", minorUnits: 2 },
  { code: "JPY", label: "JPY (¥) — Japanese Yen", minorUnits: 0 },
  { code: "KRW", label: "KRW (₩) — South Korean Won", minorUnits: 0 },
];

const currencyDisplayNamesCache = new Map<string, Intl.DisplayNames | null>();

export function formatCurrencyOptionLabel(option: CurrencyOption, locale?: string): string {
  const resolved = resolveActiveLocale(locale) ?? "en";
  let displayNames = currencyDisplayNamesCache.get(resolved);
  if (displayNames === undefined) {
    try {
      displayNames =
        typeof Intl !== "undefined" && typeof Intl.DisplayNames === "function"
          ? new Intl.DisplayNames([resolved], { type: "currency" })
          : null;
    } catch {
      displayNames = null;
    }
    currencyDisplayNamesCache.set(resolved, displayNames);
  }
  const localizedName = displayNames?.of(option.code);
  if (!localizedName || localizedName === option.code) {
    return option.label;
  }
  const sepIdx = option.label.indexOf(" — ");
  const prefix = sepIdx >= 0 ? option.label.slice(0, sepIdx) : option.code;
  return `${prefix} — ${localizedName}`;
}

const MINOR_UNITS_MAP = new Map<string, number>(
  SUPPORTED_CURRENCIES.map((c) => [c.code, c.minorUnits])
);

export function normalizeCurrencyCode(code?: string | null): string {
  const upper = (code ?? "").trim().toUpperCase();
  return MINOR_UNITS_MAP.has(upper) ? upper : DEFAULT_CURRENCY_CODE;
}

export function getCurrencyMinorUnits(code?: string | null): number {
  return MINOR_UNITS_MAP.get(normalizeCurrencyCode(code)) ?? 2;
}

export function formatMinorUnits(
  minorUnits: number,
  currencyCode?: string | null,
  locale?: string
): string {
  const code = normalizeCurrencyCode(currencyCode);
  const exp = getCurrencyMinorUnits(code);
  const major = minorUnits / Math.pow(10, exp);
  return new Intl.NumberFormat(resolveActiveLocale(locale), {
    style: "currency",
    currency: code,
    minimumFractionDigits: exp,
    maximumFractionDigits: exp,
  }).format(major);
}

const UNIT_LABEL_MAP: Record<string, string> = {
  fl_oz: "fl oz",
  "100ml": "100 ml",
  "100g": "100 g",
  short_ton: "short ton",
};

export function formatUnitLabel(unit: string): string {
  return i18n.t(`units.${unit}` as never, { defaultValue: UNIT_LABEL_MAP[unit] ?? unit });
}

export function formatUnitPrice(
  unitPriceMinorUnits: number,
  unit: string,
  currencyCode?: string | null,
  locale?: string
): string {
  const code = normalizeCurrencyCode(currencyCode);
  const exp = getCurrencyMinorUnits(code);
  const major = unitPriceMinorUnits / Math.pow(10, exp);
  // Use up to 3 decimal places when a 2-decimal currency has sub-cent rates (< 1 cent).
  let maxFrac = exp;
  if (exp === 2 && unitPriceMinorUnits > 0 && unitPriceMinorUnits < 1) {
    maxFrac = 3;
  }
  const formatted = new Intl.NumberFormat(resolveActiveLocale(locale), {
    style: "currency",
    currency: code,
    minimumFractionDigits: exp,
    maximumFractionDigits: maxFrac,
  }).format(major);
  return `${formatted} / ${formatUnitLabel(unit)}`;
}

export type PriceEntryMode = "each" | "total" | "unit";

const MATH_OPERATOR_PATTERN = /[+\-*/×÷()]/;

export function parsePriceInputToMinorUnits(
  raw: string,
  currencyCode?: string | null
): number | null | "invalid" {
  const trimmed = raw.trim();
  if (trimmed === "") return null;

  const exp = getCurrencyMinorUnits(currencyCode);

  if (MATH_OPERATOR_PATTERN.test(trimmed)) {
    const evaluated = evaluateMathExpression(trimmed);
    if (evaluated === null || !Number.isFinite(evaluated) || evaluated < 0) {
      return "invalid";
    }
    const factor = Math.pow(10, exp);
    const rounded = Math.round(evaluated * factor);
    return Number.isSafeInteger(rounded) ? rounded : "invalid";
  }

  if (exp === 0) {
    if (!/^\d+$/.test(trimmed)) return "invalid";
    const parsed = Number(trimmed);
    return Number.isSafeInteger(parsed) ? parsed : "invalid";
  }

  const match = trimmed.match(/^(\d+)(?:[.,](\d*))?$|^()[.,](\d+)$/);
  if (!match) return "invalid";
  const wholePart = match[1] ?? "0";
  const fracPart = match[2] ?? match[4] ?? "";
  if (fracPart.length > exp) return "invalid";

  const paddedFrac = fracPart.padEnd(exp, "0");
  const combined = Number(wholePart) * Math.pow(10, exp) + Number(paddedFrac || "0");
  return Number.isSafeInteger(combined) ? combined : "invalid";
}

export function computeItemPriceMinorUnits(
  parsedMinorUnits: number | null,
  mode: PriceEntryMode,
  quantity: number,
  measurementValue?: number | null
): number | null {
  if (parsedMinorUnits === null) return null;
  if (mode === "each") return parsedMinorUnits;
  if (mode === "unit") {
    if (
      measurementValue == null ||
      !Number.isFinite(measurementValue) ||
      measurementValue <= 0
    ) {
      return null;
    }
    return Math.round(parsedMinorUnits * measurementValue);
  }
  const divisor = Number.isFinite(quantity) && quantity > 1 ? quantity : 1;
  return Math.round(parsedMinorUnits / divisor);
}

export function resolvePriceDraftOnBlur(
  raw: string,
  currencyCode?: string | null,
  locale?: string
): string {
  const trimmed = raw.trim();
  if (trimmed === "") {
    return raw;
  }
  const parsed = parsePriceInputToMinorUnits(trimmed, currencyCode);
  if (parsed === null || parsed === "invalid") {
    return raw;
  }
  if (MATH_OPERATOR_PATTERN.test(trimmed)) {
    return minorUnitsToInputString(parsed, currencyCode, locale);
  }
  if (/[.,]/.test(trimmed)) {
    return trimmed.replace(/[.,]/, getDecimalSeparator(locale));
  }
  return raw;
}

export function minorUnitsToInputString(
  minorUnits: number | null | undefined,
  currencyCode?: string | null,
  locale?: string
): string {
  if (minorUnits == null || !Number.isFinite(minorUnits)) return "";
  const exp = getCurrencyMinorUnits(currencyCode);
  if (exp === 0) return String(Math.round(minorUnits));
  const factor = Math.pow(10, exp);
  const whole = Math.floor(minorUnits / factor);
  const frac = Math.round(minorUnits % factor)
    .toString()
    .padStart(exp, "0");
  return `${whole}${getDecimalSeparator(locale)}${frac}`;
}
