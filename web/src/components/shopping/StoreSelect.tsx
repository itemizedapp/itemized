import React, { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { Check, Plus, X } from "lucide-react";
import { apiFetch, StoreLayout } from "../../api";
import { resolveActiveLocale } from "../../utils/numberFormat";

interface StoreSelectProps {
  id?: string;
  ariaLabel?: string;
  stores: StoreLayout[];
  value: number | null;
  onChange: (storeId: number | null) => void;
  onStoreCreated?: (store: StoreLayout) => void;
  disabled?: boolean;
  className?: string;
  placeholder?: string;
}

const CREATE_OPTION_VALUE = "__create_new_store__";

export const StoreSelect: React.FC<StoreSelectProps> = ({
  id,
  ariaLabel,
  stores,
  value,
  onChange,
  onStoreCreated,
  disabled = false,
  className = "w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white",
  placeholder,
}) => {
  const { t, i18n } = useTranslation();
  const activeLocale = resolveActiveLocale(i18n.resolvedLanguage || i18n.language);
  const qc = useQueryClient();
  const resolvedAriaLabel = ariaLabel ?? t("stores.select.ariaLabel");
  const resolvedPlaceholder = placeholder ?? t("stores.select.placeholder");
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sortedStores = useMemo(
    () => [...stores].sort((a, b) => a.name.localeCompare(b.name, activeLocale, { sensitivity: "base" })),
    [stores, activeLocale]
  );

  const handleCreate = async () => {
    const trimmed = newName.trim();
    if (!trimmed) {
      setError(t("stores.select.nameRequired"));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await apiFetch<{ store_layout: StoreLayout }>("/api/store-layouts", {
        method: "POST",
        body: JSON.stringify({ name: trimmed, categories: [] }),
      });
      await qc.invalidateQueries({ queryKey: ["store-layouts"] });
      void qc.invalidateQueries({ queryKey: ["shopping"] });
      onStoreCreated?.(res.store_layout);
      onChange(res.store_layout.id);
      setCreating(false);
      setNewName("");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("stores.select.createError"));
    } finally {
      setSaving(false);
    }
  };

  if (creating) {
    return (
      <div className="space-y-1">
        <div className="flex items-stretch gap-1.5">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void handleCreate();
              } else if (e.key === "Escape") {
                e.preventDefault();
                setCreating(false);
                setNewName("");
                setError(null);
              }
            }}
            placeholder={t("stores.select.newStoreNamePlaceholder")}
            aria-label={t("stores.select.newStoreNameAria")}
            autoFocus
            disabled={saving}
            className="min-w-0 flex-1 rounded-lg border border-indigo-400 bg-white px-2.5 py-1.5 text-sm text-slate-900 focus:outline-none dark:border-indigo-500 dark:bg-slate-950 dark:text-white"
          />
          <button
            type="button"
            onClick={() => void handleCreate()}
            disabled={saving}
            aria-label={t("stores.select.saveNewStoreAria")}
            title={t("stores.select.saveStoreTitle")}
            className="inline-flex shrink-0 items-center justify-center rounded-lg bg-indigo-600 px-2.5 text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            <Check className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setCreating(false);
              setNewName("");
              setError(null);
            }}
            disabled={saving}
            aria-label={t("stores.select.cancelNewStoreAria")}
            title={t("common.cancel")}
            className="inline-flex shrink-0 items-center justify-center rounded-lg border border-slate-300 px-2.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {error && (
          <div role="alert" className="text-xs text-rose-600 dark:text-rose-400">
            {error}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex items-stretch gap-1.5">
      <select
        id={id}
        aria-label={resolvedAriaLabel}
        value={value != null ? String(value) : ""}
        disabled={disabled}
        onChange={(e) => {
          const val = e.target.value;
          if (val === CREATE_OPTION_VALUE) {
            setCreating(true);
            setError(null);
            return;
          }
          onChange(val ? Number(val) : null);
        }}
        className={`${className} min-w-0 flex-1`}
      >
        <option value="">{resolvedPlaceholder}</option>
        {sortedStores.map((store) => (
          <option key={store.id} value={String(store.id)}>
            {store.name}
          </option>
        ))}
        <option value={CREATE_OPTION_VALUE}>{t("stores.select.newStoreOption")}</option>
      </select>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          setCreating(true);
          setError(null);
        }}
        aria-label={t("stores.select.quickCreateAria")}
        title={t("stores.select.newStoreTitle")}
        className="inline-flex shrink-0 items-center justify-center rounded-lg border border-slate-300 px-2.5 text-slate-600 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
      >
        <Plus className="h-4 w-4" />
      </button>
    </div>
  );
};
