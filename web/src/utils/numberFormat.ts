import i18n from "../i18n";

const decimalSeparatorCache = new Map<string, string>();
const DECIMAL_INPUT_RE = /^-?(?:\d+(?:[.,]\d*)?|[.,]\d+)$/;

/**
 * Returns an explicit locale override when non-empty, otherwise the active i18n locale.
 */
export function resolveActiveLocale(locale?: string): string | undefined {
  if (locale && locale.trim() !== "") return locale.trim();
  const current = i18n.resolvedLanguage || i18n.language;
  return current && current.trim() !== "" ? current : undefined;
}

/**
 * Derives and caches the active locale's decimal separator via Intl.NumberFormat.
 */
export function getDecimalSeparator(locale?: string): string {
  const resolved = resolveActiveLocale(locale);
  const key = resolved ?? "__default__";
  const cached = decimalSeparatorCache.get(key);
  if (cached !== undefined) return cached;

  const sep =
    new Intl.NumberFormat(resolved)
      .formatToParts(1.1)
      .find((part) => part.type === "decimal")?.value ?? ".";
  decimalSeparatorCache.set(key, sep);
  return sep;
}

export interface FormatDecimalNumberOptions {
  locale?: string;
  maximumFractionDigits?: number;
  minimumFractionDigits?: number;
}

/**
 * Formats a finite number using the active locale's decimal separator with grouping disabled.
 */
export function formatDecimalNumber(
  value: number,
  options?: FormatDecimalNumberOptions
): string {
  const normalized = Object.is(value, -0) ? 0 : value;
  const intlOptions: Intl.NumberFormatOptions = {
    useGrouping: false,
    maximumFractionDigits: options?.maximumFractionDigits ?? 4,
  };
  if (options?.minimumFractionDigits !== undefined) {
    intlOptions.minimumFractionDigits = options.minimumFractionDigits;
  }
  return new Intl.NumberFormat(resolveActiveLocale(options?.locale), intlOptions).format(
    normalized
  );
}

/**
 * Converts a canonical dot-decimal string to use the active locale's decimal separator
 * without altering precision or adding grouping separators.
 */
export function formatCanonicalNumericStringForLocale(
  canonical: string,
  locale?: string
): string {
  if (!canonical) return "";
  const sep = getDecimalSeparator(locale);
  return sep === "." ? canonical : canonical.replace(".", sep);
}

/**
 * Parses a plain numeric string accepting either `.` or `,` as a single decimal separator
 * (without thousands separators). Returns null for empty or malformed inputs.
 */
export function parseDecimalString(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "" || !DECIMAL_INPUT_RE.test(trimmed)) return null;
  const num = Number(trimmed.replace(",", "."));
  if (!Number.isFinite(num)) return null;
  return Object.is(num, -0) ? 0 : num;
}
