export type SupportedLanguage =
  | "en"
  | "de"
  | "fr"
  | "es"
  | "nl"
  | "it"
  | "pt-BR"
  | "pl"
  | "sv"
  | "nb"
  | "da"
  | "fi"
  | "cs"
  | "ja"
  | "zh-CN"
  | "zh-TW"
  | "ko"
  | "tr";
export type LanguagePreference = "" | SupportedLanguage;

export interface LanguageOption {
  code: SupportedLanguage;
  nativeName: string;
}

export const SUPPORTED_LANGUAGES: readonly LanguageOption[] = [
  { code: "en", nativeName: "English" },
  { code: "de", nativeName: "Deutsch" },
  { code: "fr", nativeName: "Français" },
  { code: "es", nativeName: "Español" },
  { code: "nl", nativeName: "Nederlands" },
  { code: "it", nativeName: "Italiano" },
  { code: "pt-BR", nativeName: "Português (Brasil)" },
  { code: "pl", nativeName: "Polski" },
  { code: "sv", nativeName: "Svenska" },
  { code: "nb", nativeName: "Norsk bokmål" },
  { code: "da", nativeName: "Dansk" },
  { code: "fi", nativeName: "Suomi" },
  { code: "cs", nativeName: "Čeština" },
  { code: "ja", nativeName: "日本語" },
  { code: "zh-CN", nativeName: "简体中文" },
  { code: "zh-TW", nativeName: "繁體中文" },
  { code: "ko", nativeName: "한국어" },
  { code: "tr", nativeName: "Türkçe" },
];

const STANDARD_LANGUAGE_SET = new Set<string>([
  "en",
  "de",
  "fr",
  "es",
  "nl",
  "it",
  "pl",
  "sv",
  "da",
  "fi",
  "cs",
  "ja",
  "ko",
  "tr",
]);

const TRADITIONAL_ZH_SUBTAGS = new Set<string>(["tw", "hk", "mo", "hant"]);

export function normalizeLanguageCode(raw: unknown): SupportedLanguage | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().toLowerCase().replace(/_/g, "-");
  if (!cleaned) return null;
  const parts = cleaned.split("-");
  const primary = parts[0];
  if (!primary) return null;

  if (primary === "zh") {
    for (let i = 1; i < parts.length; i++) {
      if (TRADITIONAL_ZH_SUBTAGS.has(parts[i])) {
        return "zh-TW";
      }
    }
    return "zh-CN";
  }
  if (primary === "pt") {
    return "pt-BR";
  }
  if (primary === "nb" || primary === "no" || primary === "nn") {
    return "nb";
  }

  return STANDARD_LANGUAGE_SET.has(primary) ? (primary as SupportedLanguage) : null;
}

export function normalizeLanguagePreference(raw: unknown): LanguagePreference {
  return normalizeLanguageCode(raw) ?? "";
}

export function getLanguageNativeName(code: SupportedLanguage): string {
  return SUPPORTED_LANGUAGES.find((l) => l.code === code)?.nativeName ?? "English";
}

export function detectBrowserLanguage(languages?: readonly string[]): SupportedLanguage {
  const candidates: string[] = [];
  if (languages && languages.length > 0) {
    candidates.push(...languages);
  } else if (typeof navigator !== "undefined") {
    if (Array.isArray(navigator.languages) && navigator.languages.length > 0) {
      candidates.push(...navigator.languages);
    }
    if (navigator.language) {
      candidates.push(navigator.language);
    }
  }
  for (const candidate of candidates) {
    const match = normalizeLanguageCode(candidate);
    if (match) return match;
  }
  return "en";
}

export function resolveEffectiveLanguage(
  userPref: LanguagePreference,
  instanceDefault: LanguagePreference,
  browserLangs?: readonly string[]
): SupportedLanguage {
  const userNorm = normalizeLanguageCode(userPref);
  if (userNorm) return userNorm;
  const instNorm = normalizeLanguageCode(instanceDefault);
  if (instNorm) return instNorm;
  return detectBrowserLanguage(browserLangs);
}
