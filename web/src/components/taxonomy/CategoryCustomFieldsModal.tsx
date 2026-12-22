import React, { useEffect, useState } from "react";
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
import { ModalBackdrop } from "../ModalBackdrop";

export interface CategoryCustomFieldsModalProps {
  category: Category;
  onClose: () => void;
}

export const CategoryCustomFieldsModal: React.FC<CategoryCustomFieldsModalProps> = ({
  category,
  onClose,
}) => {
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
      setPanelError(err instanceof Error ? err.message : "Failed to create custom field");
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
      setPanelError(err instanceof Error ? err.message : "Failed to update custom field");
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
      setPanelError(err instanceof Error ? err.message : "Failed to reorder custom fields");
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
      setDeleteError(err instanceof Error ? err.message : "Failed to delete custom field");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
    <ModalBackdrop
      onClose={onClose}
      ariaLabel={`Custom fields for ${category.name}`}
      className="flex items-end justify-center sm:items-center sm:p-4"
    >
      <div className="flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] shadow-2xl dark:border-slate-800 dark:bg-slate-900 sm:rounded-2xl sm:pb-0">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Custom Fields</h2>
            <p className="truncate text-xs text-slate-500 dark:text-slate-400">
              {category.hierarchy_name || category.name}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close custom fields"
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
            <div className="text-slate-500">Loading custom fields...</div>
          ) : (
            <>
              {inheritedFields.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                    Inherited (read-only)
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
                              Required
                            </span>
                          )}
                          {f.sensitive && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
                              <Lock className="h-2.5 w-2.5" /> Sensitive
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-slate-500">
                          from {f.category_name || "parent"}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                  Direct Fields
                </div>
                {directFields.length === 0 ? (
                  <div className="text-slate-500">No direct custom fields defined on this category yet.</div>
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
                            aria-label={`Edit field name ${f.name}`}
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
                              aria-label={`Edit required for ${f.name}`}
                            />
                            Required
                          </label>
                          <label className="inline-flex items-center gap-1 text-xs text-slate-700 dark:text-slate-300">
                            <input
                              type="checkbox"
                              checked={editFieldSensitive}
                              onChange={(e) => setEditFieldSensitive(e.target.checked)}
                              aria-label={`Edit sensitive for ${f.name}`}
                            />
                            Sensitive
                          </label>
                          <div className="flex items-center gap-1">
                            <button
                              type="submit"
                              className="rounded bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingFieldId(null)}
                              className="rounded border border-slate-300 px-2.5 py-1 text-[11px] text-slate-700 dark:border-slate-700 dark:text-slate-300"
                            >
                              Cancel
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
                                  {...sortable.getHandleProps(idx, `Drag to reorder ${f.name}`)}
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
                                Required
                              </span>
                            )}
                            {f.sensitive && (
                              <span className="inline-flex items-center gap-0.5 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
                                <Lock className="h-2.5 w-2.5" /> Sensitive
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              disabled={idx === 0}
                              aria-label={`Move ${f.name} up`}
                              onClick={() => void handleMove(idx, -1)}
                              className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-800"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === directFields.length - 1}
                              aria-label={`Move ${f.name} down`}
                              onClick={() => void handleMove(idx, 1)}
                              className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-800"
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Edit field ${f.name}`}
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
                              aria-label={`Delete field ${f.name}`}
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
              Add Field
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Field name (e.g. Serial Number)"
                aria-label="New custom field name"
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <input
                value={newKey}
                onChange={(e) => setNewKey(e.target.value)}
                placeholder="Key (optional, auto)"
                aria-label="New custom field key"
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <select
                value={newScope}
                onChange={(e) => setNewScope(e.target.value as CustomFieldScope)}
                aria-label="New custom field scope"
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                <option value="product">Product (variant override)</option>
                <option value="item">Item</option>
              </select>
              <select
                value={newType}
                onChange={(e) => setNewType(e.target.value as CustomFieldType)}
                aria-label="New custom field type"
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                <option value="text">Text</option>
                <option value="number">Number</option>
                <option value="boolean">Yes/No</option>
                <option value="image">Image</option>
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
                      aria-label="New custom field required"
                    />
                    Required
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={newSensitive}
                      onChange={(e) => setNewSensitive(e.target.checked)}
                      aria-label="New custom field sensitive"
                    />
                    Sensitive (mask in UI &amp; omit from list/API-token responses)
                  </label>
                </div>
                <p className="text-[10px] text-slate-500">
                  Sensitive prevents accidental exposure in lists and API polling; values are not encrypted at rest.
                </p>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {submitting ? "Adding..." : "Add Field"}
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
            Done
          </button>
        </div>
      </div>
    </ModalBackdrop>

    {deleteTarget && (
      <ConfirmModal
        title="Delete Custom Field"
        description={
          <>
            Delete custom field{" "}
            <strong className="text-slate-900 dark:text-white">{deleteTarget.name}</strong>? This
            also deletes all stored values for this field.
          </>
        }
        confirmLabel="Delete Field"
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
