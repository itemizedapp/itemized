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
  it("normalizes BCP-47 tags to Tier 1 primary subtags", () => {
    expect(normalizeLanguageCode("de-DE")).toBe("de");
    expect(normalizeLanguageCode("  NL_be ")).toBe("nl");
    expect(normalizeLanguageCode("es-MX")).toBe("es");
    expect(normalizeLanguageCode("fr")).toBe("fr");
    expect(normalizeLanguageCode("ja-JP")).toBeNull();
    expect(normalizeLanguageCode("")).toBeNull();
  });

  it("detects first supported browser language and falls back to en", () => {
    expect(detectBrowserLanguage(["pt-BR", "nl-BE", "en-US"])).toBe("nl");
    expect(detectBrowserLanguage(["ja-JP", "zh-CN"])).toBe("en");
  });

  it("applies resolution precedence user > instance default > browser > en", () => {
    expect(resolveEffectiveLanguage("fr", "de", ["es-ES"])).toBe("fr");
    expect(resolveEffectiveLanguage("", "de", ["es-ES"])).toBe("de");
    expect(resolveEffectiveLanguage("", "", ["es-ES"])).toBe("es");
    expect(resolveEffectiveLanguage("", "", ["ja-JP"])).toBe("en");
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
