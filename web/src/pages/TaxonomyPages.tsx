import React, { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Loader2, Pencil, Plus, Printer, Search, SlidersHorizontal, Snowflake, Sparkles, Trash2, X } from "lucide-react";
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
import { ActionMenu } from "../components/ActionMenu";
import { ConfirmModal } from "../components/ConfirmModal";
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
  return days <= 0 ? "Audited today" : `Audited ${days}d ago`;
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
      setStarterError(err instanceof Error ? err.message : "Failed to load starter categories");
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
      setDeleteError(err instanceof Error ? err.message : "Failed to delete category");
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
            placeholder="Filter categories..."
            aria-label="Filter categories"
            className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-9 text-sm text-slate-900 placeholder-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-white dark:placeholder-slate-500"
          />
          {filterQuery && (
            <button
              type="button"
              onClick={() => setFilterQuery("")}
              aria-label="Clear category filter"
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
          <span>New Category</span>
        </button>
      </div>

      {isLoading ? (
        <div className="py-12 text-center text-sm text-slate-600 dark:text-slate-400">
          Loading categories...
        </div>
      ) : categories.length === 0 ? (
        <div className="space-y-4 rounded-2xl border border-dashed border-slate-200 px-6 py-14 text-center dark:border-slate-800">
          <p className="text-sm text-slate-600 dark:text-slate-400">
            No categories yet. Create one or load a ready-to-use grocery-store category list.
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
              New Category
            </button>
            <button
              type="button"
              disabled={seedingStarter}
              onClick={() => void loadStarterCategories()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {seedingStarter ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {seedingStarter ? "Loading..." : "Load Starter Categories"}
            </button>
          </div>
        </div>
      ) : filteredCategories.length === 0 ? (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center dark:border-slate-800 dark:bg-slate-900/60">
          <p className="text-sm text-slate-600 dark:text-slate-400">
            No categories match &ldquo;{filterQuery.trim()}&rdquo;.
          </p>
          <button
            type="button"
            onClick={() => setFilterQuery("")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Clear filter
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
                    {c.default_location_name}
                  </span>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => setModalTarget({ category: null, defaultParentId: c.id })}
                  aria-label={`Add subcategory under ${c.name}`}
                  title={`Add subcategory under ${c.name}`}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  <Plus className="h-4 w-4" />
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
                          onClick: () => setModalTarget({ category: c, defaultParentId: null }),
                        },
                        {
                          key: "custom_fields",
                          label: "Custom Fields",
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
                          label: "Delete",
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
          title="Delete Category"
          description={
            <>
              Delete <strong className="text-slate-900 dark:text-white">{deleteTarget.name}</strong>? Any custom fields defined directly on this category will also be removed.
            </>
          }
          confirmLabel="Delete Category"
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
      setStarterError(err instanceof Error ? err.message : "Failed to load starter locations");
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
      setDeleteError(err instanceof Error ? err.message : "Failed to delete location");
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
            placeholder="Filter locations..."
            aria-label="Filter locations"
            className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-9 text-sm text-slate-900 placeholder-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-white dark:placeholder-slate-500"
          />
          {filterQuery && (
            <button
              type="button"
              onClick={() => setFilterQuery("")}
              aria-label="Clear location filter"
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
          <span>New Location</span>
        </button>
      </div>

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

      {isLoading ? (
        <div className="py-12 text-center text-sm text-slate-600 dark:text-slate-400">
          Loading locations...
        </div>
      ) : locations.length === 0 ? (
        <div className="space-y-4 rounded-2xl border border-dashed border-slate-200 px-6 py-14 text-center dark:border-slate-800">
          <p className="text-sm text-slate-600 dark:text-slate-400">
            No locations yet. Create one or load a starter set of household storage areas.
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
              New Location
            </button>
            <button
              type="button"
              disabled={seedingStarter}
              onClick={() => void loadStarterLocations()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {seedingStarter ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {seedingStarter ? "Loading..." : "Load Starter Locations"}
            </button>
          </div>
        </div>
      ) : filteredLocations.length === 0 ? (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center dark:border-slate-800 dark:bg-slate-900/60">
          <p className="text-sm text-slate-600 dark:text-slate-400">
            No locations match &ldquo;{filterQuery.trim()}&rdquo;.
          </p>
          <button
            type="button"
            onClick={() => setFilterQuery("")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Clear filter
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
                      ((l.item_count ?? 0) > 0 ? "Never audited" : "")}
                  </span>
                )}
                {isAuditOverdue(l, auditIntervalDays) && (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-200">
                    Overdue for audit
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
                  aria-label={`Add sub-location under ${l.name}`}
                  title={`Add sub-location under ${l.name}`}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  <Plus className="h-4 w-4" />
                </button>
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
          title="Delete Location"
          description={
            <>
              Delete <strong className="text-slate-900 dark:text-white">{deleteTarget.name}</strong>? Locations referenced by products, items, or sub-locations cannot be deleted until cleared.
            </>
          }
          confirmLabel="Delete Location"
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
        Loading location...
      </div>
    );
  }

  const allLocations = allLocationsData?.locations || [];
  const parentBreadcrumb = parentPathBreadcrumb(data.location);
  const subLocations = allLocations
    .filter((l) => l.parent_id === data.location.id)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));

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
      setDeleteError(err instanceof Error ? err.message : "Failed to delete location");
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
            aria-label="Back to Locations"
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
                <span className="text-indigo-700 dark:text-indigo-400">Freezer location</span>
              )}
              {(auditFreshnessLabel(data.location.last_audited_at) ||
                (data.location.item_count ?? 0) > 0) && (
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
        </div>

        <div className="ml-auto flex shrink-0 items-center justify-end gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => openScanner("inventory", { defaultLocationId: data.location.id })}
            className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500"
          >
            Audit
          </button>
          <button
            type="button"
            onClick={() => setModalTarget({ mode: "edit" })}
            aria-label="Edit"
            title="Edit"
            className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white p-2 text-xs font-medium text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 sm:px-3 sm:py-2"
          >
            <Pencil className="h-4 w-4 shrink-0" />
            <span className="hidden sm:inline">Edit</span>
          </button>
          <ActionMenu
            triggerAriaLabel="Location actions"
            sheetTitle="Location actions"
            menuAriaLabel="Location actions"
            triggerClassName="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-slate-100 p-2 text-slate-700 hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            groups={[
              {
                key: "manage",
                items: [
                  {
                    key: "add_sub_location",
                    label: "Add Sub-location",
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
                        label: "Print Label",
                        icon: Printer,
                        onClick: async () => {
                          const res = await apiFetch<PrintLabelResponse>(`/api/locations/${data.location.id}/print-label`, { method: "POST" });
                          for (const pdfUrl of res.pdf_urls || []) {
                            await openPDFForPrint(pdfUrl);
                          }
                          setNotice(res.print_warnings?.length ? `Warning: ${res.print_warnings.join("; ")}` : "Location label sent to printer.");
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
                    label: "Delete Location",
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
            Sub-locations ({subLocations.length})
          </h3>
          <button
            type="button"
            onClick={() => setModalTarget({ mode: "add-child" })}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Plus className="h-3.5 w-3.5" /> Add Sub-location
          </button>
        </div>
        {subLocations.length === 0 ? (
          <div className="py-2 text-center text-xs text-slate-600 dark:text-slate-400">
            No sub-locations yet.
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
                    {count} {count === 1 ? "item" : "items"}
                  </span>
                </Link>
              );
            })}
          </div>
        )}
      </div>

      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/60">
        <h3 className="font-semibold text-slate-900 dark:text-white">
          Items Stored Here ({data.items.length})
        </h3>
        {data.items.length === 0 ? (
          <div className="py-4 text-center text-xs text-slate-600 dark:text-slate-400">
            No items stored here.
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
                  {it.due_on_date ? `Due ${it.due_on_date}` : "No due date"}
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
          title="Delete Location"
          description={
            <>
              Delete <strong className="text-slate-900 dark:text-white">{data.location.name}</strong>? Locations referenced by products, items, or sub-locations cannot be deleted until cleared.
            </>
          }
          confirmLabel="Delete Location"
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
