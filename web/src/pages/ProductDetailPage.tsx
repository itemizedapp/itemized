import React, { useEffect, useMemo, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, PackageOpen, PackageX, Pencil, Plus, Printer, RotateCcw, ScanBarcode, ShoppingCart, Trash2, X } from "lucide-react";
import {
  apiFetch,
  CategoryCustomField,
  CustomFieldsMap,
  fetchCategoryFields,
  invalidateInventoryQueries,
  Item,
  Location,
  openPDFForPrint,
  PriceHistory,
  PrintLabelResponse,
  Product,
  ProductDetailResponse,
  StoreLayout,
  useCurrencyCode,
  usePrintersEnabled,
  Variant,
} from "../api";
import { ActionMenu, ActionMenuGroup } from "../components/ActionMenu";
import { BarcodeScanModal } from "../components/BarcodeScanModal";
import { ConfirmModal } from "../components/ConfirmModal";
import { formatCustomFieldValue, SensitiveValueDisplay } from "../components/CustomFieldsInputs";
import { CustomFieldImageValue } from "../components/CustomFieldImageDisplay";
import { HierarchyPath } from "../components/HierarchyPath";
import { HierarchyCreateInput } from "../components/HierarchySelect";
import { ItemBulkBusyAction, ItemsBulkBar } from "../components/ItemsBulkBar";
import { formatMeasurement, measurementFromEntity, productDefaultUnitDraft } from "../components/MeasurementFields";
import { NumberInput } from "../components/NumberInput";
import { AddItemModal } from "../components/products/AddItemModal";
import { ItemEditModal } from "../components/products/ItemEditModal";
import { PartialStockControl } from "../components/products/PartialStockControl";
import { PriceHistorySection } from "../components/products/PriceHistorySection";
import { VariantModal } from "../components/products/VariantModal";
import { formatMinorUnits } from "../utils/currency";
import { localTodayISO } from "../utils/dueDate";

const LABEL_MODE_KEYS: Record<string, "productForm.labelModes.per_item" | "productForm.labelModes.single" | "productForm.labelModes.none"> = {
  per_item: "productForm.labelModes.per_item",
  single: "productForm.labelModes.single",
  none: "productForm.labelModes.none",
};

type ProductDetailConfirm =
  | { kind: "delete_product" }
  | { kind: "delete_item"; itemId: number }
  | { kind: "bulk_delete_items"; itemIds: number[] }
  | null;

function formatItemMeasurement(it: {
  volume_value?: number | null;
  volume_unit?: string | null;
  weight_value?: number | null;
  weight_unit?: string | null;
  length_value?: number | null;
  length_unit?: string | null;
  count_value?: number | null;
  count_unit?: string | null;
}): string | null {
  return formatMeasurement({
    volume_value: it.volume_value ?? null,
    volume_unit: it.volume_unit ?? null,
    weight_value: it.weight_value ?? null,
    weight_unit: it.weight_unit ?? null,
    length_value: it.length_value ?? null,
    length_unit: it.length_unit ?? null,
    count_value: it.count_value ?? null,
    count_unit: it.count_unit ?? null,
  });
}

export const ProductDetailPage: React.FC = () => {
  const { t } = useTranslation();
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const printersEnabled = usePrintersEnabled();
  const currencyCode = useCurrencyCode();
  const backTo = (location.state as { from?: string } | null)?.from || "/";
  const backLabel = backTo.startsWith("/search")
    ? t("productDetail.backToSearch")
    : backTo.startsWith("/locations/")
      ? t("productDetail.backToLocation")
      : t("productDetail.backToInventory");

  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [bulkBusyAction, setBulkBusyAction] = useState<ItemBulkBusyAction>(null);
  const [confirmState, setConfirmState] = useState<ProductDetailConfirm>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [consumedHistoryOpen, setConsumedHistoryOpen] = useState(false);
  const [addItemModalOpen, setAddItemModalOpen] = useState(false);
  const [editingItems, setEditingItems] = useState<Item[] | null>(null);
  const [variantModalTarget, setVariantModalTarget] = useState<null | { variant: Variant | null }>(null);
  const [revealedDetail, setRevealedDetail] = useState<ProductDetailResponse | null>(null);
  const [revealingSensitive, setRevealingSensitive] = useState(false);

  const [createdLocations, setCreatedLocations] = useState<Location[]>([]);
  const [createdStores, setCreatedStores] = useState<StoreLayout[]>([]);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusToast, setStatusToast] = useState<string | null>(() =>
    searchParams.get("notice") === "item_already_consumed"
      ? t("productDetail.alreadyConsumedNotice")
      : null
  );
  const [undoToast, setUndoToast] = useState<{
    itemIds: number[];
    message: string;
    undoing?: boolean;
    patchBody?: Record<string, unknown>;
  } | null>(null);
  const [updatingPartialIds, setUpdatingPartialIds] = useState<number[]>([]);
  const statusTimerRef = useRef<number | null>(null);
  const undoTimerRef = useRef<number | null>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);

  // Per-variant Add Barcode draft state
  const [barcodeDrafts, setBarcodeDrafts] = useState<Record<number, { barcode: string; qty: number }>>({});
  const [expandedBarcodeVariantIds, setExpandedBarcodeVariantIds] = useState<Record<number, boolean>>({});
  const [scanModalVariantId, setScanModalVariantId] = useState<number | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["product", id],
    queryFn: () => apiFetch<ProductDetailResponse>(`/api/products/${id}`),
  });
  const { data: locData } = useQuery({
    queryKey: ["locations"],
    queryFn: () => apiFetch<{ locations: Location[] }>("/api/locations"),
  });
  const { data: storesData } = useQuery({
    queryKey: ["store-layouts"],
    queryFn: () => apiFetch<{ store_layouts: StoreLayout[] }>("/api/store-layouts"),
  });
  const needsCategoryFieldsFallback = Boolean(
    data?.product?.category_id && data.category_custom_fields === undefined
  );
  const { data: fallbackCatFields } = useQuery({
    queryKey: ["category-fields", data?.product?.category_id],
    queryFn: () => fetchCategoryFields(data!.product.category_id),
    enabled: needsCategoryFieldsFallback,
  });

  useEffect(() => {
    setRevealedDetail(null);
  }, [id]);

  const locations = useMemo(() => {
    const map = new Map<number, Location>();
    for (const l of locData?.locations || []) map.set(l.id, l);
    for (const l of createdLocations) if (!map.has(l.id)) map.set(l.id, l);
    return Array.from(map.values());
  }, [locData?.locations, createdLocations]);

  const stores = useMemo(() => {
    const map = new Map<number, StoreLayout>();
    for (const s of storesData?.store_layouts || []) map.set(s.id, s);
    for (const s of createdStores) if (!map.has(s.id)) map.set(s.id, s);
    return Array.from(map.values());
  }, [storesData?.store_layouts, createdStores]);

  const items = data?.items ?? [];
  const recentConsumed = data?.recent_consumed ?? [];
  const rawItemParam = searchParams.get("item");
  const highlightedItemId = useMemo(() => {
    if (!rawItemParam || !/^\d+$/.test(rawItemParam)) return null;
    const parsed = Number(rawItemParam);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
  }, [rawItemParam]);
  const isHighlightedInStock =
    highlightedItemId !== null && items.some((it) => it.id === highlightedItemId);
  const isHighlightedConsumed =
    highlightedItemId !== null &&
    !isHighlightedInStock &&
    recentConsumed.some((it) => it.id === highlightedItemId);
  const autoExpandedHighlightKeyRef = useRef<string | null>(null);
  const scrolledHighlightKeyRef = useRef<string | null>(null);

  const itemIdSet = useMemo(() => new Set(items.map((it) => it.id)), [items]);
  const activeSelectedIds = useMemo(
    () => selectedIds.filter((itemId) => itemIdSet.has(itemId)),
    [selectedIds, itemIdSet]
  );
  const activeSelectedItems = useMemo(
    () => items.filter((it) => activeSelectedIds.includes(it.id)),
    [items, activeSelectedIds]
  );
  const allSelected = items.length > 0 && activeSelectedIds.length === items.length;
  const someSelected = activeSelectedIds.length > 0 && !allSelected;
  const hasUnopenedSelected = activeSelectedItems.some((it) => !it.opened_on_date);

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someSelected;
    }
  }, [someSelected, items.length]);

  useEffect(() => {
    if (!id || highlightedItemId === null || !isHighlightedConsumed) return;
    const key = `${id}:${highlightedItemId}`;
    if (autoExpandedHighlightKeyRef.current === key) return;
    autoExpandedHighlightKeyRef.current = key;
    setConsumedHistoryOpen(true);
  }, [id, highlightedItemId, isHighlightedConsumed]);

  useEffect(() => {
    if (!id || highlightedItemId === null) return;
    const ready = isHighlightedInStock || (isHighlightedConsumed && consumedHistoryOpen);
    if (!ready) return;
    const key = `${id}:${highlightedItemId}`;
    if (scrolledHighlightKeyRef.current === key) return;
    const selectors = isHighlightedInStock
      ? [
          `[data-testid="item-desktop-row-${highlightedItemId}"]`,
          `[data-testid="item-mobile-card-${highlightedItemId}"]`,
        ]
      : [`[data-testid="consumed-history-item-${highlightedItemId}"]`];
    const candidates: HTMLElement[] = [];
    for (const sel of selectors) {
      const el = document.querySelector<HTMLElement>(sel);
      if (el) candidates.push(el);
    }
    if (candidates.length === 0) return;
    const target = candidates.find((el) => el.offsetParent !== null) ?? candidates[0];
    scrolledHighlightKeyRef.current = key;
    target.scrollIntoView?.({ behavior: "smooth", block: "center" });
  }, [id, highlightedItemId, isHighlightedInStock, isHighlightedConsumed, consumedHistoryOpen]);

  useEffect(() => {
    if (searchParams.get("notice") === "item_already_consumed") {
      if (statusTimerRef.current) window.clearTimeout(statusTimerRef.current);
      statusTimerRef.current = window.setTimeout(() => {
        setStatusToast(null);
        statusTimerRef.current = null;
      }, 8000);
    }
    return () => {
      if (statusTimerRef.current) window.clearTimeout(statusTimerRef.current);
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    };
  }, [searchParams]);

  const dismissStatusToast = () => {
    if (statusTimerRef.current) {
      window.clearTimeout(statusTimerRef.current);
      statusTimerRef.current = null;
    }
    setStatusToast(null);
  };

  const dismissUndoToast = () => {
    if (undoTimerRef.current) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setUndoToast(null);
  };

  const showStatusToast = (message: string) => {
    dismissUndoToast();
    if (statusTimerRef.current) {
      window.clearTimeout(statusTimerRef.current);
    }
    setStatusToast(message);
    statusTimerRef.current = window.setTimeout(() => {
      setStatusToast(null);
      statusTimerRef.current = null;
    }, 8000);
  };

  const showUndoToast = (itemIds: number[], message: string, patchBody?: Record<string, unknown>) => {
    dismissStatusToast();
    if (undoTimerRef.current) {
      window.clearTimeout(undoTimerRef.current);
    }
    setUndoToast({ itemIds, message, patchBody });
    undoTimerRef.current = window.setTimeout(() => {
      setUndoToast(null);
      undoTimerRef.current = null;
    }, 8000);
  };

  const refresh = () => {
    setRevealedDetail(null);
    invalidateInventoryQueries(qc);
  };

  const handleRevealSensitive = async () => {
    if (!id || revealingSensitive) return;
    setRevealingSensitive(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<ProductDetailResponse>(`/api/products/${id}?include_sensitive=true`);
      setRevealedDetail(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("productDetail.revealSensitiveError"));
    } finally {
      setRevealingSensitive(false);
    }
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
    setCreatedLocations((prev) => [...prev, res.location]);
    void qc.invalidateQueries({ queryKey: ["locations"] });
    return res.location;
  };

  if (isLoading || !data) {
    return <div className="py-12 text-center text-sm text-slate-600 dark:text-slate-400">{t("productDetail.loading")}</div>;
  }

  const { product, variants } = data;
  const priceHistory: PriceHistory = data.price_history ?? {
    last_purchase: null,
    lowest_price: null,
    entries: [],
  };
  const allCategoryFields: CategoryCustomField[] =
    data.category_custom_fields ?? fallbackCatFields?.fields ?? [];
  const productCustomFields = allCategoryFields.filter((f) => f.scope === "product");
  const itemCustomFields = allCategoryFields.filter((f) => f.scope === "item");
  const revealedProductCF: CustomFieldsMap | undefined = revealedDetail?.product?.custom_fields;
  const revealedVariantCFById = new Map<number, CustomFieldsMap>(
    (revealedDetail?.variants ?? []).map((v) => [v.id, v.custom_fields ?? {}])
  );
  const revealedItemCFById = new Map<number, CustomFieldsMap>(
    [...(revealedDetail?.items ?? []), ...(revealedDetail?.recent_consumed ?? [])].map((it) => [
      it.id,
      it.custom_fields ?? {},
    ])
  );

  const renderFieldEntries = (
    fields: CategoryCustomField[],
    values: CustomFieldsMap | undefined,
    sensitiveSet: string[] | undefined,
    revealedValues: CustomFieldsMap | undefined,
    testPrefix: string
  ) => {
    const entries = fields.filter((f) => {
      if (f.sensitive) {
        return Boolean(sensitiveSet?.includes(f.key)) || revealedValues?.[f.key] !== undefined;
      }
      return values?.[f.key] !== undefined;
    });
    if (entries.length === 0) return null;
    return (
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs" data-testid={testPrefix}>
        {entries.map((f) => {
          const isSens = f.sensitive;
          const plainVal = isSens ? revealedValues?.[f.key] : values?.[f.key];
          return (
            <span key={f.key} className="inline-flex flex-wrap items-center gap-1">
              <span className="text-slate-500 dark:text-slate-400">{f.name}:</span>
              {f.field_type === "image" ? (
                <CustomFieldImageValue
                  field={f}
                  value={typeof plainVal === "string" ? plainVal : undefined}
                  revealed={isSens ? revealedValues !== undefined : true}
                  revealing={revealingSensitive}
                  onReveal={() => void handleRevealSensitive()}
                  onHide={() => setRevealedDetail(null)}
                  testIdPrefix={`${testPrefix}-${f.key}`}
                  thumbnailClassName="h-12 w-12"
                />
              ) : isSens ? (
                <SensitiveValueDisplay
                  label={f.name}
                  value={plainVal}
                  fieldType={f.field_type}
                  revealed={revealedValues !== undefined}
                  revealing={revealingSensitive}
                  onReveal={() => void handleRevealSensitive()}
                  onHide={() => setRevealedDetail(null)}
                  testIdPrefix={`${testPrefix}-${f.key}`}
                />
              ) : (
                <span className="font-medium text-slate-800 dark:text-slate-100">
                  {formatCustomFieldValue(f, plainVal)}
                </span>
              )}
            </span>
          );
        })}
      </div>
    );
  };

  const getDraft = (vid: number) => barcodeDrafts[vid] || { barcode: "", qty: 1 };
  const setDraft = (vid: number, patch: Partial<{ barcode: string; qty: number }>) => {
    setBarcodeDrafts((prev) => ({
      ...prev,
      [vid]: { ...(prev[vid] || { barcode: "", qty: 1 }), ...patch },
    }));
  };

  const toggleItemSelection = (itemId: number) => {
    setSelectedIds((prev) => {
      const pruned = prev.filter((x) => itemIdSet.has(x));
      return pruned.includes(itemId) ? pruned.filter((x) => x !== itemId) : [...pruned, itemId];
    });
  };

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(items.map((it) => it.id));
    }
  };

  const handleUndoConsume = async () => {
    if (!undoToast || undoToast.undoing) return;
    const itemIds = undoToast.itemIds;
    const body = undoToast.patchBody ?? { consumed_on_date: null };
    setUndoToast((prev) => (prev ? { ...prev, undoing: true } : null));
    setErrorMsg(null);
    try {
      const results = await Promise.allSettled(
        itemIds.map((itemId) =>
          apiFetch(`/api/items/${itemId}`, {
            method: "PATCH",
            body: JSON.stringify(body),
          })
        )
      );
      refresh();
      const failed = results.filter((r) => r.status === "rejected");
      if (failed.length > 0) {
        const firstErr = failed[0] as PromiseRejectedResult;
        setUndoToast((prev) => (prev ? { ...prev, undoing: false } : null));
        setErrorMsg(
          firstErr.reason instanceof Error ? firstErr.reason.message : t("productDetail.toasts.undoError")
        );
      } else {
        dismissUndoToast();
      }
    } catch (err) {
      setUndoToast((prev) => (prev ? { ...prev, undoing: false } : null));
      setErrorMsg(err instanceof Error ? err.message : t("productDetail.toasts.undoError"));
    }
  };

  const handleSingleConsume = async (itemId: number) => {
    setErrorMsg(null);
    try {
      await apiFetch(`/api/items/${itemId}/consume`, { method: "POST" });
      setSelectedIds((prev) => prev.filter((x) => x !== itemId));
      refresh();
      showUndoToast([itemId], t("productDetail.toasts.consumedSingle", { name: product.name }));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("productDetail.toasts.consumeError"));
    }
  };

  const handleOpenItem = async (itemId: number) => {
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ pdf_urls?: string[] }>(`/api/items/${itemId}/open`, { method: "POST" });
      for (const pdfUrl of res.pdf_urls || []) {
        await openPDFForPrint(pdfUrl);
      }
      refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("productDetail.toasts.openError"));
    }
  };

  const handleUpdateRemainingPercent = async (item: Item, percent: number) => {
    setErrorMsg(null);
    setUpdatingPartialIds((prev) => (prev.includes(item.id) ? prev : [...prev, item.id]));
    const wasUnopened = !item.opened_on_date;
    try {
      const res = await apiFetch<{ item: Item; pdf_urls?: string[]; print_warnings?: string[] }>(
        `/api/items/${item.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({ remaining_percent: percent }),
        }
      );
      for (const pdfUrl of res.pdf_urls || []) {
        await openPDFForPrint(pdfUrl);
      }
      refresh();
      showUndoToast(
        [item.id],
        wasUnopened
          ? t("partialStock.openedAndSetToast", { percent })
          : t("partialStock.updatedToast", { percent }),
        {
          opened_on_date: item.opened_on_date ?? null,
          due_on_date: item.due_on_date ?? null,
          remaining_percent: item.remaining_percent ?? null,
          remaining_updated_at: item.remaining_updated_at ?? null,
        }
      );
      if (res.print_warnings?.length) {
        setErrorMsg(t("productDetail.printWarning", { warnings: res.print_warnings.join("; ") }));
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("partialStock.updateError"));
    } finally {
      setUpdatingPartialIds((prev) => prev.filter((x) => x !== item.id));
    }
  };

  const handlePrintItemLabel = async (it: Item) => {
    setErrorMsg(null);
    try {
      const res = await apiFetch<PrintLabelResponse>(`/api/items/${it.id}/print-label`, { method: "POST" });
      for (const pdfUrl of res.pdf_urls || []) {
        await openPDFForPrint(pdfUrl);
      }
      showStatusToast(
        res.print_warnings?.length
          ? t("productDetail.printWarning", { warnings: res.print_warnings.join("; ") })
          : t("productDetail.toasts.printedItemLabel", { id: it.id })
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("productDetail.toasts.printItemLabelError"));
    }
  };

  const handleSingleMarkSpoiled = async (itemId: number) => {
    setErrorMsg(null);
    try {
      await apiFetch("/api/items/bulk", {
        method: "POST",
        body: JSON.stringify({
          action: "consume",
          item_ids: [itemId],
          reason: "spoiled",
        }),
      });
      setSelectedIds((prev) => prev.filter((x) => x !== itemId));
      refresh();
      showUndoToast([itemId], t("productDetail.toasts.markedSpoiledSingle", { name: product.name }));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("productDetail.toasts.markSpoiledError"));
    }
  };

  const handleSingleDelete = (itemId: number) => {
    setConfirmError(null);
    setConfirmState({ kind: "delete_item", itemId });
  };

  const executeSingleDelete = async (itemId: number) => {
    setConfirmBusy(true);
    setConfirmError(null);
    setErrorMsg(null);
    try {
      await apiFetch(`/api/items/${itemId}`, { method: "DELETE" });
      setSelectedIds((prev) => prev.filter((x) => x !== itemId));
      setConfirmState(null);
      refresh();
      showStatusToast(t("productDetail.toasts.deletedSingle"));
    } catch (err) {
      setConfirmError(err instanceof Error ? err.message : t("productDetail.toasts.deleteItemError"));
    } finally {
      setConfirmBusy(false);
    }
  };

  const executeDeleteProduct = async () => {
    setConfirmBusy(true);
    setConfirmError(null);
    try {
      await apiFetch(`/api/products/${product.id}`, { method: "DELETE" });
      qc.removeQueries({ queryKey: ["product", id] });
      invalidateInventoryQueries(qc);
      setConfirmState(null);
      navigate("/");
    } catch (err) {
      setConfirmError(err instanceof Error ? err.message : t("productDetail.deleteProductError"));
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleRestoreConsumed = async (item: Item) => {
    setErrorMsg(null);
    try {
      await apiFetch(`/api/items/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify({ consumed_on_date: null }),
      });
      refresh();
      showStatusToast(t("productDetail.restoredToast", { name: item.product_name || product.name }));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("productDetail.restoreError"));
    }
  };

  const runBulk = async (action: "consume" | "open" | "print_label", reason?: "used" | "spoiled") => {
    if (activeSelectedIds.length === 0 || bulkBusyAction !== null) return;
    const targetIds = [...activeSelectedIds];
    setErrorMsg(null);
    setBulkBusyAction(action);
    try {
      const res = await apiFetch<PrintLabelResponse>("/api/items/bulk", {
        method: "POST",
        body: JSON.stringify({
          action,
          item_ids: targetIds,
          ...(action === "consume" ? { reason: reason ?? "used" } : {}),
        }),
      });
      for (const pdfUrl of res.pdf_urls || []) {
        await openPDFForPrint(pdfUrl);
      }
      setSelectedIds([]);
      refresh();
      if (action === "consume") {
        const spoiled = reason === "spoiled";
        showUndoToast(
          targetIds,
          targetIds.length === 1
            ? spoiled
              ? t("productDetail.toasts.markedSpoiledSingle", { name: product.name })
              : t("productDetail.toasts.consumedSingle", { name: product.name })
            : spoiled
              ? t("productDetail.toasts.markedSpoiledMany", { count: targetIds.length })
              : t("productDetail.toasts.consumedMany", { count: targetIds.length })
        );
      } else {
        showStatusToast(
          res.print_warnings?.length
            ? t("productDetail.printWarning", { warnings: res.print_warnings.join("; ") })
            : t("productDetail.toasts.appliedAction", { action, count: targetIds.length })
        );
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : t("productDetail.toasts.bulkActionError", { action })
      );
    } finally {
      setBulkBusyAction(null);
    }
  };

  const handleBulkDelete = () => {
    const idsToDelete = [...activeSelectedIds];
    if (idsToDelete.length === 0 || bulkBusyAction !== null) return;
    setConfirmError(null);
    setConfirmState({ kind: "bulk_delete_items", itemIds: idsToDelete });
  };

  const executeBulkDelete = async (idsToDelete: number[]) => {
    const count = idsToDelete.length;
    setErrorMsg(null);
    setConfirmBusy(true);
    setBulkBusyAction("delete");
    try {
      const results = await Promise.allSettled(
        idsToDelete.map((itemId) => apiFetch(`/api/items/${itemId}`, { method: "DELETE" }))
      );
      const failedIds: number[] = [];
      results.forEach((res, idx) => {
        if (res.status === "rejected") {
          failedIds.push(idsToDelete[idx]);
        }
      });
      setSelectedIds(failedIds);
      refresh();
      if (failedIds.length > 0) {
        setErrorMsg(
          t("productDetail.toasts.bulkDeleteError", {
            failed: failedIds.length,
            total: idsToDelete.length,
          })
        );
      } else {
        showStatusToast(
          count === 1
            ? t("productDetail.toasts.deletedSingle")
            : t("productDetail.toasts.deletedMany", { count })
        );
      }
    } finally {
      setBulkBusyAction(null);
      setConfirmBusy(false);
      setConfirmState(null);
    }
  };

  const handleDeleteVariant = async (variantId: number) => {
    setErrorMsg(null);
    try {
      await apiFetch(`/api/variants/${variantId}`, { method: "DELETE" });
      showStatusToast(t("variants.deleted"));
      refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("variants.deleteError"));
    }
  };

  const handleAddBarcode = async (e: React.FormEvent, variantId: number) => {
    e.preventDefault();
    const draft = getDraft(variantId);
    if (!draft.barcode.trim()) return;
    setErrorMsg(null);
    try {
      await apiFetch(`/api/variants/${variantId}/barcodes`, {
        method: "POST",
        body: JSON.stringify({
          barcode: draft.barcode.trim(),
          default_quantity: draft.qty > 0 ? draft.qty : 1,
        }),
      });
      setDraft(variantId, { barcode: "", qty: 1 });
      showStatusToast(t("variants.barcodeAdded"));
      refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("variants.barcodeAddError"));
    }
  };

  const handleDeleteBarcode = async (barcodeId: number) => {
    setErrorMsg(null);
    try {
      await apiFetch(`/api/barcodes/${barcodeId}`, { method: "DELETE" });
      showStatusToast(t("variants.barcodeRemoved"));
      refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("variants.barcodeDeleteError"));
    }
  };

  const buildItemActionGroups = (it: Item): ActionMenuGroup[] => [
    {
      key: "stock",
      items: [
        ...(!it.opened_on_date
          ? [
              {
                key: "open",
                label: t("items.open"),
                icon: PackageOpen,
                onClick: () => void handleOpenItem(it.id),
              },
            ]
          : []),
        {
          key: "edit",
          label: t("common.edit"),
          icon: Pencil,
          onClick: () => setEditingItems([it]),
        },
        {
          key: "mark_spoiled",
          label: t("items.markSpoiled"),
          icon: PackageX,
          onClick: () => void handleSingleMarkSpoiled(it.id),
        },
      ],
    },
    {
      key: "labels",
      items: printersEnabled
        ? [
            {
              key: "print_label",
              label: t("items.printLabel"),
              icon: Printer,
              onClick: () => void handlePrintItemLabel(it),
            },
          ]
        : [],
    },
    {
      key: "destructive",
      items: [
        {
          key: "delete",
          label: t("items.deleteItem"),
          icon: Trash2,
          destructive: true,
          onClick: () => void handleSingleDelete(it.id),
        },
      ],
    },
  ];

  const quietConsumeButtonClass =
    "inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-amber-400 hover:bg-amber-50 hover:text-amber-800 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-amber-500/60 dark:hover:bg-amber-500/20 dark:hover:text-amber-200";
  const dueStatusClass = (overdue: boolean) =>
    overdue
      ? "inline-flex items-center rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
      : "text-xs font-medium text-slate-900 dark:text-slate-100";
  const mobileDueBadgeClass = (overdue: boolean) =>
    overdue
      ? "inline-flex items-center rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
      : "inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300";
  const openedBadgeClass =
    "inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-200";

  return (
    <div className="space-y-5">
      {/* Responsive Header: right-aligned actions stay on the same line when space permits, wrapping right-aligned when constrained */}
      <div
        data-testid="product-detail-header"
        className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 sm:flex-nowrap sm:items-center"
      >
        <div className="flex min-w-0 max-w-full items-start gap-3">
          <Link to={backTo} aria-label={backLabel} className="mt-0.5 shrink-0 rounded-lg border border-slate-200 dark:border-slate-800 p-2 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800">
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="min-w-0">
            <h2 className="break-words text-lg font-bold text-slate-900 dark:text-white sm:text-xl">{product.name}</h2>
            {product.category_name && (
              <p className="break-words text-xs text-slate-600 dark:text-slate-400">
                <HierarchyPath name={product.category_name} />
              </p>
            )}
          </div>
        </div>
        <div
          data-testid="product-detail-header-actions"
          className="ml-auto flex shrink-0 items-center justify-end gap-1.5 sm:gap-2"
        >
          <button
            type="button"
            aria-label={product.manually_added_to_shopping_list ? t("productDetail.removeFromList") : t("productDetail.addToList")}
            title={product.manually_added_to_shopping_list ? t("productDetail.removeFromList") : t("productDetail.addToList")}
            onClick={async () => {
              await apiFetch(`/api/products/${product.id}/toggle-shopping-list`, { method: "POST" });
              refresh();
            }}
            className={`flex items-center gap-1.5 rounded-lg border p-2 text-xs font-medium sm:px-3 sm:py-2 ${
              product.manually_added_to_shopping_list
                ? "border-amber-300 dark:border-amber-500/50 bg-amber-100 dark:bg-amber-500/20 text-amber-900 dark:text-amber-200"
                : "border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
            }`}
          >
            <ShoppingCart className="h-4 w-4 shrink-0" />
            <span className="hidden sm:inline">{product.manually_added_to_shopping_list ? t("productDetail.onListShort") : t("productDetail.addToListShort")}</span>
          </button>
          <Link
            to={`/products/${product.id}/edit`}
            state={{ from: backTo }}
            aria-label={t("productDetail.editProduct")}
            title={t("productDetail.editProduct")}
            className="flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 sm:px-3 sm:py-2"
          >
            <Pencil className="h-4 w-4 shrink-0" />
            <span className="hidden sm:inline">{t("common.edit")}</span>
          </Link>
          <ActionMenu
            triggerAriaLabel={t("productDetail.productActions")}
            sheetTitle={t("productDetail.productActions")}
            menuAriaLabel={t("productDetail.productActions")}
            triggerClassName="inline-flex items-center justify-center rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 p-2 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
            groups={[
              {
                key: "labels",
                items: printersEnabled
                  ? [
                      {
                        key: "print_label",
                        label: t("productDetail.printLabel"),
                        icon: Printer,
                        onClick: async () => {
                          const res = await apiFetch<PrintLabelResponse>(`/api/products/${product.id}/print-label`, { method: "POST" });
                          for (const pdfUrl of res.pdf_urls || []) {
                            await openPDFForPrint(pdfUrl);
                          }
                          showStatusToast(
                            res.print_warnings?.length
                              ? t("productDetail.printWarning", { warnings: res.print_warnings.join("; ") })
                              : t("productDetail.labelSent")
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
                    key: "delete_product",
                    label: t("productDetail.deleteProduct"),
                    icon: Trash2,
                    destructive: true,
                    onClick: () => {
                      setConfirmError(null);
                      setConfirmState({ kind: "delete_product" });
                    },
                  },
                ],
              },
            ]}
          />
        </div>
      </div>

      {/* Metadata Summary */}
      {(() => {
        const showDueDate = !product.disable_due_date;
        const productMeas = formatMeasurement(product);
        const productDefaultUnit =
          !productMeas && product.use_item_measurements
            ? productDefaultUnitDraft(product).unit
            : "";
        const tileCount =
          2 +
          (showDueDate ? 1 : 0) +
          (printersEnabled ? 1 : 0) +
          (productMeas || productDefaultUnit ? 1 : 0);
        const gridCols =
          tileCount === 5
            ? "sm:grid-cols-5"
            : tileCount === 4
              ? "sm:grid-cols-4"
              : tileCount === 3
                ? "sm:grid-cols-3"
                : "sm:grid-cols-2";
        const populatedProductFields = productCustomFields.filter((f) => {
          if (f.sensitive) {
            return (
              Boolean(product.sensitive_fields_set?.includes(f.key)) ||
              revealedProductCF?.[f.key] !== undefined
            );
          }
          return product.custom_fields?.[f.key] !== undefined;
        });
        return (
          <div
            data-testid="product-metadata-card"
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-4"
          >
            <div className={`grid grid-cols-2 gap-3 ${gridCols}`}>
              <div><div className="text-xs text-slate-600 dark:text-slate-400">{t("productDetail.inStock")}</div><div className="text-lg font-semibold text-slate-900 dark:text-white">{product.in_stock_count}</div></div>
              <div><div className="text-xs text-slate-600 dark:text-slate-400">{t("productDetail.minStock")}</div><div className="text-lg font-semibold text-slate-900 dark:text-white">{product.minimum_value ?? "—"}</div></div>
              {showDueDate && (
                <div>
                  <div className="text-xs text-slate-600 dark:text-slate-400">{t("productDetail.defaultDueDays")}</div>
                  <div className="text-lg font-semibold text-slate-900 dark:text-white" data-testid="default-due-days-value">
                    {product.use_average_for_due_date
                      ? product.calculated_due_days != null
                        ? `~${product.calculated_due_days}`
                        : "—"
                      : (product.default_due_days ?? "—")}
                  </div>
                </div>
              )}
              {printersEnabled && (
                <div>
                  <div className="text-xs text-slate-600 dark:text-slate-400">{t("productDetail.labelMode")}</div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">
                    {LABEL_MODE_KEYS[product.label_print_mode]
                      ? t(LABEL_MODE_KEYS[product.label_print_mode])
                      : product.label_print_mode}
                  </div>
                </div>
              )}
              {productMeas ? (
                <div><div className="text-xs text-slate-600 dark:text-slate-400">{t("productDetail.measurement")}</div><div className="text-sm font-semibold text-slate-900 dark:text-white">{productMeas}</div></div>
              ) : productDefaultUnit ? (
                <div><div className="text-xs text-slate-600 dark:text-slate-400">{t("measurement.defaultUnit")}</div><div className="text-sm font-semibold text-slate-900 dark:text-white">{productDefaultUnit}</div></div>
              ) : null}
            </div>
            {populatedProductFields.length > 0 && (
              <div
                data-testid="product-custom-fields"
                className={`mt-4 grid grid-cols-2 gap-3 border-t border-slate-200 pt-3 dark:border-slate-800 ${gridCols}`}
              >
                {populatedProductFields.map((f) => {
                  const plainVal = f.sensitive
                    ? revealedProductCF?.[f.key]
                    : product.custom_fields?.[f.key];
                  return (
                    <div key={f.key} className="min-w-0">
                      <div className="text-xs text-slate-600 dark:text-slate-400">{f.name}</div>
                      {f.field_type === "image" ? (
                        <div className="mt-1">
                          <CustomFieldImageValue
                            field={f}
                            value={typeof plainVal === "string" ? plainVal : undefined}
                            revealed={f.sensitive ? revealedProductCF !== undefined : true}
                            revealing={revealingSensitive}
                            onReveal={() => void handleRevealSensitive()}
                            onHide={() => setRevealedDetail(null)}
                            testIdPrefix={`product-custom-fields-${f.key}`}
                          />
                        </div>
                      ) : f.sensitive ? (
                        <div className="mt-0.5">
                          <SensitiveValueDisplay
                            label={f.name}
                            value={plainVal}
                            fieldType={f.field_type}
                            revealed={revealedProductCF !== undefined}
                            revealing={revealingSensitive}
                            onReveal={() => void handleRevealSensitive()}
                            onHide={() => setRevealedDetail(null)}
                            testIdPrefix={`product-custom-fields-${f.key}`}
                          />
                        </div>
                      ) : (
                        <div className="break-words text-sm font-semibold text-slate-900 dark:text-white">
                          {formatCustomFieldValue(f, plainVal)}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

      {/* Items in Stock: Cards below nav:@[740px], Table at nav:@[740px]+ */}
      <div className="@container space-y-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-slate-900 dark:text-white">
            {t("productDetail.itemsInStockHeading", { count: items.length })}
          </h3>
          <button
            type="button"
            onClick={() => setAddItemModalOpen(true)}
            className="flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500"
          >
            <Plus className="h-3.5 w-3.5" /> {t("productDetail.addItem")}
          </button>
        </div>

        {items.length === 0 ? (
          <div className="py-4 text-center text-xs text-slate-600 dark:text-slate-400">{t("productDetail.noItemsInStock")}</div>
        ) : (
          <>
            {/* Mobile stacked cards (no horizontal scroll) */}
            <div className="space-y-2.5 nav:@[740px]:hidden" data-testid="items-mobile-list">
              {items.map((it) => {
                const showDueDate = !product.disable_due_date;
                const checked = activeSelectedIds.includes(it.id);
                const highlighted = highlightedItemId === it.id;
                const measText = formatItemMeasurement(it);
                const overdue = showDueDate && Boolean(it.due_on_date && it.due_on_date < localTodayISO());
                const purchaseParts: string[] = [];
                if (it.price_cents != null) {
                  purchaseParts.push(formatMinorUnits(it.price_cents, currencyCode));
                }
                if (it.store_name) purchaseParts.push(it.store_name);
                if (it.purchased_on_date) purchaseParts.push(t("items.purchasedOn", { date: it.purchased_on_date }));
                const customFieldsNode = renderFieldEntries(
                  itemCustomFields,
                  it.custom_fields,
                  it.sensitive_fields_set,
                  revealedItemCFById.get(it.id),
                  `item-mobile-cf-${it.id}`
                );
                const hasStatusBadges = Boolean((showDueDate && it.due_on_date) || it.opened_on_date);
                return (
                  <div
                    key={it.id}
                    data-testid={`item-mobile-card-${it.id}`}
                    data-highlighted={highlighted ? "true" : undefined}
                    className={`rounded-xl border p-3 transition ${
                      highlighted
                        ? "border-indigo-500 bg-indigo-50/70 ring-2 ring-indigo-500/60 dark:border-indigo-400 dark:bg-indigo-500/15 dark:ring-indigo-400/60"
                        : checked
                          ? "border-indigo-400 bg-indigo-50/50 dark:border-indigo-500/60 dark:bg-indigo-500/10"
                          : "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950"
                    }`}
                  >
                    <div
                      data-testid={`item-mobile-header-${it.id}`}
                      className="flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        {it.name && (
                          <div className="break-words text-sm font-semibold text-slate-900 dark:text-white" data-testid={`item-name-${it.id}`}>
                            {it.name}
                          </div>
                        )}
                        {it.variant_name && (
                          <div
                            className={`break-words ${it.name ? "text-xs text-slate-700 dark:text-slate-300" : "text-sm font-medium text-slate-900 dark:text-slate-100"}`}
                            data-testid={`item-variant-${it.id}`}
                          >
                            {it.variant_name}
                          </div>
                        )}
                        {measText && (
                          <span className="inline-flex rounded bg-indigo-50 px-1.5 py-0.5 text-[11px] font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                            {measText}
                          </span>
                        )}
                        <div className="break-words text-xs text-slate-600 dark:text-slate-400">
                          {it.location_name ? (
                            <HierarchyPath name={it.location_name} />
                          ) : (
                            t("items.noLocation")
                          )}
                        </div>
                      </div>
                      <label className="-m-2 inline-flex shrink-0 cursor-pointer items-center justify-center p-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          aria-label={t("items.selectItemAria", { id: it.id })}
                          onChange={() => toggleItemSelection(it.id)}
                          className="h-5 w-5 shrink-0 cursor-pointer rounded border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-950"
                        />
                      </label>
                    </div>

                    {purchaseParts.length > 0 && (
                      <div
                        data-testid={`item-mobile-purchase-${it.id}`}
                        className="mt-2 text-xs text-slate-600 dark:text-slate-400"
                      >
                        {purchaseParts.join(" · ")}
                      </div>
                    )}

                    {it.notes && (
                      <div className="mt-2 rounded-lg bg-slate-50 px-2.5 py-2 text-xs text-slate-700 dark:bg-slate-900/80 dark:text-slate-300">
                        <p className="whitespace-pre-wrap break-words">{it.notes}</p>
                      </div>
                    )}
                    {product.track_partial_stock && (
                      <PartialStockControl
                        item={it}
                        disabled={updatingPartialIds.includes(it.id)}
                        onUpdatePercent={(target, pct) => void handleUpdateRemainingPercent(target, pct)}
                      />
                    )}
                    {customFieldsNode && <div className="mt-2">{customFieldsNode}</div>}

                    <div
                      data-testid={`item-mobile-footer-${it.id}`}
                      className="mt-2.5 flex flex-wrap items-center gap-2"
                    >
                      {hasStatusBadges && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {showDueDate && it.due_on_date && (
                            <span className={mobileDueBadgeClass(overdue)}>
                              {overdue
                                ? t("items.overdueWithDate", { date: it.due_on_date })
                                : t("items.dueWithDate", { date: it.due_on_date })}
                            </span>
                          )}
                          {it.opened_on_date && (
                            <span className={openedBadgeClass}>
                              {t("items.openedWithDate", { date: it.opened_on_date })}
                            </span>
                          )}
                        </div>
                      )}
                      <div className="ml-auto flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleSingleConsume(it.id)}
                          className={quietConsumeButtonClass}
                        >
                          <Check className="h-3 w-3" />
                          <span>{t("items.consume")}</span>
                        </button>
                        <ActionMenu
                          triggerAriaLabel={t("items.mobileActionsForItemAria", { id: it.id })}
                          sheetTitle={t("items.itemActions")}
                          menuAriaLabel={t("items.actionsForItemAria", { id: it.id })}
                          triggerClassName="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-300 bg-slate-50 text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                          groups={buildItemActionGroups(it)}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop table */}
            <div className="hidden overflow-x-auto nav:@[740px]:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold uppercase text-slate-600 dark:text-slate-400">
                  <tr>
                    <th className="w-10 py-2 pr-2 font-semibold">
                      <input
                        ref={selectAllRef}
                        type="checkbox"
                        aria-label={t("items.selectAllAria")}
                        checked={allSelected}
                        onChange={toggleSelectAll}
                        className="cursor-pointer rounded border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950"
                      />
                    </th>
                    <th className="py-2 pr-3 font-semibold">{t("items.colItemVariant")}</th>
                    <th className="py-2 pr-3 font-semibold">{t("items.colLocation")}</th>
                    <th className="py-2 pr-3 font-semibold">{t("items.colPurchase")}</th>
                    {!product.disable_due_date && (
                      <th className="py-2 pr-3 font-semibold">{t("items.colDue")}</th>
                    )}
                    {product.track_partial_stock && (
                      <th className="py-2 pr-3 font-semibold">{t("items.colLevel")}</th>
                    )}
                    <th className="py-2 text-right font-semibold">{t("common.actions")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
                  {items.map((it) => {
                    const showDueDate = !product.disable_due_date;
                    const checked = activeSelectedIds.includes(it.id);
                    const highlighted = highlightedItemId === it.id;
                    const measText = formatItemMeasurement(it);
                    const overdue = showDueDate && Boolean(it.due_on_date && it.due_on_date < localTodayISO());
                    const hasPurchaseFields = Boolean(it.store_name) || it.price_cents != null;
                    const customFieldsNode = renderFieldEntries(
                      itemCustomFields,
                      it.custom_fields,
                      it.sensitive_fields_set,
                      revealedItemCFById.get(it.id),
                      `item-desktop-cf-${it.id}`
                    );
                    return (
                      <tr
                        key={it.id}
                        data-testid={`item-desktop-row-${it.id}`}
                        data-highlighted={highlighted ? "true" : undefined}
                        className={
                          highlighted
                            ? "bg-indigo-50/80 ring-2 ring-inset ring-indigo-500/70 dark:bg-indigo-500/15 dark:ring-indigo-400/70"
                            : checked
                              ? "bg-indigo-50/70 dark:bg-indigo-500/10"
                              : ""
                        }
                      >
                        <td className="py-2.5 pr-2 align-top">
                          <input
                            type="checkbox"
                            checked={checked}
                            aria-label={t("items.desktopSelectItemAria", { id: it.id })}
                            onChange={() => toggleItemSelection(it.id)}
                            className="cursor-pointer rounded border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950"
                          />
                        </td>
                        <td className="py-2.5 pr-3 align-top">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {it.name && (
                              <span
                                className="break-words text-sm font-semibold text-slate-900 dark:text-white"
                                data-testid={`item-name-${it.id}`}
                              >
                                {it.name}
                              </span>
                            )}
                            {it.variant_name && (
                              <span
                                className={`break-words ${
                                  it.name
                                    ? "text-xs text-slate-700 dark:text-slate-300"
                                    : "text-sm font-medium text-slate-900 dark:text-slate-100"
                                }`}
                                data-testid={`item-variant-${it.id}`}
                              >
                                {it.variant_name}
                              </span>
                            )}
                            {measText && (
                              <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[11px] font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                                {measText}
                              </span>
                            )}
                            {!it.name && !it.variant_name && !measText && (
                              <span className="text-slate-500">—</span>
                            )}
                            {!showDueDate && it.opened_on_date && (
                              <span className={openedBadgeClass}>
                                {t("items.openedWithDate", { date: it.opened_on_date })}
                              </span>
                            )}
                          </div>
                          {it.notes && (
                            <p className="mt-1 max-w-xs whitespace-pre-wrap break-words text-xs text-slate-600 dark:text-slate-400">
                              {it.notes}
                            </p>
                          )}
                          {customFieldsNode && <div className="mt-1">{customFieldsNode}</div>}
                        </td>
                        <td className="py-2.5 pr-3 align-top text-xs text-slate-600 dark:text-slate-400">
                          {it.location_name ? <HierarchyPath name={it.location_name} /> : "—"}
                        </td>
                        <td className="py-2.5 pr-3 align-top text-xs">
                          {hasPurchaseFields || it.purchased_on_date ? (
                            <div className="space-y-0.5">
                              {hasPurchaseFields && (
                                <div className="text-slate-700 dark:text-slate-300">
                                  {it.price_cents != null && (
                                    <span className="font-medium text-slate-900 dark:text-slate-100">
                                      {formatMinorUnits(it.price_cents, currencyCode)}
                                    </span>
                                  )}
                                  {it.price_cents != null && it.store_name && (
                                    <span className="text-slate-400"> · </span>
                                  )}
                                  {it.store_name && (
                                    <span className="text-slate-600 dark:text-slate-400">
                                      {it.store_name}
                                    </span>
                                  )}
                                </div>
                              )}
                              {it.purchased_on_date && (
                                <div className="text-slate-500 dark:text-slate-400">
                                  {t("items.purchasedOn", { date: it.purchased_on_date })}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-500">—</span>
                          )}
                        </td>
                        {showDueDate && (
                          <td className="py-2.5 pr-3 align-top">
                            <div className="flex flex-col items-start gap-1">
                              {it.due_on_date ? (
                                <span className={dueStatusClass(overdue)}>
                                  {it.due_on_date}
                                  {overdue ? t("items.overdueTag") : ""}
                                </span>
                              ) : (
                                <span className="text-xs text-slate-500">—</span>
                              )}
                              {it.opened_on_date && (
                                <span className={openedBadgeClass}>
                                  {t("items.openedWithDate", { date: it.opened_on_date })}
                                </span>
                              )}
                            </div>
                          </td>
                        )}
                        {product.track_partial_stock && (
                          <td className="py-2.5 pr-3 align-top">
                            <PartialStockControl
                              item={it}
                              variant="compact"
                              disabled={updatingPartialIds.includes(it.id)}
                              onUpdatePercent={(target, pct) => void handleUpdateRemainingPercent(target, pct)}
                            />
                          </td>
                        )}
                        <td className="whitespace-nowrap py-2.5 align-top text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleSingleConsume(it.id)}
                              className={quietConsumeButtonClass}
                            >
                              <Check className="h-3 w-3" />
                              <span>{t("items.consume")}</span>
                            </button>
                            <ActionMenu
                              triggerAriaLabel={t("items.actionsForItemAria", { id: it.id })}
                              sheetTitle={t("items.itemActions")}
                              menuAriaLabel={t("items.actionsForItemAria", { id: it.id })}
                              triggerClassName="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-300 bg-slate-50 text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                              groups={buildItemActionGroups(it)}
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Price History */}
      <PriceHistorySection
        productId={product.id}
        fallbackPriceHistory={priceHistory}
        currencyCode={currencyCode}
      />

      {/* Inline Variant & Barcode Management */}
      <div className="space-y-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-semibold text-slate-900 dark:text-white">{t("productDetail.variantsHeading")}</h3>
          <button
            type="button"
            onClick={() => setVariantModalTarget({ variant: null })}
            className="flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
          >
            <Plus className="h-3.5 w-3.5" /> {t("productDetail.addVariant")}
          </button>
        </div>

        {variants.length === 0 ? (
          <div className="text-xs text-slate-600 dark:text-slate-400">{t("productDetail.noVariants")}</div>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {variants.map((v) => {
              const measText = formatMeasurement(v);
              const draft = getDraft(v.id);
              return (
                <div key={v.id} data-testid={`variant-card-${v.id}`} className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-medium text-slate-900 dark:text-white">{v.name}</span>
                      {measText && (
                        <span className="ml-2 rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-xs text-slate-700 dark:text-slate-300">{measText}</span>
                      )}
                    </div>
                    <ActionMenu
                      triggerAriaLabel={t("variants.actionsForAria", { name: v.name })}
                      sheetTitle={t("variants.sheetTitle")}
                      menuAriaLabel={t("variants.actionsForAria", { name: v.name })}
                      triggerClassName="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-slate-50 text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                      groups={[
                        {
                          key: "manage",
                          items: [
                            {
                              key: "edit",
                              label: t("variants.editVariant"),
                              icon: Pencil,
                              onClick: () => setVariantModalTarget({ variant: v }),
                            },
                          ],
                        },
                        {
                          key: "destructive",
                          items: [
                            {
                              key: "delete",
                              label: t("variants.deleteVariant"),
                              icon: Trash2,
                              destructive: true,
                              onClick: () => void handleDeleteVariant(v.id),
                            },
                          ],
                        },
                      ]}
                    />
                  </div>

                  {/* Existing Barcodes */}
                  {renderFieldEntries(
                    productCustomFields,
                    v.custom_fields,
                    v.sensitive_fields_set,
                    revealedVariantCFById.get(v.id),
                    `variant-cf-${v.id}`
                  )}
                  <div className="flex flex-wrap gap-1.5">
                    {(v.barcodes ?? []).map((b) => (
                      <span key={b.id} className="inline-flex items-center gap-1.5 rounded bg-slate-100 dark:bg-slate-800 px-2 py-0.5 font-mono text-xs text-slate-700 dark:text-slate-300">
                        <span>{b.barcode} (×{b.default_quantity})</span>
                        <button
                          type="button"
                          aria-label={t("variants.deleteBarcodeAria", { barcode: b.barcode })}
                          onClick={() => void handleDeleteBarcode(b.id)}
                          className="text-slate-600 dark:text-slate-400 hover:text-rose-700 dark:hover:text-rose-300"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>

                  {/* Collapsible inline Add Barcode row */}
                  {expandedBarcodeVariantIds[v.id] ? (
                    <div className="flex items-center gap-1.5">
                      <form onSubmit={(e) => void handleAddBarcode(e, v.id)} className="flex flex-1 items-center gap-1.5">
                        <div className="relative flex flex-1 items-center">
                          <input
                            value={draft.barcode}
                            onChange={(e) => setDraft(v.id, { barcode: e.target.value })}
                            placeholder={t("variants.addBarcodePlaceholder")}
                            aria-label={t("variants.barcodeForAria", { name: v.name })}
                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 py-1.5 pl-2.5 pr-8 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500"
                          />
                          <button
                            type="button"
                            aria-label={t("variants.scanBarcodeForAria", { name: v.name })}
                            title={t("variants.scanBarcodeTitle")}
                            onClick={() => setScanModalVariantId(v.id)}
                            className="absolute right-1.5 rounded p-1 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-indigo-800 dark:hover:text-indigo-300"
                          >
                            <ScanBarcode className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <NumberInput
                          min={1}
                          value={draft.qty}
                          onChange={(qty) => setDraft(v.id, { qty })}
                          aria-label={t("variants.packQuantityForAria", { name: v.name })}
                          title={t("variants.packQuantityTitle")}
                          className="w-16 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-center text-xs text-slate-900 dark:text-white"
                        />
                        <button
                          type="submit"
                          className="shrink-0 rounded-lg bg-slate-100 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-indigo-600 hover:text-white"
                        >
                          {t("common.add")}
                        </button>
                      </form>
                      <button
                        type="button"
                        aria-label={t("variants.hideAddBarcodeAria", { name: v.name })}
                        title={t("common.cancel")}
                        onClick={() =>
                          setExpandedBarcodeVariantIds((prev) => ({ ...prev, [v.id]: false }))
                        }
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      aria-expanded={false}
                      onClick={() =>
                        setExpandedBarcodeVariantIds((prev) => ({ ...prev, [v.id]: true }))
                      }
                      className="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-indigo-500/15"
                    >
                      <span>{t("variants.addBarcodeToggle")}</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Collapsible Consumed History */}
      {recentConsumed.length > 0 && (
        <div
          data-testid="consumed-history-section"
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-4"
        >
          <button
            type="button"
            aria-expanded={consumedHistoryOpen}
            onClick={() => setConsumedHistoryOpen((open) => !open)}
            className="flex w-full items-center justify-between gap-2 text-left"
          >
            <h3 className="font-semibold text-slate-900 dark:text-white">
              {t("productDetail.consumedHistoryHeading", { count: recentConsumed.length })}
            </h3>
            <span className="text-xs font-medium text-indigo-700 dark:text-indigo-300">
              {consumedHistoryOpen ? t("productDetail.hide") : t("productDetail.show")}
            </span>
          </button>
          {consumedHistoryOpen && (
            <div className="mt-3 space-y-2">
              {recentConsumed.map((it) => {
                const highlighted = highlightedItemId === it.id;
                return (
                <div
                  key={it.id}
                  data-testid={`consumed-history-item-${it.id}`}
                  data-highlighted={highlighted ? "true" : undefined}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 ${
                    highlighted
                      ? "border-indigo-500 bg-indigo-50/70 ring-2 ring-indigo-500/60 dark:border-indigo-400 dark:bg-indigo-500/15 dark:ring-indigo-400/60"
                      : "border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950/60"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-slate-900 dark:text-white">
                      {it.name && <span className="font-semibold">{it.name}</span>}
                      <span>
                        {it.name
                          ? `· ${it.consumed_on_date || t("productDetail.unknownDate")}`
                          : it.consumed_on_date || t("productDetail.unknownDate")}
                      </span>
                      {it.variant_name && (
                        <span className="text-xs text-slate-600 dark:text-slate-400">· {it.variant_name}</span>
                      )}
                      {formatItemMeasurement(it) && (
                        <span className="rounded bg-indigo-50 dark:bg-indigo-500/15 px-2 py-0.5 text-xs font-medium text-indigo-700 dark:text-indigo-300">
                          {formatItemMeasurement(it)}
                        </span>
                      )}
                      {it.consumed_reason === "spoiled" && (
                        <span className="rounded-full bg-rose-100 dark:bg-rose-500/20 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                          {t("items.reasons.spoiled")}
                        </span>
                      )}
                      {it.consumed_reason === "missing" && (
                        <span className="rounded-full bg-slate-200 dark:bg-slate-700 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                          {t("items.reasons.missing")}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-400">
                      {it.location_name ? (
                        <HierarchyPath name={it.location_name} />
                      ) : (
                        t("items.noLocation")
                      )}
                      {it.store_name ? ` · ${it.store_name}` : ""}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={t("productDetail.restoreItemAria", { id: it.id })}
                    onClick={() => void handleRestoreConsumed(it)}
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-indigo-300 dark:border-indigo-500/40 bg-indigo-50 dark:bg-indigo-500/15 px-2.5 py-1 text-xs font-semibold text-indigo-800 dark:text-indigo-200 hover:bg-indigo-100 dark:hover:bg-indigo-500/25"
                  >
                    <RotateCcw className="h-3 w-3" /> {t("productDetail.restore")}
                  </button>
                </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Bulk Item Floating Bar / Mobile Bottom Dock */}
      <ItemsBulkBar
        selectedCount={activeSelectedIds.length}
        totalCount={items.length}
        allSelected={allSelected}
        hasUnopenedSelected={hasUnopenedSelected}
        printersEnabled={printersEnabled}
        busyAction={bulkBusyAction}
        onClearSelection={() => setSelectedIds([])}
        onToggleSelectAll={toggleSelectAll}
        onConsume={() => void runBulk("consume", "used")}
        onMarkSpoiled={() => void runBulk("consume", "spoiled")}
        onEdit={() => {
          if (activeSelectedItems.length > 0) {
            setEditingItems(activeSelectedItems);
          }
        }}
        onOpen={() => void runBulk("open")}
        onReprintLabels={() => void runBulk("print_label")}
        onDelete={() => void handleBulkDelete()}
      />

      {/* Modals */}
      {addItemModalOpen && (
        <AddItemModal
          product={product}
          variants={variants}
          locations={locations}
          stores={stores}
          itemCustomFields={itemCustomFields}
          productCustomFields={productCustomFields}
          onCreateLocation={handleCreateLocation}
          onStoreCreated={(s) => setCreatedStores((prev) => [...prev, s])}
          onClose={() => setAddItemModalOpen(false)}
          onAdded={({ count, printWarnings }) => {
            showStatusToast(
              printWarnings?.length
                ? t("productDetail.toasts.addedWithWarnings", {
                    count,
                    warnings: printWarnings.join("; "),
                  })
                : count === 1
                  ? t("productDetail.toasts.addedSingle")
                  : t("productDetail.toasts.addedMany", { count })
            );
          }}
        />
      )}

      {editingItems && editingItems.length > 0 && (
        <ItemEditModal
          items={editingItems}
          useItemNames={Boolean(product.use_item_names)}
          useItemMeasurements={Boolean(product.use_item_measurements)}
          disableDueDate={Boolean(product.disable_due_date)}
          trackPartialStock={Boolean(product.track_partial_stock)}
          defaultMeasurement={
            product.use_item_measurements ? measurementFromEntity(product) : undefined
          }
          variants={variants}
          locations={locations}
          stores={stores}
          currencyCode={currencyCode}
          itemCustomFields={itemCustomFields}
          revealedItemCustomFields={
            editingItems.length === 1 ? revealedItemCFById.get(editingItems[0].id) : undefined
          }
          onRevealSensitive={() => handleRevealSensitive()}
          revealingSensitive={revealingSensitive}
          onCreateLocation={handleCreateLocation}
          onStoreCreated={(s) => setCreatedStores((prev) => [...prev, s])}
          onClose={() => setEditingItems(null)}
          onSaved={({ count, printWarnings }) => {
            if (count > 1) {
              setSelectedIds([]);
            }
            showStatusToast(
              printWarnings?.length
                ? t("productDetail.printWarning", { warnings: printWarnings.join("; ") })
                : count === 1
                  ? t("productDetail.toasts.itemUpdated")
                  : t("productDetail.toasts.itemsUpdated", { count })
            );
          }}
        />
      )}

      {variantModalTarget && (
        <VariantModal
          productId={product.id}
          variant={variantModalTarget.variant}
          defaultMeasurement={
            product.use_item_measurements ? productDefaultUnitDraft(product) : undefined
          }
          productFields={productCustomFields}
          productCustomFields={revealedProductCF ?? product.custom_fields}
          productSensitiveFieldsSet={product.sensitive_fields_set}
          revealedVariantCustomFields={
            variantModalTarget.variant
              ? revealedVariantCFById.get(variantModalTarget.variant.id)
              : undefined
          }
          onRevealSensitive={() => handleRevealSensitive()}
          revealingSensitive={revealingSensitive}
          onClose={() => setVariantModalTarget(null)}
          onSaved={(msg) => showStatusToast(msg)}
        />
      )}

      <BarcodeScanModal
        open={scanModalVariantId !== null}
        title={t("productDetail.scanVariantBarcode")}
        allowQrCodes={false}
        onCapture={(code) => {
          if (scanModalVariantId !== null) {
            setDraft(scanModalVariantId, { barcode: code });
          }
        }}
        onClose={() => setScanModalVariantId(null)}
      />

      {confirmState?.kind === "delete_product" && (
        <ConfirmModal
          title={t("productDetail.confirm.deleteProductTitle")}
          description={
            <Trans
              i18nKey="productDetail.confirm.deleteProductDescription"
              values={{ name: product.name }}
              components={{ strong: <strong className="text-slate-900 dark:text-white" /> }}
            />
          }
          confirmLabel={t("productDetail.deleteProduct")}
          busy={confirmBusy}
          error={confirmError}
          onCancel={() => {
            setConfirmState(null);
            setConfirmError(null);
          }}
          onConfirm={() => void executeDeleteProduct()}
        />
      )}

      {confirmState?.kind === "delete_item" && (
        <ConfirmModal
          title={t("productDetail.confirm.deleteItemTitle")}
          description={t("productDetail.confirm.deleteItemDescription")}
          confirmLabel={t("items.deleteItem")}
          busy={confirmBusy}
          error={confirmError}
          onCancel={() => {
            setConfirmState(null);
            setConfirmError(null);
          }}
          onConfirm={() => void executeSingleDelete(confirmState.itemId)}
        />
      )}

      {confirmState?.kind === "bulk_delete_items" && (
        <ConfirmModal
          title={t("productDetail.confirm.bulkDeleteTitle", { count: confirmState.itemIds.length })}
          description={t("productDetail.confirm.bulkDeleteDescription", { count: confirmState.itemIds.length })}
          confirmLabel={t("productDetail.confirm.bulkDeleteConfirm", { count: confirmState.itemIds.length })}
          busy={confirmBusy || bulkBusyAction === "delete"}
          error={null}
          onCancel={() => {
            setConfirmState(null);
            setConfirmError(null);
          }}
          onConfirm={() => void executeBulkDelete(confirmState.itemIds)}
        />
      )}

      {/* Floating Bottom Toasts matching ProductsPage & ShoppingPage */}
      {errorMsg && (
        <div
          role="alert"
          data-testid="product-detail-error-toast"
          className="fixed inset-x-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-md items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800 shadow-2xl dark:border-rose-500/40 dark:bg-rose-950/95 dark:text-rose-200 nav:bottom-6"
        >
          <span>{errorMsg}</span>
          <button
            type="button"
            aria-label={t("productDetail.toasts.dismissErrorAria")}
            onClick={() => setErrorMsg(null)}
            className="rounded p-0.5 hover:bg-rose-200/60 dark:hover:bg-rose-900"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {undoToast && (
        <div
          role="status"
          data-testid="consume-undo-toast"
          className="fixed inset-x-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-md items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white/95 px-4 py-2.5 text-xs text-slate-800 shadow-2xl backdrop-blur dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-100 nav:bottom-6"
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
              {undoToast.undoing ? t("productDetail.toasts.undoing") : t("productDetail.toasts.undo")}
            </button>
            <button
              type="button"
              aria-label={t("productDetail.toasts.dismissToastAria")}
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
          data-testid="product-detail-status-toast"
          className="fixed inset-x-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-md items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white/95 px-4 py-2.5 text-xs text-slate-800 shadow-2xl backdrop-blur dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-100 nav:bottom-6"
        >
          <span className="truncate font-medium">{statusToast}</span>
          <button
            type="button"
            aria-label={t("productDetail.toasts.dismissStatusAria")}
            onClick={dismissStatusToast}
            className="rounded p-0.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
