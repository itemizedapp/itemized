import React, { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowDown, ArrowUp, Eye, EyeOff, GripVertical, Trash2, X } from "lucide-react";
import { apiFetch, Category, StoreLayout, StoreLayoutCategoryRule } from "../../api";
import { arrayMove, usePointerSortable } from "../../hooks/usePointerSortable";
import { HierarchyPath } from "../HierarchyPath";
import { buildHierarchyTree, flattenHierarchyTree } from "../HierarchySelect";
import { ModalSheet } from "../ModalBackdrop";

interface StoreLayoutEditorModalProps {
  layout: StoreLayout | null;
  categories: Category[];
  onClose: () => void;
  onSaved: (layout: StoreLayout) => void;
  onDeleted?: (layoutId: number) => void;
}

interface EditableRow {
  categoryId: number;
  name: string;
  hierarchyName: string;
  parentId: number | null;
  depth: number;
  excluded: boolean;
}

export const StoreLayoutEditorModal: React.FC<StoreLayoutEditorModalProps> = ({
  layout,
  categories,
  onClose,
  onSaved,
  onDeleted,
}) => {
  const { t } = useTranslation();
  const [name, setName] = useState(layout?.name || "");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const initialRows = useMemo<EditableRow[]>(() => {
    const flat = flattenHierarchyTree(buildHierarchyTree(categories));
    const depthById = new Map<number, number>();
    const catById = new Map<number, Category>();
    for (const entry of flat) {
      depthById.set(entry.item.id, entry.depth);
      catById.set(entry.item.id, entry.item);
    }

    const rules = layout?.categories || [];
    const ruleById = new Map<number, StoreLayoutCategoryRule>();
    for (const r of rules) {
      ruleById.set(r.category_id, r);
    }

    const ordered: EditableRow[] = [];
    const seen = new Set<number>();

    // First, categories already in the layout sorted by sort_order
    const sortedRules = [...rules].sort((a, b) => a.sort_order - b.sort_order || a.category_id - b.category_id);
    for (const r of sortedRules) {
      const c = catById.get(r.category_id);
      if (!c) continue;
      seen.add(c.id);
      ordered.push({
        categoryId: c.id,
        name: c.name,
        hierarchyName: c.hierarchy_name,
        parentId: c.parent_id,
        depth: depthById.get(c.id) ?? 0,
        excluded: r.excluded,
      });
    }

    // Then any categories not yet in the layout, in hierarchy order
    for (const entry of flat) {
      if (seen.has(entry.item.id)) continue;
      ordered.push({
        categoryId: entry.item.id,
        name: entry.item.name,
        hierarchyName: entry.item.hierarchy_name,
        parentId: entry.item.parent_id,
        depth: entry.depth,
        excluded: false,
      });
    }
    return ordered;
  }, [categories, layout]);

  const [rows, setRows] = useState<EditableRow[]>(initialRows);

  const parentExcludedSet = useMemo(() => {
    const excludedById = new Map<number, boolean>();
    const parentById = new Map<number, number | null>();
    for (const r of rows) {
      excludedById.set(r.categoryId, r.excluded);
      parentById.set(r.categoryId, r.parentId);
    }
    const inherited = new Set<number>();
    for (const r of rows) {
      let cur = r.parentId;
      const visited = new Set<number>();
      while (cur != null && !visited.has(cur)) {
        visited.add(cur);
        if (excludedById.get(cur)) {
          inherited.add(r.categoryId);
          break;
        }
        cur = parentById.get(cur) ?? null;
      }
    }
    return inherited;
  }, [rows]);

  const moveRow = (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= rows.length) return;
    setRows((prev) => arrayMove(prev, index, nextIdx));
  };

  const sortable = usePointerSortable({
    itemCount: rows.length,
    onReorder: (from, to) => setRows((prev) => arrayMove(prev, from, to)),
  });

  const toggleExcluded = (categoryId: number) => {
    setRows((prev) =>
      prev.map((r) => (r.categoryId === categoryId ? { ...r, excluded: !r.excluded } : r))
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError(t("stores.editor.storeNameRequired"));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const payload = {
        name: trimmed,
        categories: rows.map((r, idx) => ({
          category_id: r.categoryId,
          sort_order: idx + 1,
          excluded: r.excluded,
        })),
      };
      const res = layout
        ? await apiFetch<{ store_layout: StoreLayout }>(`/api/store-layouts/${layout.id}`, {
            method: "PATCH",
            body: JSON.stringify(payload),
          })
        : await apiFetch<{ store_layout: StoreLayout }>("/api/store-layouts", {
            method: "POST",
            body: JSON.stringify(payload),
          });
      onSaved(res.store_layout);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("stores.editor.saveError"));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!layout) return;
    setDeleting(true);
    setError(null);
    try {
      await apiFetch(`/api/store-layouts/${layout.id}`, { method: "DELETE" });
      onDeleted?.(layout.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("stores.editor.deleteError"));
    } finally {
      setDeleting(false);
    }
  };

  const title = layout ? t("stores.editor.editTitle") : t("stores.editor.newTitle");

  return (
    <ModalSheet
      onClose={onClose}
      ariaLabel={title}
      maxWidthClassName="max-w-xl"
      surface="slate-900"
    >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              {title}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t("stores.editor.subtitle")}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("common.close")}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {error && (
              <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-200">
                {error}
              </div>
            )}

            <div>
              <label htmlFor="store-layout-name" className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                {t("stores.editor.storeNameLabel")}
              </label>
              <input
                id="store-layout-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("stores.editor.storeNamePlaceholder")}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                autoFocus
              />
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {t("stores.editor.categoryOrderLabel")}
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {t("stores.editor.excludingParentHint")}
                </span>
              </div>

              {rows.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
                  {t("stores.editor.noCategories")}
                </div>
              ) : (
                <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                  {rows.map((row, idx) => {
                    const inheritedExcl = parentExcludedSet.has(row.categoryId);
                    const effectivelyExcluded = row.excluded || inheritedExcl;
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
                        key={row.categoryId}
                        ref={sortable.setItemRef(idx)}
                        data-testid={`store-layout-category-row-${row.categoryId}`}
                        className={`flex items-center justify-between gap-2 px-3 py-2 text-sm transition-opacity ${
                          effectivelyExcluded
                            ? "bg-slate-50 text-slate-400 dark:bg-slate-950/60 dark:text-slate-500"
                            : "bg-white text-slate-800 dark:bg-slate-900 dark:text-slate-200"
                        } ${isDragged ? "opacity-50 ring-1 ring-inset ring-indigo-500/40" : ""} ${indicatorClass}`}
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-1.5">
                          <button
                            {...sortable.getHandleProps(idx, t("stores.editor.dragToReorder", { name: row.hierarchyName }))}
                            className="shrink-0 cursor-grab select-none rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 active:cursor-grabbing disabled:cursor-default disabled:opacity-30 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-300"
                          >
                            <GripVertical className="h-4 w-4" aria-hidden="true" />
                          </button>
                          <div className="min-w-0 flex-1">
                            <div className={`truncate font-medium ${effectivelyExcluded ? "line-through" : ""}`}>
                              <HierarchyPath name={row.hierarchyName} dimParents={!effectivelyExcluded} />
                            </div>
                            {inheritedExcl && !row.excluded && (
                              <div className="text-[11px] text-slate-400 dark:text-slate-500">
                                {t("stores.editor.hiddenByParent")}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => moveRow(idx, -1)}
                            disabled={idx === 0}
                            aria-label={t("stores.editor.moveUpAria", { name: row.hierarchyName })}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-800"
                          >
                            <ArrowUp className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveRow(idx, 1)}
                            disabled={idx === rows.length - 1}
                            aria-label={t("stores.editor.moveDownAria", { name: row.hierarchyName })}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-800"
                          >
                            <ArrowDown className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleExcluded(row.categoryId)}
                            aria-label={
                              row.excluded
                                ? t("stores.editor.includeAria", { name: row.hierarchyName })
                                : t("stores.editor.excludeAria", { name: row.hierarchyName })
                            }
                            title={
                              row.excluded
                                ? t("stores.editor.excludedTitle")
                                : t("stores.editor.includedTitle")
                            }
                            className={`rounded-lg px-2 py-1 text-xs font-medium transition ${
                              row.excluded
                                ? "bg-amber-100 text-amber-800 hover:bg-amber-200 dark:bg-amber-500/20 dark:text-amber-200"
                                : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
                            }`}
                          >
                            {row.excluded ? (
                              <span className="inline-flex items-center gap-1">
                                <EyeOff className="h-3.5 w-3.5" /> {t("stores.editor.excluded")}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1">
                                <Eye className="h-3.5 w-3.5" /> {t("stores.editor.shown")}
                              </span>
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-slate-200 px-5 py-3.5 dark:border-slate-800">
            <div>
              {layout && (
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={deleting}
                  title={t("stores.editor.deleteTitle")}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-40 dark:border-rose-500/30 dark:text-rose-300 dark:hover:bg-rose-500/10"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {deleting ? t("stores.editor.deleting") : t("common.delete")}
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {t("common.cancel")}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {saving
                  ? t("common.saving")
                  : layout
                    ? t("stores.editor.saveStore")
                    : t("stores.editor.createStore")}
              </button>
            </div>
          </div>
        </form>
    </ModalSheet>
  );
};
