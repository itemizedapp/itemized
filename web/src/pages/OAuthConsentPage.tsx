import React from "react";
import { useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Check, X } from "lucide-react";
import { apiFetch, OAuthConsentDetails } from "../api";
import { withBase } from "../basePath";
import { BrandLogo } from "../components/BrandLogo";

export const OAuthConsentPage: React.FC = () => {
  const { t } = useTranslation();
  const location = useLocation();
  const { data, isLoading, error } = useQuery({
    queryKey: ["oauth-consent", location.search],
    queryFn: () => apiFetch<OAuthConsentDetails>(`/api/oauth/consent${location.search}`),
    retry: false,
  });

  return (
    <main className="flex min-h-dvh items-center justify-center bg-slate-50 p-4 dark:bg-slate-950">
      <section className="w-full max-w-lg space-y-5 rounded-2xl border border-slate-200 bg-white p-8 shadow-xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col items-center text-center">
          <BrandLogo className="mb-3 h-12 w-12" />
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">{t("oauthConsent.title")}</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{t("oauthConsent.subtitle")}</p>
        </div>
        {isLoading && <p className="text-center text-sm text-slate-600 dark:text-slate-400">{t("common.loading")}</p>}
        {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800 dark:bg-rose-500/15 dark:text-rose-200">{t("oauthConsent.loadError")}</p>}
        {data && (
          <>
            <dl className="space-y-3 rounded-xl bg-slate-50 p-4 text-sm dark:bg-slate-950/60">
              <div><dt className="text-xs font-medium text-slate-500 dark:text-slate-400">{t("oauthConsent.client")}</dt><dd className="font-semibold text-slate-900 dark:text-white">{data.client_name}</dd></div>
              <div><dt className="text-xs font-medium text-slate-500 dark:text-slate-400">{t("oauthConsent.redirectHost")}</dt><dd className="break-all font-mono text-xs text-slate-900 dark:text-white">{data.redirect_host}</dd></div>
              <div><dt className="text-xs font-medium text-slate-500 dark:text-slate-400">{t("oauthConsent.signedInAs")}</dt><dd className="text-slate-900 dark:text-white">{data.user_email}</dd></div>
            </dl>
            {data.loopback && <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-500/15 dark:text-amber-200">{t("oauthConsent.loopbackWarning")}</p>}
            <p className="text-xs text-slate-500 dark:text-slate-400">{t("oauthConsent.permissionNote")}</p>
            <div className="grid grid-cols-2 gap-3">
              <form method="POST" action={withBase(`/oauth/deny${location.search}`)}>
                <button type="submit" className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
                  <X className="h-4 w-4" /> {t("oauthConsent.deny")}
                </button>
              </form>
              <form method="POST" action={withBase(`/oauth/approve${location.search}`)}>
                <button type="submit" className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500">
                  <Check className="h-4 w-4" /> {t("oauthConsent.approve")}
                </button>
              </form>
            </div>
          </>
        )}
      </section>
    </main>
  );
};
