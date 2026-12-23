import React, { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { CheckCircle2, ExternalLink, HelpCircle, Loader2, Sparkles, XCircle } from "lucide-react";
import { apiFetch, AppSettings } from "../../api";
import { useHelp } from "../HelpContext";
import { CARD_CLASS, INPUT_CLASS, LEARN_MORE_CLASS, SettingsFeedbackProps } from "./styles";

interface AiClassificationPanelProps extends SettingsFeedbackProps {
  settings?: AppSettings;
}

interface AiPreset {
  id: "gemini" | "groq" | "ollama";
  name: string;
  badgeKey: "settings.ai.presets.gemini.badge" | "settings.ai.presets.groq.badge" | "settings.ai.presets.ollama.badge";
  summaryKey: "settings.ai.presets.gemini.summary" | "settings.ai.presets.groq.summary" | "settings.ai.presets.ollama.summary";
  provider: string;
  model: string;
  receiptModel: string;
  baseUrl: string;
  keyUrl?: string;
  keyLabelKey?: "settings.ai.presets.gemini.keyLabel" | "settings.ai.presets.groq.keyLabel";
  noteKey: "settings.ai.presets.gemini.note" | "settings.ai.presets.groq.note" | "settings.ai.presets.ollama.note";
}

const AI_PRESETS: AiPreset[] = [
  {
    id: "gemini",
    name: "Google Gemini",
    badgeKey: "settings.ai.presets.gemini.badge",
    summaryKey: "settings.ai.presets.gemini.summary",
    provider: "gemini",
    model: "gemini-flash-lite-latest",
    receiptModel: "gemini-flash-lite-latest",
    baseUrl: "",
    keyUrl: "https://aistudio.google.com/apikey",
    keyLabelKey: "settings.ai.presets.gemini.keyLabel",
    noteKey: "settings.ai.presets.gemini.note",
  },
  {
    id: "groq",
    name: "Groq",
    badgeKey: "settings.ai.presets.groq.badge",
    summaryKey: "settings.ai.presets.groq.summary",
    provider: "openai-compatible",
    model: "openai/gpt-oss-20b",
    receiptModel: "",
    baseUrl: "https://api.groq.com/openai/v1",
    keyUrl: "https://console.groq.com/keys",
    keyLabelKey: "settings.ai.presets.groq.keyLabel",
    noteKey: "settings.ai.presets.groq.note",
  },
  {
    id: "ollama",
    name: "Ollama",
    badgeKey: "settings.ai.presets.ollama.badge",
    summaryKey: "settings.ai.presets.ollama.summary",
    provider: "openai-compatible",
    model: "",
    receiptModel: "",
    baseUrl: "http://ollama:11434/v1",
    noteKey: "settings.ai.presets.ollama.note",
  },
];

interface LlmFeatureProbe {
  tested: boolean;
  ok: boolean;
  error?: string;
}

interface LlmTestResponse {
  ok: boolean;
  classification: LlmFeatureProbe;
  receipt: LlmFeatureProbe;
}

export const AiClassificationPanel: React.FC<AiClassificationPanelProps> = ({
  settings,
  demoMode = false,
  onFlash,
  onError,
}) => {
  const qc = useQueryClient();
  const { t } = useTranslation();
  const { openHelpForScreen } = useHelp();

  const [llmProvider, setLlmProvider] = useState("");
  const [llmModel, setLlmModel] = useState("");
  const [llmReceiptModel, setLlmReceiptModel] = useState("");
  const [llmBaseUrl, setLlmBaseUrl] = useState("");
  const [llmApiKey, setLlmApiKey] = useState("");
  const [activePresetId, setActivePresetId] = useState<AiPreset["id"] | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<LlmTestResponse | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  useEffect(() => {
    if (!settings) return;
    setLlmProvider(settings.llm_provider);
    setLlmModel(settings.llm_model);
    setLlmReceiptModel(settings.llm_receipt_model ?? "");
    setLlmBaseUrl(settings.llm_base_url);
  }, [settings]);

  const clearTestFeedback = () => {
    setTestResult(null);
    setTestError(null);
  };

  const applyPreset = (preset: AiPreset) => {
    setLlmProvider(preset.provider);
    setLlmModel(preset.model);
    setLlmReceiptModel(preset.receiptModel);
    setLlmBaseUrl(preset.baseUrl);
    setActivePresetId(preset.id);
    clearTestFeedback();
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/settings", {
        method: "PATCH",
        body: JSON.stringify({
          llm_provider: llmProvider,
          llm_model: llmModel,
          llm_receipt_model: llmReceiptModel,
          llm_base_url: llmBaseUrl,
          ...(llmApiKey ? { llm_api_key: llmApiKey } : {}),
        }),
      });
      setLlmApiKey("");
      void qc.invalidateQueries({ queryKey: ["settings"] });
      void qc.invalidateQueries({ queryKey: ["auth-status"] });
      onFlash(t("settings.ai.saved"));
    } catch (err) {
      onError(err instanceof Error ? err.message : t("settings.ai.saveError"));
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    setTestError(null);
    try {
      const res = await apiFetch<LlmTestResponse>("/api/settings/llm/test", {
        method: "POST",
        body: JSON.stringify({
          llm_provider: llmProvider,
          llm_model: llmModel,
          llm_receipt_model: llmReceiptModel,
          llm_base_url: llmBaseUrl,
          ...(llmApiKey ? { llm_api_key: llmApiKey } : {}),
        }),
      });
      setTestResult(res);
    } catch (err) {
      setTestError(err instanceof Error ? err.message : t("settings.ai.testError"));
    } finally {
      setTesting(false);
    }
  };

  const llmManaged = settings?.llm_managed === true;
  const disabled = demoMode || llmManaged;
  const canTest = !disabled && !testing && Boolean(llmProvider.trim()) && Boolean(llmModel.trim() || llmReceiptModel.trim());
  const activePreset = AI_PRESETS.find((p) => p.id === activePresetId) ?? null;

  const envConfigured = demoMode && Boolean(settings?.llm_provider);
  const statusLabel = llmManaged
    ? t("settings.managedByOperator")
    : envConfigured
      ? t("settings.ai.envConfiguredReadOnly")
      : t("settings.disabledInDemoMode");
  const apiKeyPlaceholder = llmManaged
    ? t("settings.managedByOperator")
    : demoMode
      ? settings?.llm_has_api_key
        ? t("settings.ai.apiKeyEnvPlaceholder")
        : t("settings.ai.apiKeyNotConfiguredPlaceholder")
      : settings?.llm_has_api_key
        ? t("settings.ai.apiKeySavedPlaceholder")
        : llmProvider === "openai-compatible" && llmBaseUrl.includes("ollama")
          ? t("settings.ai.apiKeyOllamaPlaceholder")
          : t("settings.ai.apiKeyPlaceholder");

  return (
    <form onSubmit={handleSave} className={CARD_CLASS}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-3">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">{t("settings.ai.title")}</h2>
            <button
              type="button"
              data-help-screen="settings/llm"
              onClick={() => openHelpForScreen("settings/llm")}
              className={LEARN_MORE_CLASS}
            >
              <HelpCircle className="h-3.5 w-3.5" /> {t("common.learnMore")}
            </button>
          </div>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {t("settings.ai.description")}
          </p>
        </div>
        {(demoMode || llmManaged) && (
          <span className="text-xs text-amber-700 dark:text-amber-300">{statusLabel}</span>
        )}
      </div>

      <div className="space-y-2.5">
        <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
          <Sparkles className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
          <span>{t("settings.ai.presetsLabel")}</span>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {AI_PRESETS.map((preset) => {
            const selected = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                disabled={disabled}
                onClick={() => applyPreset(preset)}
                className={`flex flex-col items-start rounded-xl border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-50 ${
                  selected
                    ? "border-indigo-500 bg-indigo-50/70 dark:border-indigo-400 dark:bg-indigo-500/10"
                    : "border-slate-200 bg-slate-50 hover:border-indigo-300 hover:bg-white dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-slate-700 dark:hover:bg-slate-900"
                }`}
              >
                <span className="text-xs font-semibold text-slate-900 dark:text-white">{preset.name}</span>
                <span className="mt-0.5 text-[11px] font-medium text-indigo-700 dark:text-indigo-300">{t(preset.badgeKey)}</span>
                <span className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{t(preset.summaryKey)}</span>
              </button>
            );
          })}
        </div>

        {activePreset && !disabled && (
          <div
            data-testid="ai-preset-guidance"
            className="rounded-xl border border-indigo-200 bg-indigo-50/60 px-3.5 py-2.5 text-xs text-slate-700 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-slate-200"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">{t("settings.ai.presetSetupTitle", { name: activePreset.name })}</span>
              {activePreset.keyUrl && activePreset.keyLabelKey && (
                <a
                  href={activePreset.keyUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-indigo-700 hover:underline dark:text-indigo-300"
                >
                  {t(activePreset.keyLabelKey)}
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
            <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">{t(activePreset.noteKey)}</p>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="flex flex-col text-xs text-slate-600 dark:text-slate-400">
          <label htmlFor="llm-provider">{t("settings.ai.providerLabel")}</label>
          <select
            id="llm-provider"
            disabled={disabled}
            value={llmProvider}
            onChange={(e) => {
              setLlmProvider(e.target.value);
              setActivePresetId(null);
              clearTestFeedback();
            }}
            className={INPUT_CLASS}
          >
            <option value="">{t("common.disabled")}</option>
            <option value="anthropic">{t("settings.ai.providerAnthropic")}</option>
            <option value="openai">{t("settings.ai.providerOpenAI")}</option>
            <option value="gemini">{t("settings.ai.providerGemini")}</option>
            <option value="openai-compatible">{t("settings.ai.providerOpenAICompatible")}</option>
          </select>
        </div>

        <div className="flex flex-col text-xs text-slate-600 dark:text-slate-400">
          <label htmlFor="llm-model">{t("settings.ai.modelLabel")}</label>
          <input
            id="llm-model"
            disabled={disabled}
            value={llmModel}
            onChange={(e) => {
              setLlmModel(e.target.value);
              clearTestFeedback();
            }}
            placeholder={t("settings.ai.modelPlaceholder")}
            className={INPUT_CLASS}
          />
          <span className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {t("settings.ai.modelHelp")}
          </span>
        </div>

        <div className="flex flex-col text-xs text-slate-600 dark:text-slate-400">
          <label htmlFor="llm-receipt-model">{t("settings.ai.receiptModelLabel")}</label>
          <input
            id="llm-receipt-model"
            disabled={disabled}
            value={llmReceiptModel}
            onChange={(e) => {
              setLlmReceiptModel(e.target.value);
              clearTestFeedback();
            }}
            placeholder={t("settings.ai.receiptModelPlaceholder")}
            className={INPUT_CLASS}
          />
          <span className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {t("settings.ai.receiptModelHelp")}
          </span>
        </div>

        <div className="flex flex-col text-xs text-slate-600 dark:text-slate-400">
          <label htmlFor="llm-base-url">{t("settings.ai.baseUrlLabel")}</label>
          <input
            id="llm-base-url"
            disabled={disabled}
            value={disabled ? "" : llmBaseUrl}
            onChange={(e) => {
              setLlmBaseUrl(e.target.value);
              clearTestFeedback();
            }}
            placeholder={llmManaged ? t("settings.managedByOperator") : demoMode ? t("settings.ai.baseUrlEnvPlaceholder") : t("settings.ai.baseUrlPlaceholder")}
            className={INPUT_CLASS}
          />
          <span className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {t("settings.ai.baseUrlHelp")}
          </span>
        </div>

        <div className="flex flex-col text-xs text-slate-600 dark:text-slate-400 sm:col-span-2">
          <label htmlFor="llm-api-key">{t("settings.ai.apiKeyLabel")}</label>
          <input
            id="llm-api-key"
            disabled={disabled}
            type="password"
            value={llmApiKey}
            onChange={(e) => {
              setLlmApiKey(e.target.value);
              clearTestFeedback();
            }}
            placeholder={apiKeyPlaceholder}
            className={INPUT_CLASS}
          />
        </div>
      </div>

      {testError && (
        <div
          role="alert"
          data-testid="llm-test-result"
          className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-200"
        >
          <XCircle className="h-4 w-4 shrink-0" />
          <span>{testError}</span>
        </div>
      )}

      {testResult && (
        <div
          data-testid="llm-test-result"
          className={`space-y-1.5 rounded-xl border px-3.5 py-2.5 text-xs ${
            testResult.ok
              ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-200"
              : "border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-200"
          }`}
        >
          {testResult.classification.tested && (
            <div className="flex items-center gap-2">
              {testResult.classification.ok ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-300" />
              ) : (
                <XCircle className="h-4 w-4 shrink-0 text-rose-700 dark:text-rose-300" />
              )}
              <span>
                {testResult.classification.ok
                  ? t("settings.ai.testClassificationConnected")
                  : t("settings.ai.testClassificationFailed", {
                      error: testResult.classification.error || t("settings.ai.testStatusFailed"),
                    })}
              </span>
            </div>
          )}
          {testResult.receipt.tested && (
            <div className="flex items-center gap-2">
              {testResult.receipt.ok ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-300" />
              ) : (
                <XCircle className="h-4 w-4 shrink-0 text-rose-700 dark:text-rose-300" />
              )}
              <span>
                {testResult.receipt.ok
                  ? t("settings.ai.testReceiptConnected")
                  : t("settings.ai.testReceiptFailed", {
                      error: testResult.receipt.error || t("settings.ai.testStatusFailed"),
                    })}
              </span>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          disabled={!canTest}
          onClick={() => void handleTestConnection()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-900"
        >
          {testing && <Loader2 className="h-4 w-4 animate-spin" />}
          {testing ? t("settings.ai.testing") : t("settings.ai.testConnection")}
        </button>

        <button
          type="submit"
          disabled={disabled}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-indigo-500"
        >
          {t("settings.ai.saveSettings")}
        </button>
      </div>
    </form>
  );
};
