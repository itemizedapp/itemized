import React, { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Loader2, Lock, Pencil, Printer, SlidersHorizontal, Snowflake, Sparkles, Trash2 } from "lucide-react";
import {
  apiFetch,
  Category,
  CategoryCustomField,
  createCategoryField,
  CustomFieldScope,
  CustomFieldType,
  deleteCategoryField,
  fetchCategoryFields,
  invalidateInventoryQueries,
  Item,
  Location,
  openPDFForPrint,
  PrintLabelResponse,
  updateCategoryField,
  useAuditIntervalDays,
  usePrintersEnabled,
} from "../api";
import { ActionMenu } from "../components/ActionMenu";
import {
  buildHierarchyTree,
  collectDescendantIds,
  flattenHierarchyTree,
  HierarchySelect,
} from "../components/HierarchySelect";
import { formatCustomFieldTypeLabel } from "../components/CustomFieldsInputs";
import { useScannerControl } from "../components/Layout";
import { restoreMainScrollPosition, saveMainScrollPosition } from "../scrollRestore";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Whole days elapsed since an RFC3339 timestamp, clamped at zero. */
export function daysSinceAudit(iso: string): number {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return 0;
  return Math.max(0, Math.floor((Date.now() - then) / MS_PER_DAY));
}

/** Human-readable audit freshness, or null when a location was never audited. */
export function auditFreshnessLabel(lastAuditedAt: string | null | undefined): string | null {
  if (!lastAuditedAt) return null;
  const days = daysSinceAudit(lastAuditedAt);
  return days <= 0 ? "Audited today" : `Audited ${days}d ago`;
}

/** A populated location is overdue when never audited or audited longer ago than the interval. */
export function isAuditOverdue(location: Location, intervalDays: number): boolean {
  if (intervalDays <= 0) return false;
  if ((location.item_count ?? 0) <= 0) return false;
  if (!location.last_audited_at) return true;
  return daysSinceAudit(location.last_audited_at) > intervalDays;
}

const CategoryCustomFieldsPanel: React.FC<{ category: Category }> = ({ category }) => {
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

  const handleMove = async (idx: number, dir: -1 | 1) => {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= directFields.length) return;
    const current = directFields[idx];
    const neighbor = directFields[targetIdx];
    const currOrder = current.sort_order === neighbor.sort_order ? idx : current.sort_order;
    const neighOrder = current.sort_order === neighbor.sort_order ? targetIdx : neighbor.sort_order;
    setPanelError(null);
    try {
      await updateCategoryField(category.id, current.id, { sort_order: neighOrder });
      await updateCategoryField(category.id, neighbor.id, { sort_order: currOrder });
      invalidate();
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : "Failed to reorder custom fields");
    }
  };

  const handleDelete = async (f: CategoryCustomField) => {
    if (!window.confirm(`Delete custom field "${f.name}"? This also deletes all stored values for this field.`)) {
      return;
    }
    setPanelError(null);
    try {
      await deleteCategoryField(category.id, f.id);
      invalidate();
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : "Failed to delete custom field");
    }
  };

  return (
    <div
      data-testid={`category-fields-panel-${category.id}`}
      className="space-y-3 border-t border-slate-200 bg-slate-50/80 px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-950/60"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-slate-800 dark:text-slate-200">
          Custom Fields for {category.name}
        </span>
      </div>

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
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white/70 px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-900/50"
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
                      className="flex flex-wrap items-center gap-2 rounded-lg border border-indigo-200 bg-white p-2 dark:border-indigo-500/40 dark:bg-slate-900"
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
                    <div
                      key={f.id}
                      data-testid={`direct-field-${f.key}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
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
                  )
                )}
              </div>
            )}
          </div>
        </>
      )}

      <form onSubmit={(e) => void handleAdd(e)} className="space-y-2 border-t border-slate-200 pt-2.5 dark:border-slate-800">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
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
  );
};

export const CategoriesPage: React.FC = () => {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [parentId, setParentId] = useState<string>("");

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState("");
  const [editParentId, setEditParentId] = useState<number | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [fieldsCatId, setFieldsCatId] = useState<number | null>(null);
  const [seedingStarter, setSeedingStarter] = useState(false);
  const [starterError, setStarterError] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["categories"],
    queryFn: () => apiFetch<{ categories: Category[] }>("/api/categories"),
  });
  const categories = data?.categories || [];

  const loadStarterCategories = async () => {
    setSeedingStarter(true);
    setStarterError(null);
    try {
      await apiFetch("/api/onboarding/starter-taxonomy", {
        method: "POST",
        body: JSON.stringify({ categories: true, locations: false }),
      });
      void qc.invalidateQueries({ queryKey: ["categories"] });
    } catch (err) {
      setStarterError(err instanceof Error ? err.message : "Failed to load starter categories");
    } finally {
      setSeedingStarter(false);
    }
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch("/api/categories", {
      method: "POST",
      body: JSON.stringify({ name, parent_id: parentId ? Number(parentId) : null }),
    });
    setName("");
    setParentId("");
    void qc.invalidateQueries({ queryKey: ["categories"] });
  };

  const startEdit = (c: Category) => {
    setEditingId(c.id);
    setEditName(c.name);
    setEditParentId(c.parent_id);
    setEditError(null);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditError(null);
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editingId == null) return;
    setSavingEdit(true);
    setEditError(null);
    try {
      await apiFetch(`/api/categories/${editingId}`, {
        method: "PATCH",
        body: JSON.stringify({ name: editName, parent_id: editParentId }),
      });
      setEditingId(null);
      void qc.invalidateQueries({ queryKey: ["categories"] });
      invalidateInventoryQueries(qc);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Failed to update category");
    } finally {
      setSavingEdit(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <form onSubmit={create} className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-4">
        <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="New category name" className="min-w-[180px] flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white" />
        <div className="min-w-[200px]">
          <HierarchySelect
            items={categories}
            value={parentId ? Number(parentId) : null}
            onChange={(v) => setParentId(v ? String(v) : "")}
            allowEmpty
            emptyLabel="Top-level"
            ariaLabel="Parent category"
          />
        </div>
        <button type="submit" className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">Add</button>
      </form>

      <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60">
        {!isLoading && categories.length === 0 ? (
          <div className="space-y-3 p-6 text-center">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              No categories yet. Add one above or load a ready-to-use grocery-store category list.
            </p>
            {starterError && (
              <div role="alert" className="mx-auto max-w-md rounded-lg bg-rose-50 dark:bg-rose-500/15 px-3 py-1.5 text-xs text-rose-700 dark:text-rose-300">
                {starterError}
              </div>
            )}
            <button
              type="button"
              disabled={seedingStarter}
              onClick={() => void loadStarterCategories()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500 disabled:opacity-50"
            >
              {seedingStarter ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              {seedingStarter ? "Loading..." : "Load Starter Categories"}
            </button>
          </div>
        ) : (
          flattenHierarchyTree(buildHierarchyTree(categories)).map(({ item: c, depth }) => {
          if (editingId === c.id) {
            const excluded = collectDescendantIds(c.id, categories);
            const parentOptions = categories.filter((item) => !excluded.has(item.id));
            return (
              <form key={c.id} onSubmit={saveEdit} className="space-y-2 bg-white/95 dark:bg-slate-900/90 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    aria-label="Edit category name"
                    className="min-w-[160px] flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                  <div className="min-w-[190px]">
                    <HierarchySelect
                      items={parentOptions}
                      value={editParentId}
                      onChange={setEditParentId}
                      allowEmpty
                      emptyLabel="Top-level"
                      ariaLabel="Edit parent category"
                    />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="submit"
                      disabled={savingEdit}
                      className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500 disabled:opacity-50"
                    >
                      {savingEdit ? "Saving..." : "Save"}
                    </button>
                    <button
                      type="button"
                      onClick={cancelEdit}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
                {editError && (
                  <div role="alert" className="rounded-lg bg-rose-50 dark:bg-rose-500/15 px-3 py-1.5 text-xs text-rose-700 dark:text-rose-300">
                    {editError}
                  </div>
                )}
              </form>
            );
          }

          const fieldsOpen = fieldsCatId === c.id;
          return (
            <div key={c.id}>
              <div className="flex items-center justify-between py-3 pr-4 text-sm" style={{ paddingLeft: `${depth * 18 + 16}px` }}>
                <span className="text-slate-900 dark:text-slate-100">{c.name}</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-expanded={fieldsOpen}
                    onClick={() => setFieldsCatId((prev) => (prev === c.id ? null : c.id))}
                    aria-label={`Manage custom fields for ${c.name}`}
                    className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium ${
                      fieldsOpen
                        ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300"
                        : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                    }`}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    <span>Fields</span>
                  </button>
                  <ActionMenu
                    triggerAriaLabel={`Actions for ${c.name}`}
                    sheetTitle="Category actions"
                    menuAriaLabel={`Actions for ${c.name}`}
                    triggerClassName="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                    groups={[
                      {
                        key: "manage",
                        items: [
                          {
                            key: "edit",
                            label: "Edit",
                            icon: Pencil,
                            onClick: () => startEdit(c),
                          },
                        ],
                      },
                      {
                        key: "destructive",
                        items: [
                          {
                            key: "delete",
                            label: "Delete",
                            icon: Trash2,
                            destructive: true,
                            onClick: async () => {
                              await apiFetch(`/api/categories/${c.id}`, { method: "DELETE" });
                              void qc.invalidateQueries({ queryKey: ["categories"] });
                            },
                          },
                        ],
                      },
                    ]}
                  />
                </div>
              </div>
              {fieldsOpen && <CategoryCustomFieldsPanel category={c} />}
            </div>
          );
          })
        )}
      </div>
    </div>
  );
};

export const LocationsPage: React.FC = () => {
  const qc = useQueryClient();
  const printersEnabled = usePrintersEnabled();
  const auditIntervalDays = useAuditIntervalDays();
  const { openScanner } = useScannerControl();
  const [name, setName] = useState("");
  const [parentId, setParentId] = useState<string>("");
  const [isFreezer, setIsFreezer] = useState(false);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState("");
  const [editParentId, setEditParentId] = useState<number | null>(null);
  const [editIsFreezer, setEditIsFreezer] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [seedingStarter, setSeedingStarter] = useState(false);
  const [starterError, setStarterError] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["locations"],
    queryFn: () => apiFetch<{ locations: Location[] }>("/api/locations"),
  });
  const locations = data?.locations || [];
  const overdueCount =
    auditIntervalDays > 0 ? locations.filter((l) => isAuditOverdue(l, auditIntervalDays)).length : 0;

  const loadStarterLocations = async () => {
    setSeedingStarter(true);
    setStarterError(null);
    try {
      await apiFetch("/api/onboarding/starter-taxonomy", {
        method: "POST",
        body: JSON.stringify({ categories: false, locations: true }),
      });
      void qc.invalidateQueries({ queryKey: ["locations"] });
    } catch (err) {
      setStarterError(err instanceof Error ? err.message : "Failed to load starter locations");
    } finally {
      setSeedingStarter(false);
    }
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch("/api/locations", {
      method: "POST",
      body: JSON.stringify({ name, parent_id: parentId ? Number(parentId) : null, is_freezer: isFreezer }),
    });
    setName("");
    setParentId("");
    setIsFreezer(false);
    void qc.invalidateQueries({ queryKey: ["locations"] });
  };

  const startEdit = (l: Location) => {
    setEditingId(l.id);
    setEditName(l.name);
    setEditParentId(l.parent_id);
    setEditIsFreezer(l.is_freezer);
    setEditError(null);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditError(null);
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editingId == null) return;
    setSavingEdit(true);
    setEditError(null);
    try {
      await apiFetch(`/api/locations/${editingId}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: editName,
          parent_id: editParentId,
          is_freezer: editIsFreezer,
        }),
      });
      setEditingId(null);
      void qc.invalidateQueries({ queryKey: ["locations"] });
      invalidateInventoryQueries(qc);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Failed to update location");
    } finally {
      setSavingEdit(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <form onSubmit={create} className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-4">
        <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="New location name" className="min-w-[180px] flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white" />
        <div className="min-w-[200px]">
          <HierarchySelect
            items={locations}
            value={parentId ? Number(parentId) : null}
            onChange={(v) => setParentId(v ? String(v) : "")}
            allowEmpty
            emptyLabel="Top-level"
            ariaLabel="Parent location"
          />
        </div>
        <label className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
          <input type="checkbox" checked={isFreezer} onChange={(e) => setIsFreezer(e.target.checked)} />
          Freezer
        </label>
        <button type="submit" className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">Add</button>
      </form>

      {overdueCount > 0 && (
        <div className="flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <span aria-hidden="true">⚠</span>
          <span>
            {overdueCount === 1
              ? "1 populated location is due for an audit."
              : `${overdueCount} populated locations are due for an audit.`}
          </span>
        </div>
      )}

      <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60">
        {!isLoading && locations.length === 0 ? (
          <div className="space-y-3 p-6 text-center">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              No locations yet. Add one above or load a starter set of household storage areas.
            </p>
            {starterError && (
              <div role="alert" className="mx-auto max-w-md rounded-lg bg-rose-50 dark:bg-rose-500/15 px-3 py-1.5 text-xs text-rose-700 dark:text-rose-300">
                {starterError}
              </div>
            )}
            <button
              type="button"
              disabled={seedingStarter}
              onClick={() => void loadStarterLocations()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500 disabled:opacity-50"
            >
              {seedingStarter ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              {seedingStarter ? "Loading..." : "Load Starter Locations"}
            </button>
          </div>
        ) : (
          flattenHierarchyTree(buildHierarchyTree(locations)).map(({ item: l, depth }) => {
          if (editingId === l.id) {
            const excluded = collectDescendantIds(l.id, locations);
            const parentOptions = locations.filter((item) => !excluded.has(item.id));
            return (
              <form key={l.id} onSubmit={saveEdit} className="space-y-2 bg-white/95 dark:bg-slate-900/90 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    aria-label="Edit location name"
                    className="min-w-[160px] flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                  <div className="min-w-[190px]">
                    <HierarchySelect
                      items={parentOptions}
                      value={editParentId}
                      onChange={setEditParentId}
                      allowEmpty
                      emptyLabel="Top-level"
                      ariaLabel="Edit parent location"
                    />
                  </div>
                  <label className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={editIsFreezer}
                      onChange={(e) => setEditIsFreezer(e.target.checked)}
                      aria-label="Edit freezer flag"
                    />
                    Freezer
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="submit"
                      disabled={savingEdit}
                      className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500 disabled:opacity-50"
                    >
                      {savingEdit ? "Saving..." : "Save"}
                    </button>
                    <button
                      type="button"
                      onClick={cancelEdit}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
                {editError && (
                  <div role="alert" className="rounded-lg bg-rose-50 dark:bg-rose-500/15 px-3 py-1.5 text-xs text-rose-700 dark:text-rose-300">
                    {editError}
                  </div>
                )}
              </form>
            );
          }

          return (
            <div key={l.id} className="flex items-center justify-between py-3 pr-4 text-sm" style={{ paddingLeft: `${depth * 18 + 16}px` }}>
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                <Link to={`/locations/${l.id}`} className="flex items-center gap-2 text-slate-900 dark:text-slate-100 hover:text-indigo-800 dark:hover:text-indigo-300">
                  <span>{l.name}</span>
                  {l.is_freezer && <Snowflake className="h-4 w-4 text-slate-400 dark:text-slate-500" />}
                </Link>
                {(auditFreshnessLabel(l.last_audited_at) || (!l.last_audited_at && (l.item_count ?? 0) > 0)) && (
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {auditFreshnessLabel(l.last_audited_at) ??
                      ((l.item_count ?? 0) > 0 ? "Never audited" : "")}
                  </span>
                )}
                {isAuditOverdue(l, auditIntervalDays) && (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-200">
                    Overdue for audit
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1">
                {(l.item_count ?? 0) > 0 && (
                  <button
                    type="button"
                    onClick={() => openScanner("inventory", { defaultLocationId: l.id })}
                    aria-label={`Audit ${l.name}`}
                    className="rounded-lg border border-indigo-200 px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-500/40 dark:text-indigo-300 dark:hover:bg-indigo-500/15"
                  >
                    Audit
                  </button>
                )}
                <ActionMenu
                  triggerAriaLabel={`Actions for ${l.name}`}
                  sheetTitle="Location actions"
                  menuAriaLabel={`Actions for ${l.name}`}
                  triggerClassName="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                  groups={[
                    {
                      key: "manage",
                      items: [
                        {
                          key: "edit",
                          label: "Edit",
                          icon: Pencil,
                          onClick: () => startEdit(l),
                        },
                      ],
                    },
                    {
                      key: "labels",
                      items: printersEnabled
                        ? [
                            {
                              key: "print_label",
                              label: "Print Label",
                              icon: Printer,
                              onClick: async () => {
                                const res = await apiFetch<PrintLabelResponse>(`/api/locations/${l.id}/print-label`, { method: "POST" });
                                for (const pdfUrl of res.pdf_urls || []) {
                                  await openPDFForPrint(pdfUrl);
                                }
                              },
                            },
                          ]
                        : [],
                    },
                    {
                      key: "destructive",
                      items: [
                        {
                          key: "delete",
                          label: "Delete",
                          icon: Trash2,
                          destructive: true,
                          onClick: async () => {
                            await apiFetch(`/api/locations/${l.id}`, { method: "DELETE" });
                            void qc.invalidateQueries({ queryKey: ["locations"] });
                          },
                        },
                      ],
                    },
                  ]}
                />
              </div>
            </div>
          );
          })
        )}
      </div>
    </div>
  );
};

export const LocationDetailPage: React.FC = () => {
  const { id } = useParams();
  const location = useLocation();
  const qc = useQueryClient();
  const printersEnabled = usePrintersEnabled();
  const auditIntervalDays = useAuditIntervalDays();
  const { openScanner } = useScannerControl();
  const currentLocationUrl = `${location.pathname}${location.search}`;
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState("");
  const [editParentId, setEditParentId] = useState<number | null>(null);
  const [editIsFreezer, setEditIsFreezer] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const { data } = useQuery({
    queryKey: ["location", id],
    queryFn: () => apiFetch<{ location: Location; items: Item[] }>(`/api/locations/${id}`),
  });
  const { data: allLocationsData } = useQuery({
    queryKey: ["locations"],
    queryFn: () => apiFetch<{ locations: Location[] }>("/api/locations"),
  });

  useEffect(() => {
    if (data) {
      restoreMainScrollPosition(currentLocationUrl);
    }
  }, [data, currentLocationUrl]);

  if (!data) return <div className="py-12 text-center text-sm text-slate-600 dark:text-slate-400">Loading location...</div>;

  const allLocations = allLocationsData?.locations || [];
  const excluded = collectDescendantIds(data.location.id, allLocations);
  const parentOptions = allLocations.filter((item) => !excluded.has(item.id));

  const startEdit = () => {
    setEditName(data.location.name);
    setEditParentId(data.location.parent_id);
    setEditIsFreezer(data.location.is_freezer);
    setEditError(null);
    setEditing(true);
  };

  const cancelEdit = () => {
    setEditing(false);
    setEditError(null);
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingEdit(true);
    setEditError(null);
    try {
      await apiFetch(`/api/locations/${data.location.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: editName,
          parent_id: editParentId,
          is_freezer: editIsFreezer,
        }),
      });
      setEditing(false);
      void qc.invalidateQueries({ queryKey: ["locations"] });
      invalidateInventoryQueries(qc);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Failed to update location");
    } finally {
      setSavingEdit(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">{data.location.hierarchy_name}</h2>
          {data.location.is_freezer && <span className="text-xs text-indigo-700 dark:text-indigo-400">Freezer location</span>}
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            {(auditFreshnessLabel(data.location.last_audited_at) || (data.location.item_count ?? 0) > 0) && (
              <span>
                {auditFreshnessLabel(data.location.last_audited_at) ??
                  ((data.location.item_count ?? 0) > 0 ? "Never audited" : "")}
              </span>
            )}
            {isAuditOverdue(data.location, auditIntervalDays) && (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-200">
                Overdue for audit
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => openScanner("inventory", { defaultLocationId: data.location.id })}
            className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500"
          >
            Audit
          </button>
          <button
            type="button"
            onClick={startEdit}
            className="flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Pencil className="h-4 w-4" /> Edit
          </button>
          {printersEnabled && (
            <button
              type="button"
              onClick={async () => {
                const res = await apiFetch<PrintLabelResponse>(`/api/locations/${data.location.id}/print-label`, { method: "POST" });
                for (const pdfUrl of res.pdf_urls || []) {
                  await openPDFForPrint(pdfUrl);
                }
                setNotice(res.print_warnings?.length ? `Warning: ${res.print_warnings.join("; ")}` : "Location label sent to printer.");
              }}
              className="flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Printer className="h-4 w-4" /> Print Location Label
            </button>
          )}
        </div>
      </div>

      {editing && (
        <form onSubmit={saveEdit} className="space-y-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <input
              required
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              aria-label="Edit location name"
              className="min-w-[160px] flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
            />
            <div className="min-w-[190px]">
              <HierarchySelect
                items={parentOptions}
                value={editParentId}
                onChange={setEditParentId}
                allowEmpty
                emptyLabel="Top-level"
                ariaLabel="Edit parent location"
              />
            </div>
            <label className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={editIsFreezer}
                onChange={(e) => setEditIsFreezer(e.target.checked)}
                aria-label="Edit freezer flag"
              />
              Freezer
            </label>
            <div className="flex items-center gap-1.5">
              <button
                type="submit"
                disabled={savingEdit}
                className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500 disabled:opacity-50"
              >
                {savingEdit ? "Saving..." : "Save"}
              </button>
              <button
                type="button"
                onClick={cancelEdit}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
            </div>
          </div>
          {editError && (
            <div role="alert" className="rounded-lg bg-rose-50 dark:bg-rose-500/15 px-3 py-1.5 text-xs text-rose-700 dark:text-rose-300">
              {editError}
            </div>
          )}
        </form>
      )}

      {notice && <div className="rounded-lg bg-indigo-50 dark:bg-indigo-500/15 px-3 py-2 text-sm text-indigo-800 dark:text-indigo-200">{notice}</div>}
      <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60">
        {data.items.map((it) => (
          <Link
            key={it.id}
            to={`/products/${it.product_id}`}
            state={{ from: currentLocationUrl }}
            onClick={() => saveMainScrollPosition(currentLocationUrl)}
            className="flex items-center justify-between px-4 py-3 text-sm hover:bg-slate-50 dark:hover:bg-slate-800/50"
          >
            <span className="min-w-0 truncate">
              <span>{it.product_name}</span>
              {it.name && (
                <span className="ml-1.5 font-normal text-indigo-700 dark:text-indigo-300">— {it.name}</span>
              )}
            </span>
            <span className="text-xs text-slate-600 dark:text-slate-400">{it.due_on_date ? `Due ${it.due_on_date}` : "No due date"}</span>
          </Link>
        ))}
        {data.items.length === 0 && <div className="p-6 text-center text-xs text-slate-600 dark:text-slate-400">No items stored here.</div>}
      </div>
    </div>
  );
};
