import React, { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { ModalBackdrop } from "./ModalBackdrop";

export interface ConfirmModalProps {
  title: string;
  description: React.ReactNode;
  confirmLabel: string;
  busyLabel?: string;
  cancelLabel?: string;
  variant?: "destructive" | "primary";
  busy: boolean;
  error?: string | null;
  zIndexClassName?: string;
  onCancel: () => void;
  onConfirm: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  title,
  description,
  confirmLabel,
  busyLabel,
  cancelLabel,
  variant = "destructive",
  busy,
  error = null,
  zIndexClassName,
  onCancel,
  onConfirm,
}) => {
  const { t } = useTranslation();
  const resolvedCancelLabel = cancelLabel ?? t("common.cancel");
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        if (!busy) {
          onCancel();
        }
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [busy, onCancel]);

  const resolvedBusyLabel =
    busyLabel ?? (variant === "primary" ? t("confirm.working") : t("confirm.deleting"));
  const confirmButtonClassName =
    variant === "primary"
      ? "rounded-xl bg-indigo-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
      : "rounded-xl bg-rose-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50";

  return (
    <ModalBackdrop
      onClose={() => {
        if (!busy) onCancel();
      }}
      ariaLabel={title}
      zIndexClassName={zIndexClassName}
      className="flex items-end justify-center sm:items-center sm:p-4"
    >
      <div className="w-full max-w-md rounded-t-2xl border border-slate-200 bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl dark:border-slate-800 dark:bg-slate-900 sm:rounded-2xl sm:pb-5">
        <h3 className="text-base font-semibold text-slate-900 dark:text-white">{title}</h3>
        <div className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">{description}</div>

        {error && (
          <div
            role="alert"
            className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-200"
          >
            {error}
          </div>
        )}

        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {resolvedCancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={confirmButtonClassName}
          >
            {busy ? resolvedBusyLabel : confirmLabel}
          </button>
        </div>
      </div>
    </ModalBackdrop>
  );
};
