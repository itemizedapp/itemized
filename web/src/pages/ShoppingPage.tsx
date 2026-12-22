import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  MapPin,
  Minus,
  PackageCheck,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  ScanBarcode,
  ReceiptText,
  Settings,
  ShoppingCart,
  Snowflake,
  Trash2,
  X,
} from "lucide-react";
import {
  apiFetch,
  ApiError,
  Category,
  invalidateInventoryQueries,
  Location,
  openPDFForPrint,
  PrintLabelResponse,
  Product,
  ScanResolution,
  ShoppingCartItem,
  ShoppingCommitResponse,
  ShoppingListItemView,
  ShoppingPutAwayDoneResponse,
  ShoppingPutAwayItem,
  ShoppingState,
  ShoppingTransferResponse,
  StoreLayout,
  useCurrencyCode,
  usePrintersEnabled,
  useReceiptMatchEnabled,
} from "../api";
import { formatMinorUnits } from "../utils/currency";
import { formatMeasurement } from "../components/MeasurementFields";
import { BarcodeScanner } from "../components/BarcodeScanner";
import { shouldAutoStartCamera } from "../utils/scannerPreferences";
import { HierarchySelect } from "../components/HierarchySelect";
import { useMobileDock, useScannerControl } from "../components/Layout";
import { ModalBackdrop } from "../components/ModalBackdrop";
import { CartReviewModal, CartReviewTarget } from "../components/shopping/CartReviewModal";
import { ReceiptMatchModal } from "../components/shopping/ReceiptMatchModal";
import { ShoppingStreamEvent, useShoppingStream } from "../hooks/useShoppingSessionStream";

type WorkspaceTab = "list" | "cart" | "put-away";

const STORE_LAYOUT_STORAGE_KEY = "itemized.shoppingStoreLayoutId";

function formatShoppingMeasurement(it: {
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

function parseTabParam(raw: string | null): WorkspaceTab {
  if (raw === "cart" || raw === "put-away") return raw;
  return "list";
}

function readStoredLayoutId(): number | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    const raw = window.localStorage.getItem(STORE_LAYOUT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function writeStoredLayoutId(id: number | null): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    if (id == null) {
      window.localStorage.removeItem(STORE_LAYOUT_STORAGE_KEY);
    } else {
      window.localStorage.setItem(STORE_LAYOUT_STORAGE_KEY, String(id));
    }
  } catch {
    // Ignore storage errors in private browsing or test sandboxes.
  }
}

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return "No due date";
  return iso;
}

export const ShoppingPage: React.FC = () => {
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const { openScanner } = useScannerControl();
  const { setMobileDock } = useMobileDock();
  const printersEnabled = usePrintersEnabled();
  const receiptMatchEnabled = useReceiptMatchEnabled();
  const currencyCode = useCurrencyCode();

  const activeTab = parseTabParam(searchParams.get("tab"));

  const initialStoreId = useMemo(() => {
    const param = searchParams.get("store");
    if (param !== null) {
      const parsed = Number(param);
      return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
    }
    return readStoredLayoutId();
  }, []);

  const [selectedStoreId, setSelectedStoreId] = useState<number | null>(initialStoreId);
  const [hiddenExpanded, setHiddenExpanded] = useState<boolean>(false);

  // Add to list inline bar state
  const [addBarOpen, setAddBarOpen] = useState<boolean>(false);
  const [addQuery, setAddQuery] = useState<string>("");
  const [newProdCatId, setNewProdCatId] = useState<number>(0);
  const [newProdLocId, setNewProdLocId] = useState<number>(0);
  const [newProdLocManuallyEdited, setNewProdLocManuallyEdited] = useState<boolean>(false);
  const [addingToList, setAddingToList] = useState<boolean>(false);
  const [adjustingNeededProductIds, setAdjustingNeededProductIds] = useState<number[]>([]);

  // Modals & action feedback state
  const [reviewTarget, setReviewTarget] = useState<CartReviewTarget | null>(null);
  const [receiptMatchOpen, setReceiptMatchOpen] = useState<boolean>(false);
  const [finishConfirmOpen, setFinishConfirmOpen] = useState<boolean>(false);
  const [locationScanOpen, setLocationScanOpen] = useState<boolean>(false);
  const [locationScanError, setLocationScanError] = useState<string | null>(null);

  const [pageError, setPageError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const statusTimerRef = useRef<number | null>(null);
  const [printWarnings, setPrintWarnings] = useState<string[]>([]);
  const [committing, setCommitting] = useState<boolean>(false);
  const [clearingCart, setClearingCart] = useState<boolean>(false);
  const [transferring, setTransferring] = useState<boolean>(false);
  const [reprinting, setReprinting] = useState<boolean>(false);
  const [completingPutAway, setCompletingPutAway] = useState<boolean>(false);

  // Put Away selection, group expansion, & target location
  const [selectedPutAwayIds, setSelectedPutAwayIds] = useState<number[]>([]);
  const [expandedPutAwayGroups, setExpandedPutAwayGroups] = useState<Record<number, boolean>>({});
  const [putAwayLocId, setPutAwayLocId] = useState<number>(0);
  const [setAsDefaultLocation, setSetAsDefaultLocation] = useState<boolean>(false);

  useEffect(() => {
    return () => {
      if (statusTimerRef.current) {
        window.clearTimeout(statusTimerRef.current);
      }
    };
  }, []);

  const dismissStatusNotice = useCallback(() => {
    if (statusTimerRef.current) {
      window.clearTimeout(statusTimerRef.current);
      statusTimerRef.current = null;
    }
    setStatusNotice(null);
  }, []);

  const showStatusNotice = useCallback((message: string) => {
    if (statusTimerRef.current) {
      window.clearTimeout(statusTimerRef.current);
    }
    setStatusNotice(message);
    statusTimerRef.current = window.setTimeout(() => {
      setStatusNotice(null);
      statusTimerRef.current = null;
    }, 8000);
  }, []);

  const { data: layoutsData } = useQuery({
    queryKey: ["store-layouts"],
    queryFn: () => apiFetch<{ store_layouts: StoreLayout[] }>("/api/store-layouts"),
  });
  const layouts = useMemo(() => layoutsData?.store_layouts ?? [], [layoutsData]);

  const { data: catData } = useQuery({
    queryKey: ["categories"],
    queryFn: () => apiFetch<{ categories: Category[] }>("/api/categories"),
  });
  const categories = catData?.categories || [];

  const { data: locData } = useQuery({
    queryKey: ["locations"],
    queryFn: () => apiFetch<{ locations: Location[] }>("/api/locations"),
  });
  const locations = locData?.locations || [];

  // Keep selected store layout valid once layouts load.
  useEffect(() => {
    if (!layoutsData) return;
    if (
      selectedStoreId != null &&
      !layouts.some((layout) => layout.id === selectedStoreId)
    ) {
      setSelectedStoreId(null);
      writeStoredLayoutId(null);
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete("store");
          return next;
        },
        { replace: true }
      );
    }
  }, [layoutsData, layouts, selectedStoreId, setSearchParams]);

  const selectStoreLayout = useCallback(
    (nextId: number | null) => {
      setSelectedStoreId(nextId);
      writeStoredLayoutId(nextId);
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (nextId != null) {
            next.set("store", String(nextId));
          } else {
            next.delete("store");
          }
          return next;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );

  const setActiveTab = useCallback(
    (nextTab: WorkspaceTab) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (nextTab === "list") {
            next.delete("tab");
          } else {
            next.set("tab", nextTab);
          }
          return next;
        },
        { replace: false }
      );
    },
    [setSearchParams]
  );

  const handleStreamEvent = useCallback(
    (event: ShoppingStreamEvent) => {
      void qc.invalidateQueries({ queryKey: ["shopping"] });
      void qc.invalidateQueries({ queryKey: ["shopping-list"] });
      if (event.type === "store_layouts_updated") {
        void qc.invalidateQueries({ queryKey: ["store-layouts"] });
      }
      if (event.type === "cart_committed" || event.type === "put_away_updated") {
        invalidateInventoryQueries(qc);
      }
    },
    [qc]
  );

  const { connected } = useShoppingStream(true, handleStreamEvent);

  const shoppingEndpoint =
    selectedStoreId != null
      ? `/api/shopping?store_layout_id=${selectedStoreId}`
      : "/api/shopping";

  const { data: shoppingData, isLoading: loadingShopping } = useQuery({
    queryKey: ["shopping", selectedStoreId],
    queryFn: () => apiFetch<{ shopping: ShoppingState }>(shoppingEndpoint),
    placeholderData: (prev) => prev,
    refetchInterval: connected ? false : 15000,
  });

  const applyShoppingUpdate = useCallback(
    (nextShopping: ShoppingState) => {
      qc.setQueryData(["shopping", selectedStoreId], { shopping: nextShopping });
      void qc.invalidateQueries({ queryKey: ["shopping"] });
      void qc.invalidateQueries({ queryKey: ["shopping-list"] });
    },
    [qc, selectedStoreId]
  );

  const shopping = shoppingData?.shopping;
  const counts = shopping?.counts ?? {
    to_buy: 0,
    in_cart: 0,
    needs_details: 0,
    put_away: 0,
  };
  const groups = useMemo(() => shopping?.groups ?? [], [shopping]);
  const dismissedItems = useMemo(
    () => shopping?.dismissed_items ?? [],
    [shopping]
  );
  const cartItems = useMemo(() => shopping?.cart_items ?? [], [shopping]);
  const putAwayItems = useMemo(() => shopping?.put_away_items ?? [], [shopping]);
  const putAwayGroups = useMemo(() => {
    const byProduct = new Map<
      number,
      { product_id: number; product_name: string; items: ShoppingPutAwayItem[] }
    >();
    for (const item of putAwayItems) {
      const existing = byProduct.get(item.product_id);
      if (existing) {
        existing.items.push(item);
      } else {
        byProduct.set(item.product_id, {
          product_id: item.product_id,
          product_name: item.product_name,
          items: [item],
        });
      }
    }
    return Array.from(byProduct.values());
  }, [putAwayItems]);

  const needsDetailsItems = useMemo(
    () => cartItems.filter((item) => !item.details_confirmed),
    [cartItems]
  );
  const confirmedCartItems = useMemo(
    () => cartItems.filter((item) => item.details_confirmed),
    [cartItems]
  );
  const inCartCount = cartItems.length;

  const selectedPutAwayItems = useMemo(() => {
    const selectedSet = new Set(selectedPutAwayIds);
    return putAwayItems.filter((item) => selectedSet.has(item.item_id));
  }, [putAwayItems, selectedPutAwayIds]);

  const selectedPutAwayProducts = useMemo(() => {
    const seen = new Set<number>();
    const list: { id: number; name: string }[] = [];
    for (const item of selectedPutAwayItems) {
      if (!seen.has(item.product_id)) {
        seen.add(item.product_id);
        list.push({ id: item.product_id, name: item.product_name });
      }
    }
    return list;
  }, [selectedPutAwayItems]);

  const hasNonDefaultPutAwayTarget = useMemo(
    () =>
      putAwayLocId > 0 &&
      selectedPutAwayItems.some((item) => item.default_location_id !== putAwayLocId),
    [putAwayLocId, selectedPutAwayItems]
  );

  // Keep selected Put Away IDs pruned when put_away_items changes without auto-checking items.
  useEffect(() => {
    const validIds = new Set(putAwayItems.map((i) => i.item_id));
    setSelectedPutAwayIds((prev) => {
      if (putAwayItems.length === 0) {
        return prev.length === 0 ? prev : [];
      }
      const retained = prev.filter((id) => validIds.has(id));
      return retained.length === prev.length ? prev : retained;
    });
  }, [putAwayItems]);

  // Quick-add product search query
  const trimmedAddQuery = addQuery.trim();
  const { data: addSearchData } = useQuery({
    queryKey: ["shopping-add-search", trimmedAddQuery],
    queryFn: () =>
      apiFetch<{ products: Product[] }>(
        `/api/products?status=all&q=${encodeURIComponent(trimmedAddQuery)}`
      ),
    enabled: addBarOpen && trimmedAddQuery.length > 0,
  });
  const addSearchHits = (addSearchData?.products || []).slice(0, 6);
  const exactNameMatch = useMemo(() => {
    const lower = trimmedAddQuery.toLowerCase();
    return addSearchHits.find((p) => p.name.trim().toLowerCase() === lower) ?? null;
  }, [addSearchHits, trimmedAddQuery]);

  // --- List Actions ---
  const handleAddExistingToList = async (productId: number) => {
    setAddingToList(true);
    setPageError(null);
    try {
      await apiFetch("/api/shopping-list", {
        method: "POST",
        body: JSON.stringify({ product_id: productId }),
      });
      setAddQuery("");
      setAddBarOpen(false);
      void qc.invalidateQueries({ queryKey: ["shopping"] });
      void qc.invalidateQueries({ queryKey: ["shopping-list"] });
      invalidateInventoryQueries(qc);
    } catch (err) {
      setPageError(err instanceof Error ? err.message : "Failed to add item to list");
    } finally {
      setAddingToList(false);
    }
  };

  const handleCreateAndAddToList = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trimmedAddQuery) return;
    if (exactNameMatch) {
      await handleAddExistingToList(exactNameMatch.id);
      return;
    }
    if (!newProdCatId || !newProdLocId) {
      setPageError("Select a category and default location for the new product.");
      return;
    }
    setAddingToList(true);
    setPageError(null);
    try {
      await apiFetch("/api/shopping-list", {
        method: "POST",
        body: JSON.stringify({
          name: trimmedAddQuery,
          category_id: newProdCatId,
          default_location_id: newProdLocId,
        }),
      });
      setAddQuery("");
      setNewProdCatId(0);
      setNewProdLocId(0);
      setNewProdLocManuallyEdited(false);
      setAddBarOpen(false);
      void qc.invalidateQueries({ queryKey: ["shopping"] });
      void qc.invalidateQueries({ queryKey: ["shopping-list"] });
      invalidateInventoryQueries(qc);
    } catch (err) {
      setPageError(err instanceof Error ? err.message : "Failed to create product");
    } finally {
      setAddingToList(false);
    }
  };

  const handleQuickAddToCart = async (item: ShoppingListItemView, qty: number) => {
    setPageError(null);
    try {
      const res = await apiFetch<{ cart_item_id: number; shopping: ShoppingState }>(
        "/api/shopping/cart",
        {
          method: "POST",
          body: JSON.stringify({
            product_id: item.product_id,
            quantity: qty,
            details_confirmed: false,
            ...(selectedStoreId != null ? { store_id: selectedStoreId } : {}),
          }),
        }
      );
      if (res.shopping) {
        applyShoppingUpdate(res.shopping);
      }
      showStatusNotice(
        qty > 1 ? `Added ${qty} × ${item.name} to cart.` : `Added ${item.name} to cart.`
      );
      void qc.invalidateQueries({ queryKey: ["shopping"] });
      void qc.invalidateQueries({ queryKey: ["shopping-list"] });
    } catch (err) {
      setPageError(err instanceof Error ? err.message : "Failed to add item to cart");
    }
  };

  const handleHideForNow = async (productId: number) => {
    setPageError(null);
    try {
      const res = await apiFetch<{ shopping: ShoppingState }>("/api/shopping/dismiss", {
        method: "POST",
        body: JSON.stringify({ product_id: productId }),
      });
      applyShoppingUpdate(res.shopping);
    } catch (err) {
      setPageError(err instanceof Error ? err.message : "Failed to hide item");
    }
  };

  const handleStepListNeeded = async (item: ShoppingListItemView, delta: number) => {
    if (adjustingNeededProductIds.includes(item.product_id)) return;
    const nextNeeded = item.needed_quantity + delta;
    if (nextNeeded < item.min_needed_quantity) return;
    if (nextNeeded > 500) return;
    setAdjustingNeededProductIds((prev) => [...prev, item.product_id]);
    setPageError(null);
    try {
      const res = await apiFetch<{ shopping: ShoppingState; removed: boolean }>(
        `/api/shopping/list/${item.product_id}`,
        {
          method: "PATCH",
          body: JSON.stringify({ needed_quantity: nextNeeded }),
        }
      );
      if (res.shopping) {
        applyShoppingUpdate(res.shopping);
      }
      if (res.removed) {
        showStatusNotice(`Removed ${item.name} from shopping list.`);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 422) {
        void qc.invalidateQueries({ queryKey: ["shopping"] });
        void qc.invalidateQueries({ queryKey: ["shopping-list"] });
        showStatusNotice(
          `${item.name} requires at least its minimum-stock replenishment quantity.`
        );
      } else {
        setPageError(
          err instanceof Error ? err.message : "Failed to update needed quantity"
        );
      }
    } finally {
      setAdjustingNeededProductIds((prev) =>
        prev.filter((id) => id !== item.product_id)
      );
    }
  };

  const handleRestoreDismissed = async (productId: number) => {
    setPageError(null);
    try {
      const res = await apiFetch<{ shopping: ShoppingState }>(
        `/api/shopping/dismiss/${productId}`,
        { method: "DELETE" }
      );
      applyShoppingUpdate(res.shopping);
    } catch (err) {
      setPageError(err instanceof Error ? err.message : "Failed to restore item");
    }
  };

  // --- Cart Actions ---
  const handleStepCartQty = async (cartItem: ShoppingCartItem, delta: number) => {
    const nextQty = cartItem.quantity + delta;
    if (nextQty < 1) {
      await handleRemoveCartItem(cartItem.id);
      return;
    }
    setPageError(null);
    try {
      const res = await apiFetch<{ shopping: ShoppingState }>(
        `/api/shopping/cart/${cartItem.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({ quantity: nextQty }),
        }
      );
      applyShoppingUpdate(res.shopping);
    } catch (err) {
      setPageError(err instanceof Error ? err.message : "Failed to update quantity");
    }
  };

  const handleRemoveCartItem = async (cartItemId: number) => {
    setPageError(null);
    try {
      const res = await apiFetch<{ shopping: ShoppingState }>(
        `/api/shopping/cart/${cartItemId}`,
        { method: "DELETE" }
      );
      applyShoppingUpdate(res.shopping);
    } catch (err) {
      setPageError(err instanceof Error ? err.message : "Failed to remove item");
    }
  };

  const handleClearCart = async () => {
    if (cartItems.length === 0 || clearingCart) return;
    setClearingCart(true);
    setPageError(null);
    try {
      const res = await apiFetch<{ shopping: ShoppingState }>("/api/shopping/cart", {
        method: "DELETE",
      });
      applyShoppingUpdate(res.shopping);
      showStatusNotice("Cart cleared.");
    } catch (err) {
      setPageError(err instanceof Error ? err.message : "Failed to clear cart");
    } finally {
      setClearingCart(false);
    }
  };

  const commitCart = useCallback(async () => {
    if (committing) return;
    setCommitting(true);
    setPageError(null);
    setFinishConfirmOpen(false);
    try {
      const res = await apiFetch<ShoppingCommitResponse>("/api/shopping/cart/commit", {
        method: "POST",
      });
      applyShoppingUpdate(res.shopping);
      invalidateInventoryQueries(qc);
      setPrintWarnings(res.print_warnings || []);
      for (const url of res.pdf_urls || []) {
        await openPDFForPrint(url);
      }
      showStatusNotice(`Created ${res.created_count} inventory item(s).`);
      setActiveTab("put-away");
    } catch (err) {
      setPageError(err instanceof Error ? err.message : "Failed to finish shopping");
    } finally {
      setCommitting(false);
    }
  }, [applyShoppingUpdate, committing, qc, setActiveTab]);

  const handleFinishAndPrintClick = useCallback(() => {
    if (cartItems.length === 0) return;
    if (needsDetailsItems.length > 0) {
      setFinishConfirmOpen(true);
      return;
    }
    void commitCart();
  }, [cartItems.length, commitCart, needsDetailsItems.length]);

  // --- Put Away Actions ---
  const togglePutAwaySelection = (itemId: number) => {
    setSelectedPutAwayIds((prev) =>
      prev.includes(itemId) ? prev.filter((id) => id !== itemId) : [...prev, itemId]
    );
  };

  const togglePutAwayGroupSelection = (itemIds: number[]) => {
    setSelectedPutAwayIds((prev) => {
      const allSelected = itemIds.every((id) => prev.includes(id));
      if (allSelected) {
        const removeSet = new Set(itemIds);
        return prev.filter((id) => !removeSet.has(id));
      }
      const next = new Set(prev);
      for (const id of itemIds) {
        next.add(id);
      }
      return Array.from(next);
    });
  };

  const togglePutAwayGroupExpanded = (productId: number) => {
    setExpandedPutAwayGroups((prev) => ({
      ...prev,
      [productId]: !prev[productId],
    }));
  };

  const handleTransferToLocation = async (
    itemIds: number[],
    locationId: number,
    updateDefaultLocation = false
  ) => {
    if (itemIds.length === 0 || !locationId || transferring) return;
    setTransferring(true);
    setPageError(null);
    try {
      const payload: {
        item_ids: number[];
        location_id: number;
        set_as_default_location?: boolean;
      } = {
        item_ids: itemIds,
        location_id: locationId,
      };
      if (updateDefaultLocation) {
        payload.set_as_default_location = true;
      }
      const res = await apiFetch<ShoppingTransferResponse>(
        "/api/shopping/put-away/transfer",
        {
          method: "POST",
          body: JSON.stringify(payload),
        }
      );
      applyShoppingUpdate(res.shopping);
      invalidateInventoryQueries(qc);
      setPrintWarnings(res.print_warnings || []);
      for (const url of res.pdf_urls || []) {
        await openPDFForPrint(url);
      }
      const defaultUpdated = (res.default_location_updated ?? 0) > 0 || updateDefaultLocation;
      showStatusNotice(
        defaultUpdated
          ? `Placed ${res.transferred} item(s) and updated default location.`
          : `Placed ${res.transferred} item(s).`
      );
    } catch (err) {
      setPageError(err instanceof Error ? err.message : "Failed to put away items");
    } finally {
      setTransferring(false);
    }
  };

  const handleLocationQrCapture = async (code: string) => {
    setLocationScanError(null);
    setPageError(null);
    try {
      const res = await apiFetch<ScanResolution>("/api/scan/resolve", {
        method: "POST",
        body: JSON.stringify({ input: code.trim() }),
      });
      if (res.kind !== "location") {
        setLocationScanError("Scanned code is not a recognized location QR.");
        return;
      }
      setPutAwayLocId(res.location.id);
      setSetAsDefaultLocation(false);
      if (selectedPutAwayIds.length > 0) {
        await handleTransferToLocation(selectedPutAwayIds, res.location.id, false);
        setLocationScanError(null);
        setLocationScanOpen(false);
      } else {
        showStatusNotice(`Selected location ${res.location.hierarchy_name}`);
        setLocationScanError(null);
        setLocationScanOpen(false);
      }
    } catch (err) {
      setLocationScanError(
        err instanceof Error ? err.message : "Failed to resolve location QR"
      );
    }
  };

  const handleReprintLabels = async () => {
    const selectedSet = new Set(selectedPutAwayIds);
    const targetIds =
      selectedPutAwayIds.length > 0
        ? putAwayItems
            .filter((i) => selectedSet.has(i.item_id))
            .map((i) => i.item_id)
        : putAwayItems.map((i) => i.item_id);
    if (targetIds.length === 0 || reprinting) return;
    setReprinting(true);
    setPageError(null);
    try {
      const res = await apiFetch<PrintLabelResponse>("/api/items/bulk", {
        method: "POST",
        body: JSON.stringify({ action: "print_label", item_ids: targetIds }),
      });
      setPrintWarnings(res.print_warnings || []);
      for (const url of res.pdf_urls || []) {
        await openPDFForPrint(url);
      }
      showStatusNotice(`Reprinted labels for ${targetIds.length} item(s).`);
    } catch (err) {
      setPageError(err instanceof Error ? err.message : "Unable to reprint labels.");
    } finally {
      setReprinting(false);
    }
  };

  const handleDonePutAway = useCallback(async () => {
    if (completingPutAway) return;
    setCompletingPutAway(true);
    setPageError(null);
    const selectedSet = new Set(selectedPutAwayIds);
    const selectedIds =
      selectedPutAwayIds.length > 0
        ? putAwayItems
            .filter((i) => selectedSet.has(i.item_id))
            .map((i) => i.item_id)
        : [];
    const placingSelected = selectedIds.length > 0;
    try {
      const res = await apiFetch<ShoppingPutAwayDoneResponse>(
        "/api/shopping/put-away/done",
        placingSelected
          ? { method: "POST", body: JSON.stringify({ item_ids: selectedIds }) }
          : { method: "POST" }
      );
      applyShoppingUpdate(res.shopping);
      invalidateInventoryQueries(qc);
      setPrintWarnings(res.print_warnings || []);
      for (const url of res.pdf_urls || []) {
        await openPDFForPrint(url);
      }
      if (placingSelected) {
        const placedCount = res.placed ?? selectedIds.length;
        showStatusNotice(`Placed ${placedCount} item(s) in default location.`);
      } else {
        setActiveTab("list");
      }
    } catch (err) {
      setPageError(err instanceof Error ? err.message : "Failed to finish put-away");
    } finally {
      setCompletingPutAway(false);
    }
  }, [
    applyShoppingUpdate,
    completingPutAway,
    putAwayItems,
    qc,
    selectedPutAwayIds,
    setActiveTab,
    showStatusNotice,
  ]);

  const openScannerRef = useRef(openScanner);
  openScannerRef.current = openScanner;
  const selectedStoreIdRef = useRef(selectedStoreId);
  selectedStoreIdRef.current = selectedStoreId;
  const setActiveTabRef = useRef(setActiveTab);
  setActiveTabRef.current = setActiveTab;
  const handleFinishAndPrintRef = useRef(handleFinishAndPrintClick);
  handleFinishAndPrintRef.current = handleFinishAndPrintClick;
  const handleDonePutAwayRef = useRef(handleDonePutAway);
  handleDonePutAwayRef.current = handleDonePutAway;

  // --- Context-Aware Mobile Bottom Dock ---
  useEffect(() => {
    if (activeTab === "list") {
      setMobileDock(
        <div
          data-testid="shopping-mobile-dock"
          className="grid h-full w-full grid-cols-2"
        >
          <button
            type="button"
            onClick={() =>
              openScannerRef.current(
                "purchase",
                selectedStoreIdRef.current != null
                  ? { purchaseDestination: "cart", defaultStoreId: selectedStoreIdRef.current }
                  : { purchaseDestination: "cart" }
              )
            }
            className="flex flex-col items-center justify-center gap-0.5 bg-indigo-600 px-2 text-xs font-semibold text-white transition active:bg-indigo-700"
          >
            <ScanBarcode className="h-5 w-5" />
            <span>Scan</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTabRef.current("cart")}
            className={`flex flex-col items-center justify-center gap-0.5 px-2 text-xs transition ${
              inCartCount > 0
                ? "bg-emerald-600 font-semibold text-white active:bg-emerald-700"
                : "text-slate-500 active:bg-slate-100 dark:text-slate-400 dark:active:bg-slate-800"
            }`}
          >
            <span className="relative inline-flex">
              <ShoppingCart className="h-5 w-5" />
              {inCartCount > 0 && (
                <span
                  data-testid="mobile-dock-in-cart-badge"
                  className="absolute -right-2.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-white px-1 text-[10px] font-bold leading-none text-emerald-700 shadow-xs"
                >
                  {inCartCount}
                </span>
              )}
            </span>
            <span>In Cart</span>
          </button>
        </div>
      );
    } else if (activeTab === "cart") {
      setMobileDock(
        <div
          data-testid="shopping-mobile-dock"
          className="grid h-full w-full grid-cols-2"
        >
          <button
            type="button"
            onClick={() =>
              openScannerRef.current(
                "purchase",
                selectedStoreIdRef.current != null
                  ? { purchaseDestination: "cart", defaultStoreId: selectedStoreIdRef.current }
                  : { purchaseDestination: "cart" }
              )
            }
            className="flex flex-col items-center justify-center gap-0.5 bg-indigo-600 px-2 text-xs font-semibold text-white transition active:bg-indigo-700"
          >
            <ScanBarcode className="h-5 w-5" />
            <span>Scan</span>
          </button>
          <button
            type="button"
            disabled={committing || inCartCount === 0}
            onClick={() => handleFinishAndPrintRef.current()}
            className="flex flex-col items-center justify-center gap-0.5 bg-emerald-600 px-2 text-xs font-semibold text-white transition active:bg-emerald-700 disabled:opacity-40"
          >
            {printersEnabled ? (
              <Printer className="h-5 w-5" />
            ) : (
              <PackageCheck className="h-5 w-5" />
            )}
            <span className="truncate">
              {printersEnabled ? "Finish & Print" : "Finish Shopping"}
            </span>
          </button>
        </div>
      );
    } else {
      setMobileDock(
        <div
          data-testid="shopping-mobile-dock"
          className="grid h-full w-full grid-cols-2"
        >
          <button
            type="button"
            disabled={transferring || selectedPutAwayIds.length === 0}
            onClick={() => {
              setPutAwayLocId(0);
              setSetAsDefaultLocation(false);
              setLocationScanError(null);
              setLocationScanOpen(true);
            }}
            className="flex flex-col items-center justify-center gap-0.5 bg-indigo-600 px-2 text-xs font-semibold text-white transition active:bg-indigo-700 disabled:opacity-40"
          >
            <MapPin className="h-5 w-5" />
            <span>Set Location</span>
          </button>
          <button
            type="button"
            disabled={completingPutAway}
            onClick={() => void handleDonePutAwayRef.current()}
            className="flex flex-col items-center justify-center gap-0.5 bg-emerald-600 px-2 text-xs font-semibold text-white transition active:bg-emerald-700 disabled:opacity-50"
          >
            <CheckCircle2 className="h-5 w-5" />
            <span className="truncate">
              {selectedPutAwayIds.length > 0 ? "Default Location" : "Done"}
            </span>
          </button>
        </div>
      );
    }
    return () => setMobileDock(null);
  }, [
    activeTab,
    committing,
    completingPutAway,
    inCartCount,
    putAwayItems.length,
    printersEnabled,
    selectedPutAwayIds.length,
    transferring,
    setMobileDock,
  ]);

  const activeStoreLayout = useMemo(
    () => layouts.find((l) => l.id === selectedStoreId) ?? null,
    [layouts, selectedStoreId]
  );
  const needsDetailsBadgeCount = needsDetailsItems.length;
  const readyCartCount = confirmedCartItems.length;

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      {printWarnings.length > 0 && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
          <div className="font-semibold">Label printer warnings:</div>
          <ul className="mt-1 list-disc pl-4">
            {printWarnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Three Workspace Tabs */}
      <div
        role="tablist"
        aria-label="Shopping workspace sections"
        className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-900"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "list"}
          onClick={() => setActiveTab("list")}
          className={`flex h-9 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-medium transition ${
            activeTab === "list"
              ? "bg-white text-indigo-700 shadow-xs dark:bg-slate-800 dark:text-indigo-300"
              : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
          }`}
        >
          <span>List</span>
          <span className="rounded-full bg-slate-200 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700 dark:bg-slate-700 dark:text-slate-200">
            {counts.to_buy}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "cart"}
          onClick={() => setActiveTab("cart")}
          className={`flex h-9 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-medium transition ${
            activeTab === "cart"
              ? "bg-white text-indigo-700 shadow-xs dark:bg-slate-800 dark:text-indigo-300"
              : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
          }`}
        >
          <span>In Cart</span>
          {needsDetailsBadgeCount > 0 && readyCartCount > 0 ? (
            <span
              data-testid="tab-cart-split-badge"
              title={`${needsDetailsBadgeCount} needing details, ${readyCartCount} ready`}
              className="inline-flex items-center divide-x divide-slate-300/70 overflow-hidden rounded-full text-[11px] font-semibold leading-none dark:divide-slate-700/80"
            >
              <span
                data-testid="tab-needs-details-badge"
                className="bg-amber-100 px-1.5 py-0.5 text-amber-800 dark:bg-amber-500/25 dark:text-amber-300"
              >
                {needsDetailsBadgeCount}
              </span>
              <span
                data-testid="tab-in-cart-badge"
                className="bg-indigo-100 px-1.5 py-0.5 text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-300"
              >
                {readyCartCount}
              </span>
            </span>
          ) : needsDetailsBadgeCount > 0 ? (
            <span
              data-testid="tab-needs-details-badge"
              title={`${needsDetailsBadgeCount} needing details`}
              className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-500/25 dark:text-amber-300"
            >
              {needsDetailsBadgeCount}
            </span>
          ) : (
            <span
              data-testid="tab-in-cart-badge"
              className="rounded-full bg-indigo-100 px-1.5 py-0.5 text-[11px] font-semibold text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-300"
            >
              {readyCartCount}
            </span>
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "put-away"}
          onClick={() => setActiveTab("put-away")}
          className={`flex h-9 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-medium transition ${
            activeTab === "put-away"
              ? "bg-white text-indigo-700 shadow-xs dark:bg-slate-800 dark:text-indigo-300"
              : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
          }`}
        >
          <span>Put Away</span>
          <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">
            {counts.put_away}
          </span>
        </button>
      </div>

      {/* Loading State */}
      {loadingShopping && !shopping && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          Loading shopping list...
        </div>
      )}

      {/* TAB 1: LIST */}
      {shopping && activeTab === "list" && (
        <div className="space-y-4">
          {/* Unified Store Filter + Manage + Add to List Toolbar */}
          <div data-testid="shopping-list-toolbar" className="@container">
            <div data-testid="shopping-store-bar" className="flex flex-nowrap items-center gap-2">
              <label className="sr-only" htmlFor="store-layout-select">
                Store
              </label>
              <select
                id="store-layout-select"
                aria-label="Store"
                value={selectedStoreId != null ? String(selectedStoreId) : ""}
                onChange={(e) =>
                  selectStoreLayout(e.target.value ? Number(e.target.value) : null)
                }
                className="min-h-[38px] min-w-0 flex-1 truncate rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-white"
              >
                <option value="">All Stores</option>
                {layouts.map((layout) => (
                  <option key={layout.id} value={String(layout.id)}>
                    {layout.name}
                  </option>
                ))}
              </select>

              <Link
                to="/shopping/stores"
                aria-label="Manage Stores"
                title="Manage Stores"
                className="flex min-h-[38px] min-w-[38px] shrink-0 self-stretch items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-sm font-medium text-slate-800 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 @[540px]:min-w-0 @[540px]:self-auto @[540px]:px-3 @[540px]:py-2"
              >
                <Settings className="h-4 w-4 shrink-0" />
                <span className="hidden @[540px]:inline">Manage Stores</span>
              </Link>

              <button
                type="button"
                onClick={() =>
                  setAddBarOpen((prev) => {
                    if (prev) setNewProdLocManuallyEdited(false);
                    return !prev;
                  })
                }
                aria-label="Add to List"
                title="Add to List"
                className="flex min-h-[38px] min-w-[38px] shrink-0 self-stretch items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-2.5 text-sm font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500 @[540px]:min-w-0 @[540px]:self-auto @[540px]:px-3.5 @[540px]:py-2"
              >
                <Plus className="h-4 w-4 shrink-0" />
                <span className="hidden @[540px]:inline">Add to List</span>
              </button>
            </div>
          </div>

          {/* Inline + Add to list Panel */}
          {addBarOpen && (
            <form
              onSubmit={handleCreateAndAddToList}
              className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/40 p-3 dark:border-indigo-500/30 dark:bg-indigo-950/20"
            >
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={addQuery}
                  onChange={(e) => {
                    const next = e.target.value;
                    setAddQuery(next);
                    if (!next.trim()) {
                      setNewProdLocManuallyEdited(false);
                    }
                  }}
                  placeholder="Search product or enter a new item name..."
                  aria-label="Add to list product name"
                  className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => {
                    setAddBarOpen(false);
                    setAddQuery("");
                    setNewProdCatId(0);
                    setNewProdLocId(0);
                    setNewProdLocManuallyEdited(false);
                  }}
                  className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-400"
                >
                  Cancel
                </button>
              </div>

              {trimmedAddQuery && addSearchHits.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Existing Products
                  </div>
                  {addSearchHits.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      disabled={addingToList}
                      onClick={() => void handleAddExistingToList(p.id)}
                      className="flex w-full items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-left text-sm hover:border-indigo-400 dark:border-slate-800 dark:bg-slate-900"
                    >
                      <span className="font-medium text-slate-900 dark:text-white">
                        {p.name}
                      </span>
                      <span className="text-xs text-indigo-600 dark:text-indigo-400">
                        + Pin to list
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {trimmedAddQuery && !exactNameMatch && (
                <div className="space-y-2 border-t border-slate-200 pt-2 dark:border-slate-800">
                  <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Create &ldquo;{trimmedAddQuery}&rdquo; and add to list:
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <HierarchySelect
                      items={categories}
                      value={newProdCatId || null}
                      onChange={(id) => {
                        const nextCatId = id || 0;
                        setNewProdCatId(nextCatId);
                        if (!newProdLocManuallyEdited && nextCatId > 0) {
                          const cat = categories.find((c) => c.id === nextCatId);
                          const effLocId = cat?.effective_default_location_id;
                          if (effLocId && locations.some((l) => l.id === effLocId)) {
                            setNewProdLocId(effLocId);
                          }
                        }
                      }}
                      placeholder="Select category"
                      ariaLabel="New product category"
                    />
                    <HierarchySelect
                      items={locations}
                      value={newProdLocId || null}
                      onChange={(id) => {
                        setNewProdLocManuallyEdited(true);
                        setNewProdLocId(id || 0);
                      }}
                      placeholder="Default location"
                      ariaLabel="New product location"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={addingToList || !newProdCatId || !newProdLocId}
                    className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    Create &amp; Add to List
                  </button>
                </div>
              )}
            </form>
          )}

          {/* Category Groups */}
          {groups.length === 0 ? (
            <div
              data-testid="list-empty-state"
              className="rounded-2xl border border-dashed border-slate-200 px-6 py-16 text-center dark:border-slate-800"
            >
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Nothing to buy on your shopping list right now.
              </p>
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                  openScanner(
                    "purchase",
                    selectedStoreId != null
                      ? { purchaseDestination: "cart", defaultStoreId: selectedStoreId }
                      : { purchaseDestination: "cart" }
                  )
                }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  <ScanBarcode className="h-3.5 w-3.5" />
                  Scan Item to Cart
                </button>
                <button
                  type="button"
                  onClick={() => setAddBarOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add to List
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {groups.map((group) => (
                <section key={group.category_id} className="space-y-2.5">
                  <div className="flex items-center justify-between px-1">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                      {group.category_name}
                    </h3>
                    {group.unordered && activeStoreLayout && (
                      <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        Unordered
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-1 gap-3">
                    {group.items.map((item) => {
                      const isCaptured =
                        item.captured ||
                        (item.needed_quantity > 0 &&
                          item.in_cart_quantity >= item.needed_quantity);
                      const remainingNeeded = Math.max(
                        1,
                        (item.needed_quantity || 1) - item.in_cart_quantity
                      );
                      const adjustingNeeded = adjustingNeededProductIds.includes(
                        item.product_id
                      );
                      const canDecreaseNeeded =
                        !adjustingNeeded &&
                        item.needed_quantity > item.min_needed_quantity;
                      const canIncreaseNeeded =
                        !adjustingNeeded && item.needed_quantity < 500;
                      return (
                        <div
                          key={item.product_id}
                          className={`flex flex-col justify-between rounded-2xl border p-4 transition ${
                            isCaptured
                              ? "border-emerald-200/80 bg-emerald-50/30 opacity-80 dark:border-emerald-500/20 dark:bg-emerald-950/10"
                              : "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/70"
                          }`}
                        >
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <span
                                className={`font-semibold ${
                                  isCaptured
                                    ? "line-through text-slate-500 dark:text-slate-400"
                                    : "text-slate-900 dark:text-white"
                                }`}
                              >
                                {item.name}
                              </span>
                              <div className="flex shrink-0 items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => void handleHideForNow(item.product_id)}
                                  aria-label={`Hide ${item.name} for now`}
                                  title="Hide for now"
                                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                                >
                                  <EyeOff className="h-4 w-4" />
                                </button>
                              </div>
                            </div>
                            <div className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                              {item.in_stock_count} in stock
                              {item.default_location_name ? (
                                <> &bull; {item.default_location_name}</>
                              ) : null}
                            </div>
                            {item.price_hint && (
                              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                                <span
                                  data-testid={`price-hint-${item.product_id}`}
                                  className="font-medium text-slate-500 dark:text-slate-400"
                                >
                                  {`~${formatMinorUnits(item.price_hint.last_price_cents, currencyCode)}`}
                                  {!item.price_hint.from_selected_store &&
                                  item.price_hint.last_store_name
                                    ? ` · ${item.price_hint.last_store_name}`
                                    : ""}
                                </span>
                                {item.price_hint.cheaper_store && (
                                  <span
                                    data-testid={`cheaper-store-${item.product_id}`}
                                    className="rounded-full bg-amber-50 px-2 py-0.5 font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-300"
                                  >
                                    Cheaper at {item.price_hint.cheaper_store.store_name}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>

                          <div className="mt-3 flex flex-wrap items-center gap-2 sm:flex-nowrap">
                            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 sm:flex-none sm:mr-auto">
                              {item.min_needed_quantity > 0 ? (
                                <span
                                  title={`Minimum stock: ${item.minimum_value ?? 0} (${item.in_stock_count} in stock)`}
                                  className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                                >
                                  Min need {item.min_needed_quantity}
                                </span>
                              ) : (
                                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                  Manually added
                                </span>
                              )}
                              {item.in_cart_quantity > 0 && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">
                                  <Check className="h-3 w-3" />
                                  {item.in_cart_quantity} in cart
                                </span>
                              )}
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5">
                              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                                Need
                              </span>
                              <div className="flex items-center rounded-lg border border-slate-200 dark:border-slate-700">
                                <button
                                  type="button"
                                  onClick={() => void handleStepListNeeded(item, -1)}
                                  disabled={!canDecreaseNeeded}
                                  aria-label={`Decrease needed quantity for ${item.name}`}
                                  title="Decrease needed quantity"
                                  className="px-2 py-1 text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-800"
                                >
                                  <Minus className="h-3.5 w-3.5" />
                                </button>
                                <span className="px-2 text-xs font-semibold text-slate-900 dark:text-white">
                                  {item.needed_quantity}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => void handleStepListNeeded(item, 1)}
                                  disabled={!canIncreaseNeeded}
                                  aria-label={`Increase needed quantity for ${item.name}`}
                                  title="Increase needed quantity"
                                  className="px-2 py-1 text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-800"
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>

                            <div className="flex w-full items-center justify-end gap-1.5 sm:w-auto">
                              {!isCaptured && (
                                <button
                                  type="button"
                                  onClick={() => void handleQuickAddToCart(item, remainingNeeded)}
                                  title="Stage with defaults (Needs details)"
                                  className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                                >
                                  Quick +{remainingNeeded}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  setReviewTarget({ kind: "add_from_list", item })
                                }
                                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                                  isCaptured
                                    ? "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                                    : "bg-indigo-600 text-white hover:bg-indigo-700"
                                }`}
                              >
                                <ShoppingCart className="h-3.5 w-3.5" />
                                Add to Cart
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}

          {/* Hidden for now */}
          {dismissedItems.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setHiddenExpanded((v) => !v)}
                className="flex w-full items-center justify-between px-3.5 py-2.5 text-xs font-semibold text-slate-600 dark:text-slate-300"
              >
                <span className="flex items-center gap-1.5">
                  {hiddenExpanded ? (
                    <ChevronDown className="h-4 w-4" />
                  ) : (
                    <ChevronRight className="h-4 w-4" />
                  )}
                  Hidden for now ({dismissedItems.length})
                </span>
              </button>
              {hiddenExpanded && (
                <ul className="divide-y divide-slate-100 border-t border-slate-100 dark:divide-slate-800 dark:border-slate-800">
                  {dismissedItems.map((d) => (
                    <li
                      key={d.product_id}
                      className="flex items-center justify-between px-3.5 py-2 text-sm"
                    >
                      <div>
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          {d.name}
                        </span>
                        <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">
                          {d.category_name}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleRestoreDismissed(d.product_id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Restore
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: IN CART */}
      {shopping && activeTab === "cart" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {cartItems.length > 0 && (
                <button
                  type="button"
                  disabled={clearingCart}
                  onClick={() => void handleClearCart()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-rose-700 hover:bg-rose-50 dark:border-slate-700 dark:bg-slate-900 dark:text-rose-300 dark:hover:bg-rose-500/10 disabled:opacity-50"
                >
                  <Trash2 className="h-4 w-4" />
                  Clear Cart
                </button>
              )}
              {receiptMatchEnabled && cartItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => setReceiptMatchOpen(true)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
                >
                  <ReceiptText className="h-4 w-4" />
                  Match Receipt
                  <span
                    aria-hidden="true"
                    className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                  >
                    Beta
                  </span>
                </button>
              )}
            </div>

            <div className="hidden items-center gap-2 lg:flex">
              <button
                type="button"
                onClick={() =>
                  openScanner(
                    "purchase",
                    selectedStoreId != null
                      ? { purchaseDestination: "cart", defaultStoreId: selectedStoreId }
                      : { purchaseDestination: "cart" }
                  )
                }
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                <ScanBarcode className="h-4 w-4" />
                Scan to Cart
              </button>
              {cartItems.length > 0 && (
                <button
                  type="button"
                  disabled={committing}
                  onClick={handleFinishAndPrintClick}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {printersEnabled ? (
                    <Printer className="h-4 w-4" />
                  ) : (
                    <PackageCheck className="h-4 w-4" />
                  )}
                  {committing
                    ? "Finishing..."
                    : printersEnabled
                      ? "Finish & Print"
                      : "Finish Shopping"}
                </button>
              )}
            </div>
          </div>

          {cartItems.length === 0 ? (
            <div
              data-testid="cart-empty-state"
              className="rounded-2xl border border-dashed border-slate-200 px-6 py-16 text-center dark:border-slate-800"
            >
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Your cart is empty. Add items from the List tab or scan products in.
              </p>
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                  openScanner(
                    "purchase",
                    selectedStoreId != null
                      ? { purchaseDestination: "cart", defaultStoreId: selectedStoreId }
                      : { purchaseDestination: "cart" }
                  )
                }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  <ScanBarcode className="h-3.5 w-3.5" />
                  Scan Item to Cart
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("list")}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Browse List
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Needs details group floating at top */}
              {needsDetailsItems.length > 0 && (
                <section
                  data-testid="needs-details-section"
                  className="space-y-2.5"
                >
                  <div className="flex items-center justify-between px-1">
                    <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                      <AlertCircle className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                      Needs Details ({needsDetailsItems.length})
                    </h3>
                  </div>

                  <div className="grid grid-cols-1 gap-3">
                    {needsDetailsItems.map((item) => (
                      <div
                        key={item.id}
                        className="flex flex-col justify-between rounded-2xl border border-amber-300/80 bg-white p-4 dark:border-amber-500/35 dark:bg-slate-900/70"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {item.product_name}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleRemoveCartItem(item.id)}
                              aria-label={`Remove ${item.product_name} from cart`}
                              title="Remove from cart"
                              className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                          <div className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                            Default due: {formatShortDate(item.effective_due_on_date)} &bull;{" "}
                            {item.default_location_name}
                          </div>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                              Qty {item.quantity}
                            </span>
                            {formatShoppingMeasurement(item) && (
                              <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                                {formatShoppingMeasurement(item)}
                              </span>
                            )}
                            {item.store_name && (
                              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                {item.store_name}
                              </span>
                            )}
                            {item.item_price_cents != null && (
                              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                                {formatMinorUnits(item.item_price_cents, currencyCode)}
                              </span>
                            )}
                            {item.going_to_freezer && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-xs font-medium text-sky-800 dark:bg-sky-500/20 dark:text-sky-300">
                                <Snowflake className="h-3 w-3" />
                                Freezer
                              </span>
                            )}
                          </div>

                          <div className="ml-auto flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setReviewTarget({ kind: "single", cartItem: item })
                              }
                              className="rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-700"
                            >
                              Add Details
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Confirmed Cart Items */}
              {confirmedCartItems.length > 0 && (
                <section
                  data-testid="confirmed-cart-section"
                  className="space-y-2.5"
                >
                  <div className="flex items-center justify-between px-1">
                    <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      Ready ({confirmedCartItems.length})
                    </h3>
                  </div>
                  <div className="grid grid-cols-1 gap-3">
                    {confirmedCartItems.map((item) => (
                      <div
                        key={item.id}
                        className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/70"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {item.product_name}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleRemoveCartItem(item.id)}
                              aria-label={`Remove ${item.product_name} from cart`}
                              title="Remove from cart"
                              className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                          <div className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                            Due: {formatShortDate(item.effective_due_on_date || item.due_on_date)}
                            {item.notes ? ` · ${item.notes}` : ""}
                          </div>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {item.variant_name && item.variant_name !== "Default" && (
                              <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                                {item.variant_name}
                              </span>
                            )}
                            {formatShoppingMeasurement(item) && (
                              <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                                {formatShoppingMeasurement(item)}
                              </span>
                            )}
                            {item.store_name && (
                              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                {item.store_name}
                              </span>
                            )}
                            {item.item_price_cents != null && (
                              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                                {formatMinorUnits(item.item_price_cents, currencyCode)}
                              </span>
                            )}
                            {item.going_to_freezer && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-xs font-medium text-sky-800 dark:bg-sky-500/20 dark:text-sky-300">
                                <Snowflake className="h-3 w-3" />
                                Freezer
                              </span>
                            )}
                          </div>

                          <div className="ml-auto flex shrink-0 items-center gap-1.5">
                            <div className="flex items-center rounded-lg border border-slate-200 dark:border-slate-700">
                              <button
                                type="button"
                                onClick={() => void handleStepCartQty(item, -1)}
                                aria-label={`Decrease ${item.product_name} quantity`}
                                className="px-2 py-1 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <span className="px-2 text-xs font-semibold text-slate-900 dark:text-white">
                                {item.quantity}
                              </span>
                              <button
                                type="button"
                                onClick={() => void handleStepCartQty(item, 1)}
                                aria-label={`Increase ${item.product_name} quantity`}
                                className="px-2 py-1 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>

                            <button
                              type="button"
                              onClick={() =>
                                setReviewTarget({ kind: "single", cartItem: item })
                              }
                              aria-label={`Edit ${item.product_name}`}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              Edit
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 3: PUT AWAY */}
      {shopping && activeTab === "put-away" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              {printersEnabled && putAwayItems.length > 0 && (
                <button
                  type="button"
                  disabled={reprinting}
                  onClick={() => void handleReprintLabels()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                >
                  <RotateCcw className="h-4 w-4" />
                  {reprinting ? "Printing..." : "Reprint Labels"}
                </button>
              )}
            </div>

            {putAwayItems.length > 0 && (
              <div className="hidden items-center gap-2 lg:flex">
                <button
                  type="button"
                  disabled={transferring || selectedPutAwayIds.length === 0}
                  onClick={() => {
                    setPutAwayLocId(0);
                    setSetAsDefaultLocation(false);
                    setLocationScanError(null);
                    setLocationScanOpen(true);
                  }}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  <MapPin className="h-4 w-4" />
                  Set Location
                </button>
                <button
                  type="button"
                  disabled={completingPutAway}
                  onClick={() => void handleDonePutAway()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {selectedPutAwayIds.length > 0 ? "Default Location" : "Done"}
                </button>
              </div>
            )}
          </div>

          {putAwayItems.length === 0 ? (
            <div
              data-testid="put-away-empty-state"
              className="rounded-2xl border border-dashed border-slate-200 px-6 py-16 text-center dark:border-slate-800"
            >
              <p className="text-sm text-slate-600 dark:text-slate-400">
                All purchased items have been put away.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab("list")}
                className="mt-3 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                Back to List
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3">
              {putAwayGroups.map((group) => {
                if (group.items.length === 1) {
                  const item = group.items[0];
                  const selected = selectedPutAwayIds.includes(item.item_id);
                  const locLabel = item.location_name || item.default_location_name;
                  return (
                    <div
                      key={item.item_id}
                      onClick={() => togglePutAwaySelection(item.item_id)}
                      className={`flex cursor-pointer flex-col justify-between rounded-2xl border p-4 transition ${
                        selected
                          ? "border-indigo-400 bg-indigo-50/50 dark:border-indigo-500/60 dark:bg-indigo-500/10"
                          : "border-slate-200 bg-white hover:border-indigo-500/60 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900/70 dark:hover:bg-slate-900"
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {item.product_name}
                          </span>
                          <input
                            type="checkbox"
                            checked={selected}
                            onClick={(e) => e.stopPropagation()}
                            onChange={() => togglePutAwaySelection(item.item_id)}
                            aria-label={`Select ${item.product_name}`}
                            className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer rounded border-slate-300 bg-white text-indigo-600 focus:ring-indigo-500 dark:border-slate-600 dark:bg-slate-950"
                          />
                        </div>
                        <div className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                          Due: {formatShortDate(item.due_on_date)} &bull; {locLabel}
                        </div>
                      </div>

                      {(item.variant_name && item.variant_name !== "Default") ||
                      item.going_to_freezer ||
                      formatShoppingMeasurement(item) ? (
                        <div className="mt-3 flex flex-wrap items-center gap-1.5">
                          {item.variant_name && item.variant_name !== "Default" && (
                            <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                              {item.variant_name}
                            </span>
                          )}
                          {formatShoppingMeasurement(item) && (
                            <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                              {formatShoppingMeasurement(item)}
                            </span>
                          )}
                          {item.going_to_freezer && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-xs font-medium text-sky-800 dark:bg-sky-500/20 dark:text-sky-300">
                              <Snowflake className="h-3 w-3" />
                              Freezer
                            </span>
                          )}
                        </div>
                      ) : null}
                    </div>
                  );
                }

                const groupItemIds = group.items.map((i) => i.item_id);
                const selectedCount = groupItemIds.filter((id) =>
                  selectedPutAwayIds.includes(id)
                ).length;
                const allSelected = selectedCount === group.items.length;
                const someSelected = selectedCount > 0 && !allSelected;
                const isExpanded = Boolean(expandedPutAwayGroups[group.product_id]);
                const uniqueDueDates = Array.from(
                  new Set(group.items.map((i) => formatShortDate(i.due_on_date)))
                );
                const uniqueLocations = Array.from(
                  new Set(group.items.map((i) => i.location_name || i.default_location_name))
                );
                const dueSummary =
                  uniqueDueDates.length === 1 ? uniqueDueDates[0] : "Multiple due dates";
                const locSummary =
                  uniqueLocations.length === 1 ? uniqueLocations[0] : "Multiple locations";

                return (
                  <div
                    key={`product-group-${group.product_id}`}
                    data-testid={`put-away-group-${group.product_id}`}
                    className={`rounded-2xl border transition ${
                      allSelected
                        ? "border-indigo-400 bg-indigo-50/50 dark:border-indigo-500/60 dark:bg-indigo-500/10"
                        : someSelected
                          ? "border-indigo-300/80 bg-white dark:border-indigo-500/40 dark:bg-slate-900/70"
                          : "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/70"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 p-4">
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        aria-label={`${isExpanded ? "Collapse" : "Expand"} ${group.product_name} (${group.items.length})`}
                        onClick={() => togglePutAwayGroupExpanded(group.product_id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {group.product_name}
                          </span>
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                            {group.items.length} items
                          </span>
                          {someSelected && (
                            <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-xs font-semibold text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300">
                              {selectedCount} selected
                            </span>
                          )}
                          {isExpanded ? (
                            <ChevronDown className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
                          ) : (
                            <ChevronRight className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
                          )}
                        </div>
                        <div className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                          Due: {dueSummary} &bull; {locSummary}
                        </div>
                      </button>

                      <input
                        type="checkbox"
                        checked={allSelected}
                        ref={(el) => {
                          if (el) {
                            el.indeterminate = someSelected;
                          }
                        }}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() => togglePutAwayGroupSelection(groupItemIds)}
                        aria-label={`Select all ${group.product_name}`}
                        className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer rounded border-slate-300 bg-white text-indigo-600 focus:ring-indigo-500 dark:border-slate-600 dark:bg-slate-950"
                      />
                    </div>

                    {isExpanded && (
                      <div className="space-y-2 border-t border-slate-200/80 px-4 pb-4 pt-3 dark:border-slate-800">
                        {group.items.map((item, idx) => {
                          const selected = selectedPutAwayIds.includes(item.item_id);
                          const locLabel = item.location_name || item.default_location_name;
                          return (
                            <div
                              key={item.item_id}
                              onClick={() => togglePutAwaySelection(item.item_id)}
                              className={`flex cursor-pointer flex-col justify-between rounded-xl border p-3 transition ${
                                selected
                                  ? "border-indigo-400 bg-indigo-50/70 dark:border-indigo-500/60 dark:bg-indigo-500/15"
                                  : "border-slate-200/90 bg-slate-50/70 hover:border-indigo-500/60 dark:border-slate-800 dark:bg-slate-950/50"
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                                      #{idx + 1}
                                    </span>
                                    {item.variant_name && item.variant_name !== "Default" && (
                                      <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                                        {item.variant_name}
                                      </span>
                                    )}
                                    {formatShoppingMeasurement(item) && (
                                      <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                                        {formatShoppingMeasurement(item)}
                                      </span>
                                    )}
                                    {item.going_to_freezer && (
                                      <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-xs font-medium text-sky-800 dark:bg-sky-500/20 dark:text-sky-300">
                                        <Snowflake className="h-3 w-3" />
                                        Freezer
                                      </span>
                                    )}
                                  </div>
                                  <div className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                                    Due: {formatShortDate(item.due_on_date)} &bull; {locLabel}
                                  </div>
                                </div>

                                <input
                                  type="checkbox"
                                  checked={selected}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={() => togglePutAwaySelection(item.item_id)}
                                  aria-label={`Select ${item.product_name} #${idx + 1}`}
                                  className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer rounded border-slate-300 bg-white text-indigo-600 focus:ring-indigo-500 dark:border-slate-600 dark:bg-slate-950"
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Soft Finish & Print Confirmation Sheet */}
      {finishConfirmOpen && (
        <ModalBackdrop
          onClose={() => setFinishConfirmOpen(false)}
          ariaLabel="Review items before finishing"
          className="flex items-end justify-center sm:items-center"
        >
          <div className="w-full max-w-md space-y-4 rounded-t-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-950 sm:rounded-2xl">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              {needsDetailsItems.length}{" "}
              {needsDetailsItems.length === 1
                ? "item still needs details"
                : "items still need details"}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              You have items in your cart checked off with defaults. Review their
              variants, expiration dates, or freezer settings before labels print, or
              use defaults anyway.
            </p>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => {
                  setFinishConfirmOpen(false);
                  setReviewTarget({
                    kind: "queue",
                    cartItems: needsDetailsItems,
                  });
                }}
                className="w-full rounded-lg bg-indigo-600 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                Review items ({needsDetailsItems.length})
              </button>
              <button
                type="button"
                disabled={committing}
                onClick={() => void commitCart()}
                className="w-full rounded-lg border border-slate-300 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                Use defaults &amp; Print anyway
              </button>
            </div>
          </div>
        </ModalBackdrop>
      )}

      {/* Cohesive Cart Review / Enrich Modal */}
      {reviewTarget && (
        <CartReviewModal
          target={reviewTarget}
          categories={categories}
          locations={locations}
          stores={layouts}
          defaultStoreId={selectedStoreId}
          onClose={() => setReviewTarget(null)}
          onShoppingUpdated={applyShoppingUpdate}
          onFinishAndPrint={commitCart}
        />
      )}

      {/* Receipt Scan & Price Review Modal */}
      {receiptMatchOpen && (
        <ReceiptMatchModal
          stores={layouts}
          cartItems={cartItems}
          currencyCode={currencyCode}
          onClose={() => setReceiptMatchOpen(false)}
          onApplied={applyShoppingUpdate}
        />
      )}

      {/* Set Location Modal (Scan Location QR or pick from HierarchySelect) */}
      {locationScanOpen && (
        <ModalBackdrop
          onClose={() => {
            setSetAsDefaultLocation(false);
            setLocationScanError(null);
            setLocationScanOpen(false);
          }}
          ariaLabel="Set Location"
          className="flex items-end justify-center sm:items-center"
        >
          <div className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950 sm:rounded-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <div className="min-w-0">
                <h2 className="truncate text-base font-semibold text-slate-900 dark:text-white">
                  Set Location
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Scan a location QR label or choose a destination for{" "}
                  {selectedPutAwayIds.length} selected item
                  {selectedPutAwayIds.length === 1 ? "" : "s"}.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSetAsDefaultLocation(false);
                  setLocationScanError(null);
                  setLocationScanOpen(false);
                }}
                aria-label="Close set location modal"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-4">
              <BarcodeScanner
                active={locationScanOpen}
                allowQrCodes={true}
                defaultCameraEnabled={shouldAutoStartCamera()}
                placeholder="Scan location QR code..."
                onScan={(code) => void handleLocationQrCapture(code)}
              />

              {locationScanError && (
                <div className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-200">
                  {locationScanError}
                </div>
              )}

              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
                <span className="mx-3 shrink-0 text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Or select a location
                </span>
                <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
              </div>

              <div className="space-y-3">
                <HierarchySelect
                  items={locations}
                  value={putAwayLocId || null}
                  onChange={(id) => {
                    const nextLocId = id || 0;
                    setPutAwayLocId(nextLocId);
                    if (
                      !nextLocId ||
                      !selectedPutAwayItems.some((item) => item.default_location_id !== nextLocId)
                    ) {
                      setSetAsDefaultLocation(false);
                    }
                  }}
                  placeholder="Select destination location..."
                  ariaLabel="Put away location"
                />
                {hasNonDefaultPutAwayTarget && (
                  <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-900/60">
                    <input
                      type="checkbox"
                      checked={setAsDefaultLocation}
                      onChange={(e) => setSetAsDefaultLocation(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <div className="min-w-0 flex-1 text-xs">
                      <div className="font-medium text-slate-900 dark:text-white">
                        {selectedPutAwayProducts.length === 1
                          ? `Also set as default location for ${selectedPutAwayProducts[0].name}`
                          : "Set as default location"}
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        Future purchases and shopping commits will default to this location.
                      </p>
                    </div>
                  </label>
                )}
                <button
                  type="button"
                  disabled={
                    !putAwayLocId ||
                    transferring ||
                    selectedPutAwayIds.length === 0
                  }
                  onClick={async () => {
                    if (!putAwayLocId || selectedPutAwayIds.length === 0) return;
                    await handleTransferToLocation(
                      selectedPutAwayIds,
                      putAwayLocId,
                      setAsDefaultLocation && hasNonDefaultPutAwayTarget
                    );
                    setSetAsDefaultLocation(false);
                    setLocationScanError(null);
                    setLocationScanOpen(false);
                  }}
                  className="w-full rounded-lg bg-indigo-600 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  Move {selectedPutAwayIds.length} Item
                  {selectedPutAwayIds.length === 1 ? "" : "s"}
                </button>
              </div>
            </div>
          </div>
        </ModalBackdrop>
      )}

      {/* Floating error & status toasts matching Inventory pages */}
      {pageError && (
        <div
          role="alert"
          className="fixed inset-x-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-md items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800 shadow-2xl dark:border-rose-500/40 dark:bg-rose-950/95 dark:text-rose-200 lg:bottom-6"
        >
          <span>{pageError}</span>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={() => setPageError(null)}
            className="rounded p-0.5 hover:bg-rose-200/60 dark:hover:bg-rose-900"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {statusNotice && !pageError && (
        <div
          role="status"
          data-testid="shopping-status-toast"
          className="fixed inset-x-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-md items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white/95 px-4 py-2.5 text-xs text-slate-800 shadow-2xl backdrop-blur dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-100 lg:bottom-6"
        >
          <span className="truncate font-medium">{statusNotice}</span>
          <button
            type="button"
            aria-label="Dismiss status toast"
            onClick={dismissStatusNotice}
            className="rounded p-0.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
