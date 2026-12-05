import React, { useEffect, useState } from "react";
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
  const [currencyCode, setCurrencyCode] = useState(DEFAULT_CURRENCY_CODE);
  const envManaged = settings?.base_url_source === "env";

  useEffect(() => {
    if (!settings) return;
    setBaseUrl(settings.base_url_source === "env" ? settings.base_url : settings.base_url_configured ?? "");
    setBaseUrlDirty(false);
    setAvgCount(settings.due_date_average_count);
    setCurrencyCode(normalizeCurrencyCode(settings.currency_code));
  }, [settings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload: Record<string, unknown> = {
        due_date_average_count: Number(avgCount) || 3,
        currency_code: currencyCode,
      };
      if (!envManaged && baseUrlDirty) {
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
          Configure your public URL for printed QR labels, household currency, and default due-date averaging.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <label className="block text-xs text-slate-600 dark:text-slate-400">
          Base URL (encoded in QR labels)
          <input
            value={baseUrl}
            onChange={(e) => {
              setBaseUrl(e.target.value);
              setBaseUrlDirty(true);
            }}
            readOnly={envManaged}
            placeholder={envManaged ? undefined : settings?.base_url}
            aria-readonly={envManaged || undefined}
            className={`${INPUT_CLASS} ${envManaged ? "cursor-not-allowed opacity-70" : ""}`}
          />
        </label>
        <label className="block text-xs text-slate-600 dark:text-slate-400">
          Due Date Rolling Average Count
          <NumberInput min={1} fallback={3} required value={avgCount} onChange={setAvgCount} className={INPUT_CLASS} />
        </label>
        <label className="block text-xs text-slate-600 dark:text-slate-400">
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
      </div>

      {envManaged && (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Managed by BASE_URL environment variable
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
