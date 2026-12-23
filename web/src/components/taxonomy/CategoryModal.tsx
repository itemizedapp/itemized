import React, { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react";
import { apiFetch, Category, Location } from "../../api";
import { collectDescendantIds, HierarchySelect } from "../HierarchySelect";
import { ModalSheet } from "../ModalBackdrop";

export interface CategoryModalProps {
  category: Category | null;
  categories: Category[];
  locations?: Location[];
  defaultParentId?: number | null;
  onClose: () => void;
  onSaved: () => void;
}

export const CategoryModal: React.FC<CategoryModalProps> = ({
  category,
  categories,
  locations = [],
  defaultParentId = null,
  onClose,
  onSaved,
}) => {
  const { t } = useTranslation();
  const isEdit = category !== null;
  const [name, setName] = useState(category?.name ?? "");
  const [parentId, setParentId] = useState<number | null>(
    isEdit ? category.parent_id : defaultParentId
  );
  const [defaultLocationId, setDefaultLocationId] = useState<number | null>(
    isEdit ? (category.default_location_id ?? null) : null
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addedNotice, setAddedNotice] = useState<string | null>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);

  const parentOptions = useMemo(() => {
    if (!isEdit || !category) return categories;
    const excluded = collectDescendantIds(category.id, categories);
    return categories.filter((c) => !excluded.has(c.id));
  }, [categories, category, isEdit]);

  const inheritedDefaultLabel = useMemo(() => {
    if (parentId == null) return t("common.none");
    const parent = categories.find((c) => c.id === parentId);
    if (!parent?.effective_default_location_id || !parent.effective_default_location_name) {
      return t("common.none");
    }
    const sourceName = parent.default_location_inherited
      ? parent.default_location_source_category_name || parent.name
      : parent.name;
    return t("taxonomy.categoryModal.inheritFrom", {
      source: sourceName,
      location: parent.effective_default_location_name,
    });
  }, [categories, parentId, t]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (document.querySelector('[data-testid="hierarchy-portal-menu"]')) return;
      e.stopPropagation();
      if (!saving) {
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [saving, onClose]);

  const submit = async (addAnother: boolean) => {
    if (saving) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError(t("taxonomy.categoryModal.nameRequired"));
      nameInputRef.current?.focus();
      return;
    }

    setSaving(true);
    setError(null);
    setAddedNotice(null);
    try {
      if (isEdit && category) {
        await apiFetch(`/api/categories/${category.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            name: trimmed,
            parent_id: parentId,
            default_location_id: defaultLocationId,
          }),
        });
        onSaved();
        onClose();
      } else {
        await apiFetch("/api/categories", {
          method: "POST",
          body: JSON.stringify({
            name: trimmed,
            parent_id: parentId,
            default_location_id: defaultLocationId,
          }),
        });
        onSaved();
        if (addAnother) {
          setName("");
          setDefaultLocationId(null);
          setAddedNotice(t("taxonomy.categoryModal.addedNotice", { name: trimmed }));
          requestAnimationFrame(() => nameInputRef.current?.focus());
        } else {
          onClose();
        }
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isEdit
            ? t("taxonomy.categoryModal.updateError")
            : t("taxonomy.categoryModal.createError")
      );
    } finally {
      setSaving(false);
    }
  };

  const title = isEdit
    ? t("taxonomy.categoryModal.editTitle")
    : t("taxonomy.categoryModal.newTitle");

  return (
    <ModalSheet
      onClose={() => {
        if (!saving) onClose();
      }}
      ariaLabel={title}
      maxWidthClassName="max-w-md"
      surface="slate-900"
      maxHeight={false}
    >
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">{title}</h2>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label={t("taxonomy.categoryModal.closeAria")}
            className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form
          id="category-modal-form"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(false);
          }}
          className="space-y-3 p-4"
        >
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-200"
            >
              {error}
            </div>
          )}

          {addedNotice && (
            <div
              role="status"
              className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-200"
            >
              {addedNotice}
            </div>
          )}

          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            {t("common.name")}
            <input
              ref={nameInputRef}
              required
              autoFocus
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError(null);
              }}
              placeholder={t("taxonomy.categoryModal.namePlaceholder")}
              aria-label={
                isEdit
                  ? t("taxonomy.categoryModal.editNameAria")
                  : t("taxonomy.categoryModal.nameAria")
              }
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>

          <div className="space-y-1">
            <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {t("taxonomy.categoryModal.parent")}
            </span>
            <HierarchySelect
              items={parentOptions}
              value={parentId}
              onChange={setParentId}
              allowEmpty
              emptyLabel={t("taxonomy.categoryModal.topLevel")}
              ariaLabel={
                isEdit
                  ? t("taxonomy.categoryModal.editParentAria")
                  : t("taxonomy.categoryModal.parentAria")
              }
            />
          </div>

          <div className="space-y-1">
            <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {t("taxonomy.categoryModal.defaultLocation")}
            </span>
            <HierarchySelect
              items={locations}
              value={defaultLocationId}
              onChange={setDefaultLocationId}
              allowEmpty
              emptyLabel={inheritedDefaultLabel}
              ariaLabel={
                isEdit
                  ? t("taxonomy.categoryModal.editDefaultLocationAria")
                  : t("taxonomy.categoryModal.defaultLocationAria")
              }
            />
          </div>
        </form>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-4 py-3 dark:border-slate-800">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {t("common.cancel")}
          </button>
          {!isEdit && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void submit(true)}
              className="rounded-lg border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-500/40 dark:bg-indigo-500/15 dark:text-indigo-200 dark:hover:bg-indigo-500/25"
            >
              {t("taxonomy.categoryModal.saveAndAddAnother")}
            </button>
          )}
          <button
            type="submit"
            form="category-modal-form"
            disabled={saving}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 dark:hover:bg-indigo-500"
          >
            {saving
              ? t("common.saving")
              : isEdit
                ? t("common.save")
                : t("taxonomy.categoryModal.create")}
          </button>
        </div>
    </ModalSheet>
  );
};
