import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Pencil, Plus, Printer, RotateCcw, ScanBarcode, ShoppingCart, Trash2, X } from "lucide-react";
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
import { BarcodeScanModal } from "../components/BarcodeScanModal";
import { formatCustomFieldValue, SensitiveValueDisplay } from "../components/CustomFieldsInputs";
import { CustomFieldImageValue } from "../components/CustomFieldImageDisplay";
import { HierarchyCreateInput } from "../components/HierarchySelect";
import { ItemBulkBusyAction, ItemsBulkBar } from "../components/ItemsBulkBar";
import { formatMeasurement, measurementFromEntity } from "../components/MeasurementFields";
import { NumberInput } from "../components/NumberInput";
import { AddItemModal } from "../components/products/AddItemModal";
import { ItemEditModal } from "../components/products/ItemEditModal";
import { PriceHistorySection } from "../components/products/PriceHistorySection";
import { VariantModal } from "../components/products/VariantModal";
import { formatMinorUnits } from "../utils/currency";

const LABEL_MODE_LABELS: Record<string, string> = {
  per_item: "One label per item",
  single: "Single product label",
  none: "No label",
};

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
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const printersEnabled = usePrintersEnabled();
  const currencyCode = useCurrencyCode();
  const backTo = (location.state as { from?: string } | null)?.from || "/";
  const backLabel = backTo.startsWith("/search")
    ? "Back to search results"
    : backTo.startsWith("/locations/")
      ? "Back to location"
      : "Back to inventory";

  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [bulkBusyAction, setBulkBusyAction] = useState<ItemBulkBusyAction>(null);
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
      ? "The scanned item was already consumed."
      : null
  );
  const [undoToast, setUndoToast] = useState<{ itemIds: number[]; message: string; undoing?: boolean } | null>(null);
  const statusTimerRef = useRef<number | null>(null);
  const undoTimerRef = useRef<number | null>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);

  // Per-variant Add Barcode draft state
  const [barcodeDrafts, setBarcodeDrafts] = useState<Record<number, { barcode: string; qty: number }>>({});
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

  const showUndoToast = (itemIds: number[], message: string) => {
    dismissStatusToast();
    if (undoTimerRef.current) {
      window.clearTimeout(undoTimerRef.current);
    }
    setUndoToast({ itemIds, message });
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
      setErrorMsg(err instanceof Error ? err.message : "Failed to reveal sensitive values");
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
    return <div className="py-12 text-center text-sm text-slate-600 dark:text-slate-400">Loading product...</div>;
  }

  const { product, variants } = data;
  const priceHistory: PriceHistory = data.price_history ?? {
    last_purchase: null,
    lowest_price: null,
    entries: [],
  };
  const recentConsumed = data.recent_consumed ?? [];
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
    setUndoToast((prev) => (prev ? { ...prev, undoing: true } : null));
    setErrorMsg(null);
    try {
      const results = await Promise.allSettled(
        itemIds.map((itemId) =>
          apiFetch(`/api/items/${itemId}`, {
            method: "PATCH",
            body: JSON.stringify({ consumed_on_date: null }),
          })
        )
      );
      refresh();
      const failed = results.filter((r) => r.status === "rejected");
      if (failed.length > 0) {
        const firstErr = failed[0] as PromiseRejectedResult;
        setUndoToast((prev) => (prev ? { ...prev, undoing: false } : null));
        setErrorMsg(
          firstErr.reason instanceof Error ? firstErr.reason.message : "Failed to undo consume"
        );
      } else {
        dismissUndoToast();
      }
    } catch (err) {
      setUndoToast((prev) => (prev ? { ...prev, undoing: false } : null));
      setErrorMsg(err instanceof Error ? err.message : "Failed to undo consume");
    }
  };

  const handleSingleConsume = async (itemId: number) => {
    setErrorMsg(null);
    try {
      await apiFetch(`/api/items/${itemId}/consume`, { method: "POST" });
      setSelectedIds((prev) => prev.filter((x) => x !== itemId));
      refresh();
      showUndoToast([itemId], `Consumed 1 ${product.name}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to consume item");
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
      showStatusToast(`Restored ${item.product_name || product.name} to stock.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to restore item");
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
              ? `Marked spoiled: ${product.name}`
              : `Consumed 1 ${product.name}`
            : spoiled
              ? `Marked ${targetIds.length} items spoiled`
              : `Consumed ${targetIds.length} items`
        );
      } else {
        showStatusToast(
          res.print_warnings?.length
            ? `Print warning: ${res.print_warnings.join("; ")}`
            : `Applied ${action} to ${targetIds.length} item(s).`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : `Failed to ${action} selected items`);
    } finally {
      setBulkBusyAction(null);
    }
  };

  const handleBulkDelete = async () => {
    const idsToDelete = [...activeSelectedIds];
    const count = idsToDelete.length;
    if (count === 0 || bulkBusyAction !== null) return;
    if (!window.confirm(`Delete ${count} selected item${count === 1 ? "" : "s"}?`)) {
      return;
    }
    setErrorMsg(null);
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
        setErrorMsg(`Failed to delete ${failedIds.length} of ${idsToDelete.length} item(s).`);
      } else {
        showStatusToast(count === 1 ? "Deleted 1 item." : `Deleted ${count} items.`);
      }
    } finally {
      setBulkBusyAction(null);
    }
  };

  const handleDeleteVariant = async (variantId: number) => {
    setErrorMsg(null);
    try {
      await apiFetch(`/api/variants/${variantId}`, { method: "DELETE" });
      showStatusToast("Variant deleted.");
      refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to delete variant");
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
      showStatusToast("Barcode added.");
      refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to add barcode");
    }
  };

  const handleDeleteBarcode = async (barcodeId: number) => {
    setErrorMsg(null);
    try {
      await apiFetch(`/api/barcodes/${barcodeId}`, { method: "DELETE" });
      showStatusToast("Barcode removed.");
      refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to delete barcode");
    }
  };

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
              <p className="break-words text-xs text-slate-600 dark:text-slate-400">{product.category_name}</p>
            )}
          </div>
        </div>
        <div
          data-testid="product-detail-header-actions"
          className="ml-auto flex shrink-0 items-center justify-end gap-1.5 sm:gap-2"
        >
          <button
            type="button"
            aria-label={product.manually_added_to_shopping_list ? "Remove from Shopping List" : "Add to Shopping List"}
            title={product.manually_added_to_shopping_list ? "Remove from Shopping List" : "Add to Shopping List"}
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
            <span className="hidden sm:inline">{product.manually_added_to_shopping_list ? "On List" : "Add to List"}</span>
          </button>
          {printersEnabled && (
            <button
              type="button"
              aria-label="Print Product Label"
              title="Print Product Label"
              onClick={async () => {
                const res = await apiFetch<PrintLabelResponse>(`/api/products/${product.id}/print-label`, { method: "POST" });
                for (const pdfUrl of res.pdf_urls || []) {
                  await openPDFForPrint(pdfUrl);
                }
                showStatusToast(res.print_warnings?.length ? `Print warning: ${res.print_warnings.join("; ")}` : "Product label sent to printer.");
              }}
              className="flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 p-2 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 sm:px-3 sm:py-2"
            >
              <Printer className="h-4 w-4 shrink-0" />
              <span className="hidden sm:inline">Print Label</span>
            </button>
          )}
          <Link
            to={`/products/${product.id}/edit`}
            state={{ from: backTo }}
            aria-label="Edit Product"
            title="Edit Product"
            className="flex items-center gap-1.5 rounded-lg bg-indigo-600 p-2 text-xs font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500 sm:px-3 sm:py-2"
          >
            <Pencil className="h-4 w-4 shrink-0" />
            <span className="hidden sm:inline">Edit</span>
          </Link>
          <button
            type="button"
            aria-label="Delete Product"
            title="Delete Product"
            onClick={async () => {
              if (!window.confirm("Delete this product and all its items?")) return;
              await apiFetch(`/api/products/${product.id}`, { method: "DELETE" });
              qc.removeQueries({ queryKey: ["product", id] });
              invalidateInventoryQueries(qc);
              navigate("/");
            }}
            className="flex items-center gap-1.5 rounded-lg border border-rose-200 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/15 p-2 text-xs font-medium text-rose-800 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-500/25 sm:px-3 sm:py-2"
          >
            <Trash2 className="h-4 w-4 shrink-0" />
            <span className="hidden sm:inline">Delete</span>
          </button>
        </div>
      </div>

      {/* Metadata Summary */}
      {(() => {
        const productMeas = formatMeasurement(product);
        const tileCount = 3 + (printersEnabled ? 1 : 0) + (productMeas ? 1 : 0);
        const gridCols =
          tileCount === 5 ? "sm:grid-cols-5" : tileCount === 4 ? "sm:grid-cols-4" : "sm:grid-cols-3";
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
              <div><div className="text-xs text-slate-600 dark:text-slate-400">In Stock</div><div className="text-lg font-semibold text-slate-900 dark:text-white">{product.in_stock_count}</div></div>
              <div><div className="text-xs text-slate-600 dark:text-slate-400">Min Stock</div><div className="text-lg font-semibold text-slate-900 dark:text-white">{product.minimum_value ?? "—"}</div></div>
              <div>
                <div className="text-xs text-slate-600 dark:text-slate-400">Default Due Days</div>
                <div className="text-lg font-semibold text-slate-900 dark:text-white" data-testid="default-due-days-value">
                  {product.use_average_for_due_date
                    ? product.calculated_due_days != null
                      ? `~${product.calculated_due_days}`
                      : "—"
                    : (product.default_due_days ?? "—")}
                </div>
              </div>
              {printersEnabled && (
                <div>
                  <div className="text-xs text-slate-600 dark:text-slate-400">Label Mode</div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">
                    {LABEL_MODE_LABELS[product.label_print_mode] ?? product.label_print_mode}
                  </div>
                </div>
              )}
              {productMeas && (
                <div><div className="text-xs text-slate-600 dark:text-slate-400">Measurement</div><div className="text-sm font-semibold text-slate-900 dark:text-white">{productMeas}</div></div>
              )}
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

      {/* Items in Stock: Cards on mobile (md:hidden), Table on desktop (hidden md:block) */}
      <div className="space-y-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-slate-900 dark:text-white">Items in Stock ({items.length})</h3>
          <button
            type="button"
            onClick={() => setAddItemModalOpen(true)}
            className="flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500"
          >
            <Plus className="h-3.5 w-3.5" /> Add Item
          </button>
        </div>

        {items.length === 0 ? (
          <div className="py-4 text-center text-xs text-slate-600 dark:text-slate-400">No items currently in stock.</div>
        ) : (
          <>
            {/* Mobile stacked cards (no horizontal scroll) */}
            <div className="space-y-2.5 md:hidden" data-testid="items-mobile-list">
              {items.map((it) => {
                const checked = activeSelectedIds.includes(it.id);
                const canOpen = !it.opened_on_date;
                const actionCols = (canOpen ? 1 : 0) + 2 + (printersEnabled ? 1 : 0);
                const gridColsClass =
                  actionCols === 4 ? "grid-cols-4" : actionCols === 3 ? "grid-cols-3" : "grid-cols-2";
                return (
                  <div
                    key={it.id}
                    data-testid={`item-mobile-card-${it.id}`}
                    className={`space-y-2.5 rounded-xl border p-3 transition ${
                      checked
                        ? "border-indigo-400 bg-indigo-50/50 dark:border-indigo-500/60 dark:bg-indigo-500/10"
                        : "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950"
                    }`}
                  >
                    <label className="flex items-start gap-2.5">
                      <span className="-m-2 inline-flex shrink-0 cursor-pointer items-center justify-center p-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          aria-label={`Select item #${it.id}`}
                          onChange={() => toggleItemSelection(it.id)}
                          className="h-5 w-5 shrink-0 cursor-pointer rounded border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-950"
                        />
                      </span>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        {it.name && (
                          <div className="break-words text-sm font-semibold text-slate-900 dark:text-white" data-testid={`item-name-${it.id}`}>
                            {it.name}
                          </div>
                        )}
                        {it.variant_name ? (
                          <>
                            <div className={`break-words ${it.name ? "text-xs text-slate-700 dark:text-slate-300" : "text-sm font-medium text-slate-900 dark:text-slate-100"}`} data-testid={`item-variant-${it.id}`}>
                              {it.variant_name}
                            </div>
                            <div className="break-words text-xs text-slate-600 dark:text-slate-400">
                              {it.location_name || "No location"}
                            </div>
                          </>
                        ) : (
                          <div className={`break-words ${it.name ? "text-xs text-slate-600 dark:text-slate-400" : "text-sm font-medium text-slate-900 dark:text-slate-100"}`}>
                            {it.location_name || "No location"}
                          </div>
                        )}
                      </div>
                    </label>

                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div>
                        <div className="text-[10px] uppercase text-slate-500">Purchased</div>
                        <div className="text-slate-700 dark:text-slate-300">{it.purchased_on_date || "—"}</div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase text-slate-500">Opened</div>
                        <div className="text-slate-700 dark:text-slate-300">{it.opened_on_date || "—"}</div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase text-slate-500">Due</div>
                        <div className="font-medium text-slate-900 dark:text-slate-100">{it.due_on_date || "—"}</div>
                      </div>
                    </div>

                    {(it.store_name || it.price_cents != null || formatItemMeasurement(it)) && (
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
                        {formatItemMeasurement(it) && (
                          <span className="rounded bg-indigo-50 dark:bg-indigo-500/15 px-2 py-0.5 font-medium text-indigo-700 dark:text-indigo-300">
                            {formatItemMeasurement(it)}
                          </span>
                        )}
                        {it.store_name && (
                          <span className="rounded bg-slate-100 dark:bg-slate-800 px-2 py-0.5 font-medium">
                            {it.store_name}
                          </span>
                        )}
                        {it.price_cents != null && (
                          <span className="rounded bg-emerald-50 dark:bg-emerald-500/15 px-2 py-0.5 font-medium text-emerald-700 dark:text-emerald-300">
                            {formatMinorUnits(it.price_cents, currencyCode)}
                          </span>
                        )}
                      </div>
                    )}

                    {it.notes && (
                      <div className="rounded-lg bg-slate-50 dark:bg-slate-900/80 px-2.5 py-2 text-xs text-slate-700 dark:text-slate-300">
                        <p className="whitespace-pre-wrap break-words">{it.notes}</p>
                      </div>
                    )}
                    {renderFieldEntries(
                      itemCustomFields,
                      it.custom_fields,
                      it.sensitive_fields_set,
                      revealedItemCFById.get(it.id),
                      `item-mobile-cf-${it.id}`
                    )}

                    <div className={`grid ${gridColsClass} gap-2 pt-1`}>
                      {canOpen && (
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await apiFetch<{ pdf_urls?: string[] }>(`/api/items/${it.id}/open`, { method: "POST" });
                            for (const pdfUrl of res.pdf_urls || []) {
                              await openPDFForPrint(pdfUrl);
                            }
                            refresh();
                          }}
                          className="rounded-lg border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/15 py-1.5 text-xs font-medium text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-500/25"
                        >
                          Open
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleSingleConsume(it.id)}
                        className="rounded-lg bg-amber-600 py-1.5 text-xs font-medium text-white hover:bg-amber-700"
                      >
                        Consume
                      </button>
                      <button
                        type="button"
                        aria-label={`Edit item #${it.id}`}
                        onClick={() => setEditingItems([it])}
                        className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        Edit
                      </button>
                      {printersEnabled && (
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await apiFetch<PrintLabelResponse>(`/api/items/${it.id}/print-label`, { method: "POST" });
                            for (const pdfUrl of res.pdf_urls || []) {
                              await openPDFForPrint(pdfUrl);
                            }
                            showStatusToast(
                              res.print_warnings?.length
                                ? `Print warning: ${res.print_warnings.join("; ")}`
                                : `Printed label for item #${it.id}`
                            );
                          }}
                          className="rounded-lg bg-slate-100 dark:bg-slate-800 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
                        >
                          Print
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold uppercase text-slate-600 dark:text-slate-400">
                  <tr>
                    <th className="py-2 pr-2 font-semibold">
                      <input
                        ref={selectAllRef}
                        type="checkbox"
                        aria-label="Select all items"
                        checked={allSelected}
                        onChange={toggleSelectAll}
                        className="cursor-pointer rounded border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950"
                      />
                    </th>
                    {(Boolean(product.use_item_names) || items.some((x) => Boolean(x.name))) && (
                      <th className="py-2 pr-3 font-semibold">Item</th>
                    )}
                    <th className="py-2 pr-3 font-semibold">Variant</th>
                    <th className="py-2 pr-3 font-semibold">Location</th>
                    <th className="py-2 pr-3 font-semibold">Purchased</th>
                    <th className="py-2 pr-3 font-semibold">Store / Price</th>
                    <th className="py-2 pr-3 font-semibold">Opened</th>
                    <th className="py-2 pr-3 font-semibold">Due</th>
                    <th className="py-2 pr-3 font-semibold">Notes</th>
                    <th className="py-2 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
                  {items.map((it) => {
                    const checked = activeSelectedIds.includes(it.id);
                    return (
                      <tr
                        key={it.id}
                        data-testid={`item-desktop-row-${it.id}`}
                        className={checked ? "bg-indigo-50/70 dark:bg-indigo-500/10" : ""}
                      >
                        <td className="py-2.5 pr-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            aria-label={`Desktop select item #${it.id}`}
                            onChange={() => toggleItemSelection(it.id)}
                            className="cursor-pointer rounded border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950"
                          />
                        </td>
                        {(Boolean(product.use_item_names) || items.some((x) => Boolean(x.name))) && (
                          <td className="py-2.5 pr-3 text-sm font-medium text-slate-900 dark:text-white">
                            {it.name || <span className="text-slate-500">—</span>}
                          </td>
                        )}
                        <td className="py-2.5 pr-3 text-sm font-medium text-slate-900 dark:text-slate-100">
                          {it.variant_name || <span className="text-slate-500">—</span>}
                        </td>
                        <td className="py-2.5 pr-3 text-xs text-slate-600 dark:text-slate-400">{it.location_name || "—"}</td>
                        <td className="py-2.5 pr-3 text-xs text-slate-600 dark:text-slate-400">{it.purchased_on_date || "—"}</td>
                        <td className="py-2.5 pr-3 text-xs text-slate-700 dark:text-slate-300">
                          {(it.store_name || it.price_cents != null || formatItemMeasurement(it)) ? (
                            <span className="flex flex-wrap items-center gap-1">
                              <span>
                                {it.store_name || "—"}
                                {it.price_cents != null ? ` · ${formatMinorUnits(it.price_cents, currencyCode)}` : ""}
                              </span>
                              {formatItemMeasurement(it) && (
                                <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                                  {formatItemMeasurement(it)}
                                </span>
                              )}
                            </span>
                          ) : (
                            <span className="text-slate-500">—</span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 text-xs text-slate-600 dark:text-slate-400">{it.opened_on_date || "—"}</td>
                        <td className="py-2.5 pr-3 text-xs text-slate-800 dark:text-slate-200">{it.due_on_date || "—"}</td>
                        <td className="max-w-xs py-2.5 pr-3 text-xs text-slate-700 dark:text-slate-300">
                          <div className="space-y-1">
                            {it.notes ? (
                              <span className="whitespace-pre-wrap break-words">{it.notes}</span>
                            ) : (
                              !(
                                itemCustomFields.some((f) =>
                                  f.sensitive
                                    ? Boolean(it.sensitive_fields_set?.includes(f.key))
                                    : it.custom_fields?.[f.key] !== undefined
                                )
                              ) && <span className="text-slate-500">—</span>
                            )}
                            {renderFieldEntries(
                              itemCustomFields,
                              it.custom_fields,
                              it.sensitive_fields_set,
                              revealedItemCFById.get(it.id),
                              `item-desktop-cf-${it.id}`
                            )}
                          </div>
                        </td>
                        <td className="whitespace-nowrap py-2.5 text-right space-x-1.5">
                          {!it.opened_on_date && (
                            <button
                              type="button"
                              onClick={async () => {
                                const res = await apiFetch<{ pdf_urls?: string[] }>(`/api/items/${it.id}/open`, { method: "POST" });
                                for (const pdfUrl of res.pdf_urls || []) {
                                  await openPDFForPrint(pdfUrl);
                                }
                                refresh();
                              }}
                              className="rounded border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/15 px-2 py-1 text-xs font-medium text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-500/25"
                            >
                              Open
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleSingleConsume(it.id)}
                            className="rounded bg-amber-600 px-2 py-1 text-xs font-medium text-white hover:bg-amber-700"
                          >
                            Consume
                          </button>
                          <button
                            type="button"
                            aria-label={`Desktop edit item #${it.id}`}
                            onClick={() => setEditingItems([it])}
                            className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            Edit
                          </button>
                          {printersEnabled && (
                            <button
                              type="button"
                              onClick={async () => {
                                const res = await apiFetch<PrintLabelResponse>(`/api/items/${it.id}/print-label`, { method: "POST" });
                                for (const pdfUrl of res.pdf_urls || []) {
                                  await openPDFForPrint(pdfUrl);
                                }
                                showStatusToast(
                                  res.print_warnings?.length
                                    ? `Print warning: ${res.print_warnings.join("; ")}`
                                    : `Printed label for item #${it.id}`
                                );
                              }}
                              className="rounded bg-slate-100 dark:bg-slate-800 px-2 py-1 text-xs hover:bg-slate-200 dark:hover:bg-slate-700"
                            >
                              Print
                            </button>
                          )}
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
          <h3 className="font-semibold text-slate-900 dark:text-white">Variants &amp; Barcodes</h3>
          <button
            type="button"
            onClick={() => setVariantModalTarget({ variant: null })}
            className="flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
          >
            <Plus className="h-3.5 w-3.5" /> Add Variant
          </button>
        </div>

        {variants.length === 0 ? (
          <div className="text-xs text-slate-600 dark:text-slate-400">No variants yet.</div>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {variants.map((v) => {
              const measText = formatMeasurement(v);
              const draft = getDraft(v.id);
              return (
                <div key={v.id} className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-medium text-slate-900 dark:text-white">{v.name}</span>
                      {measText && (
                        <span className="ml-2 rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-xs text-slate-700 dark:text-slate-300">{measText}</span>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Edit variant ${v.name}`}
                        onClick={() => setVariantModalTarget({ variant: v })}
                        className="rounded p-1 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete variant ${v.name}`}
                        onClick={() => void handleDeleteVariant(v.id)}
                        className="rounded p-1 text-slate-600 dark:text-slate-400 hover:bg-rose-50 dark:hover:bg-rose-500/20 hover:text-rose-700 dark:hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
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
                          aria-label={`Delete barcode ${b.barcode}`}
                          onClick={() => void handleDeleteBarcode(b.id)}
                          className="text-slate-600 dark:text-slate-400 hover:text-rose-700 dark:hover:text-rose-300"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>

                  {/* Inline Add Barcode row: Barcode + Scan button + Qty on one line */}
                  <form onSubmit={(e) => void handleAddBarcode(e, v.id)} className="flex items-center gap-1.5">
                    <div className="relative flex flex-1 items-center">
                      <input
                        value={draft.barcode}
                        onChange={(e) => setDraft(v.id, { barcode: e.target.value })}
                        placeholder="Add barcode..."
                        aria-label={`Barcode for ${v.name}`}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 py-1.5 pl-2.5 pr-8 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500"
                      />
                      <button
                        type="button"
                        aria-label={`Scan barcode for ${v.name}`}
                        title="Scan barcode"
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
                      aria-label={`Pack quantity for ${v.name}`}
                      title="Pack quantity"
                      className="w-16 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-center text-xs text-slate-900 dark:text-white"
                    />
                    <button
                      type="submit"
                      className="shrink-0 rounded-lg bg-slate-100 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-indigo-600 hover:text-white"
                    >
                      Add
                    </button>
                  </form>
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
              Consumed History ({recentConsumed.length})
            </h3>
            <span className="text-xs font-medium text-indigo-700 dark:text-indigo-300">
              {consumedHistoryOpen ? "Hide" : "Show"}
            </span>
          </button>
          {consumedHistoryOpen && (
            <div className="mt-3 space-y-2">
              {recentConsumed.map((it) => (
                <div
                  key={it.id}
                  data-testid={`consumed-history-item-${it.id}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-slate-900 dark:text-white">
                      {it.name && <span className="font-semibold">{it.name}</span>}
                      <span>{it.name ? `· ${it.consumed_on_date || "Unknown date"}` : it.consumed_on_date || "Unknown date"}</span>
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
                          Spoiled
                        </span>
                      )}
                      {it.consumed_reason === "missing" && (
                        <span className="rounded-full bg-slate-200 dark:bg-slate-700 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                          Missing
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-400">
                      {it.location_name || "No location"}
                      {it.store_name ? ` · ${it.store_name}` : ""}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={`Restore item #${it.id}`}
                    onClick={() => void handleRestoreConsumed(it)}
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-indigo-300 dark:border-indigo-500/40 bg-indigo-50 dark:bg-indigo-500/15 px-2.5 py-1 text-xs font-semibold text-indigo-800 dark:text-indigo-200 hover:bg-indigo-100 dark:hover:bg-indigo-500/25"
                  >
                    <RotateCcw className="h-3 w-3" /> Restore
                  </button>
                </div>
              ))}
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
                ? `Added ${count} item(s). Print warning: ${printWarnings.join("; ")}`
                : count === 1
                  ? "Added 1 item."
                  : `Added ${count} items.`
            );
          }}
        />
      )}

      {editingItems && editingItems.length > 0 && (
        <ItemEditModal
          items={editingItems}
          useItemNames={Boolean(product.use_item_names)}
          useItemMeasurements={Boolean(product.use_item_measurements)}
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
                ? `Print warning: ${printWarnings.join("; ")}`
                : count === 1
                  ? "Item updated."
                  : `Updated ${count} items.`
            );
          }}
        />
      )}

      {variantModalTarget && (
        <VariantModal
          productId={product.id}
          variant={variantModalTarget.variant}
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
        title="Scan Variant Barcode"
        allowQrCodes={false}
        onCapture={(code) => {
          if (scanModalVariantId !== null) {
            setDraft(scanModalVariantId, { barcode: code });
          }
        }}
        onClose={() => setScanModalVariantId(null)}
      />

      {/* Floating Bottom Toasts matching ProductsPage & ShoppingPage */}
      {errorMsg && (
        <div
          role="alert"
          data-testid="product-detail-error-toast"
          className="fixed inset-x-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-md items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800 shadow-2xl dark:border-rose-500/40 dark:bg-rose-950/95 dark:text-rose-200 lg:bottom-6"
        >
          <span>{errorMsg}</span>
          <button
            type="button"
            aria-label="Dismiss error"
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
          className="fixed inset-x-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-md items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white/95 px-4 py-2.5 text-xs text-slate-800 shadow-2xl backdrop-blur dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-100 lg:bottom-6"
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
              {undoToast.undoing ? "Undoing..." : "Undo"}
            </button>
            <button
              type="button"
              aria-label="Dismiss toast"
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
          className="fixed inset-x-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-md items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white/95 px-4 py-2.5 text-xs text-slate-800 shadow-2xl backdrop-blur dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-100 lg:bottom-6"
        >
          <span className="truncate font-medium">{statusToast}</span>
          <button
            type="button"
            aria-label="Dismiss status toast"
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
