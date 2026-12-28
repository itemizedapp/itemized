import React, { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { HelpCircle, Trash2 } from "lucide-react";
import { apiFetch, AppSettings, User } from "../../api";
import { useHelp } from "../HelpContext";
import { OAuthClientsPanel } from "./OAuthClientsPanel";
import { CARD_CLASS, INLINE_INPUT_CLASS, LEARN_MORE_CLASS, SettingsFeedbackProps } from "./styles";

interface UsersSsoPanelProps extends SettingsFeedbackProps {
  user: User;
  settings?: AppSettings;
  authMode?: "local" | "home_assistant";
  mcpOauthEnabled?: boolean;
}

export const UsersSsoPanel: React.FC<UsersSsoPanelProps> = ({
  user,
  settings,
  demoMode = false,
  authMode = "local",
  mcpOauthEnabled = false,
  onFlash,
  onError,
}) => {
  const qc = useQueryClient();
  const { t } = useTranslation();
  const { openHelpForScreen } = useHelp();
  const homeAssistantMode = authMode === "home_assistant";

  const { data: usersData } = useQuery({
    queryKey: ["users"],
    queryFn: () => apiFetch<{ users: User[] }>("/api/users"),
  });

  const [newUserEmail, setNewUserEmail] = useState("");
  const [newUserPass, setNewUserPass] = useState("");
  const [newUserRole, setNewUserRole] = useState<"member" | "admin">("member");

  const [oidcIssuer, setOidcIssuer] = useState("");
  const [oidcClientId, setOidcClientId] = useState("");
  const [oidcClientSecret, setOidcClientSecret] = useState("");
  const [oidcScopes, setOidcScopes] = useState("");
  const [oidcGroupsClaim, setOidcGroupsClaim] = useState("");
  const [oidcAdminGroup, setOidcAdminGroup] = useState("");
  const [oidcRoleSync, setOidcRoleSync] = useState(false);
  const [oidcAutoProv, setOidcAutoProv] = useState(false);
  const [oidcForce, setOidcForce] = useState(false);

  const oidcConfigured = oidcIssuer.trim() !== "" && oidcClientId.trim() !== "";

  useEffect(() => {
    if (!settings) return;
    setOidcIssuer(settings.oidc_issuer);
    setOidcClientId(settings.oidc_client_id);
    setOidcScopes(settings.oidc_scopes ?? "");
    setOidcGroupsClaim(settings.oidc_groups_claim ?? "");
    setOidcAdminGroup(settings.oidc_admin_group ?? "");
    setOidcRoleSync((settings.oidc_admin_group ?? "").trim() !== "");
    setOidcAutoProv(settings.oidc_auto_provision);
    setOidcForce(settings.oidc_force);
  }, [settings]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/users", {
        method: "POST",
        body: JSON.stringify({ email: newUserEmail, password: newUserPass, role: newUserRole }),
      });
      setNewUserEmail("");
      setNewUserPass("");
      void qc.invalidateQueries({ queryKey: ["users"] });
      onFlash(t("settings.users.created"));
    } catch (err) {
      onError(err instanceof Error ? err.message : t("settings.users.createError"));
    }
  };

  const handleSaveOidc = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/settings", {
        method: "PATCH",
        body: JSON.stringify({
          oidc_issuer: oidcIssuer,
          oidc_client_id: oidcClientId,
          ...(oidcClientSecret ? { oidc_client_secret: oidcClientSecret } : {}),
          oidc_scopes: oidcScopes,
          oidc_groups_claim: oidcGroupsClaim,
          oidc_admin_group: oidcConfigured && oidcRoleSync ? oidcAdminGroup : "",
          oidc_auto_provision: oidcConfigured && oidcAutoProv ? "true" : "false",
          oidc_force: oidcConfigured && oidcForce ? "true" : "false",
        }),
      });
      setOidcClientSecret("");
      void qc.invalidateQueries({ queryKey: ["settings"] });
      void qc.invalidateQueries({ queryKey: ["auth-status"] });
      onFlash(t("settings.oidc.saved"));
    } catch (err) {
      onError(err instanceof Error ? err.message : t("settings.oidc.saveError"));
    }
  };

  return (
    <div className="space-y-6">
      <section className={CARD_CLASS}>
        <div className="flex items-center gap-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">{t("settings.users.title")}</h2>
          <button
            type="button"
            data-help-screen="settings/users"
            onClick={() => openHelpForScreen("settings/users")}
            className={LEARN_MORE_CLASS}
          >
            <HelpCircle className="h-3.5 w-3.5" /> {t("common.learnMore")}
          </button>
        </div>

        {homeAssistantMode && (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t("settings.users.haManaged")}
          </p>
        )}

        {!homeAssistantMode && (
        <form onSubmit={handleCreateUser} className="grid grid-cols-1 gap-2 sm:grid-cols-4">
          <input
            required
            type="email"
            value={newUserEmail}
            onChange={(e) => setNewUserEmail(e.target.value)}
            placeholder={t("settings.users.emailPlaceholder")}
            className={INLINE_INPUT_CLASS}
          />
          <input
            required
            type="password"
            minLength={8}
            value={newUserPass}
            onChange={(e) => setNewUserPass(e.target.value)}
            placeholder={t("settings.users.tempPasswordPlaceholder")}
            className={INLINE_INPUT_CLASS}
          />
          <select
            value={newUserRole}
            onChange={(e) => setNewUserRole(e.target.value as "member" | "admin")}
            className={INLINE_INPUT_CLASS}
          >
            <option value="member">{t("settings.users.roleMember")}</option>
            <option value="admin">{t("settings.users.roleAdmin")}</option>
          </select>
          <button
            type="submit"
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500"
          >
            {t("settings.users.addUser")}
          </button>
        </form>
        )}

        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {(usersData?.users || []).map((u) => (
            <div key={u.id} className="flex items-center justify-between gap-2 py-2.5 text-sm">
              <div className="flex items-center gap-2">
                <span className="text-slate-900 dark:text-slate-100">{u.display_name || u.username || u.email}</span>
                {u.id === user.id && (
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                    {t("settings.users.currentUserRole", {
                      role: u.role === "admin" ? t("settings.users.roleAdminLower") : t("settings.users.roleMemberLower"),
                    })}
                  </span>
                )}
              </div>
              {u.id !== user.id && (
                <div className="flex items-center gap-2">
                  {!homeAssistantMode && (
                  <select
                    aria-label={t("settings.users.roleAriaLabel", { email: u.email })}
                    value={u.role}
                    onChange={async (e) => {
                      const nextRole = e.target.value as "member" | "admin";
                      try {
                        await apiFetch(`/api/users/${u.id}`, {
                          method: "PATCH",
                          body: JSON.stringify({ role: nextRole }),
                        });
                        void qc.invalidateQueries({ queryKey: ["users"] });
                        onFlash(
                          t("settings.users.roleUpdated", {
                            email: u.email,
                            role: nextRole === "admin" ? t("settings.users.roleAdminLower") : t("settings.users.roleMemberLower"),
                          })
                        );
                      } catch (err) {
                        onError(err instanceof Error ? err.message : t("settings.users.roleUpdateError"));
                      }
                    }}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  >
                    <option value="member">{t("settings.users.roleMemberLower")}</option>
                    <option value="admin">{t("settings.users.roleAdminLower")}</option>
                  </select>
                  )}
                  <button
                    type="button"
                    aria-label={t("settings.users.deleteAriaLabel", { email: u.email })}
                    onClick={async () => {
                      try {
                        await apiFetch(`/api/users/${u.id}`, { method: "DELETE" });
                        void qc.invalidateQueries({ queryKey: ["users"] });
                        onFlash(t("settings.users.deleted", { email: u.email }));
                      } catch (err) {
                        onError(err instanceof Error ? err.message : t("settings.users.deleteError"));
                      }
                    }}
                    className="rounded p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700 dark:text-slate-400 dark:hover:bg-rose-500/20 dark:hover:text-rose-300"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {mcpOauthEnabled && !homeAssistantMode && (
        <OAuthClientsPanel admin demoMode={demoMode} onFlash={onFlash} onError={onError} />
      )}

      {!homeAssistantMode && (
      <form onSubmit={handleSaveOidc} className={CARD_CLASS}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-3">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">{t("settings.oidc.title")}</h2>
              <button
                type="button"
                data-help-screen="settings/oidc"
                onClick={() => openHelpForScreen("settings/oidc")}
                className={LEARN_MORE_CLASS}
              >
                <HelpCircle className="h-3.5 w-3.5" /> {t("common.learnMore")}
              </button>
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {t("settings.oidc.description")}
            </p>
          </div>
          {demoMode && <span className="text-xs text-amber-700 dark:text-amber-300">{t("settings.disabledInDemoMode")}</span>}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <input
            disabled={demoMode}
            value={oidcIssuer}
            onChange={(e) => setOidcIssuer(e.target.value)}
            placeholder={t("settings.oidc.issuerPlaceholder")}
            className={INLINE_INPUT_CLASS}
          />
          <input
            disabled={demoMode}
            value={oidcClientId}
            onChange={(e) => setOidcClientId(e.target.value)}
            placeholder={t("settings.oidc.clientIdPlaceholder")}
            className={INLINE_INPUT_CLASS}
          />
          <input
            disabled={demoMode}
            type="password"
            value={oidcClientSecret}
            onChange={(e) => setOidcClientSecret(e.target.value)}
            placeholder={settings?.oidc_has_secret ? t("settings.oidc.secretSavedPlaceholder") : t("settings.oidc.clientSecretPlaceholder")}
            className={INLINE_INPUT_CLASS}
          />
        </div>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t("settings.oidc.scopesLabel")}</span>
          <input
            disabled={demoMode}
            value={oidcScopes}
            onChange={(e) => setOidcScopes(e.target.value)}
            placeholder={t("settings.oidc.scopesPlaceholder")}
            className={`${INLINE_INPUT_CLASS} w-full`}
          />
        </label>

        <div className="space-y-2">
          <label
            className={`flex items-center gap-2 text-xs ${
              !demoMode && oidcConfigured ? "text-slate-700 dark:text-slate-300" : "text-slate-400 dark:text-slate-500"
            }`}
          >
            <input
              type="checkbox"
              checked={!demoMode && oidcConfigured && oidcAutoProv}
              disabled={demoMode || !oidcConfigured}
              onChange={(e) => setOidcAutoProv(e.target.checked)}
            />
            {t("settings.oidc.autoProvision")}
          </label>
          <label
            className={`flex items-center gap-2 text-xs ${
              !demoMode && oidcConfigured ? "text-slate-700 dark:text-slate-300" : "text-slate-400 dark:text-slate-500"
            }`}
          >
            <input
              type="checkbox"
              checked={!demoMode && oidcConfigured && oidcForce}
              disabled={demoMode || !oidcConfigured}
              onChange={(e) => setOidcForce(e.target.checked)}
            />
            {t("settings.oidc.forceLogin")}
          </label>
          <label
            className={`flex items-center gap-2 text-xs ${
              !demoMode && oidcConfigured ? "text-slate-700 dark:text-slate-300" : "text-slate-400 dark:text-slate-500"
            }`}
          >
            <input
              type="checkbox"
              checked={!demoMode && oidcConfigured && oidcRoleSync}
              disabled={demoMode || !oidcConfigured}
              onChange={(e) => setOidcRoleSync(e.target.checked)}
            />
            {t("settings.oidc.roleMappingToggle")}
          </label>
        </div>

        {!demoMode && oidcConfigured && oidcRoleSync && (
          <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900/50">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {t("settings.oidc.groupsClaimLabel")}
                </span>
                <input
                  value={oidcGroupsClaim}
                  onChange={(e) => setOidcGroupsClaim(e.target.value)}
                  placeholder={t("settings.oidc.groupsClaimPlaceholder")}
                  className={`${INLINE_INPUT_CLASS} w-full`}
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {t("settings.oidc.adminGroupLabel")}
                </span>
                <input
                  value={oidcAdminGroup}
                  onChange={(e) => setOidcAdminGroup(e.target.value)}
                  placeholder={t("settings.oidc.adminGroupPlaceholder")}
                  className={`${INLINE_INPUT_CLASS} w-full`}
                />
              </label>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t("settings.oidc.roleMappingHelp")}
            </p>
          </div>
        )}

        <button
          type="submit"
          disabled={demoMode}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-indigo-500"
        >
          {t("settings.oidc.saveSettings")}
        </button>
      </form>
      )}
    </div>
  );
};
