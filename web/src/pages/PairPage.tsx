import React, { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Trans, useTranslation } from "react-i18next";
import { CheckCircle2, KeyRound, ShieldAlert, XCircle } from "lucide-react";
import { apiFetch, User } from "../api";

interface PairingMetadata {
  user_code: string;
  client_name: string;
  status: "pending" | "approved" | "denied";
  expires_at: string;
}

interface PairPageProps {
  user: User;
  demoMode?: boolean;
}

export const PairPage: React.FC<PairPageProps> = ({ user, demoMode = false }) => {
  const { t } = useTranslation();
  const { code } = useParams<{ code?: string }>();
  const navigate = useNavigate();
  const [manualCode, setManualCode] = useState("");
  const [submitting, setSubmitting] = useState<"approve" | "deny" | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [decision, setDecision] = useState<"approved" | "denied" | null>(null);

  const trimmedCode = (code ?? "").trim();

  useEffect(() => {
    setDecision(null);
    setActionError(null);
    setSubmitting(null);
  }, [trimmedCode]);

  const {
    data: pairing,
    isLoading,
    error: loadError,
  } = useQuery({
    queryKey: ["pairing", trimmedCode],
    queryFn: () => apiFetch<PairingMetadata>(`/api/auth/pairing/${encodeURIComponent(trimmedCode)}`),
    enabled: Boolean(trimmedCode) && !demoMode,
    retry: false,
  });

  const userLabel = user.display_name || user.username || user.email;

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = manualCode.trim().toUpperCase();
    if (!cleaned) return;
    navigate(`/pair/${encodeURIComponent(cleaned)}`);
  };

  const handleDecision = async (action: "approve" | "deny") => {
    if (!trimmedCode || demoMode || submitting) return;
    setSubmitting(action);
    setActionError(null);
    try {
      await apiFetch(`/api/auth/pairing/${encodeURIComponent(trimmedCode)}/${action}`, {
        method: "POST",
      });
      setDecision(action === "approve" ? "approved" : "denied");
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : action === "approve"
            ? t("pair.approveError")
            : t("pair.denyError")
      );
    } finally {
      setSubmitting(null);
    }
  };

  if (demoMode) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
        <h2 className="text-base font-semibold">{t("pair.demoDisabledTitle")}</h2>
        <p className="mt-1.5 text-xs">
          {t("pair.demoDisabledDescription")}
        </p>
        <Link to="/" className="mt-4 inline-block text-xs font-semibold underline">
          {t("common.backToInventory")}
        </Link>
      </div>
    );
  }

  if (!trimmedCode) {
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900/60 dark:shadow-none">
        <div className="flex items-center gap-2.5">
          <KeyRound className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">{t("pair.title")}</h2>
        </div>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
          {t("pair.enterCodeDescription")}
        </p>
        <form onSubmit={handleManualSubmit} className="mt-4 space-y-3">
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            {t("pair.pairingCodeLabel")}
            <input
              type="text"
              required
              autoFocus
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder={t("pair.pairingCodePlaceholder")}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm uppercase tracking-wider text-slate-900 focus:border-indigo-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>
          <button
            type="submit"
            className="w-full rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500"
          >
            {t("pair.continue")}
          </button>
        </form>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300">
        {t("pair.loading")}
      </div>
    );
  }

  if (loadError || !pairing) {
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-rose-200 bg-white p-6 shadow-xs dark:border-rose-500/40 dark:bg-slate-900/60 dark:shadow-none">
        <div className="flex items-center gap-2.5 text-rose-700 dark:text-rose-300">
          <ShieldAlert className="h-5 w-5" />
          <h2 className="text-base font-semibold">{t("pair.notFoundTitle")}</h2>
        </div>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
          <Trans
            i18nKey="pair.notFoundDescription"
            components={{
              enterCodeLink: <Link to="/pair" className="font-medium text-indigo-600 underline dark:text-indigo-400" />,
            }}
          />
        </p>
        <Link
          to="/"
          className="mt-4 inline-flex items-center rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          {t("common.backToInventory")}
        </Link>
      </div>
    );
  }

  const effectiveStatus = decision ?? pairing.status;

  if (effectiveStatus === "approved") {
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-emerald-200 bg-white p-6 shadow-xs dark:border-emerald-500/40 dark:bg-slate-900/60 dark:shadow-none">
        <div className="flex items-center gap-2.5 text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-5 w-5" />
          <h2 className="text-base font-semibold">{t("pair.approvedTitle")}</h2>
        </div>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          <Trans
            i18nKey="pair.approvedDescription"
            values={{ clientName: pairing.client_name, userCode: pairing.user_code, userLabel }}
            components={{ strong: <strong /> }}
          />
        </p>
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          <Trans
            i18nKey="pair.revokeHint"
            components={{
              settingsLink: <Link to="/settings?tab=api-tokens" className="underline" />,
            }}
          />
        </p>
      </div>
    );
  }

  if (effectiveStatus === "denied") {
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900/60 dark:shadow-none">
        <div className="flex items-center gap-2.5 text-slate-700 dark:text-slate-200">
          <XCircle className="h-5 w-5 text-rose-600 dark:text-rose-400" />
          <h2 className="text-base font-semibold">{t("pair.deniedTitle")}</h2>
        </div>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
          <Trans
            i18nKey="pair.deniedDescription"
            values={{ clientName: pairing.client_name, userCode: pairing.user_code }}
            components={{ strong: <strong /> }}
          />
        </p>
        <Link
          to="/"
          className="mt-4 inline-flex items-center rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          {t("common.backToInventory")}
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900/60 dark:shadow-none">
      <div className="flex items-center gap-2.5">
        <KeyRound className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
        <h2 className="text-lg font-semibold text-slate-900 dark:text-white">{t("pair.allowTitle")}</h2>
      </div>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
        <Trans
          i18nKey="pair.allowDescription"
          values={{ clientName: pairing.client_name, userLabel }}
          components={{ strong: <strong /> }}
        />
      </p>

      <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-center dark:border-slate-800 dark:bg-slate-950">
        <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
          {t("pair.verificationCode")}
        </div>
        <div
          data-testid="pairing-user-code"
          className="mt-1 font-mono text-2xl font-bold tracking-widest text-slate-900 dark:text-white"
        >
          {pairing.user_code}
        </div>
      </div>

      {actionError && (
        <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-200">
          {actionError}
        </div>
      )}

      <div className="mt-5 flex gap-3">
        <button
          type="button"
          disabled={submitting !== null}
          onClick={() => void handleDecision("deny")}
          className="flex-1 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          {submitting === "deny" ? t("pair.denying") : t("pair.deny")}
        </button>
        <button
          type="button"
          disabled={submitting !== null}
          onClick={() => void handleDecision("approve")}
          className="flex-1 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 dark:hover:bg-indigo-500"
        >
          {submitting === "approve" ? t("pair.approving") : t("pair.approve")}
        </button>
      </div>
    </div>
  );
};
