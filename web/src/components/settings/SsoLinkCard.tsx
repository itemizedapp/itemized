import React, { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { apiFetch, AuthStatus, User } from "../../api";
import { CARD_CLASS, INPUT_CLASS, SettingsFeedbackProps } from "./styles";

interface SsoLinkCardProps extends Pick<SettingsFeedbackProps, "demoMode" | "onError"> {
  user: User;
}

/** Lets a signed-in user link their own account to single sign-on. */
export const SsoLinkCard: React.FC<SsoLinkCardProps> = ({ user, demoMode = false, onError }) => {
  const { t } = useTranslation();
  const status = useQueryClient().getQueryData<AuthStatus>(["auth-status"]);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  if (demoMode || !status?.oidc_enabled || status.auth_mode === "home_assistant") return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch<{ url: string }>("/api/auth/oidc/link", {
        method: "POST",
        body: JSON.stringify({ current_password: password }),
      });
      window.location.assign(res.url);
    } catch (err) {
      onError(err instanceof Error ? err.message : t("settings.account.ssoLinkError"));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className={CARD_CLASS}>
      <div>
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">{t("settings.account.ssoTitle")}</h2>
        <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
          {user.oidc_subject ? t("settings.account.ssoLinked") : t("settings.account.ssoNotLinked")}
        </p>
      </div>
      <label className="block text-xs text-slate-600 dark:text-slate-400 sm:max-w-xs">
        {t("settings.account.currentPasswordLabel")}
        <input
          type="password"
          required
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={INPUT_CLASS}
        />
      </label>
      <button
        type="submit"
        disabled={busy}
        className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {user.oidc_subject ? t("settings.account.ssoRelink") : t("settings.account.ssoLink")}
      </button>
    </form>
  );
};
