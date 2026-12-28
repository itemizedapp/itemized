import React, { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Trans, useTranslation } from "react-i18next";
import { HelpCircle, Monitor, Moon, Sun } from "lucide-react";
import { apiFetch, AuthStatus, ThemePreference, User } from "../../api";
import { useHelp } from "../HelpContext";
import { useLanguage } from "../LanguageContext";
import { useTheme } from "../ThemeContext";
import {
  getLanguageNativeName,
  LanguagePreference,
  normalizeLanguagePreference,
  SUPPORTED_LANGUAGES,
} from "../../i18n/languages";
import {
  readScannerCameraDefault,
  ScannerCameraDefault,
  writeScannerCameraDefault,
} from "../../utils/scannerPreferences";
import { CARD_CLASS, INPUT_CLASS, LEARN_MORE_CLASS, SettingsFeedbackProps } from "./styles";

interface AccountPreferencesPanelProps extends SettingsFeedbackProps {
  user: User;
  authMode?: "local" | "home_assistant";
}

const THEME_OPTIONS: Array<{
  value: ThemePreference;
  labelKey: "common.system" | "common.light" | "common.dark";
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { value: "system", labelKey: "common.system", icon: Monitor },
  { value: "light", labelKey: "common.light", icon: Sun },
  { value: "dark", labelKey: "common.dark", icon: Moon },
];

export const AccountPreferencesPanel: React.FC<AccountPreferencesPanelProps> = ({
  user,
  demoMode = false,
  authMode = "local",
  onFlash,
  onError,
}) => {
  const qc = useQueryClient();
  const { t } = useTranslation();
  const { openHelpForScreen } = useHelp();
  const { preference, setPreference } = useTheme();
  const {
    preference: languagePreference,
    defaultResolvedLanguage,
    setPreference: setLanguagePreference,
  } = useLanguage();
  const homeAssistantMode = authMode === "home_assistant";
  const displayLabel = user.display_name || user.username || user.email;

  const [accountEmail, setAccountEmail] = useState(user.email);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [savingTheme, setSavingTheme] = useState(false);
  const [savingLanguage, setSavingLanguage] = useState(false);
  const [quickActionsEnabled, setQuickActionsEnabled] = useState(user.quick_actions_enabled !== false);
  const [savingQuickActions, setSavingQuickActions] = useState(false);
  const [scannerCameraDefault, setScannerCameraDefault] = useState<ScannerCameraDefault>(() =>
    readScannerCameraDefault()
  );
  const { data: authStatus } = useQuery({
    queryKey: ["auth-status"],
    queryFn: () => apiFetch<AuthStatus>("/api/auth/status"),
  });
  const availablePrinters = authStatus?.available_printers ?? [];
  const householdDefaultPrinter =
    availablePrinters.find((pr) => pr.id === authStatus?.default_printer_id) ??
    availablePrinters[0];
  const [defaultPrinterId, setDefaultPrinterId] = useState<number | null>(
    user.default_printer_id ?? null
  );
  const [savingDefaultPrinter, setSavingDefaultPrinter] = useState(false);

  useEffect(() => {
    setDefaultPrinterId(user.default_printer_id ?? null);
  }, [user.default_printer_id]);

  useEffect(() => {
    setAccountEmail(user.email);
  }, [user.email]);

  useEffect(() => {
    setQuickActionsEnabled(user.quick_actions_enabled !== false);
  }, [user.quick_actions_enabled]);

  const handleSelectTheme = async (next: ThemePreference) => {
    if (next === preference || savingTheme) return;
    const previous = preference;
    setPreference(next);
    if (demoMode) {
      onFlash(t("settings.account.themeDemoNotice"));
      return;
    }
    setSavingTheme(true);
    try {
      const res = await apiFetch<{ user: User }>("/api/auth/account", {
        method: "PATCH",
        body: JSON.stringify({ theme: next }),
      });
      qc.setQueryData<AuthStatus>(["auth-status"], (prev) =>
        prev ? { ...prev, user: res.user ?? (prev.user ? { ...prev.user, theme: next } : null) } : prev
      );
      onFlash(t("settings.account.themeSaved"));
    } catch (err) {
      setPreference(previous);
      onError(err instanceof Error ? err.message : t("settings.account.themeSaveError"));
    } finally {
      setSavingTheme(false);
    }
  };

  const handleToggleQuickActions = async (next: boolean) => {
    if (savingQuickActions) return;
    const previous = quickActionsEnabled;
    setQuickActionsEnabled(next);
    if (demoMode) {
      qc.setQueryData<AuthStatus>(["auth-status"], (prev) =>
        prev && prev.user ? { ...prev, user: { ...prev.user, quick_actions_enabled: next } } : prev
      );
      onFlash(t("settings.account.quickActionsDemoNotice"));
      return;
    }
    setSavingQuickActions(true);
    try {
      const res = await apiFetch<{ user: User }>("/api/auth/account", {
        method: "PATCH",
        body: JSON.stringify({ quick_actions_enabled: next }),
      });
      qc.setQueryData<AuthStatus>(["auth-status"], (prev) =>
        prev ? { ...prev, user: res.user ?? (prev.user ? { ...prev.user, quick_actions_enabled: next } : null) } : prev
      );
      onFlash(t("settings.account.quickActionsSaved"));
    } catch (err) {
      setQuickActionsEnabled(previous);
      onError(err instanceof Error ? err.message : t("settings.account.quickActionsSaveError"));
    } finally {
      setSavingQuickActions(false);
    }
  };

  const handleSelectLanguage = async (raw: string) => {
    const next: LanguagePreference = normalizeLanguagePreference(raw);
    if (next === languagePreference || savingLanguage) return;
    const previous = languagePreference;
    setLanguagePreference(next);
    if (demoMode) {
      onFlash(t("settings.account.languageDemoNotice"));
      return;
    }
    setSavingLanguage(true);
    try {
      const res = await apiFetch<{ user: User }>("/api/auth/account", {
        method: "PATCH",
        body: JSON.stringify({ language: next }),
      });
      qc.setQueryData<AuthStatus>(["auth-status"], (prev) =>
        prev ? { ...prev, user: res.user ?? (prev.user ? { ...prev.user, language: next } : null) } : prev
      );
      onFlash(t("settings.account.languageSaved"));
    } catch (err) {
      setLanguagePreference(previous);
      onError(err instanceof Error ? err.message : t("settings.account.languageSaveError"));
    } finally {
      setSavingLanguage(false);
    }
  };

  const handleSelectScannerCamera = (next: ScannerCameraDefault) => {
    if (next === scannerCameraDefault) return;
    writeScannerCameraDefault(next);
    setScannerCameraDefault(next);
    onFlash(t("settings.account.scannerCameraSaved"));
  };

  const handleSelectDefaultPrinter = async (raw: string) => {
    const nextId = raw === "" ? null : Number(raw);
    if (nextId !== null && (!Number.isInteger(nextId) || nextId <= 0)) return;
    if (nextId === defaultPrinterId || savingDefaultPrinter) return;
    const previous = defaultPrinterId;
    setDefaultPrinterId(nextId);
    if (demoMode) {
      qc.setQueryData<AuthStatus>(["auth-status"], (prev) =>
        prev && prev.user
          ? { ...prev, user: { ...prev.user, default_printer_id: nextId } }
          : prev
      );
      onFlash(t("settings.account.defaultPrinterDemoNotice"));
      return;
    }
    setSavingDefaultPrinter(true);
    try {
      const res = await apiFetch<{ user: User }>("/api/auth/account", {
        method: "PATCH",
        body: JSON.stringify({ default_printer_id: nextId }),
      });
      qc.setQueryData<AuthStatus>(["auth-status"], (prev) =>
        prev
          ? {
              ...prev,
              user:
                res.user ??
                (prev.user ? { ...prev.user, default_printer_id: nextId } : null),
            }
          : prev
      );
      onFlash(t("settings.account.defaultPrinterSaved"));
    } catch (err) {
      setDefaultPrinterId(previous);
      onError(
        err instanceof Error ? err.message : t("settings.account.defaultPrinterSaveError")
      );
    } finally {
      setSavingDefaultPrinter(false);
    }
  };

  const saveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/auth/account", {
        method: "PATCH",
        body: JSON.stringify({
          email: accountEmail,
          ...(newPassword ? { current_password: currentPassword, new_password: newPassword } : {}),
        }),
      });
      setCurrentPassword("");
      setNewPassword("");
      onFlash(t("settings.account.accountUpdated"));
    } catch (err) {
      onError(err instanceof Error ? err.message : t("settings.account.accountUpdateError"));
    }
  };

  return (
    <div className="space-y-6">
      {homeAssistantMode ? (
        <section className={CARD_CLASS}>
          <div className="flex items-center gap-3">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">{t("settings.account.title")}</h2>
            <button
              type="button"
              data-help-screen="settings/account"
              onClick={() => openHelpForScreen("settings/account")}
              className={LEARN_MORE_CLASS}
            >
              <HelpCircle className="h-3.5 w-3.5" /> {t("common.learnMore")}
            </button>
          </div>
          <p className="text-sm text-slate-700 dark:text-slate-300">
            <Trans
              i18nKey="settings.account.signedInAs"
              values={{ displayLabel }}
              components={{ name: <span className="font-medium" /> }}
            />
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t("settings.account.haManaged")}
          </p>
        </section>
      ) : (
      <form onSubmit={saveAccount} className={CARD_CLASS}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">{t("settings.account.title")}</h2>
            <button
              type="button"
              data-help-screen="settings/account"
              onClick={() => openHelpForScreen("settings/account")}
              className={LEARN_MORE_CLASS}
            >
              <HelpCircle className="h-3.5 w-3.5" /> {t("common.learnMore")}
            </button>
          </div>
          {demoMode && <span className="text-xs text-amber-700 dark:text-amber-300">{t("settings.disabledInDemoMode")}</span>}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="block text-xs text-slate-600 dark:text-slate-400">
            {t("settings.account.emailLabel")}
            <input
              type="email"
              required
              disabled={demoMode}
              value={accountEmail}
              onChange={(e) => setAccountEmail(e.target.value)}
              className={INPUT_CLASS}
            />
          </label>
          <label className="block text-xs text-slate-600 dark:text-slate-400">
            {t("settings.account.currentPasswordLabel")}
            <input
              type="password"
              disabled={demoMode}
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder={t("settings.account.currentPasswordPlaceholder")}
              className={INPUT_CLASS}
            />
          </label>
          <label className="block text-xs text-slate-600 dark:text-slate-400">
            {t("settings.account.newPasswordLabel")}
            <input
              type="password"
              disabled={demoMode}
              minLength={newPassword ? 8 : undefined}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder={t("settings.account.newPasswordPlaceholder")}
              className={INPUT_CLASS}
            />
          </label>
        </div>
        <button
          type="submit"
          disabled={demoMode}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {t("settings.account.updateAccount")}
        </button>
      </form>
      )}

      <section className={CARD_CLASS}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">{t("settings.account.appearance")}</h2>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
              {demoMode
                ? t("settings.account.appearanceDemoDescription")
                : t("settings.account.appearanceDescription")}
            </p>
          </div>
          <div
            role="radiogroup"
            aria-label={t("settings.account.themeModeAriaLabel")}
            className="inline-grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-950"
          >
            {THEME_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const selected = preference === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={savingTheme}
                  onClick={() => void handleSelectTheme(opt.value)}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    selected
                      ? "bg-white text-slate-900 shadow-xs dark:bg-indigo-600 dark:text-white dark:shadow-none"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{t(opt.labelKey)}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">{t("settings.account.quickActions")}</h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {t("settings.account.quickActionsDescription")}
            </p>
          </div>
          <div
            role="radiogroup"
            aria-label={t("settings.account.quickActionsAriaLabel")}
            className="inline-grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-950"
          >
            {[
              { value: true, label: t("common.enabled") },
              { value: false, label: t("common.disabled") },
            ].map((opt) => {
              const selected = quickActionsEnabled === opt.value;
              return (
                <button
                  key={String(opt.value)}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={savingQuickActions}
                  onClick={() => {
                    if (opt.value !== quickActionsEnabled) {
                      void handleToggleQuickActions(opt.value);
                    }
                  }}
                  className={`inline-flex items-center justify-center rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    selected
                      ? "bg-white text-slate-900 shadow-xs dark:bg-indigo-600 dark:text-white dark:shadow-none"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                  }`}
                >
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              {t("settings.account.language")}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {t("settings.account.languageDescription")}
            </p>
          </div>
          <select
            aria-label={t("settings.account.language")}
            disabled={savingLanguage}
            value={languagePreference}
            onChange={(e) => void handleSelectLanguage(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            <option value="">
              {t("settings.account.languageDefault", {
                language: getLanguageNativeName(defaultResolvedLanguage),
              })}
            </option>
            {SUPPORTED_LANGUAGES.map((opt) => (
              <option key={opt.code} value={opt.code}>
                {opt.nativeName}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">{t("settings.account.scannerCamera")}</h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {t("settings.account.scannerCameraDescription")}
            </p>
          </div>
          <div
            role="radiogroup"
            aria-label={t("settings.account.scannerCameraAriaLabel")}
            className="inline-grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-950"
          >
            {([
              { value: "auto", label: t("common.auto") },
              { value: "on", label: t("common.on") },
              { value: "off", label: t("common.off") },
            ] as Array<{ value: ScannerCameraDefault; label: string }>).map((opt) => {
              const selected = scannerCameraDefault === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => handleSelectScannerCamera(opt.value)}
                  className={`inline-flex items-center justify-center rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    selected
                      ? "bg-white text-slate-900 shadow-xs dark:bg-indigo-600 dark:text-white dark:shadow-none"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                  }`}
                >
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {availablePrinters.length >= 2 && householdDefaultPrinter && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                {t("settings.account.defaultPrinter")}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {t("settings.account.defaultPrinterDescription")}
              </p>
            </div>
            <select
              aria-label={t("settings.account.defaultPrinter")}
              disabled={savingDefaultPrinter}
              value={
                defaultPrinterId != null &&
                availablePrinters.some((pr) => pr.id === defaultPrinterId)
                  ? String(defaultPrinterId)
                  : ""
              }
              onChange={(e) => void handleSelectDefaultPrinter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <option value="">
                {t("settings.account.defaultPrinterHouseholdDefault", {
                  printer: householdDefaultPrinter.name,
                })}
              </option>
              {availablePrinters.map((pr) => (
                <option key={pr.id} value={String(pr.id)}>
                  {pr.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </section>
    </div>
  );
};
