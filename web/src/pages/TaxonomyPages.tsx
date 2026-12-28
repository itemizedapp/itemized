import React, { useEffect, useMemo, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Loader2, Pencil, Plus, Printer, Search, SlidersHorizontal, Snowflake, Sparkles, Trash2, X } from "lucide-react";
import { resolveActiveLocale } from "../utils/numberFormat";
import {
  apiFetch,
  Category,
  invalidateInventoryQueries,
  Item,
  Location,
  openPDFForPrint,
  PrintLabelResponse,
  useAuditIntervalDays,
  usePrintersEnabled,
} from "../api";
import { i18n } from "../i18n";
import { ActionMenu } from "../components/ActionMenu";
import { ConfirmModal } from "../components/ConfirmModal";
import { HierarchyPath } from "../components/HierarchyPath";
import { useScannerControl } from "../components/Layout";
import {
  CategoryCustomFieldsModal,
  CategoryModal,
  filterHierarchyItems,
  LocationModal,
} from "../components/taxonomy";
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
  return days <= 0
    ? i18n.t("taxonomy.locations.auditedToday")
    : i18n.t("taxonomy.locations.auditedDaysAgo", { count: days });
}

/** A populated location is overdue when never audited or audited longer ago than the interval. */
export function isAuditOverdue(location: Location, intervalDays: number): boolean {
  if (intervalDays <= 0) return false;
  if ((location.item_count ?? 0) <= 0) return false;
  if (!location.last_audited_at) return true;
  return daysSinceAudit(location.last_audited_at) > intervalDays;
}

function parentPathBreadcrumb(location: Location): string | null {
  if (location.parent_id == null || !location.hierarchy_name) return null;
  const parts = location.hierarchy_name.split(" > ");
  if (parts.length <= 1) return null;
  return parts.slice(0, -1).join(" > ");
}

export const CategoriesPage: React.FC = () => {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [filterQuery, setFilterQuery] = useState("");
  const [modalTarget, setModalTarget] = useState<null | {
    category: Category | null;
    defaultParentId: number | null;
  }>(null);
  const [fieldsTarget, setFieldsTarget] = useState<Category | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Category | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [seedingStarter, setSeedingStarter] = useState(false);
  const [starterError, setStarterError] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["categories"],
    queryFn: () => apiFetch<{ categories: Category[] }>("/api/categories"),
  });
  const { data: locData } = useQuery({
    queryKey: ["locations"],
    queryFn: () => apiFetch<{ locations: Location[] }>("/api/locations"),
  });
  const categories = data?.categories || [];
  const locations = locData?.locations || [];
  const filteredCategories = useMemo(
    () => filterHierarchyItems(categories, filterQuery),
    [categories, filterQuery]
  );

  const refreshCategories = () => {
    void qc.invalidateQueries({ queryKey: ["categories"] });
    invalidateInventoryQueries(qc);
  };

  const loadStarterCategories = async () => {
    setSeedingStarter(true);
    setStarterError(null);
    try {
      await apiFetch("/api/onboarding/starter-taxonomy", {
        method: "POST",
        body: JSON.stringify({ categories: true, locations: false }),
      });
      refreshCategories();
    } catch (err) {
      setStarterError(err instanceof Error ? err.message : t("taxonomy.categories.starterError"));
    } finally {
      setSeedingStarter(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await apiFetch(`/api/categories/${deleteTarget.id}`, { method: "DELETE" });
      setDeleteTarget(null);
      refreshCategories();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : t("taxonomy.categories.deleteError"));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex flex-nowrap items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-600 dark:text-slate-400" />
          <input
            type="text"
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            placeholder={t("taxonomy.categories.filterPlaceholder")}
            aria-label={t("taxonomy.categories.filterAria")}
            className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-9 text-sm text-slate-900 placeholder-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-white dark:placeholder-slate-500"
          />
          {filterQuery && (
            <button
              type="button"
              onClick={() => setFilterQuery("")}
              aria-label={t("taxonomy.categories.clearFilterAria")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => setModalTarget({ category: null, defaultParentId: null })}
          className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500"
        >
          <Plus className="h-4 w-4 shrink-0" />
          <span>{t("taxonomy.categories.newCategory")}</span>
        </button>
      </div>

      {isLoading ? (
        <div className="py-12 text-center text-sm text-slate-600 dark:text-slate-400">
          {t("taxonomy.categories.loading")}
        </div>
      ) : categories.length === 0 ? (
        <div className="space-y-4 rounded-2xl border border-dashed border-slate-200 px-6 py-14 text-center dark:border-slate-800">
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {t("taxonomy.categories.empty")}
          </p>
          {starterError && (
            <div role="alert" className="mx-auto max-w-md rounded-lg bg-rose-50 px-3 py-1.5 text-xs text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
              {starterError}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => setModalTarget({ category: null, defaultParentId: null })}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500"
            >
              <Plus className="h-4 w-4" />
              {t("taxonomy.categories.newCategory")}
            </button>
            <button
              type="button"
              disabled={seedingStarter}
              onClick={() => void loadStarterCategories()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {seedingStarter ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {seedingStarter ? t("taxonomy.categories.loadingStarter") : t("taxonomy.categories.loadStarter")}
            </button>
          </div>
        </div>
      ) : filteredCategories.length === 0 ? (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center dark:border-slate-800 dark:bg-slate-900/60">
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {t("taxonomy.categories.noMatches", { query: filterQuery.trim() })}
          </p>
          <button
            type="button"
            onClick={() => setFilterQuery("")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {t("taxonomy.categories.clearFilter")}
          </button>
        </div>
      ) : (
        <div className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900/60">
          {filteredCategories.map(({ item: c, depth, matched }) => (
            <div
              key={c.id}
              className="flex items-center justify-between gap-2 py-3 pr-4 text-sm"
              style={{ paddingLeft: `${depth * 18 + 16}px` }}
            >
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <span
                  className={`min-w-0 truncate ${
                    matched
                      ? "text-slate-900 dark:text-slate-100"
                      : "text-slate-400 dark:text-slate-500"
                  }`}
                >
                  {c.name}
                </span>
                {c.default_location_id != null && c.default_location_name && (
                  <span
                    data-testid={`category-default-location-${c.id}`}
                    className="hidden shrink-0 truncate rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-500 dark:bg-slate-800 dark:text-slate-400 sm:inline-block"
                  >
                    <HierarchyPath name={c.default_location_name} />
                  </span>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => setModalTarget({ category: null, defaultParentId: c.id })}
                  aria-label={t("taxonomy.categories.addSubcategoryAria", { name: c.name })}
                  title={t("taxonomy.categories.addSubcategoryAria", { name: c.name })}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  <Plus className="h-4 w-4" />
                </button>
                <ActionMenu
                  triggerAriaLabel={t("taxonomy.categories.actionsForAria", { name: c.name })}
                  sheetTitle={t("taxonomy.categories.actionsSheetTitle")}
                  menuAriaLabel={t("taxonomy.categories.actionsForAria", { name: c.name })}
                  triggerClassName="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                  groups={[
                    {
                      key: "manage",
                      items: [
                        {
                          key: "edit",
                          label: t("common.edit"),
                          icon: Pencil,
                          onClick: () => setModalTarget({ category: c, defaultParentId: null }),
                        },
                        {
                          key: "custom_fields",
                          label: t("taxonomy.categories.customFields"),
                          icon: SlidersHorizontal,
                          onClick: () => setFieldsTarget(c),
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
                            setDeleteTarget(c);
                          },
                        },
                      ],
                    },
                  ]}
                />
              </div>
            </div>
          ))}
        </div>
      )}

      {modalTarget && (
        <CategoryModal
          category={modalTarget.category}
          categories={categories}
          locations={locations}
          defaultParentId={modalTarget.defaultParentId}
          onClose={() => setModalTarget(null)}
          onSaved={refreshCategories}
        />
      )}

      {fieldsTarget && (
        <CategoryCustomFieldsModal
          category={fieldsTarget}
          onClose={() => setFieldsTarget(null)}
        />
      )}

      {deleteTarget && (
        <ConfirmModal
          title={t("taxonomy.categories.deleteTitle")}
          description={
            <Trans
              t={t}
              i18nKey="taxonomy.categories.deleteDescription"
              values={{ name: deleteTarget.name }}
              components={{ strong: <strong className="text-slate-900 dark:text-white" /> }}
            />
          }
          confirmLabel={t("taxonomy.categories.deleteConfirm")}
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

export const LocationsPage: React.FC = () => {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const printersEnabled = usePrintersEnabled();
  const auditIntervalDays = useAuditIntervalDays();
  const { openScanner } = useScannerControl();
  const [filterQuery, setFilterQuery] = useState("");
  const [modalTarget, setModalTarget] = useState<null | {
    location: Location | null;
    defaultParentId: number | null;
    defaultIsFreezer: boolean;
  }>(null);
  const [deleteTarget, setDeleteTarget] = useState<Location | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [seedingStarter, setSeedingStarter] = useState(false);
  const [starterError, setStarterError] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["locations"],
    queryFn: () => apiFetch<{ locations: Location[] }>("/api/locations"),
  });
  const locations = data?.locations || [];
  const filteredLocations = useMemo(
    () => filterHierarchyItems(locations, filterQuery),
    [locations, filterQuery]
  );
  const overdueCount =
    auditIntervalDays > 0 ? locations.filter((l) => isAuditOverdue(l, auditIntervalDays)).length : 0;

  const refreshLocations = () => {
    void qc.invalidateQueries({ queryKey: ["locations"] });
    invalidateInventoryQueries(qc);
  };

  const loadStarterLocations = async () => {
    setSeedingStarter(true);
    setStarterError(null);
    try {
      await apiFetch("/api/onboarding/starter-taxonomy", {
        method: "POST",
        body: JSON.stringify({ categories: false, locations: true }),
      });
      refreshLocations();
    } catch (err) {
      setStarterError(err instanceof Error ? err.message : t("taxonomy.locations.starterError"));
    } finally {
      setSeedingStarter(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await apiFetch(`/api/locations/${deleteTarget.id}`, { method: "DELETE" });
      setDeleteTarget(null);
      refreshLocations();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : t("taxonomy.locations.deleteError"));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex flex-nowrap items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-600 dark:text-slate-400" />
          <input
            type="text"
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            placeholder={t("taxonomy.locations.filterPlaceholder")}
            aria-label={t("taxonomy.locations.filterAria")}
            className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-9 text-sm text-slate-900 placeholder-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-white dark:placeholder-slate-500"
          />
          {filterQuery && (
            <button
              type="button"
              onClick={() => setFilterQuery("")}
              aria-label={t("taxonomy.locations.clearFilterAria")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() =>
            setModalTarget({ location: null, defaultParentId: null, defaultIsFreezer: false })
          }
          className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500"
        >
          <Plus className="h-4 w-4 shrink-0" />
          <span>{t("taxonomy.locations.newLocation")}</span>
        </button>
      </div>

      {overdueCount > 0 && (
        <div className="flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <span aria-hidden="true">⚠</span>
          <span>
            {t("taxonomy.locations.overdueBanner", { count: overdueCount })}
          </span>
        </div>
      )}

      {isLoading ? (
        <div className="py-12 text-center text-sm text-slate-600 dark:text-slate-400">
          {t("taxonomy.locations.loading")}
        </div>
      ) : locations.length === 0 ? (
        <div className="space-y-4 rounded-2xl border border-dashed border-slate-200 px-6 py-14 text-center dark:border-slate-800">
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {t("taxonomy.locations.empty")}
          </p>
          {starterError && (
            <div role="alert" className="mx-auto max-w-md rounded-lg bg-rose-50 px-3 py-1.5 text-xs text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
              {starterError}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() =>
                setModalTarget({ location: null, defaultParentId: null, defaultIsFreezer: false })
              }
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500"
            >
              <Plus className="h-4 w-4" />
              {t("taxonomy.locations.newLocation")}
            </button>
            <button
              type="button"
              disabled={seedingStarter}
              onClick={() => void loadStarterLocations()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {seedingStarter ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {seedingStarter ? t("taxonomy.locations.loadingStarter") : t("taxonomy.locations.loadStarter")}
            </button>
          </div>
        </div>
      ) : filteredLocations.length === 0 ? (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center dark:border-slate-800 dark:bg-slate-900/60">
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {t("taxonomy.locations.noMatches", { query: filterQuery.trim() })}
          </p>
          <button
            type="button"
            onClick={() => setFilterQuery("")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {t("taxonomy.locations.clearFilter")}
          </button>
        </div>
      ) : (
        <div className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900/60">
          {filteredLocations.map(({ item: l, depth, matched }) => (
            <div
              key={l.id}
              className="flex items-center justify-between gap-2 py-3 pr-4 text-sm"
              style={{ paddingLeft: `${depth * 18 + 16}px` }}
            >
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                <Link
                  to={`/locations/${l.id}`}
                  className={`flex items-center gap-2 hover:text-indigo-800 dark:hover:text-indigo-300 ${
                    matched
                      ? "text-slate-900 dark:text-slate-100"
                      : "text-slate-400 dark:text-slate-500"
                  }`}
                >
                  <span>{l.name}</span>
                  {l.is_freezer && <Snowflake className="h-4 w-4 text-slate-400 dark:text-slate-500" />}
                </Link>
                {(auditFreshnessLabel(l.last_audited_at) || (!l.last_audited_at && (l.item_count ?? 0) > 0)) && (
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {auditFreshnessLabel(l.last_audited_at) ??
                      ((l.item_count ?? 0) > 0 ? t("taxonomy.locations.neverAudited") : "")}
                  </span>
                )}
                {isAuditOverdue(l, auditIntervalDays) && (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-200">
                    {t("taxonomy.locations.overdueForAudit")}
                  </span>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    setModalTarget({
                      location: null,
                      defaultParentId: l.id,
                      defaultIsFreezer: l.is_freezer,
                    })
                  }
                  aria-label={t("taxonomy.locations.addSubLocationAria", { name: l.name })}
                  title={t("taxonomy.locations.addSubLocationAria", { name: l.name })}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  <Plus className="h-4 w-4" />
                </button>
                {(l.item_count ?? 0) > 0 && (
                  <button
                    type="button"
                    onClick={() => openScanner("inventory", { defaultLocationId: l.id })}
                    aria-label={t("taxonomy.locations.auditAria", { name: l.name })}
                    className="rounded-lg border border-indigo-200 px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-500/40 dark:text-indigo-300 dark:hover:bg-indigo-500/15"
                  >
                    {t("taxonomy.locations.audit")}
                  </button>
                )}
                <ActionMenu
                  triggerAriaLabel={t("taxonomy.locations.actionsForAria", { name: l.name })}
                  sheetTitle={t("taxonomy.locations.actionsSheetTitle")}
                  menuAriaLabel={t("taxonomy.locations.actionsForAria", { name: l.name })}
                  triggerClassName="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                  groups={[
                    {
                      key: "manage",
                      items: [
                        {
                          key: "edit",
                          label: t("common.edit"),
                          icon: Pencil,
                          onClick: () =>
                            setModalTarget({
                              location: l,
                              defaultParentId: null,
                              defaultIsFreezer: false,
                            }),
                        },
                      ],
                    },
                    {
                      key: "labels",
                      items: printersEnabled
                        ? [
                            {
                              key: "print_label",
                              label: t("taxonomy.locations.printLabel"),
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
                          label: t("common.delete"),
                          icon: Trash2,
                          destructive: true,
                          onClick: () => {
                            setDeleteError(null);
                            setDeleteTarget(l);
                          },
                        },
                      ],
                    },
                  ]}
                />
              </div>
            </div>
          ))}
        </div>
      )}

      {modalTarget && (
        <LocationModal
          location={modalTarget.location}
          locations={locations}
          defaultParentId={modalTarget.defaultParentId}
          defaultIsFreezer={modalTarget.defaultIsFreezer}
          onClose={() => setModalTarget(null)}
          onSaved={refreshLocations}
        />
      )}

      {deleteTarget && (
        <ConfirmModal
          title={t("taxonomy.locations.deleteTitle")}
          description={
            <Trans
              t={t}
              i18nKey="taxonomy.locations.deleteDescription"
              values={{ name: deleteTarget.name }}
              components={{ strong: <strong className="text-slate-900 dark:text-white" /> }}
            />
          }
          confirmLabel={t("taxonomy.locations.deleteConfirm")}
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

export const LocationDetailPage: React.FC = () => {
  const { t, i18n } = useTranslation();
  const activeLocale = resolveActiveLocale(i18n.resolvedLanguage || i18n.language);
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const qc = useQueryClient();
  const printersEnabled = usePrintersEnabled();
  const auditIntervalDays = useAuditIntervalDays();
  const { openScanner } = useScannerControl();
  const currentLocationUrl = `${location.pathname}${location.search}`;
  const [notice, setNotice] = useState<string | null>(null);
  const [modalTarget, setModalTarget] = useState<null | {
    mode: "edit" | "add-child";
  }>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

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

  if (!data) {
    return (
      <div className="py-12 text-center text-sm text-slate-600 dark:text-slate-400">
        {t("taxonomy.locationDetail.loading")}
      </div>
    );
  }

  const allLocations = allLocationsData?.locations || [];
  const parentBreadcrumb = parentPathBreadcrumb(data.location);
  const subLocations = allLocations
    .filter((l) => l.parent_id === data.location.id)
    .sort((a, b) => a.name.localeCompare(b.name, activeLocale, { sensitivity: "base" }));

  const refreshLocations = () => {
    void qc.invalidateQueries({ queryKey: ["locations"] });
    void qc.invalidateQueries({ queryKey: ["location", id] });
    invalidateInventoryQueries(qc);
  };

  const handleConfirmDelete = async () => {
    setDeleting(true);
    setDeleteError(null);
    try {
      await apiFetch(`/api/locations/${data.location.id}`, { method: "DELETE" });
      setDeleteOpen(false);
      void qc.invalidateQueries({ queryKey: ["locations"] });
      invalidateInventoryQueries(qc);
      navigate("/locations", { replace: true });
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : t("taxonomy.locationDetail.deleteError"));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 sm:flex-nowrap sm:items-center">
        <div className="flex min-w-0 max-w-full items-start gap-3">
          <Link
            to="/locations"
            aria-label={t("taxonomy.locationDetail.backToLocationsAria")}
            className="mt-0.5 shrink-0 rounded-lg border border-slate-200 p-2 text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 break-words text-lg font-bold text-slate-900 dark:text-white sm:text-xl">
              <span>{data.location.name}</span>
              {data.location.is_freezer && (
                <Snowflake className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" />
              )}
            </h2>
            {parentBreadcrumb && (
              <p className="break-words text-xs text-slate-600 dark:text-slate-400">
                {parentBreadcrumb}
              </p>
            )}
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              {data.location.is_freezer && (
                <span className="text-indigo-700 dark:text-indigo-400">{t("taxonomy.locationDetail.freezerLocation")}</span>
              )}
              {(auditFreshnessLabel(data.location.last_audited_at) ||
                (data.location.item_count ?? 0) > 0) && (
                <span>
                  {auditFreshnessLabel(data.location.last_audited_at) ??
                    ((data.location.item_count ?? 0) > 0 ? t("taxonomy.locations.neverAudited") : "")}
                </span>
              )}
              {isAuditOverdue(data.location, auditIntervalDays) && (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-200">
                  {t("taxonomy.locations.overdueForAudit")}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="ml-auto flex shrink-0 items-center justify-end gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => openScanner("inventory", { defaultLocationId: data.location.id })}
            className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500"
          >
            {t("taxonomy.locationDetail.audit")}
          </button>
          <button
            type="button"
            onClick={() => setModalTarget({ mode: "edit" })}
            aria-label={t("common.edit")}
            title={t("common.edit")}
            className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white p-2 text-xs font-medium text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 sm:px-3 sm:py-2"
          >
            <Pencil className="h-4 w-4 shrink-0" />
            <span className="hidden sm:inline">{t("common.edit")}</span>
          </button>
          <ActionMenu
            triggerAriaLabel={t("taxonomy.locationDetail.actionsAria")}
            sheetTitle={t("taxonomy.locations.actionsSheetTitle")}
            menuAriaLabel={t("taxonomy.locationDetail.actionsAria")}
            triggerClassName="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-slate-100 p-2 text-slate-700 hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            groups={[
              {
                key: "manage",
                items: [
                  {
                    key: "add_sub_location",
                    label: t("taxonomy.locationDetail.addSubLocation"),
                    icon: Plus,
                    onClick: () => setModalTarget({ mode: "add-child" }),
                  },
                ],
              },
              {
                key: "labels",
                items: printersEnabled
                  ? [
                      {
                        key: "print_label",
                        label: t("taxonomy.locationDetail.printLabel"),
                        icon: Printer,
                        onClick: async () => {
                          const res = await apiFetch<PrintLabelResponse>(`/api/locations/${data.location.id}/print-label`, { method: "POST" });
                          for (const pdfUrl of res.pdf_urls || []) {
                            await openPDFForPrint(pdfUrl);
                          }
                          setNotice(
                            res.print_warnings?.length
                              ? t("taxonomy.locationDetail.printWarning", {
                                  warnings: res.print_warnings.join("; "),
                                })
                              : t("taxonomy.locationDetail.labelSent")
                          );
                        },
                      },
                    ]
                  : [],
              },
              {
                key: "destructive",
                items: [
                  {
                    key: "delete_location",
                    label: t("taxonomy.locationDetail.deleteLocation"),
                    icon: Trash2,
                    destructive: true,
                    onClick: () => {
                      setDeleteError(null);
                      setDeleteOpen(true);
                    },
                  },
                ],
              },
            ]}
          />
        </div>
      </div>

      {notice && (
        <div className="rounded-lg bg-indigo-50 px-3 py-2 text-sm text-indigo-800 dark:bg-indigo-500/15 dark:text-indigo-200">
          {notice}
        </div>
      )}

      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/60">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-slate-900 dark:text-white">
            {t("taxonomy.locationDetail.subLocationsHeading", { count: subLocations.length })}
          </h3>
          <button
            type="button"
            onClick={() => setModalTarget({ mode: "add-child" })}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Plus className="h-3.5 w-3.5" /> {t("taxonomy.locationDetail.addSubLocation")}
          </button>
        </div>
        {subLocations.length === 0 ? (
          <div className="py-2 text-center text-xs text-slate-600 dark:text-slate-400">
            {t("taxonomy.locationDetail.noSubLocations")}
          </div>
        ) : (
          <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            {subLocations.map((child) => {
              const count = child.item_count ?? 0;
              return (
                <Link
                  key={child.id}
                  to={`/locations/${child.id}`}
                  className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-sm hover:bg-slate-50 dark:hover:bg-slate-800/50"
                >
                  <span className="flex min-w-0 items-center gap-2 truncate text-slate-900 dark:text-slate-100">
                    <span className="truncate">{child.name}</span>
                    {child.is_freezer && (
                      <Snowflake className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" />
                    )}
                  </span>
                  <span className="shrink-0 text-xs text-slate-500 dark:text-slate-400">
                    {t("taxonomy.locationDetail.itemCount", { count })}
                  </span>
                </Link>
              );
            })}
          </div>
        )}
      </div>

      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/60">
        <h3 className="font-semibold text-slate-900 dark:text-white">
          {t("taxonomy.locationDetail.itemsStoredHeading", { count: data.items.length })}
        </h3>
        {data.items.length === 0 ? (
          <div className="py-4 text-center text-xs text-slate-600 dark:text-slate-400">
            {t("taxonomy.locationDetail.noItemsStored")}
          </div>
        ) : (
          <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            {data.items.map((it) => (
              <Link
                key={it.id}
                to={`/products/${it.product_id}`}
                state={{ from: currentLocationUrl }}
                onClick={() => saveMainScrollPosition(currentLocationUrl)}
                className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-sm hover:bg-slate-50 dark:hover:bg-slate-800/50"
              >
                <span className="min-w-0 truncate">
                  <span>{it.product_name}</span>
                  {it.name && (
                    <span className="ml-1.5 font-normal text-indigo-700 dark:text-indigo-300">— {it.name}</span>
                  )}
                </span>
                <span className="shrink-0 text-xs text-slate-600 dark:text-slate-400">
                  {it.due_on_date
                    ? t("taxonomy.locationDetail.dueDate", { date: it.due_on_date })
                    : t("taxonomy.locationDetail.noDueDate")}
                </span>
              </Link>
            ))}
          </div>
        )}
      </div>

      {modalTarget && (
        <LocationModal
          location={modalTarget.mode === "edit" ? data.location : null}
          locations={allLocations}
          defaultParentId={modalTarget.mode === "add-child" ? data.location.id : null}
          defaultIsFreezer={modalTarget.mode === "add-child" ? data.location.is_freezer : false}
          onClose={() => setModalTarget(null)}
          onSaved={refreshLocations}
        />
      )}

      {deleteOpen && (
        <ConfirmModal
          title={t("taxonomy.locations.deleteTitle")}
          description={
            <Trans
              t={t}
              i18nKey="taxonomy.locations.deleteDescription"
              values={{ name: data.location.name }}
              components={{ strong: <strong className="text-slate-900 dark:text-white" /> }}
            />
          }
          confirmLabel={t("taxonomy.locations.deleteConfirm")}
          busy={deleting}
          error={deleteError}
          onCancel={() => {
            setDeleteOpen(false);
            setDeleteError(null);
          }}
          onConfirm={() => void handleConfirmDelete()}
        />
      )}
    </div>
  );
};
