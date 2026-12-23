import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { applyLanguage } from "../i18n";
import {
  detectBrowserLanguage,
  LanguagePreference,
  normalizeLanguagePreference,
  resolveEffectiveLanguage,
  SupportedLanguage,
} from "../i18n/languages";

export const LANGUAGE_STORAGE_KEY = "itemized_language";

interface LanguageContextValue {
  /** Saved preference for this user/browser ("" means inherit default). */
  preference: LanguagePreference;
  /** Effective instance default reported by /api/auth/status ("" means auto/browser). */
  instanceDefault: LanguagePreference;
  /** Language used when preference is "" (instanceDefault -> browser -> en). */
  defaultResolvedLanguage: SupportedLanguage;
  /** Active resolved UI language (user preference -> instanceDefault -> browser -> en). */
  resolvedLanguage: SupportedLanguage;
  setPreference: (next: LanguagePreference) => void;
  setInstanceDefault: (next: LanguagePreference) => void;
}

function readStoredLanguage(): LanguagePreference {
  if (typeof window === "undefined") return "";
  try {
    return normalizeLanguagePreference(window.localStorage.getItem(LANGUAGE_STORAGE_KEY));
  } catch {
    return "";
  }
}

function writeStoredLanguage(next: LanguagePreference): void {
  if (typeof window === "undefined") return;
  try {
    if (next === "") {
      window.localStorage.removeItem(LANGUAGE_STORAGE_KEY);
    } else {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, next);
    }
  } catch {
    // Ignore storage errors (e.g., private browsing quota).
  }
}

const LanguageContext = createContext<LanguageContextValue>({
  preference: "",
  instanceDefault: "",
  defaultResolvedLanguage: "en",
  resolvedLanguage: "en",
  setPreference: () => {},
  setInstanceDefault: () => {},
});

export function useLanguage(): LanguageContextValue {
  return useContext(LanguageContext);
}

interface LanguageProviderProps {
  children: React.ReactNode;
}

export const LanguageProvider: React.FC<LanguageProviderProps> = ({ children }) => {
  const [preference, setPreferenceState] = useState<LanguagePreference>(() => readStoredLanguage());
  const [instanceDefault, setInstanceDefaultState] = useState<LanguagePreference>("");

  const defaultResolvedLanguage = useMemo<SupportedLanguage>(
    () => resolveEffectiveLanguage("", instanceDefault),
    [instanceDefault]
  );

  const resolvedLanguage = useMemo<SupportedLanguage>(() => {
    if (preference) return preference;
    if (instanceDefault) return instanceDefault;
    return detectBrowserLanguage();
  }, [preference, instanceDefault]);

  const setPreference = useCallback((next: LanguagePreference) => {
    const normalized = normalizeLanguagePreference(next);
    setPreferenceState(normalized);
    writeStoredLanguage(normalized);
  }, []);

  const setInstanceDefault = useCallback((next: LanguagePreference) => {
    setInstanceDefaultState(normalizeLanguagePreference(next));
  }, []);

  useEffect(() => {
    void applyLanguage(resolvedLanguage);
  }, [resolvedLanguage]);

  return (
    <LanguageContext.Provider
      value={{
        preference,
        instanceDefault,
        defaultResolvedLanguage,
        resolvedLanguage,
        setPreference,
        setInstanceDefault,
      }}
    >
      {children}
    </LanguageContext.Provider>
  );
};
