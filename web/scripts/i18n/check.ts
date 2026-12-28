import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOCALES_DIR = path.resolve(__dirname, "../../src/locales");
const SOURCE_LOCALE = "en";
const TARGET_LOCALES = [
  "de",
  "fr",
  "es",
  "nl",
  "it",
  "pt-BR",
  "pl",
  "sv",
  "nb",
  "da",
  "fi",
  "cs",
  "ja",
  "zh-CN",
  "zh-TW",
  "ko",
  "tr",
] as const;
const PLURAL_SUFFIXES = ["_zero", "_one", "_two", "_few", "_many", "_other"] as const;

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

function splitPluralKey(key: string): { base: string; category: string } | null {
  for (const suffix of PLURAL_SUFFIXES) {
    if (key.endsWith(suffix)) {
      return { base: key.slice(0, -suffix.length), category: suffix.slice(1) };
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

function parseTargetLocales(argv: string[]): string[] {
  const idx = argv.indexOf("--locale");
  if (idx === -1) {
    return [...TARGET_LOCALES];
  }
  const raw = argv[idx + 1] ?? "";
  const requested = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (requested.length === 0) {
    console.error("[i18n:check] --locale requires a comma-separated list of locale codes.");
    process.exit(1);
  }
  const validSet = new Set<string>(TARGET_LOCALES);
  for (const code of requested) {
    if (!validSet.has(code)) {
      console.error(`[i18n:check] Unknown target locale "${code}".`);
      process.exit(1);
    }
  }
  return requested;
}

function main(): void {
  const localesToCheck = parseTargetLocales(process.argv.slice(2));
  const errors: string[] = [];
  let source: FlatMap;

  try {
    source = loadLocale(SOURCE_LOCALE);
  } catch (err) {
    console.error(`[i18n:check] Failed to load ${SOURCE_LOCALE}.json: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }

  const nonPluralKeys = new Set<string>();
  const sourcePluralBases = new Map<string, string>(); // baseKey -> representative source key (prefer _other)
  for (const key of source.keys()) {
    const plural = splitPluralKey(key);
    if (plural === null) {
      nonPluralKeys.add(key);
      continue;
    }
    if (!sourcePluralBases.has(plural.base) || plural.category === "other") {
      sourcePluralBases.set(plural.base, key);
    }
  }

  for (const locale of localesToCheck) {
    let target: FlatMap;
    try {
      target = loadLocale(locale);
    } catch (err) {
      errors.push(`${locale}.json: invalid JSON or structure (${err instanceof Error ? err.message : String(err)})`);
      continue;
    }

    const requiredPluralCats = new Set<string>(new Intl.PluralRules(locale).resolvedOptions().pluralCategories);

    // 1. Check missing non-plural keys (exact match required).
    for (const key of nonPluralKeys) {
      if (!target.has(key)) {
        errors.push(`${locale}.json: missing key "${key}"`);
      }
    }

    // 2. Check required CLDR plural categories for every plural base in en.json.
    for (const base of sourcePluralBases.keys()) {
      for (const cat of requiredPluralCats) {
        const key = `${base}_${cat}`;
        if (!target.has(key)) {
          errors.push(`${locale}.json: missing CLDR plural key "${key}"`);
        }
      }
    }

    // 3. Check extra/obsolete keys (reject unknown keys and non-CLDR plural categories for this locale).
    for (const key of target.keys()) {
      if (nonPluralKeys.has(key)) continue;
      const plural = splitPluralKey(key);
      if (plural === null || !sourcePluralBases.has(plural.base)) {
        errors.push(`${locale}.json: extra/obsolete key "${key}"`);
      } else if (!requiredPluralCats.has(plural.category)) {
        errors.push(`${locale}.json: unexpected plural category "${key}" for locale ${locale}`);
      }
    }

    // 4. Check empty values & {{placeholder}} parity.
    for (const [key, targetVal] of target.entries()) {
      let refKey: string | undefined;
      if (source.has(key)) {
        refKey = key;
      } else {
        const plural = splitPluralKey(key);
        if (plural !== null) {
          refKey = sourcePluralBases.get(plural.base);
        }
      }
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
    `[i18n:check] OK — ${source.size} source keys verified across ${localesToCheck.join(", ")}.`
  );
}

main();
