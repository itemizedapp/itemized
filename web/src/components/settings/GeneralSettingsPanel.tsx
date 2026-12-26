import React, { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ExternalLink, HelpCircle, RefreshCw } from "lucide-react";
import { apiFetch, AppSettings, triggerUpdateCheck } from "../../api";
import {
  DEFAULT_CURRENCY_CODE,
  formatCurrencyOptionLabel,
  normalizeCurrencyCode,
  SUPPORTED_CURRENCIES,
} from "../../utils/currency";
import { normalizeLanguagePreference, SUPPORTED_LANGUAGES } from "../../i18n/languages";
import { useHelp } from "../HelpContext";
import { useLanguage } from "../LanguageContext";
import { NumberInput } from "../NumberInput";
import { CARD_CLASS, INPUT_CLASS, LEARN_MORE_CLASS, SettingsFeedbackProps } from "./styles";

interface GeneralSettingsPanelProps extends SettingsFeedbackProps {
  settings?: AppSettings;
}

const TIMEZONE_OPTIONS: string[] = (() => {
  const intl = Intl as unknown as { supportedValuesOf?: (key: string) => string[] };
  if (typeof intl.supportedValuesOf !== "function") return [];
  try {
    return intl.supportedValuesOf("timeZone");
  } catch {
    return [];
  }
})();

function isNewerStableVersion(current?: string, latest?: string): boolean {
  if (!current || !latest) return false;
  const parse = (raw: string): { major: number; minor: number; patch: number; pre: string } | null => {
    const s = raw.trim().replace(/^v/i, "");
    if (!s || s.toLowerCase() === "dev" || /[\s+]/.test(s)) return null;
    const dash = s.indexOf("-");
    const core = dash >= 0 ? s.slice(0, dash) : s;
    const pre = dash >= 0 ? s.slice(dash + 1) : "";
    if (dash >= 0 && !pre) return null;
    const parts = core.split(".");
    if (parts.length !== 3 || parts.some((p) => !/^\d+$/.test(p))) return null;
    return { major: Number(parts[0]), minor: Number(parts[1]), patch: Number(parts[2]), pre };
  };
  const cur = parse(current);
  const lat = parse(latest);
  if (!cur || !lat || lat.pre) return false;
  if (lat.major !== cur.major) return lat.major > cur.major;
  if (lat.minor !== cur.minor) return lat.minor > cur.minor;
  if (lat.patch !== cur.patch) return lat.patch > cur.patch;
  return cur.pre !== "";
}

export const GeneralSettingsPanel: React.FC<GeneralSettingsPanelProps> = ({
  settings,
  demoMode = false,
  onFlash,
  onError,
}) => {
  const qc = useQueryClient();
  const { t } = useTranslation();
  const { resolvedLanguage } = useLanguage();
  const { openHelpForScreen } = useHelp();

  const [baseUrl, setBaseUrl] = useState("");
  const [baseUrlDirty, setBaseUrlDirty] = useState(false);
  const [avgCount, setAvgCount] = useState(3);
  const [auditIntervalDays, setAuditIntervalDays] = useState(90);
  const [currencyCode, setCurrencyCode] = useState(DEFAULT_CURRENCY_CODE);
  const [defaultLanguage, setDefaultLanguage] = useState("");
  const [defaultLanguageDirty, setDefaultLanguageDirty] = useState(false);
  const [timezone, setTimezone] = useState("");
  const [timezoneDirty, setTimezoneDirty] = useState(false);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [savingUpdateToggle, setSavingUpdateToggle] = useState(false);
  const managed = settings?.base_url_source === "env" || settings?.base_url_source === "managed";
  const langEnvManaged = settings?.default_language_source === "env";
  const langDemoLocked =
    !langEnvManaged && (demoMode || settings?.default_language_source === "demo");
  const langLocked = langEnvManaged || langDemoLocked;
  const managedBy = settings?.base_url_source === "managed" ? "operator" : "BASE_URL";
  const updateLocked =
    demoMode || settings?.update_check_source === "env" || settings?.update_check_source === "managed";
  const updateEnabled = Boolean(settings?.update_check_enabled);
  const updateAvailable = isNewerStableVersion(settings?.app_version, settings?.update_latest_version);
  const currentVersionLabel =
    settings?.app_version && settings.app_version !== "dev" ? `v${settings.app_version}` : settings?.app_version || "dev";
  const lastCheckedLabel = (() => {
    if (!settings?.update_checked_at) return null;
    const parsed = new Date(settings.update_checked_at);
    return Number.isNaN(parsed.getTime()) ? settings.update_checked_at : parsed.toLocaleString(resolvedLanguage);
  })();
  const timezoneOptions = useMemo(() => {
    const options = new Set(TIMEZONE_OPTIONS);
    options.add("UTC");
    const configured = settings?.timezone_configured?.trim();
    if (configured) options.add(configured);
    return Array.from(options).sort((a, b) => a.localeCompare(b, resolvedLanguage));
  }, [settings?.timezone_configured, resolvedLanguage]);
  const serverDefaultTimezone = settings?.timezone?.trim() || t("settings.general.serverLocalTimezone");

  useEffect(() => {
    if (!settings) return;
    setBaseUrl(managed ? settings.base_url : settings.base_url_configured ?? "");
    setBaseUrlDirty(false);
    setAvgCount(settings.due_date_average_count);
    setAuditIntervalDays(settings.audit_interval_days ?? 90);
    setCurrencyCode(normalizeCurrencyCode(settings.currency_code));
    setDefaultLanguage(normalizeLanguagePreference(settings.default_language));
    setDefaultLanguageDirty(false);
    setTimezone(settings.timezone_configured ?? "");
    setTimezoneDirty(false);
  }, [settings, managed]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload: Record<string, unknown> = {
        due_date_average_count: Number(avgCount) || 3,
        audit_interval_days: Number.isFinite(Number(auditIntervalDays)) ? Number(auditIntervalDays) : 90,
        currency_code: currencyCode,
      };
      if (timezoneDirty) {
        payload.timezone = timezone.trim();
      }
      if (!langLocked && defaultLanguageDirty) {
        payload.default_language = defaultLanguage;
      }
      if (!managed && baseUrlDirty) {
        payload.base_url = baseUrl;
      }
      await apiFetch("/api/settings", {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      void qc.invalidateQueries({ queryKey: ["settings"] });
      void qc.invalidateQueries({ queryKey: ["auth-status"] });
      onFlash(t("settings.general.saved"));
    } catch (err) {
      onError(err instanceof Error ? err.message : t("settings.general.saveError"));
    }
  };

  const handleToggleUpdateCheck = async (next: boolean) => {
    setSavingUpdateToggle(true);
    try {
      await apiFetch("/api/settings", {
        method: "PATCH",
        body: JSON.stringify({ update_check_enabled: next }),
      });
      void qc.invalidateQueries({ queryKey: ["settings"] });
      void qc.invalidateQueries({ queryKey: ["auth-status"] });
      onFlash(next ? t("settings.general.updateCheckEnabled") : t("settings.general.updateCheckDisabled"));
    } catch (err) {
      onError(err instanceof Error ? err.message : t("settings.general.updateCheckSaveError"));
    } finally {
      setSavingUpdateToggle(false);
    }
  };

  const handleCheckNow = async () => {
    setCheckingUpdates(true);
    try {
      const updated = await triggerUpdateCheck();
      void qc.invalidateQueries({ queryKey: ["settings"] });
      void qc.invalidateQueries({ queryKey: ["auth-status"] });
      if (isNewerStableVersion(updated.app_version, updated.update_latest_version)) {
        onFlash(t("settings.general.updateAvailable", { version: updated.update_latest_version }));
      } else {
        onFlash(t("settings.general.upToDateLatest"));
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : t("settings.general.updateCheckError"));
    } finally {
      setCheckingUpdates(false);
    }
  };

  return (
    <div className="space-y-6">
    <form onSubmit={handleSave} className={CARD_CLASS}>
      <div>
        <div className="flex items-center gap-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">{t("settings.general.title")}</h2>
          <button
            type="button"
            data-help-screen="settings/instance"
            onClick={() => openHelpForScreen("settings/instance")}
            className={LEARN_MORE_CLASS}
          >
            <HelpCircle className="h-3.5 w-3.5" /> {t("common.learnMore")}
          </button>
        </div>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          {t("settings.general.description")}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="flex flex-col justify-between text-xs text-slate-600 dark:text-slate-400">
          {t("settings.general.baseUrlLabel")}
          <input
            value={baseUrl}
            onChange={(e) => {
              setBaseUrl(e.target.value);
              setBaseUrlDirty(true);
            }}
            readOnly={managed}
            placeholder={managed ? undefined : settings?.base_url}
            aria-readonly={managed || undefined}
            className={`${INPUT_CLASS} ${managed ? "cursor-not-allowed opacity-70" : ""}`}
          />
        </label>
        <label className="flex flex-col justify-between text-xs text-slate-600 dark:text-slate-400">
          {t("settings.general.avgCountLabel")}
          <NumberInput min={1} fallback={3} required value={avgCount} onChange={setAvgCount} className={INPUT_CLASS} />
        </label>
        <label className="flex flex-col justify-between text-xs text-slate-600 dark:text-slate-400">
          {t("settings.general.auditIntervalLabel")}
          <NumberInput
            min={0}
            max={3650}
            fallback={90}
            required
            value={auditIntervalDays}
            onChange={setAuditIntervalDays}
            className={INPUT_CLASS}
          />
        </label>
        <label className="flex flex-col justify-between text-xs text-slate-600 dark:text-slate-400">
          {t("settings.general.currencyLabel")}
          <select
            value={currencyCode}
            onChange={(e) => setCurrencyCode(e.target.value)}
            className={INPUT_CLASS}
          >
            {SUPPORTED_CURRENCIES.map((c) => (
              <option key={c.code} value={c.code}>
                {formatCurrencyOptionLabel(c, resolvedLanguage)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col justify-between text-xs text-slate-600 dark:text-slate-400">
          {t("settings.general.defaultLanguage")}
          <select
            aria-label={t("settings.general.defaultLanguage")}
            value={defaultLanguage}
            disabled={langLocked}
            onChange={(e) => {
              setDefaultLanguage(e.target.value);
              setDefaultLanguageDirty(true);
            }}
            className={`${INPUT_CLASS} ${langLocked ? "cursor-not-allowed opacity-70" : ""}`}
          >
            <option value="">{t("settings.general.defaultLanguageAuto")}</option>
            {SUPPORTED_LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.nativeName}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col justify-between text-xs text-slate-600 dark:text-slate-400">
          {t("settings.general.timezoneLabel")}
          <select
            value={timezone}
            onChange={(e) => {
              setTimezone(e.target.value);
              setTimezoneDirty(true);
            }}
            className={INPUT_CLASS}
          >
            <option value="">{t("settings.general.timezoneServerDefault", { timezone: serverDefaultTimezone })}</option>
            {timezoneOptions.map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </select>
        </label>
      </div>

      {managed && (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {managedBy === "operator"
            ? t("settings.managedByOperator")
            : t("settings.general.baseUrlManagedEnv")}
        </p>
      )}
      {langLocked && (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {langEnvManaged
            ? t("settings.general.defaultLanguageManaged")
            : t("settings.general.defaultLanguageDemoLocked")}
        </p>
      )}

      <button
        type="submit"
        className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500"
      >
        {t("settings.general.saveSettings")}
      </button>
    </form>

    <section className={CARD_CLASS} aria-labelledby="updates-version-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="updates-version-heading" className="text-base font-semibold text-slate-900 dark:text-white">
            {t("settings.general.updatesTitle")}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {t("settings.general.updatesDescription")}{" "}
            <a
              href="https://github.com/itemizedapp/itemized/blob/main/PRIVACY.md"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-0.5 text-indigo-700 hover:underline dark:text-indigo-300"
            >
              {t("settings.general.privacyDetails")} <ExternalLink className="h-3 w-3" />
            </a>
          </p>
        </div>
        <span className="rounded-full bg-slate-100 px-2.5 py-1 font-mono text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200">
          {currentVersionLabel}
        </span>
      </div>

      <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300">
        {updateAvailable && settings?.update_latest_version ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-indigo-800 dark:text-indigo-300">
              {t("settings.general.updateAvailable", { version: settings.update_latest_version })}
            </span>
            {settings.update_release_url && (
              <a
                href={settings.update_release_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-medium text-indigo-700 hover:underline dark:text-indigo-300"
              >
                {t("settings.general.releaseNotes")} <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        ) : settings?.update_latest_version ? (
          <span>{t("settings.general.upToDate", { version: settings.update_latest_version })}</span>
        ) : (
          <span>{t("settings.general.noUpdateCheck")}</span>
        )}
        {lastCheckedLabel && (
          <p className="mt-1 text-slate-500 dark:text-slate-400">{t("settings.general.lastChecked", { date: lastCheckedLabel })}</p>
        )}
      </div>

      <label className={`flex items-start gap-2.5 text-sm text-slate-800 dark:text-slate-200 ${updateLocked ? "cursor-not-allowed opacity-70" : "cursor-pointer"}`}>
        <input
          id="update-check-toggle"
          type="checkbox"
          checked={updateEnabled}
          disabled={updateLocked || savingUpdateToggle}
          onChange={(e) => void handleToggleUpdateCheck(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 dark:border-slate-700 dark:bg-slate-900"
        />
        <span>
          <span className="block font-medium">{t("settings.general.autoCheckLabel")}</span>
          <span className="block text-xs text-slate-500 dark:text-slate-400">
            {t("settings.general.autoCheckDescription")}
          </span>
        </span>
      </label>

      {updateLocked && (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {settings?.update_check_source === "env"
            ? t("settings.general.updateCheckManagedEnv")
            : t("settings.managedByOperator")}
        </p>
      )}

      <div>
        <button
          type="button"
          disabled={!updateEnabled || updateLocked || checkingUpdates}
          onClick={() => void handleCheckNow()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${checkingUpdates ? "animate-spin" : ""}`} />
          {checkingUpdates ? t("common.checking") : t("settings.general.checkNow")}
        </button>
      </div>
    </section>
    </div>
  );
};
