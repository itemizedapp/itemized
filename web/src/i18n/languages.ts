export type SupportedLanguage = "en" | "de" | "fr" | "es" | "nl";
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
];

const SUPPORTED_SET = new Set<string>(SUPPORTED_LANGUAGES.map((l) => l.code));

export function normalizeLanguageCode(raw: unknown): SupportedLanguage | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().toLowerCase().replace(/_/g, "-");
  if (!cleaned) return null;
  const primary = cleaned.split("-")[0];
  return SUPPORTED_SET.has(primary) ? (primary as SupportedLanguage) : null;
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
