import React, { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Plus, Snowflake, Sparkles, X } from "lucide-react";
import {
  apiFetch,
  Category,
  Location,
  Product,
  ScanResolution,
  ShoppingCartItem,
  ShoppingListItemView,
  ShoppingSessionDetail,
  usePrintersEnabled,
  Variant,
} from "../../api";
import { BarcodeScanner, isMobileDevice } from "../BarcodeScanner";
import { HierarchySelect } from "../HierarchySelect";
import { ModalBackdrop } from "../ModalBackdrop";
import { NumberInput } from "../NumberInput";

export type ShoppingPurchaseTarget =
  | {
      kind: "scan_or_search";
    }
  | {
      kind: "product";
      productId: number;
      productName: string;
      defaultLocationIsFreezer: boolean;
      defaultDueDays: number | null;
      calculatedDueDays: number | null;
      defaultDueDaysOnFreeze: number | null;
      defaultLabelPrintMode: "none" | "single" | "per_item";
      variantId?: number | null;
      barcode?: string;
      suggestedQuantity?: number;
    }
  | {
      kind: "unknown_barcode";
      barcode: string;
      initialName?: string;
    }
  | {
      kind: "edit_cart";
      cartItem: ShoppingCartItem;
    };

interface ShoppingPurchaseModalProps {
  sessionId: number;
  target: ShoppingPurchaseTarget;
  categories: Category[];
  locations: Location[];
  onClose: () => void;
  onSessionUpdated: (session: ShoppingSessionDetail) => void;
}

function addDaysISO(baseISO: string, days: number): string {
  const parts = baseISO.split("-").map(Number);
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + days));
  return dt.toISOString().slice(0, 10);
}

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

function computeDefaultDueISO(
  purchasedOn: string,
  goingToFreezer: boolean,
  defaultDueDays: number | null,
  calculatedDueDays: number | null,
  freezeDays: number | null
): string {
  if (!purchasedOn) return "";
  if (goingToFreezer && freezeDays != null && freezeDays > 0) {
    return addDaysISO(purchasedOn, freezeDays);
  }
  const days =
    calculatedDueDays != null && calculatedDueDays > 0
      ? calculatedDueDays
      : defaultDueDays != null && defaultDueDays > 0
      ? defaultDueDays
      : null;
  if (days == null) return "";
  return addDaysISO(purchasedOn, days);
}

export const ShoppingPurchaseModal: React.FC<ShoppingPurchaseModalProps> = ({
  sessionId,
  target: initialTarget,
  categories,
  locations,
  onClose,
  onSessionUpdated,
}) => {
  const printersEnabled = usePrintersEnabled();
  const [target, setTarget] = useState<ShoppingPurchaseTarget>(initialTarget);

  // Sync if caller opens modal with a different target
  useEffect(() => {
    setTarget(initialTarget);
  }, [initialTarget]);

  // --- Scan / Search State (when target.kind === "scan_or_search") ---
  const [searchQuery, setSearchQuery] = useState("");
  const [resolvingScan, setResolvingScan] = useState(false);

  const { data: searchResultsData, isFetching: searchingProducts } = useQuery({
    queryKey: ["shopping-drawer-search", searchQuery.trim()],
    queryFn: () =>
      apiFetch<{ products: Product[] }>(
        `/api/products?status=all&q=${encodeURIComponent(searchQuery.trim())}`
      ),
    enabled: target.kind === "scan_or_search" && searchQuery.trim().length > 0,
  });
  const searchHits = searchResultsData?.products || [];

  const existingProductId =
    target.kind === "product"
      ? target.productId
      : target.kind === "edit_cart"
      ? target.cartItem.product_id
      : null;

  const { data: productDetail } = useQuery({
    queryKey: ["product", existingProductId],
    queryFn: () =>
      apiFetch<{ product: Product; variants: Variant[] }>(`/api/products/${existingProductId}`),
    enabled: existingProductId != null,
  });

  const { data: allProductsData } = useQuery({
    queryKey: ["shopping-all-products"],
    queryFn: () => apiFetch<{ products: Product[] }>("/api/products?status=all"),
    enabled: target.kind === "unknown_barcode",
  });

  const [unknownMode, setUnknownMode] = useState<"create" | "attach">("create");
  const [attachProductId, setAttachProductId] = useState<string>("");
  const [newName, setNewName] = useState(
    initialTarget.kind === "unknown_barcode" ? initialTarget.initialName || "" : ""
  );
  const [newCategoryId, setNewCategoryId] = useState<number | null>(categories[0]?.id ?? null);
  const [newLocationId, setNewLocationId] = useState<number | null>(locations[0]?.id ?? null);
  const [variantName, setVariantName] = useState("");
  const [lookingUp, setLookingUp] = useState(false);

  const [variantId, setVariantId] = useState<string>("");
  const [quantity, setQuantity] = useState<number>(1);
  const [purchasedOn, setPurchasedOn] = useState<string>(todayISO());
  const [dueOn, setDueOn] = useState<string>("");
  const [dueManuallyEdited, setDueManuallyEdited] = useState<boolean>(false);
  const [goingToFreezer, setGoingToFreezer] = useState<boolean>(false);
  const [notes, setNotes] = useState<string>("");
  const [labelPrintMode, setLabelPrintMode] = useState<"none" | "single" | "per_item">("per_item");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Initialize form fields whenever target switches (e.g. scan_or_search -> product/unknown_barcode).
  useEffect(() => {
    setError(null);
    if (target.kind === "edit_cart") {
      setVariantId(target.cartItem.variant_id ? String(target.cartItem.variant_id) : "");
      setQuantity(target.cartItem.quantity);
      setPurchasedOn(target.cartItem.purchased_on_date || todayISO());
      setDueOn(target.cartItem.due_on_date || target.cartItem.effective_due_on_date || "");
      setDueManuallyEdited(true);
      setGoingToFreezer(target.cartItem.going_to_freezer);
      setNotes(target.cartItem.notes || "");
      setLabelPrintMode(target.cartItem.label_print_mode);
    } else if (target.kind === "product") {
      const pDate = todayISO();
      setVariantId(target.variantId ? String(target.variantId) : "");
      setQuantity(Math.max(1, target.suggestedQuantity ?? 1));
      setPurchasedOn(pDate);
      setGoingToFreezer(target.defaultLocationIsFreezer);
      setDueManuallyEdited(false);
      setDueOn(
        computeDefaultDueISO(
          pDate,
          target.defaultLocationIsFreezer,
          target.defaultDueDays,
          target.calculatedDueDays,
          target.defaultDueDaysOnFreeze
        )
      );
      setNotes("");
      setLabelPrintMode(target.defaultLabelPrintMode);
    } else if (target.kind === "unknown_barcode") {
      setUnknownMode("create");
      setAttachProductId("");
      setNewName(target.initialName || "");
      setVariantName("");
      setQuantity(1);
      setPurchasedOn(todayISO());
      setDueOn("");
      setDueManuallyEdited(false);
      const loc = locations.find((l) => l.id === newLocationId);
      setGoingToFreezer(Boolean(loc?.is_freezer));
      setNotes("");
      setLabelPrintMode("per_item");
    }
  }, [target]);

  // Keep Due Date synced to computed default when purchasedOn, goingToFreezer, or loaded product metadata changes (unless user manually edited it).
  const resolvedDefaultDueDays =
    target.kind === "product"
      ? target.defaultDueDays ?? productDetail?.product.default_due_days ?? null
      : productDetail?.product.default_due_days ?? null;
  const resolvedCalculatedDueDays =
    target.kind === "product"
      ? target.calculatedDueDays ?? productDetail?.product.calculated_due_days ?? null
      : productDetail?.product.calculated_due_days ?? null;
  const resolvedFreezeDays =
    target.kind === "product"
      ? target.defaultDueDaysOnFreeze ?? productDetail?.product.default_due_days_on_freeze ?? null
      : productDetail?.product.default_due_days_on_freeze ?? null;

  useEffect(() => {
    if (target.kind !== "product" || dueManuallyEdited) return;
    const computed = computeDefaultDueISO(
      purchasedOn,
      goingToFreezer,
      resolvedDefaultDueDays,
      resolvedCalculatedDueDays,
      resolvedFreezeDays
    );
    if (computed) {
      setDueOn(computed);
    }
  }, [
    target.kind,
    dueManuallyEdited,
    purchasedOn,
    goingToFreezer,
    resolvedDefaultDueDays,
    resolvedCalculatedDueDays,
    resolvedFreezeDays,
  ]);

  // Sync default freezer state for newly selected location when creating a new product.
  useEffect(() => {
    if (target.kind !== "unknown_barcode" || unknownMode !== "create") return;
    const loc = locations.find((l) => l.id === newLocationId);
    if (loc) setGoingToFreezer(loc.is_freezer);
  }, [newLocationId, locations, target.kind, unknownMode]);

  // Auto-lookup UPC when scanning an unknown retail barcode.
  useEffect(() => {
    if (target.kind !== "unknown_barcode" || !target.barcode) return;
    let active = true;
    const run = async () => {
      setLookingUp(true);
      try {
        const upc = await apiFetch<{ found: boolean; title?: string; brand?: string }>(
          "/api/upc/lookup",
          {
            method: "POST",
            body: JSON.stringify({ barcode: target.barcode }),
          }
        );
        if (!active) return;
        if (upc.found && upc.title) {
          setNewName(upc.title);
          if (upc.brand) setVariantName(upc.brand);
        }
      } catch {
        // Best-effort lookup; user can still fill manually.
      } finally {
        if (active) setLookingUp(false);
      }
    };
    void run();
    return () => {
      active = false;
    };
  }, [target]);

  const selectCatalogProduct = (p: Product, variantIdOverride?: number | null, barcode?: string, suggestedQty?: number) => {
    const loc = locations.find((l) => l.id === p.default_location_id);
    setTarget({
      kind: "product",
      productId: p.id,
      productName: p.name,
      defaultLocationIsFreezer: Boolean(loc?.is_freezer),
      defaultDueDays: p.default_due_days,
      calculatedDueDays: p.calculated_due_days ?? null,
      defaultDueDaysOnFreeze: p.default_due_days_on_freeze,
      defaultLabelPrintMode: p.label_print_mode,
      variantId: variantIdOverride,
      barcode,
      suggestedQuantity: suggestedQty,
    });
  };

  const handleScanOrSubmitInput = async (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    setResolvingScan(true);
    setError(null);
    try {
      const resolved = await apiFetch<ScanResolution>("/api/scan/resolve", {
        method: "POST",
        body: JSON.stringify({ input: trimmed }),
      });

      if (resolved.kind === "barcode") {
        selectCatalogProduct(
          resolved.product,
          resolved.variant_id,
          resolved.barcode.barcode,
          resolved.barcode.default_quantity || 1
        );
        return;
      }
      if (resolved.kind === "product" || resolved.kind === "item") {
        selectCatalogProduct(resolved.product);
        return;
      }
      if (resolved.kind === "location") {
        setError("That is a location QR code. Scan a product barcode or search by name.");
        return;
      }

      // Unknown input: if it looks like a barcode (mostly digits, >= 6 chars), treat as unknown barcode;
      // otherwise search products by name!
      const looksLikeBarcode = /^[0-9]{6,}$/.test(trimmed);
      if (looksLikeBarcode) {
        setTarget({ kind: "unknown_barcode", barcode: resolved.barcode || trimmed });
        return;
      }

      const search = await apiFetch<{ products: Product[] }>(
        `/api/products?status=all&q=${encodeURIComponent(trimmed)}`
      );
      if (search.products.length === 1) {
        selectCatalogProduct(search.products[0]);
        return;
      }
      setSearchQuery(trimmed);
      if (search.products.length === 0) {
        setTarget({ kind: "unknown_barcode", barcode: "", initialName: trimmed });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to resolve scan or search.");
    } finally {
      setResolvingScan(false);
    }
  };

  const freezePreviewDate = useMemo(() => {
    if (!goingToFreezer || !resolvedFreezeDays || resolvedFreezeDays <= 0 || !purchasedOn) return null;
    return addDaysISO(purchasedOn, resolvedFreezeDays);
  }, [goingToFreezer, resolvedFreezeDays, purchasedOn]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      if (target.kind === "edit_cart") {
        const res = await apiFetch<{ session: ShoppingSessionDetail }>(
          `/api/shopping/sessions/${sessionId}/cart/${target.cartItem.id}`,
          {
            method: "PATCH",
            body: JSON.stringify({
              variant_id: variantId ? Number(variantId) : null,
              quantity,
              purchased_on_date: purchasedOn || null,
              due_on_date: dueOn || null,
              going_to_freezer: goingToFreezer,
              notes: notes.trim() || null,
              label_print_mode: labelPrintMode,
            }),
          }
        );
        onSessionUpdated(res.session);
        onClose();
        return;
      }

      if (target.kind === "unknown_barcode") {
        if (unknownMode === "attach") {
          if (!attachProductId) {
            setError("Please select an existing product.");
            setSaving(false);
            return;
          }
          const res = await apiFetch<{ session: ShoppingSessionDetail }>(
            `/api/shopping/sessions/${sessionId}/cart`,
            {
              method: "POST",
              body: JSON.stringify({
                product_id: Number(attachProductId),
                variant_name: variantName.trim() || "Default",
                barcode: target.barcode,
                quantity,
                purchased_on_date: purchasedOn || null,
                due_on_date: dueOn || null,
                going_to_freezer: goingToFreezer,
                notes: notes.trim() || null,
                label_print_mode: labelPrintMode,
              }),
            }
          );
          onSessionUpdated(res.session);
          onClose();
          return;
        }

        if (!newName.trim() || newCategoryId == null || newLocationId == null) {
          setError("Product name, category, and default location are required.");
          setSaving(false);
          return;
        }
        const res = await apiFetch<{ session: ShoppingSessionDetail }>(
          `/api/shopping/sessions/${sessionId}/cart`,
          {
            method: "POST",
            body: JSON.stringify({
              new_product: {
                name: newName.trim(),
                category_id: newCategoryId,
                default_location_id: newLocationId,
                use_average_for_due_date: true,
                label_print_mode: labelPrintMode,
              },
              variant_name: variantName.trim() || (target.barcode ? "Default" : ""),
              barcode: target.barcode,
              quantity,
              purchased_on_date: purchasedOn || null,
              due_on_date: dueOn || null,
              going_to_freezer: goingToFreezer,
              notes: notes.trim() || null,
              label_print_mode: labelPrintMode,
            }),
          }
        );
        onSessionUpdated(res.session);
        onClose();
        return;
      }

      if (target.kind === "product") {
        const res = await apiFetch<{ session: ShoppingSessionDetail }>(
          `/api/shopping/sessions/${sessionId}/cart`,
          {
            method: "POST",
            body: JSON.stringify({
              product_id: target.productId,
              variant_id: variantId ? Number(variantId) : null,
              barcode: target.barcode || "",
              quantity,
              purchased_on_date: purchasedOn || null,
              due_on_date: dueOn || null,
              going_to_freezer: goingToFreezer,
              notes: notes.trim() || null,
              label_print_mode: labelPrintMode,
            }),
          }
        );
        onSessionUpdated(res.session);
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update cart.");
    } finally {
      setSaving(false);
    }
  };

  const title =
    target.kind === "scan_or_search"
      ? "Scan & Add to Cart"
      : target.kind === "edit_cart"
      ? `Edit Cart Item — ${target.cartItem.product_name}`
      : target.kind === "unknown_barcode"
      ? target.barcode
        ? `New Barcode (${target.barcode})`
        : "New Product"
      : target.productName;

  const variants = productDetail?.variants || [];
  const canGoBackToScan = initialTarget.kind === "scan_or_search" && target.kind !== "scan_or_search";

  return (
    <ModalBackdrop
      onClose={onClose}
      ariaLabel={title}
      className="flex items-end justify-center sm:items-center"
    >
      <div className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950 sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="flex min-w-0 items-center gap-2">
            {canGoBackToScan && (
              <button
                type="button"
                onClick={() => setTarget({ kind: "scan_or_search" })}
                aria-label="Back to scan or search"
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <div className="min-w-0">
              <h2 className="truncate text-base font-semibold text-slate-900 dark:text-white">
                {title}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {target.kind === "scan_or_search"
                  ? "Scan a barcode or search by product name to stage items in your cart."
                  : target.kind === "edit_cart"
                  ? "Update staged quantity, due date, or freezer setting."
                  : "Staged in cart until you finish shopping. Labels print at checkout."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {target.kind === "scan_or_search" ? (
          <div className="flex-1 space-y-4 overflow-y-auto p-4">
            {error && (
              <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-200">
                {error}
              </div>
            )}

            <BarcodeScanner
              active
              allowQrCodes
              defaultCameraEnabled={isMobileDevice()}
              placeholder="Scan barcode or type to search..."
              onInputChange={setSearchQuery}
              onScan={(code) => void handleScanOrSubmitInput(code)}
            />

            {(resolvingScan || searchingProducts) && (
              <div className="text-xs text-slate-500 dark:text-slate-400">Searching...</div>
            )}

            {searchQuery.trim().length > 0 && (
              <div className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                {searchHits.slice(0, 8).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => selectCatalogProduct(p)}
                    className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-900"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium text-slate-900 dark:text-white">{p.name}</div>
                      <div className="truncate text-xs text-slate-500 dark:text-slate-400">
                        {p.category_name} · {p.default_location_name}
                      </div>
                    </div>
                    <span className="shrink-0 rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                      Select
                    </span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() =>
                    setTarget({ kind: "unknown_barcode", barcode: "", initialName: searchQuery.trim() })
                  }
                  className="flex w-full items-center gap-2 bg-slate-50 px-3.5 py-2.5 text-left text-xs font-semibold text-indigo-700 hover:bg-indigo-50 dark:bg-slate-900/60 dark:text-indigo-300 dark:hover:bg-indigo-500/15"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Create new product &ldquo;{searchQuery.trim()}&rdquo;
                </button>
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {error && (
                <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-200">
                  {error}
                </div>
              )}

              {target.kind === "unknown_barcode" && (
                <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-900/60">
                  {target.barcode && (
                    <div className="flex items-center justify-between">
                      <div className="inline-flex rounded-lg bg-slate-200/80 p-0.5 text-xs font-medium dark:bg-slate-800">
                        <button
                          type="button"
                          onClick={() => setUnknownMode("create")}
                          className={`rounded-md px-2.5 py-1 ${unknownMode === "create" ? "bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white" : "text-slate-600 dark:text-slate-400"}`}
                        >
                          New Product
                        </button>
                        <button
                          type="button"
                          onClick={() => setUnknownMode("attach")}
                          className={`rounded-md px-2.5 py-1 ${unknownMode === "attach" ? "bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white" : "text-slate-600 dark:text-slate-400"}`}
                        >
                          Attach to Existing
                        </button>
                      </div>
                      {lookingUp && (
                        <span className="inline-flex items-center gap-1 text-xs text-indigo-600 dark:text-indigo-400">
                          <Sparkles className="h-3.5 w-3.5 animate-pulse" /> Looking up UPC...
                        </span>
                      )}
                    </div>
                  )}

                  {unknownMode === "create" ? (
                    <div className="space-y-3">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Product Name</label>
                        <input
                          type="text"
                          value={newName}
                          onChange={(e) => setNewName(e.target.value)}
                          placeholder="e.g., Pasta, Penne"
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        />
                      </div>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Category</label>
                          <HierarchySelect
                            items={categories}
                            value={newCategoryId}
                            onChange={setNewCategoryId}
                            placeholder="Select category"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Default Location</label>
                          <HierarchySelect
                            items={locations}
                            value={newLocationId}
                            onChange={setNewLocationId}
                            placeholder="Select location"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Variant / Brand (optional)</label>
                        <input
                          type="text"
                          value={variantName}
                          onChange={(e) => setVariantName(e.target.value)}
                          placeholder="e.g., Barilla 16 oz"
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Existing Product</label>
                        <select
                          value={attachProductId}
                          onChange={(e) => setAttachProductId(e.target.value)}
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        >
                          <option value="">Select a product...</option>
                          {(allProductsData?.products || []).map((p) => (
                            <option key={p.id} value={String(p.id)}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Variant Name</label>
                        <input
                          type="text"
                          value={variantName}
                          onChange={(e) => setVariantName(e.target.value)}
                          placeholder="Default"
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {existingProductId != null && variants.length > 0 && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Variant</label>
                  <select
                    value={variantId}
                    onChange={(e) => setVariantId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  >
                    <option value="">No variant</option>
                    {variants.map((v) => (
                      <option key={v.id} value={String(v.id)}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Quantity</label>
                  <NumberInput
                    value={quantity}
                    onChange={(val) => setQuantity(Math.max(1, Math.round(val ?? 1)))}
                    min={1}
                    max={500}
                    required
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Purchased Date</label>
                  <input
                    type="date"
                    value={purchasedOn}
                    onChange={(e) => setPurchasedOn(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="shopping-due-date" className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Due Date
                </label>
                <input
                  id="shopping-due-date"
                  type="date"
                  value={dueOn}
                  onChange={(e) => {
                    setDueOn(e.target.value);
                    setDueManuallyEdited(true);
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>

              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 dark:border-slate-800 dark:bg-slate-900/60">
                <input
                  type="checkbox"
                  checked={goingToFreezer}
                  onChange={(e) => setGoingToFreezer(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <div className="min-w-0 flex-1 text-xs">
                  <div className="flex items-center gap-1.5 font-medium text-slate-900 dark:text-white">
                    <Snowflake className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                    Going to freezer
                  </div>
                  <p className="mt-0.5 text-slate-500 dark:text-slate-400">
                    {freezePreviewDate
                      ? `Freeze due date (${resolvedFreezeDays}d) will be used on the printed label: ${freezePreviewDate}`
                      : "Computes freezer due date upfront so labels don't need reprinting during put-away."}
                  </p>
                </div>
              </label>

              {printersEnabled && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Label Printing at Checkout
                  </label>
                  <select
                    value={labelPrintMode}
                    onChange={(e) => setLabelPrintMode(e.target.value as "none" | "single" | "per_item")}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  >
                    <option value="per_item">Per item</option>
                    <option value="single">Single product label</option>
                    <option value="none">Do not print</option>
                  </select>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Notes (optional)</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g., Family pack, split into 2 bags"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {saving ? "Saving..." : target.kind === "edit_cart" ? "Save Changes" : "Add to Cart"}
              </button>
            </div>
          </form>
        )}
      </div>
    </ModalBackdrop>
  );
};

export function targetFromListItem(item: ShoppingListItemView): ShoppingPurchaseTarget {
  return {
    kind: "product",
    productId: item.product_id,
    productName: item.name,
    defaultLocationIsFreezer: item.default_location_is_freezer,
    defaultDueDays: item.default_due_days,
    calculatedDueDays: item.calculated_due_days,
    defaultDueDaysOnFreeze: item.default_due_days_on_freeze,
    defaultLabelPrintMode: item.label_print_mode,
    suggestedQuantity: Math.max(1, item.needed_quantity - item.in_cart_quantity),
  };
}
