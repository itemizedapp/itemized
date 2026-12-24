import React, { useEffect, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, GripVertical, Lock, Pencil, Trash2, X } from "lucide-react";
import {
  Category,
  CategoryCustomField,
  createCategoryField,
  CustomFieldScope,
  CustomFieldType,
  deleteCategoryField,
  fetchCategoryFields,
  invalidateInventoryQueries,
  reorderCategoryFields,
  updateCategoryField,
} from "../../api";
import { arrayMove, usePointerSortable } from "../../hooks/usePointerSortable";
import { formatCustomFieldTypeLabel } from "../CustomFieldsInputs";
import { ConfirmModal } from "../ConfirmModal";
import { ModalSheet } from "../ModalBackdrop";

export interface CategoryCustomFieldsModalProps {
  category: Category;
  onClose: () => void;
}

export const CategoryCustomFieldsModal: React.FC<CategoryCustomFieldsModalProps> = ({
  category,
  onClose,
}) => {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [newName, setNewName] = useState("");
  const [newKey, setNewKey] = useState("");
  const [newScope, setNewScope] = useState<CustomFieldScope>("product");
  const [newType, setNewType] = useState<CustomFieldType>("text");
  const [newRequired, setNewRequired] = useState(false);
  const [newSensitive, setNewSensitive] = useState(false);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [editingFieldId, setEditingFieldId] = useState<number | null>(null);
  const [editFieldName, setEditFieldName] = useState("");
  const [editFieldRequired, setEditFieldRequired] = useState(false);
  const [editFieldSensitive, setEditFieldSensitive] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<CategoryCustomField | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (deleteTarget) return;
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose, deleteTarget]);

  const { data, isLoading } = useQuery({
    queryKey: ["category-fields", category.id],
    queryFn: () => fetchCategoryFields(category.id),
  });
  const fields: CategoryCustomField[] = data?.fields ?? [];
  const inheritedFields = fields.filter((f) => f.inherited);
  const directFields = fields.filter((f) => !f.inherited);

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["category-fields"] });
    invalidateInventoryQueries(qc);
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || submitting) return;
    setSubmitting(true);
    setPanelError(null);
    try {
      await createCategoryField(category.id, {
        name: newName.trim(),
        key: newKey.trim() || undefined,
        scope: newScope,
        field_type: newType,
        required: newRequired,
        sensitive: newSensitive,
      });
      setNewName("");
      setNewKey("");
      setNewScope("product");
      setNewType("text");
      setNewRequired(false);
      setNewSensitive(false);
      invalidate();
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : t("taxonomy.customFields.createError"));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editingFieldId == null || !editFieldName.trim()) return;
    setPanelError(null);
    try {
      await updateCategoryField(category.id, editingFieldId, {
        name: editFieldName.trim(),
        required: editFieldRequired,
        sensitive: editFieldSensitive,
      });
      setEditingFieldId(null);
      invalidate();
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : t("taxonomy.customFields.updateError"));
    }
  };

  const handleReorder = async (fromIndex: number, toIndex: number) => {
    if (
      fromIndex < 0 ||
      fromIndex >= directFields.length ||
      toIndex < 0 ||
      toIndex >= directFields.length ||
      fromIndex === toIndex
    ) {
      return;
    }
    const nextDirect = arrayMove(directFields, fromIndex, toIndex).map((f, i) => ({
      ...f,
      sort_order: i,
    }));
    const queryKey = ["category-fields", category.id] as const;
    const previousData = qc.getQueryData<{ fields: CategoryCustomField[] }>(queryKey);
    qc.setQueryData<{ fields: CategoryCustomField[] }>(queryKey, {
      fields: [...inheritedFields, ...nextDirect],
    });
    setPanelError(null);
    try {
      const res = await reorderCategoryFields(
        category.id,
        nextDirect.map((f) => f.id)
      );
      qc.setQueryData<{ fields: CategoryCustomField[] }>(queryKey, res);
      invalidate();
    } catch (err) {
      if (previousData) {
        qc.setQueryData<{ fields: CategoryCustomField[] }>(queryKey, previousData);
      }
      setPanelError(err instanceof Error ? err.message : t("taxonomy.customFields.reorderError"));
      void qc.invalidateQueries({ queryKey });
    }
  };

  const handleMove = (idx: number, dir: -1 | 1) => {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= directFields.length) return;
    void handleReorder(idx, targetIdx);
  };

  const sortable = usePointerSortable({
    itemCount: directFields.length,
    disabled: editingFieldId !== null,
    onReorder: (from, to) => void handleReorder(from, to),
  });

  const handleDelete = (f: CategoryCustomField) => {
    setDeleteError(null);
    setDeleteTarget(f);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteCategoryField(category.id, deleteTarget.id);
      setDeleteTarget(null);
      invalidate();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : t("taxonomy.customFields.deleteError"));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
    <ModalSheet
      onClose={onClose}
      ariaLabel={t("taxonomy.customFields.modalAria", { name: category.name })}
      maxWidthClassName="max-w-xl"
      surface="slate-900"
    >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">{t("taxonomy.customFields.title")}</h2>
            <p className="truncate text-xs text-slate-500 dark:text-slate-400">
              {category.hierarchy_name || category.name}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("taxonomy.customFields.closeAria")}
            className="shrink-0 rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div
          data-testid={`category-fields-panel-${category.id}`}
          className="flex-1 space-y-4 overflow-y-auto p-4 text-xs"
        >
          {panelError && (
            <div role="alert" className="rounded-lg bg-rose-50 px-3 py-1.5 text-xs text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
              {panelError}
            </div>
          )}

          {isLoading ? (
            <div className="text-slate-500">{t("taxonomy.customFields.loading")}</div>
          ) : (
            <>
              {inheritedFields.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                    {t("taxonomy.customFields.inheritedHeading")}
                  </div>
                  <div className="space-y-1">
                    {inheritedFields.map((f) => (
                      <div
                        key={f.id}
                        data-testid={`inherited-field-${f.key}`}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-950/50"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-slate-800 dark:text-slate-200">{f.name}</span>
                          <code className="rounded bg-slate-100 px-1 py-0.5 text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                            {f.key}
                          </code>
                          <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                            {f.scope}
                          </span>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                            {formatCustomFieldTypeLabel(f.field_type)}
                          </span>
                          {f.required && (
                            <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-medium text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
                              {t("taxonomy.customFields.required")}
                            </span>
                          )}
                          {f.sensitive && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
                              <Lock className="h-2.5 w-2.5" /> {t("taxonomy.customFields.sensitive")}
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-slate-500">
                          {t("taxonomy.customFields.fromCategory", {
                            name: f.category_name || t("taxonomy.customFields.parentFallback"),
                          })}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                  {t("taxonomy.customFields.directFieldsHeading")}
                </div>
                {directFields.length === 0 ? (
                  <div className="text-slate-500">{t("taxonomy.customFields.noDirectFields")}</div>
                ) : (
                  <div className="space-y-1.5">
                    {directFields.map((f, idx) =>
                      editingFieldId === f.id ? (
                        <form
                          key={f.id}
                          onSubmit={(e) => void handleSaveEdit(e)}
                          className="flex flex-wrap items-center gap-2 rounded-lg border border-indigo-200 bg-slate-50 p-2 dark:border-indigo-500/40 dark:bg-slate-950/60"
                        >
                          <input
                            required
                            value={editFieldName}
                            onChange={(e) => setEditFieldName(e.target.value)}
                            aria-label={t("taxonomy.customFields.editFieldNameAria", { name: f.name })}
                            className="min-w-[140px] flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                          />
                          <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                            {f.key} · {f.scope} · {formatCustomFieldTypeLabel(f.field_type)}
                          </code>
                          <label className="inline-flex items-center gap-1 text-xs text-slate-700 dark:text-slate-300">
                            <input
                              type="checkbox"
                              checked={editFieldRequired}
                              onChange={(e) => setEditFieldRequired(e.target.checked)}
                              aria-label={t("taxonomy.customFields.editRequiredAria", { name: f.name })}
                            />
                            {t("taxonomy.customFields.required")}
                          </label>
                          <label className="inline-flex items-center gap-1 text-xs text-slate-700 dark:text-slate-300">
                            <input
                              type="checkbox"
                              checked={editFieldSensitive}
                              onChange={(e) => setEditFieldSensitive(e.target.checked)}
                              aria-label={t("taxonomy.customFields.editSensitiveAria", { name: f.name })}
                            />
                            {t("taxonomy.customFields.sensitive")}
                          </label>
                          <div className="flex items-center gap-1">
                            <button
                              type="submit"
                              className="rounded bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                            >
                              {t("common.save")}
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingFieldId(null)}
                              className="rounded border border-slate-300 px-2.5 py-1 text-[11px] text-slate-700 dark:border-slate-700 dark:text-slate-300"
                            >
                              {t("common.cancel")}
                            </button>
                          </div>
                        </form>
                      ) : (
                        (() => {
                          const indicator = sortable.getRowIndicator(idx);
                          const isDragged = sortable.activeIndex === idx;
                          const indicatorClass =
                            indicator === "before"
                              ? "shadow-[inset_0_2px_0_0_#6366f1]"
                              : indicator === "after"
                              ? "shadow-[inset_0_-2px_0_0_#6366f1]"
                              : "";
                          return (
                            <div
                              key={f.id}
                              ref={sortable.setItemRef(idx)}
                              data-testid={`direct-field-${f.key}`}
                              className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 transition-opacity dark:border-slate-800 dark:bg-slate-950/40 ${
                                isDragged ? "opacity-50 ring-1 ring-inset ring-indigo-500/40" : ""
                              } ${indicatorClass}`}
                            >
                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  {...sortable.getHandleProps(idx, t("taxonomy.customFields.dragToReorderAria", { name: f.name }))}
                                  className="shrink-0 cursor-grab select-none rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 active:cursor-grabbing disabled:cursor-default disabled:opacity-30 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-300"
                                >
                                  <GripVertical className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                                <span className="font-medium text-slate-900 dark:text-slate-100">{f.name}</span>
                            <code className="rounded bg-slate-100 px-1 py-0.5 text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                              {f.key}
                            </code>
                            <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                              {f.scope}
                            </span>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                              {formatCustomFieldTypeLabel(f.field_type)}
                            </span>
                            {f.required && (
                              <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-medium text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
                                {t("taxonomy.customFields.required")}
                              </span>
                            )}
                            {f.sensitive && (
                              <span className="inline-flex items-center gap-0.5 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
                                <Lock className="h-2.5 w-2.5" /> {t("taxonomy.customFields.sensitive")}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              disabled={idx === 0}
                              aria-label={t("taxonomy.customFields.moveUpAria", { name: f.name })}
                              onClick={() => void handleMove(idx, -1)}
                              className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-800"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === directFields.length - 1}
                              aria-label={t("taxonomy.customFields.moveDownAria", { name: f.name })}
                              onClick={() => void handleMove(idx, 1)}
                              className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-800"
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={t("taxonomy.customFields.editFieldAria", { name: f.name })}
                              onClick={() => {
                                setEditingFieldId(f.id);
                                setEditFieldName(f.name);
                                setEditFieldRequired(f.required);
                                setEditFieldSensitive(f.sensitive);
                                setPanelError(null);
                              }}
                              className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={t("taxonomy.customFields.deleteFieldAria", { name: f.name })}
                              onClick={() => void handleDelete(f)}
                              className="rounded p-1 text-slate-500 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-500/20 dark:hover:text-rose-300"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                          );
                        })()
                      )
                    )}
                  </div>
                )}
              </div>
            </>
          )}

          <form onSubmit={(e) => void handleAdd(e)} className="space-y-2.5 border-t border-slate-200 pt-3 dark:border-slate-800">
            <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              {t("taxonomy.customFields.addFieldHeading")}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={t("taxonomy.customFields.fieldNamePlaceholder")}
                aria-label={t("taxonomy.customFields.fieldNameAria")}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <input
                value={newKey}
                onChange={(e) => setNewKey(e.target.value)}
                placeholder={t("taxonomy.customFields.fieldKeyPlaceholder")}
                aria-label={t("taxonomy.customFields.fieldKeyAria")}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <select
                value={newScope}
                onChange={(e) => setNewScope(e.target.value as CustomFieldScope)}
                aria-label={t("taxonomy.customFields.fieldScopeAria")}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                <option value="product">{t("taxonomy.customFields.scopeProduct")}</option>
                <option value="item">{t("taxonomy.customFields.scopeItem")}</option>
              </select>
              <select
                value={newType}
                onChange={(e) => setNewType(e.target.value as CustomFieldType)}
                aria-label={t("taxonomy.customFields.fieldTypeAria")}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                <option value="text">{t("taxonomy.customFields.typeText")}</option>
                <option value="number">{t("taxonomy.customFields.typeNumber")}</option>
                <option value="boolean">{t("taxonomy.customFields.typeBoolean")}</option>
                <option value="image">{t("taxonomy.customFields.typeImage")}</option>
              </select>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={newRequired}
                      onChange={(e) => setNewRequired(e.target.checked)}
                      aria-label={t("taxonomy.customFields.newRequiredAria")}
                    />
                    {t("taxonomy.customFields.required")}
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={newSensitive}
                      onChange={(e) => setNewSensitive(e.target.checked)}
                      aria-label={t("taxonomy.customFields.newSensitiveAria")}
                    />
                    {t("taxonomy.customFields.sensitiveLabel")}
                  </label>
                </div>
                <p className="text-[10px] text-slate-500">
                  {t("taxonomy.customFields.sensitiveHint")}
                </p>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {submitting ? t("taxonomy.customFields.adding") : t("taxonomy.customFields.addField")}
              </button>
            </div>
          </form>
        </div>

        <div className="flex items-center justify-end border-t border-slate-200 px-4 py-3 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {t("taxonomy.customFields.done")}
          </button>
        </div>
    </ModalSheet>

    {deleteTarget && (
      <ConfirmModal
        title={t("taxonomy.customFields.deleteTitle")}
        description={
          <Trans
            t={t}
            i18nKey="taxonomy.customFields.deleteDescription"
            values={{ name: deleteTarget.name }}
            components={{ strong: <strong className="text-slate-900 dark:text-white" /> }}
          />
        }
        confirmLabel={t("taxonomy.customFields.deleteConfirm")}
        busy={deleting}
        error={deleteError}
        zIndexClassName="z-[60]"
        onCancel={() => {
          setDeleteTarget(null);
          setDeleteError(null);
        }}
        onConfirm={() => void handleConfirmDelete()}
      />
    )}
    </>
  );
};
