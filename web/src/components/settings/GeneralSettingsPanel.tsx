import React, { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { HelpCircle } from "lucide-react";
import { apiFetch, AppSettings } from "../../api";
import { DEFAULT_CURRENCY_CODE, normalizeCurrencyCode, SUPPORTED_CURRENCIES } from "../../utils/currency";
import { useHelp } from "../HelpContext";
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

export const GeneralSettingsPanel: React.FC<GeneralSettingsPanelProps> = ({
  settings,
  onFlash,
  onError,
}) => {
  const qc = useQueryClient();
  const { openHelpForScreen } = useHelp();

  const [baseUrl, setBaseUrl] = useState("");
  const [baseUrlDirty, setBaseUrlDirty] = useState(false);
  const [avgCount, setAvgCount] = useState(3);
  const [auditIntervalDays, setAuditIntervalDays] = useState(90);
  const [currencyCode, setCurrencyCode] = useState(DEFAULT_CURRENCY_CODE);
  const [timezone, setTimezone] = useState("");
  const [timezoneDirty, setTimezoneDirty] = useState(false);
  const managed = settings?.base_url_source === "env" || settings?.base_url_source === "managed";
  const managedBy = settings?.base_url_source === "managed" ? "operator" : "BASE_URL";
  const timezoneOptions = useMemo(() => {
    const options = new Set(TIMEZONE_OPTIONS);
    options.add("UTC");
    const configured = settings?.timezone_configured?.trim();
    if (configured) options.add(configured);
    return Array.from(options).sort((a, b) => a.localeCompare(b));
  }, [settings?.timezone_configured]);
  const serverDefaultTimezone = settings?.timezone?.trim() || "server local timezone";

  useEffect(() => {
    if (!settings) return;
    setBaseUrl(managed ? settings.base_url : settings.base_url_configured ?? "");
    setBaseUrlDirty(false);
    setAvgCount(settings.due_date_average_count);
    setAuditIntervalDays(settings.audit_interval_days ?? 90);
    setCurrencyCode(normalizeCurrencyCode(settings.currency_code));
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
      if (!managed && baseUrlDirty) {
        payload.base_url = baseUrl;
      }
      await apiFetch("/api/settings", {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      void qc.invalidateQueries({ queryKey: ["settings"] });
      void qc.invalidateQueries({ queryKey: ["auth-status"] });
      onFlash("General settings saved.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to save general settings");
    }
  };

  return (
    <form onSubmit={handleSave} className={CARD_CLASS}>
      <div>
        <div className="flex items-center gap-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">Instance Configuration</h2>
          <button
            type="button"
            data-help-screen="settings/instance"
            onClick={() => openHelpForScreen("settings/instance")}
            className={LEARN_MORE_CLASS}
          >
            <HelpCircle className="h-3.5 w-3.5" /> Learn more
          </button>
        </div>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          Configure your public URL for printed QR labels, household currency, timezone, and default due-date averaging.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="flex flex-col justify-between text-xs text-slate-600 dark:text-slate-400">
          Base URL (encoded in QR labels)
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
          Due Date Rolling Average Count
          <NumberInput min={1} fallback={3} required value={avgCount} onChange={setAvgCount} className={INPUT_CLASS} />
        </label>
        <label className="flex flex-col justify-between text-xs text-slate-600 dark:text-slate-400">
          Location Audit Interval (days)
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
          Currency
          <select
            value={currencyCode}
            onChange={(e) => setCurrencyCode(e.target.value)}
            className={INPUT_CLASS}
          >
            {SUPPORTED_CURRENCIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col justify-between text-xs text-slate-600 dark:text-slate-400">
          Household Timezone
          <select
            value={timezone}
            onChange={(e) => {
              setTimezone(e.target.value);
              setTimezoneDirty(true);
            }}
            className={INPUT_CLASS}
          >
            <option value="">Server default ({serverDefaultTimezone})</option>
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
            ? "Managed by operator"
            : "Managed by BASE_URL environment variable"}
        </p>
      )}

      <button
        type="submit"
        className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500"
      >
        Save General Settings
      </button>
    </form>
  );
};
