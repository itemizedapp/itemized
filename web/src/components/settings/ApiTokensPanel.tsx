import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Trans, useTranslation } from "react-i18next";
import { Check, Copy, ExternalLink, HelpCircle, KeyRound, Trash2 } from "lucide-react";
import { apiFetch, APIToken } from "../../api";
import { formatLocalDateISO } from "../../utils/dueDate";
import { useHelp } from "../HelpContext";
import { CARD_CLASS, INLINE_INPUT_CLASS, LEARN_MORE_CLASS, SettingsFeedbackProps } from "./styles";

const HACS_INSTALL_URL =
  "https://my.home-assistant.io/redirect/hacs_repository/?owner=itemizedapp&repository=itemized-hass&category=integration";

interface ApiTokensPanelProps extends SettingsFeedbackProps {
  authMode?: "local" | "home_assistant";
  haAppSlug?: string;
}

export const ApiTokensPanel: React.FC<ApiTokensPanelProps> = ({
  demoMode = false,
  authMode = "local",
  haAppSlug,
  onFlash,
  onError,
}) => {
  const qc = useQueryClient();
  const { t } = useTranslation();
  const { openHelpForScreen } = useHelp();

  const { data: tokensData } = useQuery({
    queryKey: ["api-tokens"],
    queryFn: () => apiFetch<{ tokens: APIToken[] }>("/api/auth/tokens"),
    enabled: !demoMode,
  });

  const [tokenName, setTokenName] = useState("");
  const [tokenExpiresDays, setTokenExpiresDays] = useState<string>("");
  const [creatingToken, setCreatingToken] = useState(false);
  const [revealedToken, setRevealedToken] = useState<{ name: string; token: string } | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);
  const [copiedHAUrl, setCopiedHAUrl] = useState(false);

  const trimmedSlug = (haAppSlug ?? "").trim();
  const haInternalUrl =
    authMode === "home_assistant" && trimmedSlug ? `http://${trimmedSlug.replace(/_/g, "-")}:8080` : null;

  const handleCreateToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (demoMode || creatingToken) return;
    setCreatingToken(true);
    setCopiedToken(false);
    try {
      const payload: { name: string; expires_in_days?: number } = { name: tokenName.trim() };
      if (tokenExpiresDays) {
        payload.expires_in_days = Number(tokenExpiresDays);
      }
      const res = await apiFetch<{ token: string; metadata: APIToken }>("/api/auth/tokens", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setRevealedToken({ name: res.metadata.name, token: res.token });
      setTokenName("");
      setTokenExpiresDays("");
      void qc.invalidateQueries({ queryKey: ["api-tokens"] });
      onFlash(t("settings.apiTokens.created", { name: res.metadata.name }));
    } catch (err) {
      onError(err instanceof Error ? err.message : t("settings.apiTokens.createError"));
    } finally {
      setCreatingToken(false);
    }
  };

  const handleRevokeToken = async (token: APIToken) => {
    if (demoMode) return;
    try {
      await apiFetch(`/api/auth/tokens/${token.id}`, { method: "DELETE" });
      void qc.invalidateQueries({ queryKey: ["api-tokens"] });
      onFlash(t("settings.apiTokens.revoked", { name: token.name }));
    } catch (err) {
      onError(err instanceof Error ? err.message : t("settings.apiTokens.revokeError"));
    }
  };

  const handleCopyToken = async () => {
    if (!revealedToken) return;
    try {
      await navigator.clipboard?.writeText(revealedToken.token);
      setCopiedToken(true);
      window.setTimeout(() => setCopiedToken(false), 2000);
    } catch {
      // Fallback: user can still copy from the input manually
    }
  };

  const handleCopyHAUrl = async () => {
    if (!haInternalUrl) return;
    try {
      await navigator.clipboard?.writeText(haInternalUrl);
      setCopiedHAUrl(true);
      window.setTimeout(() => setCopiedHAUrl(false), 2000);
    } catch {
      // Fallback: user can still copy from the input manually
    }
  };

  return (
    <section className={CARD_CLASS}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-3">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">{t("settings.apiTokens.title")}</h2>
            <button
              type="button"
              data-help-screen="settings/api-tokens"
              onClick={() => openHelpForScreen("settings/api-tokens")}
              className={LEARN_MORE_CLASS}
            >
              <HelpCircle className="h-3.5 w-3.5" /> {t("common.learnMore")}
            </button>
          </div>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {t("settings.apiTokens.description")}
          </p>
        </div>
        {demoMode && <span className="text-xs text-amber-700 dark:text-amber-300">{t("settings.disabledInDemoMode")}</span>}
      </div>

      {haInternalUrl && (
        <div
          data-testid="ha-integration-helper"
          className="space-y-2.5 rounded-xl border border-indigo-200 bg-indigo-50/70 p-3.5 dark:border-indigo-500/40 dark:bg-indigo-500/10"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-indigo-950 dark:text-indigo-100">
              {t("settings.apiTokens.haIntegrationTitle")}
            </span>
            <a
              href={HACS_INSTALL_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500"
            >
              {t("settings.apiTokens.installHacs")} <ExternalLink className="h-3 w-3" />
            </a>
          </div>
          <p className="text-xs text-indigo-900/90 dark:text-indigo-200">
            <Trans
              i18nKey="settings.apiTokens.haIntegrationDescription"
              components={{ strong: <strong /> }}
            />
          </p>
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              aria-label={t("settings.apiTokens.haInternalUrlAriaLabel")}
              value={haInternalUrl}
              onFocus={(e) => e.currentTarget.select()}
              className="min-w-0 flex-1 rounded-lg border border-indigo-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 dark:border-indigo-500/40 dark:bg-slate-950 dark:text-indigo-100"
            />
            <button
              type="button"
              onClick={() => void handleCopyHAUrl()}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-indigo-300 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-500/40 dark:bg-slate-900 dark:text-indigo-200 dark:hover:bg-slate-800"
            >
              {copiedHAUrl ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedHAUrl ? t("settings.apiTokens.copied") : t("settings.apiTokens.copy")}
            </button>
          </div>
        </div>
      )}

      <form onSubmit={handleCreateToken} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <input
          required
          disabled={demoMode || creatingToken}
          value={tokenName}
          onChange={(e) => setTokenName(e.target.value)}
          placeholder={t("settings.apiTokens.namePlaceholder")}
          aria-label={t("settings.apiTokens.nameAriaLabel")}
          className={INLINE_INPUT_CLASS}
        />
        <select
          disabled={demoMode || creatingToken}
          value={tokenExpiresDays}
          onChange={(e) => setTokenExpiresDays(e.target.value)}
          aria-label={t("settings.apiTokens.expirationAriaLabel")}
          className={INLINE_INPUT_CLASS}
        >
          <option value="">{t("settings.apiTokens.neverExpires")}</option>
          <option value="30">{t("settings.apiTokens.expires30Days")}</option>
          <option value="90">{t("settings.apiTokens.expires90Days")}</option>
          <option value="365">{t("settings.apiTokens.expires1Year")}</option>
        </select>
        <button
          type="submit"
          disabled={demoMode || creatingToken}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 dark:hover:bg-indigo-500"
        >
          <KeyRound className="h-4 w-4" />
          {creatingToken ? t("settings.apiTokens.creating") : t("settings.apiTokens.createToken")}
        </button>
      </form>

      {revealedToken && (
        <div
          data-testid="api-token-reveal"
          className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3.5 dark:border-amber-500/40 dark:bg-amber-500/10"
        >
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-amber-900 dark:text-amber-200">
            <span>{t("settings.apiTokens.revealWarning", { name: revealedToken.name })}</span>
            <button
              type="button"
              onClick={() => setRevealedToken(null)}
              className="text-xs font-medium underline hover:text-amber-700 dark:hover:text-white"
            >
              {t("settings.apiTokens.dismiss")}
            </button>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              aria-label={t("settings.apiTokens.createdTokenAriaLabel")}
              value={revealedToken.token}
              onFocus={(e) => e.currentTarget.select()}
              className="min-w-0 flex-1 rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 dark:border-amber-500/40 dark:bg-slate-950 dark:text-amber-100"
            />
            <button
              type="button"
              onClick={() => void handleCopyToken()}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 dark:hover:bg-amber-500"
            >
              {copiedToken ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedToken ? t("settings.apiTokens.copied") : t("settings.apiTokens.copy")}
            </button>
          </div>
        </div>
      )}

      {!demoMode && (
        <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
          {(tokensData?.tokens || []).length === 0 ? (
            <div className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
              {t("settings.apiTokens.empty")}
            </div>
          ) : (
            (tokensData?.tokens || []).map((tok) => (
              <div key={tok.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-900 dark:text-white">{tok.name}</span>
                    <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {tok.token_prefix}...
                    </code>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {t("settings.apiTokens.meta", {
                      created: formatLocalDateISO(tok.created_at),
                      lastUsed: tok.last_used_at ? formatLocalDateISO(tok.last_used_at) : t("settings.apiTokens.lastUsedNever"),
                      expiry: tok.expires_at
                        ? t("settings.apiTokens.expiresOn", { date: formatLocalDateISO(tok.expires_at) })
                        : t("settings.apiTokens.neverExpires"),
                    })}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleRevokeToken(tok)}
                  aria-label={t("settings.apiTokens.revokeAriaLabel", { name: tok.name })}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-200 dark:hover:bg-rose-500/25"
                >
                  <Trash2 className="h-3 w-3" /> {t("settings.apiTokens.revoke")}
                </button>
              </div>
            ))
          )}
        </div>
      )}
    </section>
  );
};
