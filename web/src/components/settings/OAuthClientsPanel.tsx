import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Check, Copy, HelpCircle, KeyRound, Trash2 } from "lucide-react";
import { apiFetch, OAuthClient } from "../../api";
import { useHelp } from "../HelpContext";
import { CARD_CLASS, INLINE_INPUT_CLASS, LEARN_MORE_CLASS, SettingsFeedbackProps } from "./styles";

interface OAuthClientsPanelProps extends SettingsFeedbackProps {
  admin?: boolean;
  enabled?: boolean;
}

export const OAuthClientsPanel: React.FC<OAuthClientsPanelProps> = ({
  admin = false,
  enabled = true,
  demoMode = false,
  onFlash,
  onError,
}) => {
  const qc = useQueryClient();
  const { t } = useTranslation();
  const { openHelpForScreen } = useHelp();
  const endpoint = admin ? "/api/admin/oauth/clients" : "/api/oauth/clients";
  const queryKey = admin ? "admin-oauth-clients" : "oauth-clients";
  const { data, error } = useQuery({
    queryKey: [queryKey],
    queryFn: () => apiFetch<{ clients: OAuthClient[] }>(endpoint),
    enabled: enabled && !demoMode,
    retry: false,
  });
  const [name, setName] = useState("");
  const [redirectUris, setRedirectUris] = useState("");
  const [claudeCodePort, setClaudeCodePort] = useState("3000");
  const [creating, setCreating] = useState(false);
  const [revealed, setRevealed] = useState<{ client: OAuthClient; secret: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    if (creating || demoMode || admin) return;
    const uris = redirectUris.split(/\n+/).map((uri) => uri.trim()).filter(Boolean);
    if (!name.trim() || uris.length === 0) {
      onError(t("settings.oauthClients.validationError"));
      return;
    }
    setCreating(true);
    try {
      const response = await apiFetch<{ client: OAuthClient; secret: string }>(endpoint, {
        method: "POST",
        body: JSON.stringify({ name: name.trim(), redirect_uris: uris }),
      });
      setRevealed({ client: response.client, secret: response.secret });
      setName("");
      setRedirectUris("");
      setCopied(false);
      void qc.invalidateQueries({ queryKey: [queryKey] });
      onFlash(t("settings.oauthClients.created", { name: response.client.name }));
    } catch (err) {
      onError(err instanceof Error ? err.message : t("settings.oauthClients.createError"));
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (client: OAuthClient) => {
    try {
      await apiFetch(`${endpoint}/${encodeURIComponent(client.id)}`, { method: "DELETE" });
      if (revealed?.client.id === client.id) setRevealed(null);
      void qc.invalidateQueries({ queryKey: [queryKey] });
      onFlash(t("settings.oauthClients.deleted", { name: client.name }));
    } catch (err) {
      onError(err instanceof Error ? err.message : t("settings.oauthClients.deleteError"));
    }
  };

  const copySecret = async () => {
    if (!revealed) return;
    try {
      await navigator.clipboard?.writeText(revealed.secret);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section className={CARD_CLASS} data-testid={admin ? "admin-oauth-clients" : "oauth-clients"}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-3">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              {t(admin ? "settings.oauthClients.adminTitle" : "settings.oauthClients.title")}
            </h2>
            {!admin && (
              <button
                type="button"
                data-help-screen="settings/oauth-clients"
                onClick={() => openHelpForScreen("settings/oauth-clients")}
                className={LEARN_MORE_CLASS}
              >
                <HelpCircle className="h-3.5 w-3.5" /> {t("common.learnMore")}
              </button>
            )}
          </div>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {t(admin ? "settings.oauthClients.adminDescription" : "settings.oauthClients.description")}
          </p>
        </div>
      </div>

      {!admin && (
        <form onSubmit={handleCreate} className="space-y-3">
          <input
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={t("settings.oauthClients.namePlaceholder")}
            aria-label={t("settings.oauthClients.nameAriaLabel")}
            className={`${INLINE_INPUT_CLASS} w-full`}
          />
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t("settings.oauthClients.redirectsLabel")}</span>
            <textarea
              required
              rows={3}
              value={redirectUris}
              onChange={(event) => setRedirectUris(event.target.value)}
              placeholder={t("settings.oauthClients.redirectsPlaceholder")}
              aria-label={t("settings.oauthClients.redirectsAriaLabel")}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-500 dark:text-slate-400">{t("settings.oauthClients.presets")}</span>
            <button type="button" onClick={() => setRedirectUris("https://claude.ai/api/mcp/auth_callback")} className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs dark:border-slate-700 dark:text-slate-200">
              claude.ai
            </button>
            <button type="button" onClick={() => setRedirectUris("https://my.home-assistant.io/redirect/oauth")} className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs dark:border-slate-700 dark:text-slate-200">
              Home Assistant
            </button>
            <input
              type="number"
              min={1}
              max={65535}
              value={claudeCodePort}
              onChange={(event) => setClaudeCodePort(event.target.value)}
              aria-label={t("settings.oauthClients.claudeCodePort")}
              className="w-20 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
            <button type="button" onClick={() => setRedirectUris(`http://localhost:${claudeCodePort || "3000"}/callback`)} className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs dark:border-slate-700 dark:text-slate-200">
              Claude Code
            </button>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {t("settings.oauthClients.claudeCodeHint")} <code>http://localhost:&lt;port&gt;/callback</code>
          </p>
          <button type="submit" disabled={creating || demoMode} className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 dark:hover:bg-indigo-500">
            <KeyRound className="h-4 w-4" /> {creating ? t("settings.oauthClients.creating") : t("settings.oauthClients.create")}
          </button>
        </form>
      )}

      {revealed && !admin && (
        <div data-testid="oauth-client-secret" className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3.5 dark:border-amber-500/40 dark:bg-amber-500/10">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-amber-900 dark:text-amber-200">
            <span>{t("settings.oauthClients.secretWarning")}</span>
            <button type="button" onClick={() => setRevealed(null)} className="underline">{t("settings.oauthClients.dismiss")}</button>
          </div>
          <label className="block text-xs text-amber-900 dark:text-amber-100">
            {t("settings.oauthClients.clientId")}
            <input readOnly value={revealed.client.id} onFocus={(event) => event.currentTarget.select()} className="mt-1 w-full rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-mono text-xs dark:border-amber-500/40 dark:bg-slate-950" />
          </label>
          <label className="block text-xs text-amber-900 dark:text-amber-100">
            {t("settings.oauthClients.clientSecret")}
            <span className="mt-1 flex gap-2">
              <input readOnly value={revealed.secret} onFocus={(event) => event.currentTarget.select()} className="min-w-0 flex-1 rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-mono text-xs dark:border-amber-500/40 dark:bg-slate-950" />
              <button type="button" onClick={() => void copySecret()} className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white">
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}{t("settings.oauthClients.copy")}
              </button>
            </span>
          </label>
        </div>
      )}

      {error && <p className="text-xs text-rose-600 dark:text-rose-300">{t("settings.oauthClients.loadError")}</p>}
      <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
        {(data?.clients || []).length === 0 && !error ? (
          <div className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">{t("settings.oauthClients.empty")}</div>
        ) : (
          (data?.clients || []).map((client) => (
            <div key={client.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-3 text-xs">
              <div className="min-w-0 space-y-1">
                <div className="font-semibold text-slate-900 dark:text-white">{client.name}</div>
                {admin && <div className="text-slate-500 dark:text-slate-400">{client.user_email}</div>}
                <code className="block break-all text-[11px] text-slate-500 dark:text-slate-400">{client.id}</code>
                {client.redirect_uris.map((uri) => <div key={uri} className="break-all font-mono text-[11px] text-slate-500 dark:text-slate-400">{uri}</div>)}
              </div>
              <button type="button" onClick={() => void handleDelete(client)} aria-label={t("settings.oauthClients.deleteAriaLabel", { name: client.name })} className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-200">
                <Trash2 className="h-3 w-3" /> {t("settings.oauthClients.delete")}
              </button>
            </div>
          ))
        )}
      </div>
    </section>
  );
};
