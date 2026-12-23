import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOCALES_DIR = path.resolve(__dirname, "../../src/locales");
const SOURCE_LOCALE = "en";
const TARGET_LOCALES = ["de", "fr", "es", "nl"] as const;
const PLURAL_SUFFIXES = ["_zero", "_one", "_two", "_few", "_many", "_other"];

type FlatMap = Map<string, string>;

function flatten(obj: unknown, prefix = "", out: FlatMap = new Map()): FlatMap {
  if (obj === null || typeof obj !== "object" || Array.isArray(obj)) {
    throw new Error(`Expected JSON object at "${prefix || "<root>"}"`);
  }
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === "object" && !Array.isArray(v)) {
      flatten(v, key, out);
    } else if (typeof v === "string") {
      out.set(key, v);
    } else {
      throw new Error(`Expected string or object at "${key}", got ${typeof v}`);
    }
  }
  return out;
}

function stripPluralSuffix(key: string): string | null {
  for (const suffix of PLURAL_SUFFIXES) {
    if (key.endsWith(suffix)) {
      return key.slice(0, -suffix.length);
    }
  }
  return null;
}

function extractPlaceholders(str: string): string[] {
  const matches = str.match(/\{\{\s*[^}]+\s*\}\}/g) ?? [];
  return Array.from(new Set(matches.map((m) => m.replace(/\s+/g, "")))).sort();
}

function loadLocale(locale: string): FlatMap {
  const filePath = path.join(LOCALES_DIR, `${locale}.json`);
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing locale file: ${filePath}`);
  }
  const raw = fs.readFileSync(filePath, "utf8");
  const parsed: unknown = JSON.parse(raw);
  return flatten(parsed);
}

function main(): void {
  const errors: string[] = [];
  let source: FlatMap;

  try {
    source = loadLocale(SOURCE_LOCALE);
  } catch (err) {
    console.error(`[i18n:check] Failed to load ${SOURCE_LOCALE}.json: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }

  const sourcePluralBases = new Map<string, string>(); // baseKey -> representative source value key
  for (const key of source.keys()) {
    const base = stripPluralSuffix(key);
    if (base !== null && !sourcePluralBases.has(base)) {
      sourcePluralBases.set(base, key);
    }
  }

  for (const locale of TARGET_LOCALES) {
    let target: FlatMap;
    try {
      target = loadLocale(locale);
    } catch (err) {
      errors.push(`${locale}.json: invalid JSON or structure (${err instanceof Error ? err.message : String(err)})`);
      continue;
    }

    // 1. Check missing keys (exact match required for every en key).
    for (const key of source.keys()) {
      if (!target.has(key)) {
        errors.push(`${locale}.json: missing key "${key}"`);
      }
    }

    // 2. Check extra/obsolete keys (allow CLDR plural variants whose base exists in en).
    for (const key of target.keys()) {
      if (!source.has(key)) {
        const base = stripPluralSuffix(key);
        if (base === null || !sourcePluralBases.has(base)) {
          errors.push(`${locale}.json: extra/obsolete key "${key}"`);
        }
      }
    }

    // 3. Check empty values & {{placeholder}} parity.
    for (const [key, targetVal] of target.entries()) {
      const refKey = source.has(key)
        ? key
        : (() => {
            const base = stripPluralSuffix(key);
            return base !== null ? sourcePluralBases.get(base) : undefined;
          })();
      if (!refKey) continue;
      const sourceVal = source.get(refKey)!;

      if (sourceVal.trim() !== "" && targetVal.trim() === "") {
        errors.push(`${locale}.json: empty translation for key "${key}"`);
        continue;
      }

      const expected = extractPlaceholders(sourceVal);
      const actual = extractPlaceholders(targetVal);
      if (expected.join(",") !== actual.join(",")) {
        errors.push(
          `${locale}.json: placeholder mismatch for "${key}" (expected [${expected.join(", ")}], got [${actual.join(", ")}])`
        );
      }
    }
  }

  if (errors.length > 0) {
    console.error(`[i18n:check] Found ${errors.length} issue(s):`);
    for (const e of errors) {
      console.error(`  - ${e}`);
    }
    process.exit(1);
  }

  console.log(
    `[i18n:check] OK — ${source.size} source keys verified across ${TARGET_LOCALES.join(", ")}.`
  );
}

main();
