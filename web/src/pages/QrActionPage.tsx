import React from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { AlertTriangle } from "lucide-react";
import { apiFetch, ScanResolution } from "../api";
import { qrPathFromScanResolution } from "../utils/qrNavigation";

const errorCardClass =
  "rounded-2xl border border-slate-200 bg-white p-6 text-center dark:border-slate-800 dark:bg-slate-900/60";

export const QrActionPage: React.FC = () => {
  const { t } = useTranslation();
  const { kind, id } = useParams<{ kind: string; id: string }>();

  const normalizedKind = (kind || "").toLowerCase();
  const validKind = normalizedKind === "i" || normalizedKind === "p" || normalizedKind === "l";
  const token = (id || "").trim();

  const {
    data: resolved,
    isLoading,
    isError,
    error,
  } = useQuery({
    queryKey: ["qr-resolve", normalizedKind, token],
    enabled: validKind && token.length > 0,
    queryFn: () =>
      apiFetch<ScanResolution>("/api/scan/resolve", {
        method: "POST",
        body: JSON.stringify({ input: `/go/${normalizedKind}/${token}` }),
      }),
  });

  if (!validKind || !token) {
    return (
      <div className="mx-auto max-w-2xl py-8">
        <div className={errorCardClass}>
          <AlertTriangle className="mx-auto mb-3 h-10 w-10 text-amber-700 dark:text-amber-400" />
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">{t("qr.invalidLinkTitle")}</h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {t("qr.invalidLinkDescription")}
          </p>
          <Link
            to="/"
            className="mt-5 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500"
          >
            {t("common.backToInventory")}
          </Link>
        </div>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="mx-auto max-w-2xl py-12 text-center text-sm text-slate-600 dark:text-slate-400">
        {t("qr.loading")}
      </div>
    );
  }

  const target = resolved ? qrPathFromScanResolution(resolved) : null;
  if (target) {
    return <Navigate to={target} replace />;
  }

  const notFoundTitle =
    normalizedKind === "i"
      ? t("qr.notFound.itemTitle")
      : normalizedKind === "p"
        ? t("qr.notFound.productTitle")
        : t("qr.notFound.locationTitle");
  const notFoundDescription =
    normalizedKind === "i"
      ? t("qr.notFound.itemDescription")
      : normalizedKind === "p"
        ? t("qr.notFound.productDescription")
        : t("qr.notFound.locationDescription");

  return (
    <div className="mx-auto max-w-2xl py-8">
      <div className={errorCardClass}>
        <AlertTriangle className="mx-auto mb-3 h-10 w-10 text-amber-700 dark:text-amber-400" />
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">{notFoundTitle}</h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          {isError && error instanceof Error ? error.message : notFoundDescription}
        </p>
        <Link
          to="/"
          className="mt-5 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500"
        >
          {t("common.backToInventory")}
        </Link>
      </div>
    </div>
  );
};
