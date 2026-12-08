import React, { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { HelpCircle } from "lucide-react";
import { apiFetch, AppSettings } from "../../api";
import { useHelp } from "../HelpContext";
import { CARD_CLASS, INLINE_INPUT_CLASS, LEARN_MORE_CLASS, SettingsFeedbackProps } from "./styles";

interface AiClassificationPanelProps extends SettingsFeedbackProps {
  settings?: AppSettings;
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

  useEffect(() => {
    if (!settings) return;
    setLlmProvider(settings.llm_provider);
    setLlmModel(settings.llm_model);
    setLlmReceiptModel(settings.llm_receipt_model ?? "");
    setLlmBaseUrl(settings.llm_base_url);
  }, [settings]);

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

  const llmManaged = settings?.llm_managed === true;
  const disabled = demoMode || llmManaged;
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

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <select
          disabled={disabled}
          aria-label="LLM Provider"
          value={llmProvider}
          onChange={(e) => setLlmProvider(e.target.value)}
          className={INLINE_INPUT_CLASS}
        >
          <option value="">Disabled</option>
          <option value="anthropic">Anthropic</option>
          <option value="openai">OpenAI</option>
          <option value="gemini">Gemini</option>
          <option value="openai-compatible">OpenAI-Compatible (Ollama)</option>
        </select>
        <input
          disabled={disabled}
          aria-label="Product Classification Model"
          value={llmModel}
          onChange={(e) => setLlmModel(e.target.value)}
          placeholder="Model name"
          className={INLINE_INPUT_CLASS}
        />
        <input
          disabled={disabled}
          aria-label="Receipt Matching Model"
          value={llmReceiptModel}
          onChange={(e) => setLlmReceiptModel(e.target.value)}
          placeholder="Vision model name"
          className={INLINE_INPUT_CLASS}
        />
        <input
          disabled={disabled}
          value={disabled ? "" : llmBaseUrl}
          onChange={(e) => setLlmBaseUrl(e.target.value)}
          placeholder={llmManaged ? "Managed by operator" : demoMode ? "Managed by environment" : "Base URL (optional)"}
          className={INLINE_INPUT_CLASS}
        />
        <input
          disabled={disabled}
          type="password"
          value={llmApiKey}
          onChange={(e) => setLlmApiKey(e.target.value)}
          placeholder={apiKeyPlaceholder}
          className={INLINE_INPUT_CLASS}
        />
      </div>

      <button
        type="submit"
        disabled={disabled}
        className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-indigo-500"
      >
        Save AI Settings
      </button>
    </form>
  );
};
