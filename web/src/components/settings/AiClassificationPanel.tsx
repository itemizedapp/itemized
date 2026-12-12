import React, { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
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
  badge: string;
  summary: string;
  provider: string;
  model: string;
  receiptModel: string;
  baseUrl: string;
  keyUrl?: string;
  keyLabel?: string;
  note: string;
}

const AI_PRESETS: AiPreset[] = [
  {
    id: "gemini",
    name: "Google Gemini",
    badge: "Recommended · Free tier",
    summary: "Product naming + receipt matching",
    provider: "gemini",
    model: "gemini-flash-lite-latest",
    receiptModel: "gemini-flash-lite-latest",
    baseUrl: "",
    keyUrl: "https://aistudio.google.com/apikey",
    keyLabel: "Get a free API key at Google AI Studio",
    note: "No credit card required. Free-tier requests may be used by Google to improve its models.",
  },
  {
    id: "groq",
    name: "Groq",
    badge: "Free tier · Fast naming",
    summary: "OpenAI-compatible fast text",
    provider: "openai-compatible",
    model: "openai/gpt-oss-20b",
    receiptModel: "",
    baseUrl: "https://api.groq.com/openai/v1",
    keyUrl: "https://console.groq.com/keys",
    keyLabel: "Get a free API key at Groq Console",
    note: "No credit card required. Best for fast product classification; leave Receipt Matching Model blank unless using a vision-capable model.",
  },
  {
    id: "ollama",
    name: "Ollama",
    badge: "Local · Private",
    summary: "Self-hosted, no API key",
    provider: "openai-compatible",
    model: "",
    receiptModel: "",
    baseUrl: "http://ollama:11434/v1",
    note: "Runs locally on your network with no API key required. Enter your installed Ollama model name(s) below.",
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
      onFlash("AI settings saved.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to save AI settings");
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
      setTestError(err instanceof Error ? err.message : "Connection test failed");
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
    ? "Managed by operator"
    : envConfigured
      ? "Configured via environment (read-only in demo mode)"
      : "Disabled in demo mode";
  const apiKeyPlaceholder = llmManaged
    ? "Managed by operator"
    : demoMode
      ? settings?.llm_has_api_key
        ? "Configured via environment"
        : "Not configured"
      : settings?.llm_has_api_key
        ? "API key saved"
        : llmProvider === "openai-compatible" && llmBaseUrl.includes("ollama")
          ? "Optional for local Ollama"
          : "API Key";

  return (
    <form onSubmit={handleSave} className={CARD_CLASS}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-3">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">LLM Classification & Receipt Matching (Optional)</h2>
            <button
              type="button"
              data-help-screen="settings/llm"
              onClick={() => openHelpForScreen("settings/llm")}
              className={LEARN_MORE_CLASS}
            >
              <HelpCircle className="h-3.5 w-3.5" /> Learn more
            </button>
          </div>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Normalize scanned UPC names and match receipt photos to cart prices. Leave a model blank to disable that feature.
          </p>
        </div>
        {(demoMode || llmManaged) && (
          <span className="text-xs text-amber-700 dark:text-amber-300">{statusLabel}</span>
        )}
      </div>

      <div className="space-y-2.5">
        <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
          <Sparkles className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
          <span>Quick setup presets (populates fields below without saving):</span>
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
                <span className="mt-0.5 text-[11px] font-medium text-indigo-700 dark:text-indigo-300">{preset.badge}</span>
                <span className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{preset.summary}</span>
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
              <span className="font-medium">{activePreset.name} setup</span>
              {activePreset.keyUrl && activePreset.keyLabel && (
                <a
                  href={activePreset.keyUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-indigo-700 hover:underline dark:text-indigo-300"
                >
                  {activePreset.keyLabel}
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
            <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">{activePreset.note}</p>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="flex flex-col text-xs text-slate-600 dark:text-slate-400">
          <label htmlFor="llm-provider">LLM Provider</label>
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
            <option value="">Disabled</option>
            <option value="anthropic">Anthropic</option>
            <option value="openai">OpenAI</option>
            <option value="gemini">Gemini</option>
            <option value="openai-compatible">OpenAI-Compatible (Ollama / Groq)</option>
          </select>
        </div>

        <div className="flex flex-col text-xs text-slate-600 dark:text-slate-400">
          <label htmlFor="llm-model">Product Classification Model</label>
          <input
            id="llm-model"
            disabled={disabled}
            value={llmModel}
            onChange={(e) => {
              setLlmModel(e.target.value);
              clearTestFeedback();
            }}
            placeholder="Model name"
            className={INPUT_CLASS}
          />
          <span className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Normalizes scanned UPC names and suggests categories.
          </span>
        </div>

        <div className="flex flex-col text-xs text-slate-600 dark:text-slate-400">
          <label htmlFor="llm-receipt-model">Receipt Matching Model</label>
          <input
            id="llm-receipt-model"
            disabled={disabled}
            value={llmReceiptModel}
            onChange={(e) => {
              setLlmReceiptModel(e.target.value);
              clearTestFeedback();
            }}
            placeholder="Vision model name"
            className={INPUT_CLASS}
          />
          <span className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Requires a vision-capable model; leave blank to disable receipt matching.
          </span>
        </div>

        <div className="flex flex-col text-xs text-slate-600 dark:text-slate-400">
          <label htmlFor="llm-base-url">Base URL (optional)</label>
          <input
            id="llm-base-url"
            disabled={disabled}
            value={disabled ? "" : llmBaseUrl}
            onChange={(e) => {
              setLlmBaseUrl(e.target.value);
              clearTestFeedback();
            }}
            placeholder={llmManaged ? "Managed by operator" : demoMode ? "Managed by environment" : "Base URL (optional)"}
            className={INPUT_CLASS}
          />
          <span className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Leave blank for default cloud endpoints; required for Groq or Ollama.
          </span>
        </div>

        <div className="flex flex-col text-xs text-slate-600 dark:text-slate-400 sm:col-span-2">
          <label htmlFor="llm-api-key">API Key</label>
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
                Product classification:{" "}
                {testResult.classification.ok ? "Connected" : testResult.classification.error || "Failed"}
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
                Receipt vision:{" "}
                {testResult.receipt.ok ? "Connected" : testResult.receipt.error || "Failed"}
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
          {testing ? "Testing..." : "Test Connection"}
        </button>

        <button
          type="submit"
          disabled={disabled}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-indigo-500"
        >
          Save AI Settings
        </button>
      </div>
    </form>
  );
};
