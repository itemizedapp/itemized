import React, { useEffect, useMemo, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowUpDown, Check, CheckCircle2, Clock, GitMerge, HelpCircle, Loader2, PackageOpen, Plus, RotateCcw, ScanBarcode, Search, ShieldAlert, ShoppingCart, Sparkles, X } from "lucide-react";
import { apiFetch, AppSettings, AuthStatus, Category, ConsumeAllItemsResponse, invalidateInventoryQueries, Item, Location, OpenItemResponse, openPDFForPrint, Product, ShoppingListDeleteResponse, ShoppingListMutationResponse, usePrintersEnabled } from "../api";
import { ConfirmModal } from "../components/ConfirmModal";
import { useHelp } from "../components/HelpContext";
import { HierarchyCreateInput } from "../components/HierarchySelect";
import { useScannerControl } from "../components/Layout";
import { ModalBackdrop } from "../components/ModalBackdrop";
import { ProductBulkEditModal } from "../components/products/ProductBulkEditModal";
import { BulkBusyAction, ProductsBulkBar } from "../components/ProductsBulkBar";
import { HierarchyPath } from "../components/HierarchyPath";
import { LocationBreakdownList } from "../components/LocationBreakdown";
import { clearListSelection, consumeListSelection, restoreMainScrollPosition, saveListSelection, saveMainScrollPosition } from "../scrollRestore";
import { summarizeLocationCounts } from "../utils/locationCounts";

interface ReclassifyRow {
  productId: number;
  currentName: string;
  suggestedName: string;
  newName: string;
  included: boolean;
  inStockCount: number;
  error?: string;
}

type ReclassifyPreviewAction =
  | { kind: "excluded" }
  | { kind: "invalid" }
  | { kind: "no_change" }
  | { kind: "rename" }
  | { kind: "merge_existing"; targetId: number; targetName: string }
  | { kind: "merge_survivor"; mergeCount: number; renamed: boolean }
  | { kind: "merge_batch"; targetId: number; targetName: string };

type ProductsBulkConfirm =
  | { kind: "delete"; ids: number[] }
  | { kind: "consume_all"; targets: Product[]; totalUnits: number }
  | null;

const RECLASSIFY_CHUNK_SIZE = 5;

const SORT_OPTIONS = [
  { value: "name", labelKey: "common.name" },
  { value: "category", labelKey: "products.sort.category" },
  { value: "location", labelKey: "products.sort.location" },
  { value: "stock", labelKey: "products.sort.stockCount" },
  { value: "due_date", labelKey: "products.sort.soonestDue" },
  { value: "shopping_list", labelKey: "products.sort.shoppingList" },
] as const;

export const ProductsPage: React.FC = () => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const qc = useQueryClient();
  const { openHelpForScreen } = useHelp();
  const { openScanner } = useScannerControl();
  const printersEnabled = usePrintersEnabled();
  const [searchParams, setSearchParams] = useSearchParams();
  const [seedingStarter, setSeedingStarter] = useState(false);
  const [savingLocale, setSavingLocale] = useState(false);
  const [starterError, setStarterError] = useState<string | null>(null);
  const [consumingIds, setConsumingIds] = useState<number[]>([]);
  const [openingIds, setOpeningIds] = useState<number[]>([]);
  const [quickConsumeError, setQuickConsumeError] = useState<string | null>(null);
  const [undoToast, setUndoToast] = useState<{ items: Array<{ id: number; patch: Record<string, unknown> }>; message: string; undoing?: boolean } | null>(null);
  const undoTimerRef = useRef<number | null>(null);
  const [statusToast, setStatusToast] = useState<{ message: string; linkTo?: string; linkLabel?: string } | null>(null);
  const statusTimerRef = useRef<number | null>(null);
  const status = searchParams.get("status") || "in_stock";
  const categoryId = searchParams.get("category_id") || "";
  const locationId = searchParams.get("location_id") || "";
  const urlQ = searchParams.get("q") || "";
  const [q, setQ] = useState(urlQ);
  const sort = searchParams.get("sort") || "name";
  const [sortMenuOpen, setSortMenuOpen] = useState(false);

  useEffect(() => {
    setQ(urlQ);
  }, [urlQ]);

  const handleQueryChange = (value: string) => {
    setQ(value);
    const next = new URLSearchParams(searchParams);
    if (value) {
      next.set("q", value);
    } else {
      next.delete("q");
    }
    setSearchParams(next, { replace: true });
  };

  const setSort = (value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value && value !== "name") {
      next.set("sort", value);
    } else {
      next.delete("sort");
    }
    setSearchParams(next, { replace: true });
  };
  const initialListUrl = `${location.pathname}${location.search}`;
  const [selectedIds, setSelectedIds] = useState<number[]>(() => consumeListSelection(initialListUrl) ?? []);
  const [bulkAction, setBulkAction] = useState<BulkBusyAction>(null);
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [bulkConfirm, setBulkConfirm] = useState<ProductsBulkConfirm>(null);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [mergeModalOpen, setMergeModalOpen] = useState(false);
  const [mergeTargetId, setMergeTargetId] = useState<number | null>(null);
  const [merging, setMerging] = useState(false);
  const [mergeError, setMergeError] = useState<string | null>(null);
  const [reclassifyModalOpen, setReclassifyModalOpen] = useState(false);
  const [reclassifyLoading, setReclassifyLoading] = useState(false);
  const [reclassifyProgress, setReclassifyProgress] = useState<{ done: number; total: number }>({ done: 0, total: 0 });
  const [reclassifyRows, setReclassifyRows] = useState<ReclassifyRow[]>([]);
  const [reclassifyCatalog, setReclassifyCatalog] = useState<Product[]>([]);
  const [reclassifyApplying, setReclassifyApplying] = useState(false);
  const [reclassifyError, setReclassifyError] = useState<string | null>(null);
  const reclassifySeqRef = useRef(0);
  const sortMenuRef = useRef<HTMLDivElement>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!sortMenuOpen) return;
    const handleMouseDown = (e: MouseEvent) => {
      if (sortMenuRef.current && !sortMenuRef.current.contains(e.target as Node)) {
        setSortMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setSortMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [sortMenuOpen]);

  const queryStr = new URLSearchParams({
    status,
    ...(categoryId ? { category_id: categoryId } : {}),
    ...(locationId ? { location_id: locationId } : {}),
    ...(q.trim() ? { q: q.trim() } : {}),
    ...(sort ? { sort } : {}),
  }).toString();

  const prevQueryStrRef = useRef(queryStr);
  useEffect(() => {
    if (prevQueryStrRef.current === queryStr) return;
    prevQueryStrRef.current = queryStr;
    setSelectedIds([]);
    clearListSelection();
    setBulkError(null);
    setEditModalOpen(false);
    setMergeModalOpen(false);
    setMergeTargetId(null);
    setMergeError(null);
    reclassifySeqRef.current += 1;
    setReclassifyModalOpen(false);
    setReclassifyLoading(false);
    setReclassifyRows([]);
    setReclassifyError(null);
  }, [queryStr]);

  useEffect(() => {
    if (!mergeModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !merging) {
        e.stopPropagation();
        setMergeModalOpen(false);
        setMergeError(null);
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [mergeModalOpen, merging]);

  useEffect(() => {
    if (!reclassifyModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !reclassifyApplying) {
        e.stopPropagation();
        reclassifySeqRef.current += 1;
        setReclassifyModalOpen(false);
        setReclassifyLoading(false);
        setReclassifyError(null);
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [reclassifyModalOpen, reclassifyApplying]);

  const { data: authStatus } = useQuery({
    queryKey: ["auth-status"],
    queryFn: () => apiFetch<AuthStatus>("/api/auth/status"),
  });
  const llmEnabled = Boolean(authStatus?.llm_enabled);
  const receiptScanEnabled = Boolean(authStatus?.receipt_scan_enabled);
  const isAdmin = authStatus?.user?.role === "admin";
  const demoMode = Boolean(authStatus?.demo_mode);
  const quickActionsEnabled = authStatus?.user?.quick_actions_enabled !== false;

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) {
        window.clearTimeout(undoTimerRef.current);
      }
      if (statusTimerRef.current) {
        window.clearTimeout(statusTimerRef.current);
      }
    };
  }, []);

  const dismissUndoToast = () => {
    if (undoTimerRef.current) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setUndoToast(null);
  };

  const dismissStatusToast = () => {
    if (statusTimerRef.current) {
      window.clearTimeout(statusTimerRef.current);
      statusTimerRef.current = null;
    }
    setStatusToast(null);
  };

  const showUndoToast = (items: Array<{ id: number; patch: Record<string, unknown> }>, message: string) => {
    dismissStatusToast();
    if (undoTimerRef.current) {
      window.clearTimeout(undoTimerRef.current);
    }
    setUndoToast({ items, message });
    undoTimerRef.current = window.setTimeout(() => {
      setUndoToast(null);
      undoTimerRef.current = null;
    }, 8000);
  };

  const showConsumeUndoToast = (itemIds: number[], message: string) => {
    showUndoToast(
      itemIds.map((id) => ({ id, patch: { consumed_on_date: null } })),
      message
    );
  };

  const showStatusToast = (message: string, linkTo?: string, linkLabel?: string) => {
    dismissUndoToast();
    if (statusTimerRef.current) {
      window.clearTimeout(statusTimerRef.current);
    }
    setStatusToast({ message, linkTo, linkLabel });
    statusTimerRef.current = window.setTimeout(() => {
      setStatusToast(null);
      statusTimerRef.current = null;
    }, 8000);
  };

  const handleQuickOpen = async (product: Product) => {
    if (openingIds.includes(product.id) || consumingIds.includes(product.id)) return;
    setOpeningIds((prev) => [...prev, product.id]);
    setQuickConsumeError(null);
    try {
      const res = await apiFetch<OpenItemResponse>(`/api/products/${product.id}/open-next`, {
        method: "POST",
        ...(activeLocationId !== null
          ? { body: JSON.stringify({ location_id: activeLocationId }) }
          : {}),
      });
      for (const pdfUrl of res.pdf_urls || []) {
        await openPDFForPrint(pdfUrl);
      }
      void invalidateInventoryQueries(qc);
      void qc.invalidateQueries({ queryKey: ["product", String(product.id)] });
      const label = res.item?.product_name || product.name;
      const locSuffix = res.item?.location_name
        ? t("products.toasts.fromLocation", { location: res.item.location_name })
        : "";
      showUndoToast(
        [
          {
            id: res.item.id,
            patch: {
              opened_on_date: res.previous?.opened_on_date ?? null,
              due_on_date: res.previous?.due_on_date ?? null,
            },
          },
        ],
        t("products.toasts.openedSingle", { name: label, location: locSuffix })
      );
      if (res.print_warnings?.length) {
        setQuickConsumeError(t("products.toasts.printWarning", { warnings: res.print_warnings.join("; ") }));
      }
    } catch (err) {
      setQuickConsumeError(err instanceof Error ? err.message : t("products.toasts.openError"));
    } finally {
      setOpeningIds((prev) => prev.filter((id) => id !== product.id));
    }
  };

  const handleQuickConsume = async (product: Product) => {
    if (consumingIds.includes(product.id) || openingIds.includes(product.id)) return;
    setConsumingIds((prev) => [...prev, product.id]);
    setQuickConsumeError(null);
    try {
      const res = await apiFetch<{ item: Item; previous: Item }>(`/api/products/${product.id}/consume-next`, {
        method: "POST",
        ...(activeLocationId !== null
          ? { body: JSON.stringify({ location_id: activeLocationId }) }
          : {}),
      });
      void invalidateInventoryQueries(qc);
      void qc.invalidateQueries({ queryKey: ["product", String(product.id)] });
      const label = res.item?.product_name || product.name;
      const locSuffix = res.item?.location_name
        ? t("products.toasts.fromLocation", { location: res.item.location_name })
        : "";
      showConsumeUndoToast([res.item.id], t("products.toasts.consumedSingle", { name: label, location: locSuffix }));
    } catch (err) {
      setQuickConsumeError(err instanceof Error ? err.message : t("products.toasts.consumeError"));
    } finally {
      setConsumingIds((prev) => prev.filter((id) => id !== product.id));
    }
  };

  const handleUndoConsume = async () => {
    if (!undoToast || undoToast.undoing) return;
    const undoItems = undoToast.items;
    setUndoToast((prev) => (prev ? { ...prev, undoing: true } : null));
    setQuickConsumeError(null);
    try {
      const results = await Promise.allSettled(
        undoItems.map((entry) =>
          apiFetch(`/api/items/${entry.id}`, {
            method: "PATCH",
            body: JSON.stringify(entry.patch),
          })
        )
      );
      void invalidateInventoryQueries(qc);
      void qc.invalidateQueries({ queryKey: ["product"] });
      const failed = results.filter((r) => r.status === "rejected");
      if (failed.length > 0) {
        const firstErr = failed[0] as PromiseRejectedResult;
        setUndoToast((prev) => (prev ? { ...prev, undoing: false } : null));
        setQuickConsumeError(
          firstErr.reason instanceof Error ? firstErr.reason.message : t("products.toasts.undoError")
        );
      } else {
        dismissUndoToast();
      }
    } catch (err) {
      setUndoToast((prev) => (prev ? { ...prev, undoing: false } : null));
      setQuickConsumeError(err instanceof Error ? err.message : t("products.toasts.undoError"));
    }
  };

  const { data, isLoading } = useQuery({
    queryKey: ["products", queryStr],
    queryFn: () =>
      apiFetch<{ products: Product[]; status_counts?: Record<string, number> }>(`/api/products?${queryStr}`),
    enabled: status !== "shopping_list",
  });

  const { data: catData } = useQuery({
    queryKey: ["categories"],
    queryFn: () => apiFetch<{ categories: Category[] }>("/api/categories"),
  });
  const { data: locData } = useQuery({
    queryKey: ["locations"],
    queryFn: () => apiFetch<{ locations: Location[] }>("/api/locations"),
  });

  const products = data?.products || [];
  const categories = catData?.categories || [];
  const locations = locData?.locations || [];
  const listData = data;
  const listIsLoading = isLoading;
  const activeSortOpt = SORT_OPTIONS.find((opt) => opt.value === sort);
  const activeSortLabel = activeSortOpt ? t(activeSortOpt.labelKey) : t("common.name");
  const hasActiveFilters = Boolean(categoryId || locationId || q);
  const isEmptyCatalog = data?.status_counts?.all === 0 && !hasActiveFilters;
  const { data: adminSettings } = useQuery({
    queryKey: ["settings"],
    queryFn: () => apiFetch<AppSettings>("/api/settings"),
    enabled: isEmptyCatalog && isAdmin,
  });
  const browserTimezone = useMemo(() => {
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone?.trim() || "";
      if (!tz || tz === "Local") return "";
      const intl = Intl as unknown as { supportedValuesOf?: (key: string) => string[] };
      if (typeof intl.supportedValuesOf === "function") {
        const supported = intl.supportedValuesOf("timeZone");
        if (supported.length > 0 && !supported.includes(tz) && tz !== "UTC") return "";
      }
      return tz;
    } catch {
      return "";
    }
  }, []);
  const effectiveTimezone = adminSettings?.timezone?.trim() || "UTC";
  const effectiveCurrency = adminSettings?.currency_code?.trim() || authStatus?.currency_code || "USD";
  const hasTimezoneConfigured = Boolean(adminSettings?.timezone_configured?.trim());
  const targetTimezone = browserTimezone || effectiveTimezone;
  const aiConfigured = llmEnabled || receiptScanEnabled;
  const addItemStepNumber = 2 + (isAdmin ? 1 : 0) + (isAdmin && !demoMode ? 1 : 0);
  const hasTaxonomySetup = categories.length > 0 && locations.length > 0;
  const isInsecureNonLocal =
    typeof window !== "undefined" &&
    window.isSecureContext === false &&
    window.location.hostname !== "localhost" &&
    window.location.hostname !== "127.0.0.1" &&
    window.location.hostname !== "[::1]";

  const handleLoadStarterSetup = async () => {
    setSeedingStarter(true);
    setStarterError(null);
    try {
      await apiFetch("/api/onboarding/starter-taxonomy", {
        method: "POST",
        body: JSON.stringify({ categories: true, locations: true }),
      });
      void qc.invalidateQueries({ queryKey: ["categories"] });
      void qc.invalidateQueries({ queryKey: ["locations"] });
    } catch (err) {
      setStarterError(err instanceof Error ? err.message : t("products.onboarding.starterError"));
    } finally {
      setSeedingStarter(false);
    }
  };

  const handleConfirmLocale = async () => {
    setSavingLocale(true);
    setStarterError(null);
    try {
      await apiFetch("/api/settings", {
        method: "PATCH",
        body: JSON.stringify({ timezone: targetTimezone }),
      });
      void qc.invalidateQueries({ queryKey: ["settings"] });
      void qc.invalidateQueries({ queryKey: ["auth-status"] });
    } catch (err) {
      setStarterError(err instanceof Error ? err.message : t("products.onboarding.timezoneSaveError"));
    } finally {
      setSavingLocale(false);
    }
  };

  const handleCreateCategory = async (input: HierarchyCreateInput): Promise<Category> => {
    const res = await apiFetch<{ category: Category }>("/api/categories", {
      method: "POST",
      body: JSON.stringify({ name: input.name, parent_id: input.parent_id }),
    });
    qc.setQueryData<{ categories: Category[] }>(["categories"], (prev) => ({
      categories: [...(prev?.categories || []), res.category],
    }));
    void qc.invalidateQueries({ queryKey: ["categories"] });
    return res.category;
  };

  const handleCreateLocation = async (input: HierarchyCreateInput): Promise<Location> => {
    const res = await apiFetch<{ location: Location }>("/api/locations", {
      method: "POST",
      body: JSON.stringify({
        name: input.name,
        parent_id: input.parent_id,
        is_freezer: Boolean(input.is_freezer),
      }),
    });
    qc.setQueryData<{ locations: Location[] }>(["locations"], (prev) => ({
      locations: [...(prev?.locations || []), res.location],
    }));
    void qc.invalidateQueries({ queryKey: ["locations"] });
    return res.location;
  };

  const visibleItems: Product[] = products;
  const visibleIdSet = new Set(visibleItems.map((p) => p.id));
  const activeSelectedIds = selectedIds.filter((id) => visibleIdSet.has(id));
  const activeSelectedProducts = visibleItems.filter((p) => activeSelectedIds.includes(p.id));
  const allSelected = visibleItems.length > 0 && activeSelectedIds.length === visibleItems.length;
  const someSelected = activeSelectedIds.length > 0 && !allSelected;

  const isRemovableManual = (p: Product): boolean =>
    Boolean(p.manually_added_to_shopping_list && !p.low_stock);

  const inStockSelectedCount = activeSelectedProducts.filter((p) => p.in_stock_count > 0).length;
  const unopenedSelectedCount = activeSelectedProducts.filter((p) => (p.unopened_count ?? 0) > 0).length;
  const hasMultiStockSelected = activeSelectedProducts.some((p) => p.in_stock_count > 1);
  const removableManualCount = activeSelectedProducts.filter(isRemovableManual).length;
  const addableToListCount = activeSelectedProducts.filter(
    (p) => !p.manually_added_to_shopping_list
  ).length;
  const effectiveBusyAction: BulkBusyAction = merging
    ? "merge"
    : reclassifyApplying
      ? "reclassify"
      : bulkAction;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someSelected;
    }
  }, [someSelected, visibleItems.length]);

  const clearFilters = () => {
    const next = new URLSearchParams({ status });
    if (sort && sort !== "name") {
      next.set("sort", sort);
    }
    setSearchParams(next);
    setQ("");
  };

  const setStatusFilter = (nextStatus: string) => {
    const next = new URLSearchParams(searchParams);
    next.set("status", nextStatus);
    setSearchParams(next);
  };

  const clearLocationFilter = () => {
    const next = new URLSearchParams(searchParams);
    next.delete("location_id");
    setSearchParams(next);
  };

  const clearCategoryFilter = () => {
    const next = new URLSearchParams(searchParams);
    next.delete("category_id");
    setSearchParams(next);
  };

  const activeLocation = locationId
    ? locations.find((l) => String(l.id) === locationId) ?? null
    : null;
  const parsedLocationId = locationId ? Number(locationId) : null;
  const activeLocationId =
    parsedLocationId !== null && Number.isFinite(parsedLocationId) && parsedLocationId > 0
      ? parsedLocationId
      : null;
  const activeLocationLabel = activeLocation?.hierarchy_name || activeLocation?.name || "";
  const activeCategory = categoryId
    ? categories.find((c) => String(c.id) === categoryId) ?? null
    : null;

  const toggleSelectProduct = (productId: number) => {
    setSelectedIds((prev) =>
      prev.includes(productId) ? prev.filter((id) => id !== productId) : [...prev, productId]
    );
  };

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(visibleItems.map((p) => p.id));
    }
  };

  const handleBulkOpen = async () => {
    const targets = activeSelectedProducts.filter((p) => (p.unopened_count ?? 0) > 0);
    if (targets.length === 0) return;
    setBulkAction("open");
    setBulkError(null);
    try {
      const results = await Promise.allSettled(
        targets.map((p) =>
          apiFetch<OpenItemResponse>(`/api/products/${p.id}/open-next`, {
            method: "POST",
            ...(activeLocationId !== null
              ? { body: JSON.stringify({ location_id: activeLocationId }) }
              : {}),
          })
        )
      );
      const openedEntries: Array<{ item: Item; previous: Item; productName: string }> = [];
      const pdfUrls: string[] = [];
      const printWarnings: string[] = [];
      const failedIds: number[] = [];
      results.forEach((res, idx) => {
        if (res.status === "fulfilled" && res.value?.item) {
          openedEntries.push({
            item: res.value.item,
            previous: res.value.previous,
            productName: targets[idx].name,
          });
          if (res.value.pdf_urls?.length) {
            pdfUrls.push(...res.value.pdf_urls);
          }
          if (res.value.print_warnings?.length) {
            printWarnings.push(...res.value.print_warnings);
          }
        } else {
          failedIds.push(targets[idx].id);
        }
      });
      for (const pdfUrl of pdfUrls) {
        await openPDFForPrint(pdfUrl);
      }
      setSelectedIds(failedIds);
      const errorParts: string[] = [];
      if (failedIds.length > 0) {
        errorParts.push(
          t("products.bulk.openFailed", { failed: failedIds.length, total: targets.length })
        );
      }
      if (printWarnings.length > 0) {
        errorParts.push(t("products.toasts.printWarning", { warnings: printWarnings.join("; ") }));
      }
      if (errorParts.length > 0) {
        setBulkError(errorParts.join(" "));
      }
      if (openedEntries.length > 0) {
        const undoItems = openedEntries.map(({ item, previous }) => ({
          id: item.id,
          patch: {
            opened_on_date: previous?.opened_on_date ?? null,
            due_on_date: previous?.due_on_date ?? null,
          },
        }));
        if (openedEntries.length === 1) {
          const { item, productName } = openedEntries[0];
          const label = item.product_name || productName;
          const locSuffix = item.location_name
            ? t("products.toasts.fromLocation", { location: item.location_name })
            : "";
          showUndoToast(undoItems, t("products.toasts.openedSingle", { name: label, location: locSuffix }));
        } else {
          showUndoToast(undoItems, t("products.toasts.openedMany", { count: openedEntries.length }));
        }
      }
      invalidateInventoryQueries(qc);
      void qc.invalidateQueries({ queryKey: ["product"] });
    } finally {
      setBulkAction(null);
    }
  };

  const handleBulkConsume = async () => {
    const targets = activeSelectedProducts.filter((p) => p.in_stock_count > 0);
    if (targets.length === 0) return;
    setBulkAction("consume");
    setBulkError(null);
    try {
      const results = await Promise.allSettled(
        targets.map((p) =>
          apiFetch<{ item: Item; previous: Item }>(`/api/products/${p.id}/consume-next`, {
            method: "POST",
            ...(activeLocationId !== null
              ? { body: JSON.stringify({ location_id: activeLocationId }) }
              : {}),
          })
        )
      );
      const consumedItems: Item[] = [];
      const failedIds: number[] = [];
      results.forEach((res, idx) => {
        if (res.status === "fulfilled" && res.value?.item) {
          consumedItems.push(res.value.item);
        } else {
          failedIds.push(targets[idx].id);
        }
      });
      setSelectedIds(failedIds);
      if (failedIds.length > 0) {
        setBulkError(
          t("products.bulk.consumeFailed", { failed: failedIds.length, total: targets.length })
        );
      }
      if (consumedItems.length > 0) {
        if (consumedItems.length === 1) {
          const item = consumedItems[0];
          const label = item.product_name || targets[0].name;
          const locSuffix = item.location_name
            ? t("products.toasts.fromLocation", { location: item.location_name })
            : "";
          showConsumeUndoToast([item.id], t("products.toasts.consumedSingle", { name: label, location: locSuffix }));
        } else {
          showConsumeUndoToast(
            consumedItems.map((item) => item.id),
            t("products.toasts.consumedMany", { count: consumedItems.length })
          );
        }
      }
      invalidateInventoryQueries(qc);
      void qc.invalidateQueries({ queryKey: ["product"] });
    } finally {
      setBulkAction(null);
    }
  };

  const handleBulkConsumeAll = () => {
    const targets = activeSelectedProducts.filter((p) => p.in_stock_count > 0);
    if (targets.length === 0 || bulkAction !== null) return;
    const totalUnits = targets.reduce((sum, p) => sum + p.in_stock_count, 0);
    setBulkConfirm({ kind: "consume_all", targets, totalUnits });
  };

  const executeBulkConsumeAll = async (targets: Product[]) => {
    setBulkAction("consume_all");
    setBulkError(null);
    try {
      const results = await Promise.allSettled(
        targets.map((p) =>
          apiFetch<ConsumeAllItemsResponse>(`/api/products/${p.id}/consume-all`, {
            method: "POST",
            ...(activeLocationId !== null
              ? { body: JSON.stringify({ location_id: activeLocationId }) }
              : {}),
          })
        )
      );
      const consumedItems: Item[] = [];
      const failedIds: number[] = [];
      results.forEach((res, idx) => {
        if (res.status === "fulfilled" && Array.isArray(res.value?.items)) {
          consumedItems.push(...res.value.items);
        } else {
          failedIds.push(targets[idx].id);
        }
      });
      setSelectedIds(failedIds);
      if (failedIds.length > 0) {
        setBulkError(
          t("products.bulk.consumeAllFailed", { failed: failedIds.length, total: targets.length })
        );
      }
      if (consumedItems.length > 0) {
        let message: string;
        if (consumedItems.length === 1) {
          const item = consumedItems[0];
          const label = item.product_name || targets[0].name;
          const locSuffix = item.location_name
            ? t("products.toasts.fromLocation", { location: item.location_name })
            : "";
          message = t("products.toasts.consumedSingle", { name: label, location: locSuffix });
        } else if (targets.length === 1) {
          const label = consumedItems[0].product_name || targets[0].name;
          message = t("products.toasts.consumedAllSingleProduct", {
            count: consumedItems.length,
            name: label,
          });
        } else {
          message = t("products.toasts.consumedMany", { count: consumedItems.length });
        }
        showConsumeUndoToast(
          consumedItems.map((item) => item.id),
          message
        );
      }
      invalidateInventoryQueries(qc);
      void qc.invalidateQueries({ queryKey: ["product"] });
    } finally {
      setBulkAction(null);
      setBulkConfirm(null);
    }
  };

  const handleBulkMarkSpoiled = async () => {
    const targets = activeSelectedProducts.filter((p) => p.in_stock_count > 0);
    if (targets.length === 0) return;
    setBulkAction("mark_spoiled");
    setBulkError(null);
    try {
      const results = await Promise.allSettled(
        targets.map((p) =>
          apiFetch<{ item: Item; previous: Item }>(`/api/products/${p.id}/consume-next`, {
            method: "POST",
            body: JSON.stringify(
              activeLocationId !== null
                ? { reason: "spoiled", location_id: activeLocationId }
                : { reason: "spoiled" }
            ),
          })
        )
      );
      const spoiledItems: Item[] = [];
      const failedIds: number[] = [];
      results.forEach((res, idx) => {
        if (res.status === "fulfilled" && res.value?.item) {
          spoiledItems.push(res.value.item);
        } else {
          failedIds.push(targets[idx].id);
        }
      });
      setSelectedIds(failedIds);
      if (failedIds.length > 0) {
        setBulkError(
          t("products.bulk.markSpoiledFailed", { failed: failedIds.length, total: targets.length })
        );
      }
      if (spoiledItems.length > 0) {
        showConsumeUndoToast(
          spoiledItems.map((item) => item.id),
          spoiledItems.length === 1
            ? t("products.toasts.markedSpoiledSingle", { name: spoiledItems[0].product_name || targets[0].name })
            : t("products.toasts.markedSpoiledMany", { count: spoiledItems.length })
        );
      }
      invalidateInventoryQueries(qc);
      void qc.invalidateQueries({ queryKey: ["product"] });
    } finally {
      setBulkAction(null);
    }
  };

  const handleBulkMarkBought = async () => {
    const idsToMark = [...activeSelectedIds];
    if (idsToMark.length === 0) return;
    setBulkAction("mark_bought");
    setBulkError(null);
    try {
      const results = await Promise.allSettled(
        idsToMark.map((id) =>
          apiFetch<ShoppingListMutationResponse>(`/api/shopping-list/${id}`, {
            method: "PUT",
            body: JSON.stringify({ checked: true }),
          })
        )
      );
      const failedIds: number[] = [];
      let succeededCount = 0;
      results.forEach((res, idx) => {
        if (res.status === "fulfilled") {
          succeededCount += 1;
        } else {
          failedIds.push(idsToMark[idx]);
        }
      });
      setSelectedIds(failedIds);
      if (failedIds.length > 0) {
        setBulkError(
          t("products.bulk.addToCartFailed", { failed: failedIds.length, total: idsToMark.length })
        );
      }
      if (succeededCount > 0) {
        showStatusToast(
          t("products.bulk.addedToCart", { count: succeededCount }),
          "/shopping?tab=cart",
          t("products.bulk.view")
        );
      }
      invalidateInventoryQueries(qc);
    } finally {
      setBulkAction(null);
    }
  };

  const handleBulkAddToShoppingList = async () => {
    const targets = activeSelectedProducts.filter((p) => !p.manually_added_to_shopping_list);
    if (targets.length === 0) return;
    setBulkAction("add_to_list");
    setBulkError(null);
    try {
      const results = await Promise.allSettled(
        targets.map((p) =>
          apiFetch("/api/shopping-list", {
            method: "POST",
            body: JSON.stringify({ product_id: p.id }),
          })
        )
      );
      const failedIds: number[] = [];
      let succeededCount = 0;
      results.forEach((res, idx) => {
        if (res.status === "fulfilled") {
          succeededCount += 1;
        } else {
          failedIds.push(targets[idx].id);
        }
      });
      setSelectedIds(failedIds);
      if (failedIds.length > 0) {
        setBulkError(
          t("products.bulk.addToListFailed", { failed: failedIds.length, total: targets.length })
        );
      }
      if (succeededCount > 0) {
        showStatusToast(
          t("products.bulk.addedToList", { count: succeededCount }),
          "/shopping",
          t("products.bulk.view")
        );
      }
      invalidateInventoryQueries(qc);
    } finally {
      setBulkAction(null);
    }
  };

  const handleBulkRemoveFromList = async () => {
    const targets = activeSelectedProducts.filter(isRemovableManual);
    if (targets.length === 0) return;
    const skippedLowStockCount = activeSelectedProducts.length - targets.length;
    setBulkAction("remove_from_list");
    setBulkError(null);
    try {
      const results = await Promise.allSettled(
        targets.map((p) =>
          apiFetch<ShoppingListDeleteResponse>(`/api/shopping-list/${p.id}`, {
            method: "DELETE",
          })
        )
      );
      const failedIds: number[] = [];
      let removedCount = 0;
      let stillOnListCount = 0;
      results.forEach((res, idx) => {
        if (res.status === "fulfilled") {
          if (res.value?.still_on_list) {
            stillOnListCount += 1;
          } else {
            removedCount += 1;
          }
        } else {
          failedIds.push(targets[idx].id);
        }
      });
      setSelectedIds(failedIds);
      if (failedIds.length > 0) {
        setBulkError(
          t("products.bulk.removeFromListFailed", { failed: failedIds.length, total: targets.length })
        );
      }
      const keptCount = stillOnListCount + skippedLowStockCount;
      let notice: string | null = null;
      if (stillOnListCount === 1 && targets.length === 1 && skippedLowStockCount === 0) {
        notice = t("products.bulk.stillOnListLowStock");
      } else if (keptCount > 0 && removedCount > 0) {
        notice = t("products.bulk.removedManualKeptLowStock", {
          removedText: t("products.bulk.manualItemCount", { count: removedCount }),
          keptText: t("products.bulk.lowStockItemCount", { count: keptCount }),
        });
      } else if (keptCount > 0 && removedCount === 0) {
        notice = t("products.bulk.lowStockStayedOnList");
      } else if (removedCount > 0) {
        notice = t("products.bulk.removedFromList", { count: removedCount });
      }
      if (notice) {
        showStatusToast(notice);
      }
      invalidateInventoryQueries(qc);
    } finally {
      setBulkAction(null);
    }
  };

  const handleBulkDelete = () => {
    const idsToDelete = [...activeSelectedIds];
    if (idsToDelete.length === 0 || bulkAction !== null) return;
    setBulkConfirm({ kind: "delete", ids: idsToDelete });
  };

  const executeBulkDelete = async (idsToDelete: number[]) => {
    setBulkAction("delete");
    setBulkError(null);
    try {
      const results = await Promise.allSettled(
        idsToDelete.map((id) => apiFetch(`/api/products/${id}`, { method: "DELETE" }))
      );
      const failedIds: number[] = [];
      results.forEach((res, idx) => {
        if (res.status === "rejected") {
          failedIds.push(idsToDelete[idx]);
        }
      });
      setSelectedIds(failedIds);
      if (failedIds.length > 0) {
        setBulkError(
          t("products.bulk.deleteFailed", { failed: failedIds.length, total: idsToDelete.length })
        );
      }
      invalidateInventoryQueries(qc);
    } finally {
      setBulkAction(null);
      setBulkConfirm(null);
    }
  };

  const openMergeModal = () => {
    if (activeSelectedProducts.length < 2) return;
    setMergeTargetId(activeSelectedProducts[0].id);
    setMergeError(null);
    setMergeModalOpen(true);
  };

  const closeMergeModal = () => {
    if (merging) return;
    setMergeModalOpen(false);
    setMergeError(null);
  };

  const handleConfirmMerge = async () => {
    if (!mergeTargetId || activeSelectedProducts.length < 2) return;
    const sourceIds = activeSelectedIds.filter((id) => id !== mergeTargetId);
    if (sourceIds.length === 0) return;
    setMerging(true);
    setMergeError(null);
    try {
      await apiFetch("/api/products/merge", {
        method: "POST",
        body: JSON.stringify({
          target_product_id: mergeTargetId,
          source_product_ids: sourceIds,
        }),
      });
      setMergeModalOpen(false);
      setMergeTargetId(null);
      setSelectedIds([]);
      invalidateInventoryQueries(qc);
    } catch (err) {
      setMergeError(err instanceof Error ? err.message : t("products.merge.error"));
    } finally {
      setMerging(false);
    }
  };

  const closeReclassifyModal = () => {
    if (reclassifyApplying) return;
    reclassifySeqRef.current += 1;
    setReclassifyModalOpen(false);
    setReclassifyLoading(false);
    setReclassifyError(null);
  };

  const openReclassifyModal = async () => {
    if (activeSelectedProducts.length === 0 || !llmEnabled) return;
    const seq = ++reclassifySeqRef.current;
    const targetProducts = [...activeSelectedProducts];
    const byID = new Map(targetProducts.map((p) => [p.id, p]));

    setReclassifyModalOpen(true);
    setReclassifyLoading(true);
    setReclassifyError(null);
    setReclassifyRows([]);
    setReclassifyCatalog(products);
    setReclassifyProgress({ done: 0, total: targetProducts.length });

    // Load full catalog in parallel so merge previews detect unselected existing products outside current filter
    void apiFetch<{ products: Product[] }>("/api/products?status=all")
      .then((res) => {
        if (reclassifySeqRef.current === seq && res.products) {
          setReclassifyCatalog(res.products);
        }
      })
      .catch(() => {
        // Fallback to currently visible products
      });

    try {
      const collected: ReclassifyRow[] = [];
      for (let i = 0; i < targetProducts.length; i += RECLASSIFY_CHUNK_SIZE) {
        if (reclassifySeqRef.current !== seq) return;
        const chunk = targetProducts.slice(i, i + RECLASSIFY_CHUNK_SIZE);
        try {
          const res = await apiFetch<{
            suggestions: Array<{
              product_id: number;
              current_name: string;
              suggested_name: string;
              error?: string;
            }>;
          }>("/api/products/reclassify/suggest", {
            method: "POST",
            body: JSON.stringify({ product_ids: chunk.map((p) => p.id) }),
          });
          if (reclassifySeqRef.current !== seq) return;

          const returnedIds = new Set<number>();
          for (const s of res.suggestions || []) {
            returnedIds.add(s.product_id);
            const prod = byID.get(s.product_id);
            const suggested = (s.suggested_name || s.current_name || "").trim();
            const current = (s.current_name || prod?.name || "").trim();
            const changed = suggested.toLowerCase() !== current.toLowerCase();
            collected.push({
              productId: s.product_id,
              currentName: current,
              suggestedName: suggested,
              newName: suggested,
              included: changed && !s.error,
              inStockCount: prod?.in_stock_count ?? 0,
              error: s.error,
            });
          }
          for (const prod of chunk) {
            if (!returnedIds.has(prod.id)) {
              const current = prod.name.trim();
              collected.push({
                productId: prod.id,
                currentName: current,
                suggestedName: current,
                newName: current,
                included: false,
                inStockCount: prod.in_stock_count ?? 0,
                error: t("products.reclassify.noSuggestion"),
              });
            }
          }
        } catch (err) {
          if (reclassifySeqRef.current !== seq) return;
          const errMsg = err instanceof Error ? err.message : t("products.reclassify.unavailable");
          for (const prod of chunk) {
            const current = prod.name.trim();
            collected.push({
              productId: prod.id,
              currentName: current,
              suggestedName: current,
              newName: current,
              included: false,
              inStockCount: prod.in_stock_count ?? 0,
              error: errMsg,
            });
          }
        }
        setReclassifyRows([...collected]);
        setReclassifyProgress({ done: Math.min(i + chunk.length, targetProducts.length), total: targetProducts.length });
      }
      if (reclassifySeqRef.current === seq) {
        const failedCount = collected.filter((r) => Boolean(r.error)).length;
        if (failedCount > 0) {
          setReclassifyError(t("products.reclassify.partialFailure", { count: failedCount }));
        }
      }
    } finally {
      if (reclassifySeqRef.current === seq) {
        setReclassifyLoading(false);
      }
    }
  };

  const handleRetryFailedReclassify = async () => {
    if (reclassifyLoading || reclassifyApplying) return;
    const failedRows = reclassifyRows.filter((r) => Boolean(r.error));
    if (failedRows.length === 0) return;

    const seq = ++reclassifySeqRef.current;
    const failedByID = new Map(failedRows.map((r) => [r.productId, r]));
    setReclassifyLoading(true);
    setReclassifyError(null);
    setReclassifyProgress({ done: 0, total: failedRows.length });

    try {
      const updatedByID = new Map<number, ReclassifyRow>();
      for (let i = 0; i < failedRows.length; i += RECLASSIFY_CHUNK_SIZE) {
        if (reclassifySeqRef.current !== seq) return;
        const chunk = failedRows.slice(i, i + RECLASSIFY_CHUNK_SIZE);
        try {
          const res = await apiFetch<{
            suggestions: Array<{
              product_id: number;
              current_name: string;
              suggested_name: string;
              error?: string;
            }>;
          }>("/api/products/reclassify/suggest", {
            method: "POST",
            body: JSON.stringify({ product_ids: chunk.map((r) => r.productId) }),
          });
          if (reclassifySeqRef.current !== seq) return;

          const returnedIds = new Set<number>();
          for (const s of res.suggestions || []) {
            returnedIds.add(s.product_id);
            const prevRow = failedByID.get(s.product_id);
            const current = (s.current_name || prevRow?.currentName || "").trim();
            const suggested = (s.suggested_name || current).trim();
            const changed = suggested.toLowerCase() !== current.toLowerCase();
            updatedByID.set(s.product_id, {
              productId: s.product_id,
              currentName: current,
              suggestedName: suggested,
              newName: suggested,
              included: changed && !s.error,
              inStockCount: prevRow?.inStockCount ?? 0,
              error: s.error,
            });
          }
          for (const prevRow of chunk) {
            if (!returnedIds.has(prevRow.productId)) {
              updatedByID.set(prevRow.productId, {
                ...prevRow,
                included: false,
                error: t("products.reclassify.noSuggestion"),
              });
            }
          }
        } catch (err) {
          if (reclassifySeqRef.current !== seq) return;
          const errMsg = err instanceof Error ? err.message : t("products.reclassify.unavailable");
          for (const prevRow of chunk) {
            updatedByID.set(prevRow.productId, {
              ...prevRow,
              included: false,
              error: errMsg,
            });
          }
        }
        setReclassifyRows((prev) => prev.map((r) => updatedByID.get(r.productId) ?? r));
        setReclassifyProgress({ done: Math.min(i + chunk.length, failedRows.length), total: failedRows.length });
      }
      if (reclassifySeqRef.current === seq) {
        let remainingFailed = 0;
        for (const r of failedRows) {
          const next = updatedByID.get(r.productId) ?? r;
          if (next.error) remainingFailed += 1;
        }
        if (remainingFailed > 0) {
          setReclassifyError(t("products.reclassify.stillFailed", { count: remainingFailed }));
        }
      }
    } finally {
      if (reclassifySeqRef.current === seq) {
        setReclassifyLoading(false);
      }
    }
  };

  const reclassifyPreview = useMemo(() => {
    const actions = new Map<number, ReclassifyPreviewAction>();
    const includedRows = reclassifyRows.filter((r) => r.included);
    const includedIdSet = new Set(includedRows.map((r) => r.productId));
    const catalog = reclassifyCatalog.length > 0 ? reclassifyCatalog : products;

    const groups = new Map<string, ReclassifyRow[]>();
    for (const row of reclassifyRows) {
      if (!row.included) {
        actions.set(row.productId, { kind: "excluded" });
        continue;
      }
      const trimmed = row.newName.trim();
      if (!trimmed) {
        actions.set(row.productId, { kind: "invalid" });
        continue;
      }
      const key = trimmed.toLowerCase();
      const list = groups.get(key) || [];
      list.push(row);
      groups.set(key, list);
    }

    let renameCount = 0;
    let mergeCount = 0;
    let invalidCount = 0;

    for (const [normKey, group] of groups.entries()) {
      const unselectedMatch = catalog.find(
        (p) => !includedIdSet.has(p.id) && p.name.trim().toLowerCase() === normKey
      );
      if (unselectedMatch) {
        for (const row of group) {
          actions.set(row.productId, {
            kind: "merge_existing",
            targetId: unselectedMatch.id,
            targetName: unselectedMatch.name,
          });
          mergeCount++;
        }
        continue;
      }

      if (group.length > 1) {
        const sorted = [...group].sort((a, b) => {
          if (a.inStockCount !== b.inStockCount) return b.inStockCount - a.inStockCount;
          return a.productId - b.productId;
        });
        const survivor = sorted[0];
        const survivorRenamed = survivor.newName.trim() !== survivor.currentName.trim();
        if (survivorRenamed) renameCount++;
        actions.set(survivor.productId, {
          kind: "merge_survivor",
          mergeCount: sorted.length - 1,
          renamed: survivorRenamed,
        });
        for (const other of sorted.slice(1)) {
          actions.set(other.productId, {
            kind: "merge_batch",
            targetId: survivor.productId,
            targetName: survivor.newName.trim(),
          });
          mergeCount++;
        }
        continue;
      }

      const single = group[0];
      if (single.newName.trim() !== single.currentName.trim()) {
        actions.set(single.productId, { kind: "rename" });
        renameCount++;
      } else {
        actions.set(single.productId, { kind: "no_change" });
      }
    }

    for (const act of actions.values()) {
      if (act.kind === "invalid") invalidCount++;
    }

    return { actions, renameCount, mergeCount, invalidCount, includedCount: includedRows.length };
  }, [reclassifyRows, reclassifyCatalog, products]);

  const handleConfirmReclassify = async () => {
    const toApply = reclassifyRows
      .filter((r) => r.included)
      .map((r) => ({ product_id: r.productId, new_name: r.newName.trim() }))
      .filter((r) => r.new_name !== "");
    if (toApply.length === 0) return;
    setReclassifyApplying(true);
    setReclassifyError(null);
    try {
      await apiFetch("/api/products/reclassify/apply", {
        method: "POST",
        body: JSON.stringify({ items: toApply }),
      });
      setReclassifyModalOpen(false);
      setReclassifyRows([]);
      setSelectedIds([]);
      invalidateInventoryQueries(qc);
    } catch (err) {
      setReclassifyError(err instanceof Error ? err.message : t("products.reclassify.applyError"));
    } finally {
      setReclassifyApplying(false);
    }
  };

  const currentListUrl = `${location.pathname}${location.search}`;

  useEffect(() => {
    if (!listIsLoading && listData) {
      restoreMainScrollPosition(currentListUrl);
    }
  }, [listIsLoading, listData, currentListUrl]);

  const navigateToProduct = (productId: number) => {
    saveMainScrollPosition(currentListUrl);
    saveListSelection(currentListUrl, activeSelectedIds);
    navigate(`/products/${productId}`, { state: { from: currentListUrl } });
  };

  const handleRowClick = (e: React.MouseEvent<HTMLTableRowElement>, productId: number) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("a, button, input, label")) return;
    navigateToProduct(productId);
  };

  const handleCardClick = (e: React.MouseEvent<HTMLDivElement>, productId: number) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("a, button, input, label")) return;
    navigateToProduct(productId);
  };

  if (status === "shopping_list") {
    return <Navigate to="/shopping" replace />;
  }

  return (
    <div className="space-y-4">
      <div className="@container nav:hidden">
        <div
          data-testid="products-mobile-status-tabs"
          role="tablist"
          aria-label={t("products.statusTabs.ariaLabel")}
          className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-900"
        >
          {[
            { value: "in_stock", label: t("products.statusTabs.inStock"), badgeColor: "", dotColor: "" },
            {
              value: "due_soon",
              label: t("products.statusTabs.dueSoon"),
              count: data?.status_counts?.due_soon ?? 0,
              badgeColor: "bg-amber-100 text-amber-800 dark:bg-amber-500/25 dark:text-amber-300",
              dotColor: "bg-amber-500 dark:bg-amber-400",
            },
            {
              value: "overdue",
              label: t("products.statusTabs.overdue"),
              count: data?.status_counts?.overdue ?? 0,
              badgeColor: "bg-rose-100 text-rose-800 dark:bg-rose-500/25 dark:text-rose-300",
              dotColor: "bg-rose-500 dark:bg-rose-400",
            },
            { value: "all", label: t("products.statusTabs.all"), badgeColor: "", dotColor: "" },
          ].map((tab) => {
            const active = status === tab.value;
            const hasCount = tab.count != null && tab.count > 0;
            return (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={active}
                title={hasCount ? t("products.statusTabs.countTitle", { label: tab.label, count: tab.count }) : undefined}
                onClick={() => setStatusFilter(tab.value)}
                className={`flex h-9 flex-auto items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-xs font-medium transition @[420px]:px-2.5 sm:text-sm ${active
                    ? "bg-white text-indigo-700 shadow-xs dark:bg-slate-800 dark:text-indigo-300"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                  }`}
              >
                <span>{tab.label}</span>
                {hasCount && (
                  <>
                    <span
                      data-testid={`status-pill-dot-${tab.value}`}
                      aria-hidden="true"
                      className={`h-2 w-2 shrink-0 rounded-full @[420px]:hidden ${tab.dotColor}`}
                    />
                    <span className="sr-only @[420px]:hidden"> ({tab.count})</span>
                    <span
                      data-testid={`status-pill-count-${tab.value}`}
                      className={`hidden shrink-0 items-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none @[420px]:inline-flex ${tab.badgeColor}`}
                    >
                      {tab.count}
                    </span>
                  </>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div data-testid="products-toolbar" className="@container">
        <div data-testid="products-toolbar-row" className="flex flex-nowrap items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-600 dark:text-slate-400" />
            <input
              value={q}
              onChange={(e) => handleQueryChange(e.target.value)}
              placeholder={t("products.filterPlaceholder")}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2 pl-9 pr-3 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div data-testid="products-mobile-sort" className="contents @[912px]:hidden">
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              aria-label={t("products.sort.ariaLabel")}
              className="hidden shrink-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-800 dark:text-slate-200 @[540px]:block"
            >
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {t("products.sort.selectLabel", { label: t(opt.labelKey) })}
                </option>
              ))}
            </select>

            <div ref={sortMenuRef} className="relative shrink-0 self-stretch @[540px]:hidden">
              <button
                type="button"
                onClick={() => setSortMenuOpen((open) => !open)}
                aria-label={t("products.sort.ariaLabel")}
                aria-haspopup="listbox"
                aria-expanded={sortMenuOpen}
                title={t("products.sort.selectLabel", { label: activeSortLabel })}
                className="flex h-full min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <ArrowUpDown className="h-4 w-4" />
              </button>
              {sortMenuOpen && (
                <div
                  role="listbox"
                  aria-label={t("products.sort.optionsAriaLabel")}
                  className="absolute right-0 z-20 mt-1.5 w-44 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-1 shadow-xl"
                >
                  {SORT_OPTIONS.map((opt) => {
                    const active = sort === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="option"
                        aria-selected={active}
                        onClick={() => {
                          setSort(opt.value);
                          setSortMenuOpen(false);
                        }}
                        className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm transition ${active
                            ? "bg-indigo-50 dark:bg-indigo-600/20 font-medium text-indigo-800 dark:text-indigo-200"
                            : "text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                          }`}
                      >
                        <span>{t(opt.labelKey)}</span>
                        {active && <Check className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="hidden shrink-0 items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-3 py-2 text-xs text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 @[640px]:flex"
            >
              <X className="h-3.5 w-3.5" /> {t("products.clearFilters")}
            </button>
          )}

          <Link
            to="/products/new"
            aria-label={t("products.newProduct")}
            title={t("products.newProduct")}
            className="flex min-h-[38px] min-w-[38px] shrink-0 self-stretch items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-2.5 text-sm font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500 @[540px]:min-w-0 @[540px]:self-auto @[540px]:px-3.5 @[540px]:py-2"
          >
            <Plus className="h-4 w-4 shrink-0" />
            <span className="hidden @[540px]:inline">{t("products.newProduct")}</span>
          </Link>
        </div>

        {(activeLocation || activeCategory) && (
          <div data-testid="products-mobile-filter-chips" className="mt-2 flex flex-wrap items-center gap-1.5 nav:hidden">
            {activeLocation && (
              <button
                type="button"
                onClick={clearLocationFilter}
                aria-label={t("products.removeFilterAria", {
                  name: activeLocation.hierarchy_name || activeLocation.name,
                })}
                className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-800 hover:bg-indigo-100 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-200 dark:hover:bg-indigo-500/25"
              >
                <span>{activeLocation.hierarchy_name || activeLocation.name}</span>
                <X className="h-3 w-3" />
              </button>
            )}
            {activeCategory && (
              <button
                type="button"
                onClick={clearCategoryFilter}
                aria-label={t("products.removeFilterAria", {
                  name: activeCategory.hierarchy_name || activeCategory.name,
                })}
                className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-800 hover:bg-indigo-100 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-200 dark:hover:bg-indigo-500/25"
              >
                <span>{activeCategory.hierarchy_name || activeCategory.name}</span>
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        )}

        {hasActiveFilters && (
          <div className="mt-2 flex @[640px]:hidden">
            <button
              type="button"
              onClick={clearFilters}
              className="flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-3 py-1.5 text-xs text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
            >
              <X className="h-3.5 w-3.5" /> {t("products.clearFilters")}
            </button>
          </div>
        )}
      </div>

      {isLoading ? (
        <div className="py-12 text-center text-sm text-slate-600 dark:text-slate-400">{t("products.loading")}</div>
      ) : products.length === 0 ? (
        isEmptyCatalog ? (
          <div
            data-testid="onboarding-card"
            className="mx-auto max-w-2xl space-y-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-6 shadow-xl"
          >
            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">{t("products.onboarding.welcome")}</h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                {t("products.onboarding.subtitle")}
              </p>
            </div>

            {starterError && (
              <div role="alert" className="rounded-lg border border-rose-200 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/15 px-3 py-2 text-xs text-rose-800 dark:text-rose-200">
                {starterError}
              </div>
            )}

            <div className="space-y-3">
              <div className="flex flex-col gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  {hasTaxonomySetup ? (
                    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-400" aria-label={t("products.onboarding.completedAria")} />
                  ) : (
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-50 dark:bg-indigo-600/20 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                      1
                    </span>
                  )}
                  <div>
                    <div className="text-sm font-medium text-slate-900 dark:text-white">{t("products.onboarding.setupTitle")}</div>
                    <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                      {hasTaxonomySetup ? (
                        <Trans
                          i18nKey="products.onboarding.setupReady"
                          values={{
                            locations: t("products.onboarding.locationCount", { count: locations.length }),
                            categories: t("products.onboarding.categoryCount", { count: categories.length }),
                          }}
                          components={{
                            locationsLink: <Link to="/locations" className="text-indigo-700 dark:text-indigo-300 hover:underline" />,
                            categoriesLink: <Link to="/categories" className="text-indigo-700 dark:text-indigo-300 hover:underline" />,
                          }}
                        />
                      ) : (
                        <Trans
                          i18nKey="products.onboarding.setupIntro"
                          components={{
                            locationsLink: <Link to="/locations" className="text-indigo-700 dark:text-indigo-300 hover:underline" />,
                            categoriesLink: <Link to="/categories" className="text-indigo-700 dark:text-indigo-300 hover:underline" />,
                          }}
                        />
                      )}
                    </p>
                  </div>
                </div>
                {!hasTaxonomySetup && (
                  <button
                    type="button"
                    disabled={seedingStarter}
                    onClick={() => void handleLoadStarterSetup()}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500 disabled:opacity-50"
                  >
                    {seedingStarter ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                    {seedingStarter ? t("products.onboarding.loadingStarter") : t("products.onboarding.loadStarter")}
                  </button>
                )}
              </div>

              {isAdmin && (
                <div
                  data-testid="onboarding-step-locale"
                  className="flex flex-col gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-start gap-3">
                    {hasTimezoneConfigured ? (
                      <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-400" aria-label={t("products.onboarding.completedAria")} />
                    ) : (
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-50 dark:bg-indigo-600/20 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                        2
                      </span>
                    )}
                    <div>
                      <div className="text-sm font-medium text-slate-900 dark:text-white">{t("products.onboarding.localeTitle")}</div>
                      <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                        <Trans
                          i18nKey={hasTimezoneConfigured ? "products.onboarding.localeReady" : "products.onboarding.localeIntro"}
                          values={{ timezone: effectiveTimezone, currency: effectiveCurrency }}
                          components={{
                            settingsLink: <Link to="/settings?tab=general" className="text-indigo-700 dark:text-indigo-300 hover:underline" />,
                          }}
                        />
                      </p>
                    </div>
                  </div>
                  {!hasTimezoneConfigured && (
                    <button
                      type="button"
                      disabled={savingLocale}
                      onClick={() => void handleConfirmLocale()}
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500 disabled:opacity-50"
                    >
                      {savingLocale && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      {browserTimezone && browserTimezone !== effectiveTimezone
                        ? t("products.onboarding.useTimezone", { timezone: browserTimezone })
                        : t("products.onboarding.confirmTimezone", { timezone: effectiveTimezone })}
                    </button>
                  )}
                </div>
              )}

              {isAdmin && !demoMode && (
                <div
                  data-testid="onboarding-step-ai"
                  className="flex flex-col gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-start gap-3">
                    {aiConfigured ? (
                      <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-400" aria-label={t("products.onboarding.completedAria")} />
                    ) : (
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-50 dark:bg-indigo-600/20 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                        3
                      </span>
                    )}
                    <div>
                      <div className="text-sm font-medium text-slate-900 dark:text-white">
                        {t("products.onboarding.aiTitle")}
                      </div>
                      <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                        {aiConfigured ? (
                          <Trans
                            i18nKey={
                              llmEnabled && receiptScanEnabled
                                ? "products.onboarding.aiBothEnabled"
                                : llmEnabled
                                  ? "products.onboarding.aiClassificationEnabled"
                                  : "products.onboarding.aiReceiptEnabled"
                            }
                            components={{
                              settingsLink: <Link to="/settings?tab=ai" className="text-indigo-700 dark:text-indigo-300 hover:underline" />,
                            }}
                          />
                        ) : (
                          t("products.onboarding.aiIntro")
                        )}
                      </p>
                    </div>
                  </div>
                  {!aiConfigured && (
                    <Link
                      to="/settings?tab=ai"
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
                    >
                      <Sparkles className="h-3.5 w-3.5" /> {t("products.onboarding.setupAi")}
                    </Link>
                  )}
                </div>
              )}

              <div className="flex flex-col gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-50 dark:bg-indigo-600/20 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                    {addItemStepNumber}
                  </span>
                  <div>
                    <div className="text-sm font-medium text-slate-900 dark:text-white">{t("products.onboarding.addItemTitle")}</div>
                    <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                      {t("products.onboarding.addItemDescription")}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openScanner("purchase")}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500"
                  >
                    <ScanBarcode className="h-3.5 w-3.5" /> {t("products.onboarding.scan")}
                  </button>
                  <Link
                    to="/products/new"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
                  >
                    <Plus className="h-3.5 w-3.5" /> {t("products.newProduct")}
                  </Link>
                </div>
              </div>
            </div>

            {isInsecureNonLocal && (
              <div
                data-testid="onboarding-https-warning"
                className="flex items-start gap-2.5 rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-3.5 py-3 text-xs text-amber-900 dark:text-amber-200"
              >
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-800 dark:text-amber-300" />
                <div>
                  <Trans
                    i18nKey="products.onboarding.httpsWarning"
                    components={{
                      lead: <span className="font-semibold" />,
                      guideLink: <Link to="/help/use/barcode-scanning" className="font-semibold underline hover:text-slate-900 dark:hover:text-white" />,
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 py-16 text-center text-sm text-slate-600 dark:text-slate-400">
            {t("products.emptyFiltered")}
          </div>
        )
      ) : (
        <div className="@container">
          {/* Single-column card list with selection checkboxes */}
          <div data-testid="products-card-list" className="grid grid-cols-1 gap-3 @[912px]:hidden">
            {products.map((p) => {
              const checked = activeSelectedIds.includes(p.id);
              return (
                <div
                  key={p.id}
                  onClick={(e) => handleCardClick(e, p.id)}
                  className={`group flex cursor-pointer flex-col justify-between rounded-2xl border p-4 transition ${checked
                      ? "border-indigo-400 bg-indigo-50/50 dark:border-indigo-500/60 dark:bg-indigo-500/10"
                      : "border-slate-200 bg-white hover:border-indigo-500/60 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900/70 dark:hover:bg-slate-900"
                    }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <Link
                        to={`/products/${p.id}`}
                        state={{ from: currentListUrl }}
                        onClick={() => {
                          saveMainScrollPosition(currentListUrl);
                          saveListSelection(currentListUrl, activeSelectedIds);
                        }}
                        className="font-semibold text-slate-900 group-hover:text-indigo-700 dark:text-white dark:group-hover:text-indigo-300"
                      >
                        {p.name}
                      </Link>
                      <label
                        onClick={(e) => e.stopPropagation()}
                        className="-m-2 inline-flex shrink-0 cursor-pointer items-center justify-center p-2"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          aria-label={t("products.selectProductAria", { name: p.name })}
                          onChange={() => toggleSelectProduct(p.id)}
                          className="h-5 w-5 shrink-0 cursor-pointer rounded border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-950"
                        />
                      </label>
                    </div>
                    {(() => {
                      const locSummary = summarizeLocationCounts(
                        p.location_counts,
                        p.next_location_name
                      );
                      if (locSummary.kind === "multiple") {
                        return (
                          <>
                            {p.category_name && (
                              <div className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                                <HierarchyPath name={p.category_name} />
                              </div>
                            )}
                            <LocationBreakdownList
                              summary={locSummary}
                              layout="stacked"
                              moreLabel={t("products.locationsMore", { count: locSummary.hiddenCount })}
                              className="mt-1.5 text-xs text-slate-600 dark:text-slate-400"
                            />
                          </>
                        );
                      }
                      const singleOrFallback =
                        locSummary.kind === "single" ? locSummary.label : locSummary.fallback;
                      return (
                        <div className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                          {p.category_name ? <HierarchyPath name={p.category_name} /> : null}
                          {singleOrFallback ? (
                            <>
                              {" "}&bull; <HierarchyPath name={singleOrFallback} />
                            </>
                          ) : null}
                        </div>
                      );
                    })()}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(() => {
                        const isPartial =
                          Boolean(p.track_partial_stock) &&
                          p.effective_stock_count != null &&
                          p.in_stock_count > 0;
                        const isZeroEst = isPartial && p.effective_stock_count === 0;
                        const formattedCount = isPartial
                          ? isZeroEst
                            ? "~0"
                            : new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 2 }).format(
                                p.effective_stock_count!
                              )
                          : String(p.in_stock_count);
                        const tooltip =
                          isPartial && p.effective_stock_count !== p.in_stock_count
                            ? t("products.partialStockUnitsTitle", { count: p.in_stock_count })
                            : undefined;
                        return (
                          <span
                            title={tooltip}
                            className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-slate-800 dark:bg-slate-800 dark:text-slate-200"
                          >
                            {isPartial
                              ? t("products.inStockCountFormatted", { count: formattedCount })
                              : t("products.inStockCount", { count: p.in_stock_count })}
                          </span>
                        );
                      })()}
                      {p.overdue && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-rose-50 dark:bg-rose-500/15 px-2 py-0.5 text-xs font-medium text-rose-700 dark:text-rose-300">
                          <AlertTriangle className="h-3 w-3" /> {t("products.badges.overdueWithDate", { date: p.next_due_on_date })}
                        </span>
                      )}
                      {!p.overdue && p.due_soon && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 dark:bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-800 dark:text-amber-300">
                          <Clock className="h-3 w-3" /> {t("products.badges.dueWithDate", { date: p.next_due_on_date })}
                        </span>
                      )}
                      {!p.overdue && !p.due_soon && p.next_due_on_date && (
                        <span className="text-xs text-slate-500">{t("products.badges.nextDueWithDate", { date: p.next_due_on_date })}</span>
                      )}
                      {p.on_shopping_list && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 dark:bg-indigo-500/15 px-2 py-0.5 text-xs font-medium text-indigo-700 dark:text-indigo-300">
                          <ShoppingCart className="h-3 w-3" />
                          {p.low_stock_amount
                            ? t("products.badges.needCount", { count: p.low_stock_amount })
                            : t("products.badges.shoppingList")}
                        </span>
                      )}
                    </div>
                    {quickActionsEnabled && p.in_stock_count > 0 && (
                      <div className="ml-auto flex shrink-0 items-center justify-end gap-1.5">
                        {(p.unopened_count ?? 0) > 0 && (
                          <button
                            type="button"
                            disabled={openingIds.includes(p.id) || consumingIds.includes(p.id)}
                            aria-label={t("products.quickOpenAria", { name: p.name })}
                            onClick={() => void handleQuickOpen(p)}
                            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-amber-400 hover:bg-amber-50 hover:text-amber-800 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-amber-500/60 dark:hover:bg-amber-500/20 dark:hover:text-amber-200"
                          >
                            <PackageOpen className="h-3 w-3" />
                            <span>{t("products.open")}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={consumingIds.includes(p.id) || openingIds.includes(p.id)}
                          aria-label={t("products.quickConsumeAria", { name: p.name })}
                          onClick={() => void handleQuickConsume(p)}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-amber-400 hover:bg-amber-50 hover:text-amber-800 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-amber-500/60 dark:hover:bg-amber-500/20 dark:hover:text-amber-200"
                        >
                          <Check className="h-3 w-3" />
                          <span>{t("products.consume")}</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop compact table view with selection checkboxes */}
          <div
            data-testid="products-table"
            className="hidden overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 @[912px]:block"
          >
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold uppercase text-slate-600 dark:text-slate-400">
                <tr>
                  <th className="w-10 whitespace-nowrap py-2.5 pl-4 pr-2 font-semibold">
                    <input
                      ref={selectAllRef}
                      type="checkbox"
                      aria-label={t("products.selectAllAria")}
                      checked={allSelected}
                      onChange={toggleSelectAll}
                      className="cursor-pointer rounded border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950"
                    />
                  </th>
                  <th
                    aria-sort={sort === "name" ? "ascending" : undefined}
                    className="py-2.5 pr-4 font-semibold"
                  >
                    <button
                      type="button"
                      onClick={() => setSort("name")}
                      className={`inline-flex items-center gap-1 font-semibold uppercase transition hover:text-slate-900 dark:hover:text-white ${sort === "name" ? "text-indigo-700 dark:text-indigo-300" : "text-slate-600 dark:text-slate-400"
                        }`}
                    >
                      <span>{t("products.table.product")}</span>
                      <ArrowUpDown className="h-3.5 w-3.5" />
                    </button>
                  </th>
                  <th
                    aria-sort={sort === "category" ? "ascending" : undefined}
                    className="py-2.5 pr-4 font-semibold"
                  >
                    <button
                      type="button"
                      onClick={() => setSort("category")}
                      className={`inline-flex items-center gap-1 font-semibold uppercase transition hover:text-slate-900 dark:hover:text-white ${sort === "category" ? "text-indigo-700 dark:text-indigo-300" : "text-slate-600 dark:text-slate-400"
                        }`}
                    >
                      <span>{t("products.table.category")}</span>
                      <ArrowUpDown className="h-3.5 w-3.5" />
                    </button>
                  </th>
                  <th
                    aria-sort={sort === "location" ? "ascending" : undefined}
                    className="py-2.5 pr-4 font-semibold"
                  >
                    <button
                      type="button"
                      onClick={() => setSort("location")}
                      className={`inline-flex items-center gap-1 font-semibold uppercase transition hover:text-slate-900 dark:hover:text-white ${sort === "location" ? "text-indigo-700 dark:text-indigo-300" : "text-slate-600 dark:text-slate-400"
                        }`}
                    >
                      <span>{t("products.table.location")}</span>
                      <ArrowUpDown className="h-3.5 w-3.5" />
                    </button>
                  </th>
                  <th
                    aria-sort={sort === "stock" ? "descending" : undefined}
                    className="w-px whitespace-nowrap py-2.5 pr-5 text-right font-semibold"
                  >
                    <button
                      type="button"
                      onClick={() => setSort("stock")}
                      className={`inline-flex items-center justify-end gap-1 font-semibold uppercase transition hover:text-slate-900 dark:hover:text-white ${sort === "stock" ? "text-indigo-700 dark:text-indigo-300" : "text-slate-600 dark:text-slate-400"
                        }`}
                    >
                      <span>{t("products.table.stock")}</span>
                      <ArrowUpDown className="h-3.5 w-3.5" />
                    </button>
                  </th>
                  <th
                    aria-sort={sort === "due_date" ? "ascending" : undefined}
                    className="w-px whitespace-nowrap py-2.5 pr-5 font-semibold"
                  >
                    <button
                      type="button"
                      onClick={() => setSort("due_date")}
                      className={`inline-flex items-center gap-1 font-semibold uppercase transition hover:text-slate-900 dark:hover:text-white ${sort === "due_date" ? "text-indigo-700 dark:text-indigo-300" : "text-slate-600 dark:text-slate-400"
                        }`}
                    >
                      <span>{t("products.table.nextDue")}</span>
                      <ArrowUpDown className="h-3.5 w-3.5" />
                    </button>
                  </th>
                  <th
                    aria-sort={sort === "shopping_list" ? "descending" : undefined}
                    className="w-px whitespace-nowrap py-2.5 pr-5 font-semibold"
                  >
                    <button
                      type="button"
                      onClick={() => setSort("shopping_list")}
                      className={`inline-flex items-center gap-1 font-semibold uppercase transition hover:text-slate-900 dark:hover:text-white ${sort === "shopping_list" ? "text-indigo-700 dark:text-indigo-300" : "text-slate-600 dark:text-slate-400"
                        }`}
                    >
                      <span>{t("products.table.shoppingList")}</span>
                      <ArrowUpDown className="h-3.5 w-3.5" />
                    </button>
                  </th>
                  {quickActionsEnabled && (
                    <th className="w-px whitespace-nowrap py-2.5 pr-4 text-right font-semibold">
                      <span className="sr-only">{t("common.actions")}</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
                {products.map((p) => {
                  const checked = activeSelectedIds.includes(p.id);
                  return (
                    <tr
                      key={p.id}
                      onClick={(e) => handleRowClick(e, p.id)}
                      className={`group cursor-pointer transition hover:bg-slate-50 dark:hover:bg-slate-800/50 ${checked ? "bg-indigo-50/70 dark:bg-indigo-500/10" : ""
                        }`}
                    >
                      <td
                        className="w-10 whitespace-nowrap py-2.5 pl-4 pr-2"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          aria-label={t("products.selectProductAria", { name: p.name })}
                          onChange={() => toggleSelectProduct(p.id)}
                          className="cursor-pointer rounded border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950"
                        />
                      </td>
                      <td className="py-2.5 pr-4 font-medium text-slate-900 dark:text-white">
                        <Link
                          to={`/products/${p.id}`}
                          state={{ from: currentListUrl }}
                          onClick={() => {
                            saveMainScrollPosition(currentListUrl);
                            saveListSelection(currentListUrl, activeSelectedIds);
                          }}
                          className="text-slate-900 dark:text-white transition group-hover:text-indigo-700 dark:group-hover:text-indigo-300"
                        >
                          {p.name}
                        </Link>
                      </td>
                      <td className="py-2.5 pr-4 text-slate-700 dark:text-slate-300">
                        {p.category_name ? <HierarchyPath name={p.category_name} /> : null}
                      </td>
                      <td className="py-2.5 pr-4 text-slate-700 dark:text-slate-300">
                        {(() => {
                          const locSummary = summarizeLocationCounts(
                            p.location_counts,
                            p.next_location_name
                          );
                          if (locSummary.kind === "empty") {
                            return locSummary.fallback ? (
                              <HierarchyPath name={locSummary.fallback} />
                            ) : (
                              <span className="text-slate-500">—</span>
                            );
                          }
                          if (locSummary.kind === "single") {
                            return <HierarchyPath name={locSummary.label} />;
                          }
                          return (
                            <LocationBreakdownList
                              summary={locSummary}
                              layout="stacked"
                              compact
                              moreLabel={t("products.locationsMore", { count: locSummary.hiddenCount })}
                            />
                          );
                        })()}
                      </td>
                      <td className="w-px whitespace-nowrap py-2.5 pr-5 text-right">
                        {(() => {
                          const isPartial =
                            Boolean(p.track_partial_stock) &&
                            p.effective_stock_count != null &&
                            p.in_stock_count > 0;
                          const isZeroEst = isPartial && p.effective_stock_count === 0;
                          const formattedCount = isPartial
                            ? isZeroEst
                              ? "~0"
                              : new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 2 }).format(
                                  p.effective_stock_count!
                                )
                            : String(p.in_stock_count);
                          const tooltip =
                            isPartial && p.effective_stock_count !== p.in_stock_count
                              ? t("products.partialStockUnitsTitle", { count: p.in_stock_count })
                              : undefined;
                          return (
                            <span
                              title={tooltip}
                              className="inline-block rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-slate-800 dark:text-slate-200"
                            >
                              {formattedCount}
                            </span>
                          );
                        })()}
                      </td>
                      <td className="w-px whitespace-nowrap py-2.5 pr-5">
                        {p.overdue ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-rose-50 dark:bg-rose-500/15 px-2 py-0.5 text-xs font-medium text-rose-700 dark:text-rose-300">
                            <AlertTriangle className="h-3 w-3" /> {t("products.badges.overdueWithDate", { date: p.next_due_on_date })}
                          </span>
                        ) : p.due_soon ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 dark:bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-800 dark:text-amber-300">
                            <Clock className="h-3 w-3" /> {t("products.badges.dueWithDate", { date: p.next_due_on_date })}
                          </span>
                        ) : p.next_due_on_date ? (
                          <span className="text-xs text-slate-600 dark:text-slate-400">{p.next_due_on_date}</span>
                        ) : (
                          <span className="text-slate-500">—</span>
                        )}
                      </td>
                      <td className="w-px whitespace-nowrap py-2.5 pr-5">
                        {p.on_shopping_list ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 dark:bg-indigo-500/15 px-2 py-0.5 text-xs font-medium text-indigo-700 dark:text-indigo-300">
                            <ShoppingCart className="h-3 w-3" />
                            {p.low_stock_amount
                              ? t("products.badges.needCount", { count: p.low_stock_amount })
                              : t("products.badges.shoppingList")}
                          </span>
                        ) : (
                          <span className="text-slate-500">—</span>
                        )}
                      </td>
                      {quickActionsEnabled && (
                        <td
                          className="whitespace-nowrap py-2.5 pr-4 text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {p.in_stock_count > 0 ? (
                            <div className="flex shrink-0 items-center justify-end gap-1.5">
                              {(p.unopened_count ?? 0) > 0 && (
                                <button
                                  type="button"
                                  disabled={openingIds.includes(p.id) || consumingIds.includes(p.id)}
                                  aria-label={t("products.quickOpenAria", { name: p.name })}
                                  onClick={() => void handleQuickOpen(p)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-amber-400 hover:bg-amber-50 hover:text-amber-800 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-amber-500/60 dark:hover:bg-amber-500/20 dark:hover:text-amber-200"
                                >
                                  <PackageOpen className="h-3 w-3" />
                                  <span>{t("products.open")}</span>
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={consumingIds.includes(p.id) || openingIds.includes(p.id)}
                                aria-label={t("products.quickConsumeAria", { name: p.name })}
                                onClick={() => void handleQuickConsume(p)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-amber-400 hover:bg-amber-50 hover:text-amber-800 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-amber-500/60 dark:hover:bg-amber-500/20 dark:hover:text-amber-200"
                              >
                                <Check className="h-3 w-3" />
                                <span>{t("products.consume")}</span>
                              </button>
                            </div>
                          ) : null}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ProductsBulkBar
        selectedCount={activeSelectedIds.length}
        totalVisibleCount={visibleItems.length}
        allSelected={allSelected}
        inStockSelectedCount={inStockSelectedCount}
        unopenedSelectedCount={unopenedSelectedCount}
        hasMultiStockSelected={hasMultiStockSelected}
        removableManualCount={removableManualCount}
        addableToListCount={addableToListCount}
        llmEnabled={llmEnabled}
        busyAction={effectiveBusyAction}
        onClearSelection={() => {
          setSelectedIds([]);
          clearListSelection(currentListUrl);
        }}
        onToggleSelectAll={toggleSelectAll}
        onOpen={() => void handleBulkOpen()}
        onConsume={() => void handleBulkConsume()}
        onConsumeAll={() => void handleBulkConsumeAll()}
        onMarkSpoiled={() => void handleBulkMarkSpoiled()}
        onMarkBought={() => void handleBulkMarkBought()}
        onAddToList={() => void handleBulkAddToShoppingList()}
        onRemoveFromList={() => void handleBulkRemoveFromList()}
        onEdit={() => setEditModalOpen(true)}
        onMerge={openMergeModal}
        onReclassify={() => void openReclassifyModal()}
        onDelete={() => void handleBulkDelete()}
      />

      {editModalOpen && activeSelectedProducts.length > 0 && (
        <ProductBulkEditModal
          products={activeSelectedProducts}
          categories={categories}
          locations={locations}
          printersEnabled={printersEnabled}
          onCreateCategory={handleCreateCategory}
          onCreateLocation={handleCreateLocation}
          onClose={() => setEditModalOpen(false)}
          onSaved={({ count }) => {
            setSelectedIds([]);
            clearListSelection(currentListUrl);
            showStatusToast(
              count === 1
                ? t("products.toasts.productUpdated")
                : t("products.toasts.productsUpdated", { count })
            );
          }}
        />
      )}

      {mergeModalOpen && activeSelectedProducts.length >= 2 && (
        <ModalBackdrop
          onClose={closeMergeModal}
          ariaLabel={t("products.merge.title")}
          className="flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-4">
              <div className="flex items-center gap-2">
                <GitMerge className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">{t("products.merge.title")}</h2>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => openHelpForScreen("dialog/merge-products")}
                  aria-label={t("products.merge.helpAria")}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-indigo-700 dark:text-indigo-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-indigo-800 dark:hover:text-indigo-200"
                >
                  <HelpCircle className="h-4 w-4" /> {t("products.merge.help")}
                </button>
                <button
                  type="button"
                  aria-label={t("products.merge.closeAria")}
                  disabled={merging}
                  onClick={closeMergeModal}
                  className="rounded-lg p-1 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white disabled:opacity-50"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="space-y-4 px-5 py-4">
              <p className="text-sm text-slate-700 dark:text-slate-300">
                {t("products.merge.description", { count: activeSelectedProducts.length - 1 })}
              </p>

              {mergeError && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-200 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/15 px-3.5 py-2.5 text-sm text-rose-800 dark:text-rose-200"
                >
                  {mergeError}
                </div>
              )}

              <div className="max-h-64 space-y-2 overflow-y-auto" role="radiogroup" aria-label={t("products.merge.destinationAria")}>
                {activeSelectedProducts.map((p) => {
                  const selected = mergeTargetId === p.id;
                  return (
                    <label
                      key={p.id}
                      className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 transition ${selected
                          ? "border-indigo-500 bg-indigo-50 dark:bg-indigo-500/15"
                          : "border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 hover:border-slate-300 dark:hover:border-slate-700"
                        }`}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <input
                          type="radio"
                          name="merge-destination"
                          value={p.id}
                          checked={selected}
                          disabled={merging}
                          onChange={() => setMergeTargetId(p.id)}
                          className="cursor-pointer accent-indigo-500"
                        />
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium text-slate-900 dark:text-white">{p.name}</div>
                          <div className="truncate text-xs text-slate-600 dark:text-slate-400">{p.category_name}</div>
                        </div>
                      </div>
                      <span className="shrink-0 rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                        {t("products.inStockCount", { count: p.in_stock_count })}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 dark:border-slate-800 px-5 py-3.5">
              <button
                type="button"
                disabled={merging}
                onClick={closeMergeModal}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-3.5 py-2 text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50"
              >
                {t("common.cancel")}
              </button>
              <button
                type="button"
                disabled={merging || !mergeTargetId}
                onClick={() => void handleConfirmMerge()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500 disabled:opacity-50"
              >
                <GitMerge className="h-4 w-4" />
                {merging ? t("products.merge.merging") : t("products.merge.confirm")}
              </button>
            </div>
          </div>
        </ModalBackdrop>
      )}

      {reclassifyModalOpen && (
        <ModalBackdrop
          onClose={closeReclassifyModal}
          ariaLabel={t("products.reclassify.title")}
          className="flex items-center justify-center p-4"
        >
          <div className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-4">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-amber-700 dark:text-amber-400" />
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">{t("products.reclassify.title")}</h2>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => openHelpForScreen("dialog/reclassify-products")}
                  aria-label={t("products.reclassify.helpAria")}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-indigo-700 dark:text-indigo-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-indigo-800 dark:hover:text-indigo-200"
                >
                  <HelpCircle className="h-4 w-4" /> {t("products.merge.help")}
                </button>
                <button
                  type="button"
                  aria-label={t("products.reclassify.closeAria")}
                  disabled={reclassifyApplying}
                  onClick={closeReclassifyModal}
                  className="rounded-lg p-1 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white disabled:opacity-50"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              <p className="text-sm text-slate-700 dark:text-slate-300">
                {t("products.reclassify.description")}
              </p>

              {reclassifyLoading && (
                <div
                  role="status"
                  className="flex items-center gap-2 rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-3.5 py-2.5 text-sm text-amber-900 dark:text-amber-200"
                >
                  <Loader2 className="h-4 w-4 animate-spin text-amber-700 dark:text-amber-400" />
                  <span>
                    {t("products.reclassify.classifyingProgress", {
                      done: reclassifyProgress.done,
                      total: reclassifyProgress.total,
                    })}
                  </span>
                </div>
              )}

              {reclassifyError && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-200 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/15 px-3.5 py-2.5 text-sm text-rose-800 dark:text-rose-200"
                >
                  {reclassifyError}
                </div>
              )}

              {reclassifyRows.length > 0 && (
                <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-xs font-semibold uppercase text-slate-600 dark:text-slate-400">
                      <tr>
                        <th className="w-10 py-2.5 pl-3 pr-2">{t("products.reclassify.colUse")}</th>
                        <th className="py-2.5 pr-3">{t("products.reclassify.colCurrentName")}</th>
                        <th className="py-2.5 pr-3">{t("products.reclassify.colNewName")}</th>
                        <th className="py-2.5 pr-3">{t("products.reclassify.colAction")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
                      {reclassifyRows.map((row) => {
                        const action = reclassifyPreview.actions.get(row.productId) || { kind: "excluded" };
                        return (
                          <tr key={row.productId} className={row.included ? "" : "opacity-60"}>
                            <td className="py-2.5 pl-3 pr-2">
                              <input
                                type="checkbox"
                                checked={row.included}
                                disabled={reclassifyApplying}
                                aria-label={t("products.reclassify.includeAria", { name: row.currentName })}
                                onChange={(e) => {
                                  const checked = e.target.checked;
                                  setReclassifyRows((prev) =>
                                    prev.map((r) =>
                                      r.productId === row.productId ? { ...r, included: checked } : r
                                    )
                                  );
                                }}
                                className="cursor-pointer rounded border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950"
                              />
                            </td>
                            <td className="py-2.5 pr-3 text-slate-700 dark:text-slate-300">
                              <div>{row.currentName}</div>
                              {row.error && (
                                <div className="text-xs text-amber-800 dark:text-amber-300">{row.error}</div>
                              )}
                            </td>
                            <td className="py-2.5 pr-3">
                              <input
                                type="text"
                                value={row.newName}
                                disabled={reclassifyApplying}
                                aria-label={t("products.reclassify.newNameAria", { name: row.currentName })}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setReclassifyRows((prev) =>
                                    prev.map((r) =>
                                      r.productId === row.productId
                                        ? { ...r, newName: val, included: true }
                                        : r
                                    )
                                  );
                                }}
                                className="w-full min-w-[180px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-sm text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
                              />
                            </td>
                            <td className="whitespace-nowrap py-2.5 pr-3 text-xs">
                              {action.kind === "rename" && (
                                <span className="inline-flex rounded-md bg-indigo-50 dark:bg-indigo-500/15 px-2 py-0.5 font-medium text-indigo-700 dark:text-indigo-300">
                                  {t("products.reclassify.actionRename")}
                                </span>
                              )}
                              {action.kind === "merge_existing" && (
                                <span className="inline-flex rounded-md bg-amber-50 dark:bg-amber-500/15 px-2 py-0.5 font-medium text-amber-900 dark:text-amber-200">
                                  {t("products.reclassify.actionMergeExisting", { name: action.targetName })}
                                </span>
                              )}
                              {action.kind === "merge_survivor" && (
                                <span className="inline-flex rounded-md bg-amber-50 dark:bg-amber-500/15 px-2 py-0.5 font-medium text-amber-900 dark:text-amber-200">
                                  {t("products.reclassify.actionMergeSurvivor", {
                                    prefix: action.renamed
                                      ? t("products.reclassify.actionRename")
                                      : t("products.reclassify.actionKeep"),
                                    count: action.mergeCount,
                                  })}
                                </span>
                              )}
                              {action.kind === "merge_batch" && (
                                <span className="inline-flex rounded-md bg-amber-50 dark:bg-amber-500/15 px-2 py-0.5 font-medium text-amber-900 dark:text-amber-200">
                                  {t("products.reclassify.actionMergeBatch", { name: action.targetName })}
                                </span>
                              )}
                              {action.kind === "no_change" && (
                                <span className="text-slate-600 dark:text-slate-400">{t("products.reclassify.actionNoChange")}</span>
                              )}
                              {action.kind === "excluded" && (
                                <span className="text-slate-500">{t("products.reclassify.actionExcluded")}</span>
                              )}
                              {action.kind === "invalid" && (
                                <span className="text-rose-700 dark:text-rose-300">{t("products.reclassify.actionInvalid")}</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 dark:border-slate-800 px-5 py-3.5">
              <div className="text-xs text-slate-600 dark:text-slate-400">
                {t("products.reclassify.renameCount", { count: reclassifyPreview.renameCount })},{" "}
                {t("products.reclassify.mergeCount", { count: reclassifyPreview.mergeCount })}
                {reclassifyRows.some((r) => Boolean(r.error)) && (
                  <span className="text-amber-800 dark:text-amber-300">
                    {", "}
                    {t("products.reclassify.failedCount", {
                      count: reclassifyRows.filter((r) => Boolean(r.error)).length,
                    })}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {!reclassifyLoading && reclassifyRows.some((r) => Boolean(r.error)) && (
                  <button
                    type="button"
                    disabled={reclassifyApplying}
                    onClick={() => void handleRetryFailedReclassify()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/15 px-3.5 py-2 text-sm font-medium text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-500/25 disabled:opacity-50"
                  >
                    <RotateCcw className="h-4 w-4" />
                    {t("products.reclassify.retryFailed")}
                  </button>
                )}
                <button
                  type="button"
                  disabled={reclassifyApplying}
                  onClick={closeReclassifyModal}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-3.5 py-2 text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50"
                >
                  {t("common.cancel")}
                </button>
                <button
                  type="button"
                  disabled={
                    reclassifyLoading ||
                    reclassifyApplying ||
                    reclassifyPreview.includedCount === 0 ||
                    reclassifyPreview.invalidCount > 0 ||
                    (reclassifyPreview.renameCount === 0 && reclassifyPreview.mergeCount === 0)
                  }
                  onClick={() => void handleConfirmReclassify()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
                >
                  <Sparkles className="h-4 w-4" />
                  {reclassifyApplying ? t("products.reclassify.applying") : t("products.reclassify.applyChanges")}
                </button>
              </div>
            </div>
          </div>
        </ModalBackdrop>
      )}

      {bulkConfirm?.kind === "delete" && (
        <ConfirmModal
          title={t("products.confirm.deleteTitle", { count: bulkConfirm.ids.length })}
          description={t("products.confirm.deleteDescription", { count: bulkConfirm.ids.length })}
          confirmLabel={t("products.confirm.deleteConfirm", { count: bulkConfirm.ids.length })}
          busy={bulkAction === "delete"}
          onCancel={() => setBulkConfirm(null)}
          onConfirm={() => void executeBulkDelete(bulkConfirm.ids)}
        />
      )}

      {bulkConfirm?.kind === "consume_all" && (
        <ConfirmModal
          title={t("products.confirm.consumeAllTitle")}
          description={
            bulkConfirm.targets.length === 1
              ? activeLocationLabel
                ? t("products.confirm.consumeAllSingleLocationDescription", {
                    count: bulkConfirm.totalUnits,
                    name: bulkConfirm.targets[0].name,
                    location: activeLocationLabel,
                  })
                : t("products.confirm.consumeAllSingleDescription", {
                    count: bulkConfirm.totalUnits,
                    name: bulkConfirm.targets[0].name,
                  })
              : activeLocationLabel
                ? t("products.confirm.consumeAllMultiLocationDescription", {
                    count: bulkConfirm.totalUnits,
                    productCount: bulkConfirm.targets.length,
                    location: activeLocationLabel,
                  })
                : t("products.confirm.consumeAllMultiDescription", {
                    count: bulkConfirm.totalUnits,
                    productCount: bulkConfirm.targets.length,
                  })
          }
          confirmLabel={t("products.confirm.consumeAllConfirm")}
          busyLabel={t("products.confirm.consumeAllBusy")}
          variant="primary"
          busy={bulkAction === "consume_all"}
          onCancel={() => setBulkConfirm(null)}
          onConfirm={() => void executeBulkConsumeAll(bulkConfirm.targets)}
        />
      )}

      {(bulkError || quickConsumeError || undoToast || statusToast) && (
        <div className="pointer-events-none fixed inset-x-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-md flex-col gap-2 nav:bottom-6">
          {(bulkError || quickConsumeError) && (
            <div
              role="alert"
              data-testid="products-error-toast"
              className="pointer-events-auto flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800 shadow-2xl dark:border-rose-500/40 dark:bg-rose-950/95 dark:text-rose-200"
            >
              <span>{bulkError || quickConsumeError}</span>
              <button
                type="button"
                aria-label={t("products.toasts.dismissErrorAria")}
                onClick={() => {
                  setBulkError(null);
                  setQuickConsumeError(null);
                }}
                className="rounded p-0.5 hover:bg-rose-200/60 dark:hover:bg-rose-900"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {undoToast && (
            <div
              role="status"
              data-testid="quick-consume-toast"
              className="pointer-events-auto flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white/95 px-4 py-2.5 text-xs text-slate-800 shadow-2xl backdrop-blur dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-100"
            >
              <span className="truncate font-medium">{undoToast.message}</span>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  disabled={undoToast.undoing}
                  onClick={() => void handleUndoConsume()}
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500 disabled:opacity-50"
                >
                  <RotateCcw className="h-3 w-3" />
                  {undoToast.undoing ? t("products.toasts.undoing") : t("products.toasts.undo")}
                </button>
                <button
                  type="button"
                  aria-label={t("products.toasts.dismissToastAria")}
                  onClick={dismissUndoToast}
                  className="rounded p-0.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {statusToast && (
            <div
              role="status"
              data-testid="bulk-status-toast"
              className="pointer-events-auto flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white/95 px-4 py-2.5 text-xs text-slate-800 shadow-2xl backdrop-blur dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-100"
            >
              <span className="truncate font-medium">{statusToast.message}</span>
              <div className="flex shrink-0 items-center gap-2">
                {statusToast.linkTo && statusToast.linkLabel && (
                  <Link
                    to={statusToast.linkTo}
                    onClick={dismissStatusToast}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-700"
                  >
                    {statusToast.linkLabel}
                  </Link>
                )}
                <button
                  type="button"
                  aria-label={t("products.toasts.dismissStatusAria")}
                  onClick={dismissStatusToast}
                  className="rounded p-0.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
