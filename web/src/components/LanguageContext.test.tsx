import React from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  detectBrowserLanguage,
  normalizeLanguageCode,
  resolveEffectiveLanguage,
} from "../i18n/languages";
import { LANGUAGE_STORAGE_KEY, LanguageProvider, useLanguage } from "./LanguageContext";

const Probe: React.FC = () => {
  const { preference, instanceDefault, defaultResolvedLanguage, resolvedLanguage, setPreference, setInstanceDefault } =
    useLanguage();
  return (
    <div>
      <span data-testid="pref">{preference || "empty"}</span>
      <span data-testid="inst">{instanceDefault || "empty"}</span>
      <span data-testid="def">{defaultResolvedLanguage}</span>
      <span data-testid="resolved">{resolvedLanguage}</span>
      <button onClick={() => setPreference("fr")}>set-fr</button>
      <button onClick={() => setPreference("")}>reset</button>
      <button onClick={() => setInstanceDefault("de")}>inst-de</button>
    </div>
  );
};

describe("language helpers", () => {
  it("normalizes BCP-47 tags, regional variants, scripts, and aliases canonically", () => {
    expect(normalizeLanguageCode("de-DE")).toBe("de");
    expect(normalizeLanguageCode("  NL_be ")).toBe("nl");
    expect(normalizeLanguageCode("es-MX")).toBe("es");
    expect(normalizeLanguageCode("fr")).toBe("fr");
    expect(normalizeLanguageCode("it-CH")).toBe("it");
    expect(normalizeLanguageCode("pt")).toBe("pt-BR");
    expect(normalizeLanguageCode("pt-BR")).toBe("pt-BR");
    expect(normalizeLanguageCode("pt_PT")).toBe("pt-BR");
    expect(normalizeLanguageCode("pl-PL")).toBe("pl");
    expect(normalizeLanguageCode("sv-SE")).toBe("sv");
    expect(normalizeLanguageCode("nb")).toBe("nb");
    expect(normalizeLanguageCode("nb-NO")).toBe("nb");
    expect(normalizeLanguageCode("no")).toBe("nb");
    expect(normalizeLanguageCode("no-NO")).toBe("nb");
    expect(normalizeLanguageCode("nn-NO")).toBe("nb");
    expect(normalizeLanguageCode("da-DK")).toBe("da");
    expect(normalizeLanguageCode("fi-FI")).toBe("fi");
    expect(normalizeLanguageCode("cs-CZ")).toBe("cs");
    expect(normalizeLanguageCode("ja-JP")).toBe("ja");
    expect(normalizeLanguageCode("zh")).toBe("zh-CN");
    expect(normalizeLanguageCode("zh-CN")).toBe("zh-CN");
    expect(normalizeLanguageCode("zh-SG")).toBe("zh-CN");
    expect(normalizeLanguageCode("zh-Hans")).toBe("zh-CN");
    expect(normalizeLanguageCode("zh-Hans-CN")).toBe("zh-CN");
    expect(normalizeLanguageCode("zh-TW")).toBe("zh-TW");
    expect(normalizeLanguageCode("zh-HK")).toBe("zh-TW");
    expect(normalizeLanguageCode("zh-MO")).toBe("zh-TW");
    expect(normalizeLanguageCode("zh-Hant")).toBe("zh-TW");
    expect(normalizeLanguageCode("zh-Hant-HK")).toBe("zh-TW");
    expect(normalizeLanguageCode("ko-KR")).toBe("ko");
    expect(normalizeLanguageCode("tr-TR")).toBe("tr");
    expect(normalizeLanguageCode("vi-VN")).toBeNull();
    expect(normalizeLanguageCode("ar-SA")).toBeNull();
    expect(normalizeLanguageCode("-de")).toBeNull();
    expect(normalizeLanguageCode("")).toBeNull();
  });

  it("detects first supported browser language and falls back to en", () => {
    expect(detectBrowserLanguage(["vi-VN", "zh-Hant-HK", "en-US"])).toBe("zh-TW");
    expect(detectBrowserLanguage(["vi-VN", "nl-BE", "en-US"])).toBe("nl");
    expect(detectBrowserLanguage(["vi-VN", "ar-SA"])).toBe("en");
  });

  it("applies resolution precedence user > instance default > browser > en", () => {
    expect(resolveEffectiveLanguage("fr", "de", ["es-ES"])).toBe("fr");
    expect(resolveEffectiveLanguage("", "de", ["es-ES"])).toBe("de");
    expect(resolveEffectiveLanguage("", "", ["es-ES"])).toBe("es");
    expect(resolveEffectiveLanguage("", "", ["vi-VN"])).toBe("en");
  });
});

describe("LanguageProvider", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.spyOn(navigator, "languages", "get").mockReturnValue(["en-US"]);
  });

  it("persists preference in localStorage and updates <html lang>", async () => {
    render(
      <LanguageProvider>
        <Probe />
      </LanguageProvider>
    );
    expect(screen.getByTestId("resolved")).toHaveTextContent("en");

    await act(async () => {
      screen.getByText("inst-de").click();
    });
    expect(screen.getByTestId("def")).toHaveTextContent("de");
    expect(screen.getByTestId("resolved")).toHaveTextContent("de");
    await waitFor(() => expect(document.documentElement.lang).toBe("de"));

    await act(async () => {
      screen.getByText("set-fr").click();
    });
    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe("fr");
    expect(screen.getByTestId("resolved")).toHaveTextContent("fr");
    await waitFor(() => expect(document.documentElement.lang).toBe("fr"));

    await act(async () => {
      screen.getByText("reset").click();
    });
    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBeNull();
    expect(screen.getByTestId("resolved")).toHaveTextContent("de");
  });
});
