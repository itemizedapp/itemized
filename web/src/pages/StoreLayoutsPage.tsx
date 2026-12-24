import React, { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Trans, useTranslation } from "react-i18next";
import { ArrowLeft, Pencil, Plus, Trash2 } from "lucide-react";
import { apiFetch, Category, StoreLayout } from "../api";
import { ActionMenu } from "../components/ActionMenu";
import { ConfirmModal } from "../components/ConfirmModal";
import { StoreLayoutEditorModal } from "../components/shopping/StoreLayoutEditorModal";

const STORE_LAYOUT_STORAGE_KEY = "itemized.shoppingStoreLayoutId";

function clearStoredLayoutIfMatches(deletedId: number) {
  try {
    if (window.localStorage.getItem(STORE_LAYOUT_STORAGE_KEY) === String(deletedId)) {
      window.localStorage.removeItem(STORE_LAYOUT_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export const StoreLayoutsPage: React.FC = () => {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [editorTarget, setEditorTarget] = useState<null | { layout: StoreLayout | null }>(null);
  const [deleteTarget, setDeleteTarget] = useState<StoreLayout | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const { data: layoutsData, isLoading } = useQuery({
    queryKey: ["store-layouts"],
    queryFn: () => apiFetch<{ store_layouts: StoreLayout[] }>("/api/store-layouts"),
  });

  const { data: catData } = useQuery({
    queryKey: ["categories"],
    queryFn: () => apiFetch<{ categories: Category[] }>("/api/categories"),
  });

  const layouts = layoutsData?.store_layouts ?? [];
  const categories = catData?.categories ?? [];

  const refreshStoreQueries = (deletedId?: number) => {
    if (deletedId != null) {
      clearStoredLayoutIfMatches(deletedId);
    }
    void qc.invalidateQueries({ queryKey: ["store-layouts"] });
    void qc.invalidateQueries({ queryKey: ["shopping"] });
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const deletedId = deleteTarget.id;
      await apiFetch(`/api/store-layouts/${deletedId}`, { method: "DELETE" });
      setDeleteTarget(null);
      refreshStoreQueries(deletedId);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : t("stores.deleteError"));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            to="/shopping"
            aria-label={t("stores.backToShoppingAria")}
            className="rounded-lg border border-slate-200 p-2 text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white sm:text-xl">
              {t("stores.title")}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {t("stores.subtitle")}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setEditorTarget({ layout: null })}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500"
        >
          <Plus className="h-4 w-4" />
          {t("stores.newStore")}
        </button>
      </div>

      {isLoading ? (
        <div className="py-12 text-center text-sm text-slate-600 dark:text-slate-400">
          {t("stores.loading")}
        </div>
      ) : layouts.length === 0 ? (
        <div
          data-testid="store-layouts-empty-state"
          className="rounded-2xl border border-dashed border-slate-200 px-6 py-16 text-center dark:border-slate-800"
        >
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {t("stores.empty")}
          </p>
          <button
            type="button"
            onClick={() => setEditorTarget({ layout: null })}
            className="mt-3 inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" />
            {t("stores.newStore")}
          </button>
        </div>
      ) : (
        <div className="space-y-2.5">
          {layouts.map((layout) => {
            const orderedCount = layout.categories.filter((c) => !c.excluded).length;
            const excludedCount = layout.categories.filter((c) => c.excluded).length;
            const catCountLabel = t("stores.aisleCategoryCount", { count: orderedCount });
            const summary =
              layout.categories.length === 0
                ? t("stores.defaultCategoryOrder")
                : excludedCount > 0
                  ? t("stores.aisleCategorySummaryWithExcluded", {
                      categories: catCountLabel,
                      excluded: excludedCount,
                    })
                  : catCountLabel;
            return (
              <div
                key={layout.id}
                data-testid={`store-layout-row-${layout.id}`}
                className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="min-w-0">
                  <div className="truncate font-semibold text-slate-900 dark:text-white">
                    {layout.name}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {summary}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <ActionMenu
                    triggerAriaLabel={t("stores.actionsForAria", { name: layout.name })}
                    sheetTitle={t("stores.actionsSheetTitle")}
                    menuAriaLabel={t("stores.actionsForAria", { name: layout.name })}
                    triggerClassName="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-300 text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    groups={[
                      {
                        key: "manage",
                        items: [
                          {
                            key: "edit",
                            label: t("common.edit"),
                            icon: Pencil,
                            onClick: () => setEditorTarget({ layout }),
                          },
                        ],
                      },
                      {
                        key: "destructive",
                        items: [
                          {
                            key: "delete",
                            label: t("common.delete"),
                            icon: Trash2,
                            destructive: true,
                            onClick: () => {
                              setDeleteError(null);
                              setDeleteTarget(layout);
                            },
                          },
                        ],
                      },
                    ]}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {editorTarget && (
        <StoreLayoutEditorModal
          layout={editorTarget.layout}
          categories={categories}
          onClose={() => setEditorTarget(null)}
          onSaved={() => {
            setEditorTarget(null);
            refreshStoreQueries();
          }}
          onDeleted={(deletedId) => {
            setEditorTarget(null);
            refreshStoreQueries(deletedId);
          }}
        />
      )}

      {deleteTarget && (
        <ConfirmModal
          title={t("stores.deleteTitle")}
          description={
            <Trans
              t={t}
              i18nKey="stores.deleteDescription"
              values={{ name: deleteTarget.name }}
              components={{ strong: <strong className="text-slate-900 dark:text-white" /> }}
            />
          }
          confirmLabel={t("stores.deleteConfirm")}
          busy={deleting}
          error={deleteError}
          onCancel={() => {
            setDeleteTarget(null);
            setDeleteError(null);
          }}
          onConfirm={() => void handleConfirmDelete()}
        />
      )}
    </div>
  );
};
