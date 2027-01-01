import React, { useEffect, useMemo, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, HelpCircle, Loader2, Plus, RotateCcw, ScanBarcode, Sparkles, X } from "lucide-react";
import {
  apiFetch,
  Category,
  fetchCategoryFields,
  invalidateInventoryQueries,
  Item,
  LabelPrintMode,
  Location,
  openPDFForPrint,
  PrintLabelResponse,
  Product,
  ScanResolution,
  ShoppingState,
  StoreLayout,
  useCurrencyCode,
  useDefaultLabelPrintMode,
  usePrintersEnabled,
  Variant,
} from "../api";
import { BarcodeScanner, type BarcodeScannerHandle, type ScanSource } from "./BarcodeScanner";
import { shouldAutoStartCamera } from "../utils/scannerPreferences";
import {
  CustomFieldDraftMap,
  serializeCustomFieldsDraft,
  validateRequiredCustomFieldsDraft,
} from "./CustomFieldsInputs";
import { useHelp } from "./HelpContext";
import { HierarchyPath } from "./HierarchyPath";
import { HierarchyCreateInput, HierarchySelect } from "./HierarchySelect";
import { ModalSheet } from "./ModalBackdrop";
import { NumberInput } from "./NumberInput";
import {
  EMPTY_MEASUREMENT,
  hasPositiveMeasurement,
  MeasurementDraft,
  measurementFromEntity,
  measurementFromLLM,
  measurementToPayload,
  measurementToVariantWorkflowPayload,
  productDefaultUnitDraft,
  resolveItemMeasurementDraft,
} from "./MeasurementFields";
import { PurchaseDestination, PurchaseItemForm } from "./shopping/PurchaseItemForm";
import { PartialStockControl } from "./products/PartialStockControl";
import {
  computeItemPriceMinorUnits,
  parsePriceInputToMinorUnits,
  PriceEntryMode,
} from "../utils/currency";
import { computeDefaultDueISO, localTodayISO } from "../utils/dueDate";
import { classifyUpcProduct, formatUpcHint, lookupUpcBarcode } from "../utils/upcLookup";

export type ScanMode = "purchase" | "consume" | "transfer" | "inventory";
export type ConsumeAction = "used" | "spoiled" | "open";

interface ScannerDrawerProps {
  open: boolean;
  initialMode?: ScanMode;
  requestedMode?: ScanMode;
  defaultPurchaseDestination?: PurchaseDestination;
  defaultStoreId?: number | null;
  defaultLocationId?: number | null;
  onClose: () => void;
  categories: Category[];
  locations: Location[];
}

interface UndoToast {
  message: string;
  itemId: number;
  patch: Record<string, unknown>;
}

interface InventorySummary {
  to_consume: Item[];
  to_transfer: Item[];
  to_confirm: Item[];
  to_create: Array<{ product_id: number; product_name: string; quantity: number; due_on_date: string | null }>;
}

export const SCAN_MODE_STORAGE_KEY = "itemized.scanMode";
const SCANNER_PURCHASE_FORM_ID = "scanner-purchase-form";

const MODES = [
  {
    id: "purchase",
    labelKey: "scanner.modes.purchase",
    activeClass: "border-emerald-600 text-slate-900 dark:border-emerald-400 dark:text-white",
  },
  {
    id: "consume",
    labelKey: "scanner.modes.consume",
    activeClass: "border-amber-600 text-slate-900 dark:border-amber-400 dark:text-white",
  },
  {
    id: "transfer",
    labelKey: "scanner.modes.transfer",
    activeClass: "border-indigo-600 text-slate-900 dark:border-indigo-400 dark:text-white",
  },
  {
    id: "inventory",
    labelKey: "scanner.modes.inventory",
    activeClass: "border-indigo-600 text-slate-900 dark:border-indigo-400 dark:text-white",
  },
] as const;

const CONSUME_ACTIONS = [
  { id: "used", labelKey: "scanner.used", activeClass: "bg-white text-amber-700 shadow-xs dark:bg-slate-800 dark:text-amber-300" },
  { id: "open", labelKey: "scanner.modes.open", activeClass: "bg-white text-amber-700 shadow-xs dark:bg-slate-800 dark:text-amber-300" },
  { id: "spoiled", labelKey: "scanner.spoiled", activeClass: "bg-white text-rose-700 shadow-xs dark:bg-slate-800 dark:text-rose-300" },
] as const;

function normalizeScanMode(value: string | null | undefined): ScanMode | null {
  if (!value) return null;
  if (value === "open") return "consume";
  return MODES.some((m) => m.id === value) ? (value as ScanMode) : null;
}

function sortLevelItems(items: Item[]): Item[] {
  return [...items].sort((a, b) => {
    const aOpen = a.opened_on_date ? 0 : 1;
    const bOpen = b.opened_on_date ? 0 : 1;
    return aOpen - bOpen;
  });
}

function formatItemLabel(productName: string, itemName?: string | null): string {
  const trimmed = itemName?.trim();
  return trimmed ? `${productName} — ${trimmed}` : productName;
}

function readSavedScanMode(): ScanMode | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    const saved = window.localStorage.getItem(SCAN_MODE_STORAGE_KEY);
    return normalizeScanMode(saved);
  } catch {
    return null;
  }
}

function writeSavedScanMode(mode: ScanMode): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(SCAN_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage errors (e.g., private browsing / quota exceeded)
  }
}

export const ScannerDrawer: React.FC<ScannerDrawerProps> = ({
  open,
  initialMode,
  requestedMode,
  defaultPurchaseDestination = "immediate",
  defaultStoreId = null,
  defaultLocationId = null,
  onClose,
  categories,
  locations,
}) => {
  const [mode, setMode] = useState<ScanMode>(
    () => normalizeScanMode(requestedMode) ?? readSavedScanMode() ?? normalizeScanMode(initialMode) ?? "purchase"
  );
  const [purchaseDestination, setPurchaseDestination] = useState<PurchaseDestination>(defaultPurchaseDestination);
  const [consumeAction, setConsumeAction] = useState<ConsumeAction>("used");

  useEffect(() => {
    const normalized = normalizeScanMode(requestedMode);
    if (open && normalized) {
      setMode(normalized);
    }
  }, [open, requestedMode]);

  useEffect(() => {
    if (open) {
      setPurchaseDestination(defaultPurchaseDestination);
      // Never carry a transient sub-action (Spoiled/Open/Level) into a fresh scanning session.
      setConsumeAction("used");
    }
  }, [open, defaultPurchaseDestination]);

  const handleModeChange = (next: ScanMode) => {
    setMode(next);
    writeSavedScanMode(next);
  };

  if (!open) return null;

  return (
    <ScannerDrawerContent
      mode={mode}
      onModeChange={handleModeChange}
      purchaseDestination={purchaseDestination}
      onPurchaseDestinationChange={setPurchaseDestination}
      consumeAction={consumeAction}
      onConsumeActionChange={setConsumeAction}
      defaultStoreId={defaultStoreId}
      defaultLocationId={defaultLocationId}
      onClose={onClose}
      categories={categories}
      locations={locations}
    />
  );
};

interface ScannerDrawerContentProps {
  mode: ScanMode;
  onModeChange: (mode: ScanMode) => void;
  purchaseDestination: PurchaseDestination;
  onPurchaseDestinationChange: (dest: PurchaseDestination) => void;
  consumeAction: ConsumeAction;
  onConsumeActionChange: (action: ConsumeAction) => void;
  defaultStoreId: number | null;
  defaultLocationId: number | null;
  onClose: () => void;
  categories: Category[];
  locations: Location[];
}

const ScannerDrawerContent: React.FC<ScannerDrawerContentProps> = ({
  mode,
  onModeChange,
  purchaseDestination,
  onPurchaseDestinationChange,
  consumeAction,
  onConsumeActionChange,
  defaultStoreId,
  defaultLocationId,
  onClose,
  categories,
  locations,
}) => {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const printersEnabled = usePrintersEnabled();
  const defaultLabelPrintMode = useDefaultLabelPrintMode();
  const defaultLabelPrintModeRef = useRef<LabelPrintMode>(defaultLabelPrintMode);
  defaultLabelPrintModeRef.current = defaultLabelPrintMode;
  const printModeManuallyEditedRef = useRef(false);
  const currencyCode = useCurrencyCode();
  const { openHelpForScreen } = useHelp();
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toast, setToast] = useState<UndoToast | null>(null);
  const [createdCategories, setCreatedCategories] = useState<Category[]>([]);
  const [createdLocations, setCreatedLocations] = useState<Location[]>([]);

  const effectiveCategories = React.useMemo(() => {
    const map = new Map<number, Category>();
    for (const c of categories) map.set(c.id, c);
    for (const c of createdCategories) if (!map.has(c.id)) map.set(c.id, c);
    return Array.from(map.values());
  }, [categories, createdCategories]);
  const effectiveCategoriesRef = useRef<Category[]>(effectiveCategories);
  effectiveCategoriesRef.current = effectiveCategories;

  const effectiveLocations = React.useMemo(() => {
    const map = new Map<number, Location>();
    for (const l of locations) map.set(l.id, l);
    for (const l of createdLocations) if (!map.has(l.id)) map.set(l.id, l);
    return Array.from(map.values());
  }, [locations, createdLocations]);
  const effectiveLocationsRef = useRef<Location[]>(effectiveLocations);
  effectiveLocationsRef.current = effectiveLocations;

  const handleCreateCategory = async (input: HierarchyCreateInput): Promise<Category> => {
    const res = await apiFetch<{ category: Category }>("/api/categories", {
      method: "POST",
      body: JSON.stringify({ name: input.name, parent_id: input.parent_id }),
    });
    setCreatedCategories((prev) => [...prev, res.category]);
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
    setCreatedLocations((prev) => [...prev, res.location]);
    void qc.invalidateQueries({ queryKey: ["locations"] });
    return res.location;
  };

  // Purchase state (flattened: Confirm & Add + expandable variant/barcode section)
  const [purchaseProduct, setPurchaseProduct] = useState<Product | null>(null);
  const [creatingNew, setCreatingNew] = useState(false);
  const [newProdName, setNewProdName] = useState("");
  const [newProdCatId, setNewProdCatId] = useState<number>(0);
  const [newProdLocId, setNewProdLocId] = useState<number>(0);
  const [newProdDueDays, setNewProdDueDays] = useState("");
  const [newProdUseAvg, setNewProdUseAvg] = useState(true);
  const [newProdTrackDueDates, setNewProdTrackDueDates] = useState(true);
  const [newProdDueMode, setNewProdDueMode] = useState<"rolling" | "fixed" | "manual">("rolling");
  const [newProdMinStock, setNewProdMinStock] = useState("");
  const [newProdTrackPartialStock, setNewProdTrackPartialStock] = useState(false);
  const [newProdReplenishLeadDays, setNewProdReplenishLeadDays] = useState("");
  const [purchaseBarcode, setPurchaseBarcode] = useState("");
  const [purchaseBarcodeQty, setPurchaseBarcodeQty] = useState(1);
  const [secondBarcode, setSecondBarcode] = useState("");
  const [secondBarcodeQty, setSecondBarcodeQty] = useState(1);
  const [variantId, setVariantId] = useState<number | null>(null);
  const [variantName, setVariantName] = useState("");
  const [showVariantSection, setShowVariantSection] = useState(false);
  const [purchaseQty, setPurchaseQty] = useState(1);
  const [purchaseLocId, setPurchaseLocId] = useState<number>(0);
  const [setAsDefaultLocation, setSetAsDefaultLocation] = useState(false);
  const [purchasedOn, setPurchasedOn] = useState(() => localTodayISO());
  const [purchaseDueDate, setPurchaseDueDate] = useState("");
  const [dueManuallyEdited, setDueManuallyEdited] = useState(false);
  const [goingToFreezer, setGoingToFreezer] = useState(false);
  const [purchaseStoreId, setPurchaseStoreId] = useState<number | null>(defaultStoreId);
  const [itemPriceInput, setItemPriceInput] = useState("");
  const [priceMode, setPriceMode] = useState<PriceEntryMode>("each");
  const [createdStores, setCreatedStores] = useState<StoreLayout[]>([]);
  const [purchaseItemName, setPurchaseItemName] = useState("");
  const [notes, setNotes] = useState("");
  const [purchaseCustomFields, setPurchaseCustomFields] = useState<CustomFieldDraftMap>({});
  const [newProdCustomFields, setNewProdCustomFields] = useState<CustomFieldDraftMap>({});
  const [variantCustomFields, setVariantCustomFields] = useState<CustomFieldDraftMap>({});
  const [purchasePrintMode, setPurchasePrintMode] = useState<LabelPrintMode>(() => defaultLabelPrintMode);
  useEffect(() => {
    if (!purchaseProduct && !printModeManuallyEditedRef.current) {
      setPurchasePrintMode(defaultLabelPrintMode);
    }
  }, [purchaseProduct, defaultLabelPrintMode]);
  const [submittingPurchase, setSubmittingPurchase] = useState(false);
  const [purchaseSearchHits, setPurchaseSearchHits] = useState<Product[]>([]);
  const [purchaseExistingQuery, setPurchaseExistingQuery] = useState("");
  const [llmMatchedProduct, setLlmMatchedProduct] = useState<Product | null>(null);
  const [liveSimilarProducts, setLiveSimilarProducts] = useState<Product[]>([]);
  const [upcHint, setUpcHint] = useState<string | null>(null);
  const [classifyWarning, setClassifyWarning] = useState<string | null>(null);
  const [lookupPhase, setLookupPhase] = useState<"idle" | "upc" | "classify">("idle");
  const [newProdMeasurement, setNewProdMeasurement] = useState<MeasurementDraft>(EMPTY_MEASUREMENT);
  const [newProdUseItemMeasurements, setNewProdUseItemMeasurements] = useState(false);
  const [itemMeasurement, setItemMeasurement] = useState<MeasurementDraft>(EMPTY_MEASUREMENT);
  const [variantMeasurement, setVariantMeasurement] = useState<MeasurementDraft>(EMPTY_MEASUREMENT);
  const [scanTarget, setScanTarget] = useState<null | "primary_barcode" | "second_barcode">(null);
  const lookupSeqRef = useRef(0);
  const userEditedNameRef = useRef(false);
  const userEditedCatRef = useRef(false);
  const userEditedLocRef = useRef(false);
  const userEditedProdMeasRef = useRef(false);
  const userEditedItemMeasRef = useRef(false);
  const userEditedVarMeasRef = useRef(false);

  const applyCategoryDefaultLocation = (catId: number) => {
    if (userEditedLocRef.current || !catId) return;
    const cat = effectiveCategoriesRef.current.find((c) => c.id === catId);
    const effLocId = cat?.effective_default_location_id;
    if (!effLocId) return;
    const loc = effectiveLocationsRef.current.find((l) => l.id === effLocId);
    if (!loc) return;
    setNewProdLocId(loc.id);
    setPurchaseLocId(loc.id);
    setGoingToFreezer(loc.is_freezer);
  };
  const itemNameInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingFocusItemName, setPendingFocusItemName] = useState(false);

  const activePurchaseCategoryId = creatingNew
    ? newProdCatId
    : (purchaseProduct?.category_id ?? 0);
  const { data: purchaseCatFieldsData } = useQuery({
    queryKey: ["category-fields", activePurchaseCategoryId],
    queryFn: () => fetchCategoryFields(activePurchaseCategoryId),
    enabled: activePurchaseCategoryId > 0,
  });
  const purchaseItemCustomFields = useMemo(
    () => (purchaseCatFieldsData?.fields ?? []).filter((f) => f.scope === "item"),
    [purchaseCatFieldsData]
  );
  const purchaseProductCustomFields = useMemo(
    () => (purchaseCatFieldsData?.fields ?? []).filter((f) => f.scope === "product"),
    [purchaseCatFieldsData]
  );
  const inheritedForNewVariant = useMemo(() => {
    if (!creatingNew) return purchaseProduct?.custom_fields;
    if (purchaseProductCustomFields.length === 0) return undefined;
    const ser = serializeCustomFieldsDraft(purchaseProductCustomFields, newProdCustomFields);
    if (ser.error) return undefined;
    const map: Record<string, string | number | boolean> = {};
    for (const [k, v] of Object.entries(ser.payload)) {
      if (v !== null) map[k] = v;
    }
    return map;
  }, [creatingNew, purchaseProduct?.custom_fields, purchaseProductCustomFields, newProdCustomFields]);

  const PURCHASE_CAMERA_HOLD_MS = 220;

  // Camera control lifted from BarcodeScanner so Purchase can pause/resume it.
  const [initialCameraEnabled] = useState(() => shouldAutoStartCamera());
  const [cameraEnabled, setCameraEnabled] = useState(initialCameraEnabled);
  const cameraEnabledRef = useRef(cameraEnabled);
  cameraEnabledRef.current = cameraEnabled;
  const resumeCameraAfterPurchaseRef = useRef(false);
  const scannerRef = useRef<BarcodeScannerHandle | null>(null);
  const focusFrameRef = useRef<number | null>(null);
  const [decodeLocked, setDecodeLocked] = useState(false);
  const purchasePauseTimerRef = useRef<number | null>(null);
  const lastCameraScanAtRef = useRef<number | null>(null);

  const clearPendingPurchasePause = (unlock = true) => {
    if (purchasePauseTimerRef.current !== null) {
      window.clearTimeout(purchasePauseTimerRef.current);
      purchasePauseTimerRef.current = null;
    }
    if (unlock) {
      setDecodeLocked(false);
    }
  };

  useEffect(() => {
    return () => {
      if (purchasePauseTimerRef.current !== null) {
        window.clearTimeout(purchasePauseTimerRef.current);
        purchasePauseTimerRef.current = null;
      }
      if (focusFrameRef.current !== null) {
        window.cancelAnimationFrame(focusFrameRef.current);
        focusFrameRef.current = null;
      }
    };
  }, []);

  const focusScannerInputIfCameraOff = () => {
    if (cameraEnabledRef.current || resumeCameraAfterPurchaseRef.current) return;
    if (focusFrameRef.current !== null) {
      window.cancelAnimationFrame(focusFrameRef.current);
    }
    focusFrameRef.current = window.requestAnimationFrame(() => {
      focusFrameRef.current = null;
      scannerRef.current?.focusInput();
    });
  };

  const pauseCameraForPurchase = () => {
    if (!cameraEnabledRef.current) {
      clearPendingPurchasePause(true);
      lastCameraScanAtRef.current = null;
      return;
    }
    resumeCameraAfterPurchaseRef.current = true;
    const capturedAt = lastCameraScanAtRef.current;
    lastCameraScanAtRef.current = null;
    const remaining =
      capturedAt !== null ? Math.max(0, PURCHASE_CAMERA_HOLD_MS - (Date.now() - capturedAt)) : 0;

    if (remaining > 0) {
      clearPendingPurchasePause(false);
      setDecodeLocked(true);
      purchasePauseTimerRef.current = window.setTimeout(() => {
        purchasePauseTimerRef.current = null;
        setDecodeLocked(false);
        setCameraEnabled(false);
      }, remaining);
    } else {
      clearPendingPurchasePause(true);
      setCameraEnabled(false);
    }
  };

  const restoreCameraAfterPurchase = (): boolean => {
    clearPendingPurchasePause(true);
    lastCameraScanAtRef.current = null;
    if (resumeCameraAfterPurchaseRef.current) {
      resumeCameraAfterPurchaseRef.current = false;
      setCameraEnabled(true);
      return true;
    }
    return false;
  };

  const handleCameraEnabledChange = (next: boolean) => {
    // A manual toggle expresses the user's intent, so drop any pending auto-resume/pause.
    clearPendingPurchasePause(true);
    lastCameraScanAtRef.current = null;
    resumeCameraAfterPurchaseRef.current = false;
    setCameraEnabled(next);
  };

  const { data: storesQueryData } = useQuery({
    queryKey: ["store-layouts"],
    queryFn: () => apiFetch<{ store_layouts: StoreLayout[] }>("/api/store-layouts"),
    enabled: mode === "purchase",
  });
  const effectiveStores = useMemo(() => {
    const map = new Map<number, StoreLayout>();
    for (const s of storesQueryData?.store_layouts || []) map.set(s.id, s);
    for (const s of createdStores) if (!map.has(s.id)) map.set(s.id, s);
    return Array.from(map.values());
  }, [storesQueryData, createdStores]);

  useEffect(() => {
    setPurchaseStoreId(defaultStoreId);
  }, [defaultStoreId]);

  const { data: shoppingQueryData } = useQuery({
    queryKey: ["shopping"],
    queryFn: () => apiFetch<{ shopping: ShoppingState }>("/api/shopping"),
    enabled: mode === "purchase" && purchaseDestination === "cart",
  });

  const { data: purchaseProductDetail } = useQuery({
    queryKey: ["product", purchaseProduct?.id],
    queryFn: () => apiFetch<{ product: Product; variants: Variant[] }>(`/api/products/${purchaseProduct?.id}`),
    enabled: mode === "purchase" && Boolean(purchaseProduct && !creatingNew),
  });
  const purchaseProductVariants = purchaseProductDetail?.variants || [];

  // Async fallback: if a barcode scan resolved without nested variant measurements
  // (e.g., legacy API response), pre-fill Item Measurement once product variants load.
  useEffect(() => {
    if (
      creatingNew ||
      !purchaseProduct?.use_item_measurements ||
      variantId == null ||
      userEditedItemMeasRef.current
    ) {
      return;
    }
    const match = purchaseProductVariants.find((v) => v.id === variantId);
    if (!match) return;
    const draft = measurementFromEntity(match);
    if (!hasPositiveMeasurement(draft)) return;
    setItemMeasurement((prev) => (hasPositiveMeasurement(prev) ? prev : draft));
  }, [creatingNew, purchaseProduct, variantId, purchaseProductVariants]);

  const { data: purchaseShortcutsData } = useQuery({
    queryKey: ["purchase-shortcuts"],
    queryFn: () =>
      apiFetch<{ products?: Product[] }>("/api/workflows/purchase/shortcuts?limit=8"),
    enabled: mode === "purchase",
  });
  const purchaseShortcuts = Array.isArray(purchaseShortcutsData?.products)
    ? purchaseShortcutsData.products
    : [];

  const unreviewedCartQtyForProduct = useMemo(() => {
    if (!purchaseProduct || creatingNew) return 0;
    const items = shoppingQueryData?.shopping?.cart_items || [];
    return items
      .filter((ci) => ci.product_id === purchaseProduct.id && !ci.details_confirmed)
      .reduce((sum, ci) => sum + ci.quantity, 0);
  }, [shoppingQueryData?.shopping?.cart_items, purchaseProduct, creatingNew]);

  // Consume / Transfer item selection state
  const [actionSearchHits, setActionSearchHits] = useState<Product[]>([]);
  const [candidateItems, setCandidateItems] = useState<Item[]>([]);
  const [candidateHeading, setCandidateHeading] = useState<string | null>(null);
  const [selectedItemIds, setSelectedItemIds] = useState<number[]>([]);
  const [unknownBarcodeForAssoc, setUnknownBarcodeForAssoc] = useState<string | null>(null);
  const [assocQuery, setAssocQuery] = useState("");
  const [assocMatches, setAssocMatches] = useState<Product[]>([]);

  // Consume -> Open (merged open + partial stock level) state
  const [openLevelItems, setOpenLevelItems] = useState<Item[]>([]);
  const [openLevelHeading, setOpenLevelHeading] = useState<string | null>(null);
  const [updatingOpenLevelIds, setUpdatingOpenLevelIds] = useState<number[]>([]);
  const [alreadyOpenedEnablePrompt, setAlreadyOpenedEnablePrompt] = useState<{
    message: string;
    productId: number;
    items: Item[];
    heading: string | null;
  } | null>(null);
  const [enablingPartialStock, setEnablingPartialStock] = useState(false);

  // Transfer state
  const [transferItems, setTransferItems] = useState<Item[]>([]);
  const [transferDest, setTransferDest] = useState<Location | null>(null);

  // Inventory Audit state
  const [invLocation, setInvLocation] = useState<Location | null>(null);
  const [invScannedItemIds, setInvScannedItemIds] = useState<number[]>([]);
  const [invScannedProducts, setInvScannedProducts] = useState<Array<{ product_id: number; product_name: string; quantity: number }>>([]);
  const [invSummary, setInvSummary] = useState<InventorySummary | null>(null);
  const [invConsumeIds, setInvConsumeIds] = useState<number[]>([]);
  const [invTransferIds, setInvTransferIds] = useState<number[]>([]);
  const [invCreateMap, setInvCreateMap] = useState<Record<number, { selected: boolean; due_on_date: string }>>({});

  // A direct Audit action launches Scanner in Inventory mode with its location pre-selected.
  useEffect(() => {
    if (mode !== "inventory" || defaultLocationId == null) return;
    const target = effectiveLocations.find((l) => l.id === defaultLocationId);
    if (target) setInvLocation(target);
  }, [mode, defaultLocationId, effectiveLocations]);

  useEffect(() => {
    return () => {
      lookupSeqRef.current += 1;
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  // Live debounced similar-product lookup while typing a new product name in Purchase mode.
  useEffect(() => {
    if (mode !== "purchase" || !creatingNew || !userEditedNameRef.current) {
      setLiveSimilarProducts([]);
      return;
    }
    const trimmed = newProdName.trim();
    if (trimmed.length < 2) {
      setLiveSimilarProducts([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const search = await apiFetch<{ products: Product[] }>(
          `/api/products?status=all&q=${encodeURIComponent(trimmed)}`
        );
        if (!cancelled) {
          setLiveSimilarProducts((search.products || []).slice(0, 5));
        }
      } catch {
        if (!cancelled) setLiveSimilarProducts([]);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [mode, creatingNew, newProdName]);

  // Inline search for existing products when an unknown barcode has no auto-match.
  useEffect(() => {
    if (mode !== "purchase" || !creatingNew) return;
    const trimmed = purchaseExistingQuery.trim();
    if (trimmed.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const search = await apiFetch<{ products: Product[] }>(
          `/api/products?status=all&q=${encodeURIComponent(trimmed)}`
        );
        if (!cancelled) {
          setPurchaseSearchHits((search.products || []).slice(0, 5));
        }
      } catch {
        // ignore transient search errors
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [mode, creatingNew, purchaseExistingQuery]);

  const resetSubState = () => {
    lookupSeqRef.current += 1;
    userEditedNameRef.current = false;
    userEditedCatRef.current = false;
    userEditedLocRef.current = false;
    userEditedProdMeasRef.current = false;
    userEditedItemMeasRef.current = false;
    userEditedVarMeasRef.current = false;
    setStatusMsg(null);
    setErrorMsg(null);
    setPurchaseProduct(null);
    setCreatingNew(false);
    setNewProdName("");
    setNewProdCatId(0);
    setNewProdLocId(0);
    setPurchaseLocId(0);
    setSetAsDefaultLocation(false);
    setPurchaseQty(1);
    setPurchasedOn(localTodayISO());
    setPurchaseDueDate("");
    setDueManuallyEdited(false);
    setGoingToFreezer(false);
    setPurchaseStoreId(defaultStoreId);
    setItemPriceInput("");
    setPriceMode("each");
    setNewProdUseItemMeasurements(false);
    setItemMeasurement(EMPTY_MEASUREMENT);
    setPurchaseItemName("");
    setPendingFocusItemName(false);
    setNotes("");
    setPurchaseCustomFields({});
    setNewProdCustomFields({});
    setVariantCustomFields({});
    setPurchaseBarcodeQty(1);
    setSecondBarcodeQty(1);
    setVariantId(null);
    setShowVariantSection(false);
    printModeManuallyEditedRef.current = false;
    setPurchasePrintMode(defaultLabelPrintModeRef.current);
    setPurchaseSearchHits([]);
    setPurchaseExistingQuery("");
    setLlmMatchedProduct(null);
    setLiveSimilarProducts([]);
    setUpcHint(null);
    setClassifyWarning(null);
    setLookupPhase("idle");
    setNewProdDueDays("");
    setNewProdUseAvg(true);
    setNewProdTrackDueDates(true);
    setNewProdDueMode("rolling");
    setNewProdMinStock("");
    setNewProdTrackPartialStock(false);
    setNewProdReplenishLeadDays("");
    setNewProdMeasurement(EMPTY_MEASUREMENT);
    setVariantMeasurement(EMPTY_MEASUREMENT);
    setVariantName("");
    setPurchaseBarcode("");
    setSecondBarcode("");
    setActionSearchHits([]);
    setCandidateItems([]);
    setCandidateHeading(null);
    setSelectedItemIds([]);
    setOpenLevelItems([]);
    setOpenLevelHeading(null);
    setUpdatingOpenLevelIds([]);
    setAlreadyOpenedEnablePrompt(null);
    setEnablingPartialStock(false);
    setTransferItems([]);
    setTransferDest(null);
    setUnknownBarcodeForAssoc(null);
    setInvSummary(null);
    setScanTarget(null);
  };

  const invalidateInventory = () => {
    invalidateInventoryQueries(qc);
  };

  const handleUndo = async () => {
    if (!toast) return;
    try {
      await apiFetch(`/api/items/${toast.itemId}`, {
        method: "PATCH",
        body: JSON.stringify(toast.patch),
      });
      setStatusMsg(t("scanner.actionUndone"));
      setToast(null);
      invalidateInventory();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("scanner.undoFailed"));
    }
  };

  const handleScan = async (raw: string) => {
    setErrorMsg(null);
    setStatusMsg(null);

    if (scanTarget === "primary_barcode") {
      setPurchaseBarcode(raw.trim());
      setScanTarget(null);
      setStatusMsg(t("scanner.capturedPrimaryBarcode", { code: raw.trim() }));
      if (mode === "purchase") pauseCameraForPurchase();
      return;
    }
    if (scanTarget === "second_barcode") {
      setSecondBarcode(raw.trim());
      setScanTarget(null);
      setStatusMsg(t("scanner.capturedSecondBarcode", { code: raw.trim() }));
      if (mode === "purchase") pauseCameraForPurchase();
      return;
    }

    try {
      const resolved = await apiFetch<ScanResolution>("/api/scan/resolve", {
        method: "POST",
        body: JSON.stringify({ input: raw }),
      });

      if (mode === "purchase") {
        await handlePurchaseScan(raw, resolved);
      } else if (mode === "consume") {
        if (consumeAction === "open") {
          await handleOpenScan(raw, resolved);
        } else {
          await handleConsumeScan(raw, resolved, consumeAction);
        }
      } else if (mode === "transfer") {
        await handleTransferScan(raw, resolved);
      } else if (mode === "inventory") {
        await handleInventoryScan(raw, resolved);
      }
    } catch (err) {
      clearPendingPurchasePause(true);
      lastCameraScanAtRef.current = null;
      setErrorMsg(err instanceof Error ? err.message : t("scanner.scanFailed"));
    }
  };

  // Reset opt-in default-location checkbox when leaving immediate mode or matching the current default.
  useEffect(() => {
    if (
      purchaseDestination !== "immediate" ||
      creatingNew ||
      !purchaseProduct ||
      purchaseLocId <= 0 ||
      purchaseLocId === purchaseProduct.default_location_id
    ) {
      setSetAsDefaultLocation(false);
    }
  }, [purchaseDestination, creatingNew, purchaseProduct, purchaseLocId]);

  // Keep Due Date synced to purchasedOn + freezer state until manually edited.
  useEffect(() => {
    if (mode !== "purchase" || dueManuallyEdited) return;
    if (purchaseProduct && !creatingNew) {
      if (purchaseProduct.disable_due_date) {
        setPurchaseDueDate("");
        return;
      }
      const locFreezer = Boolean(
        effectiveLocations.find((l) => l.id === purchaseLocId)?.is_freezer
      );
      const isFreezer =
        purchaseDestination === "cart" ? goingToFreezer : locFreezer;
      setPurchaseDueDate(
        computeDefaultDueISO(
          purchasedOn,
          isFreezer,
          purchaseProduct.default_due_days ?? null,
          purchaseProduct.calculated_due_days ?? null,
          purchaseProduct.default_due_days_on_freeze ?? null
        )
      );
    }
  }, [
    mode,
    purchaseProduct,
    creatingNew,
    purchasedOn,
    goingToFreezer,
    purchaseLocId,
    purchaseDestination,
    effectiveLocations,
    dueManuallyEdited,
  ]);

  const unreviewedQtyForProductId = (pid: number): number => {
    const items = shoppingQueryData?.shopping?.cart_items || [];
    return items
      .filter((ci) => ci.product_id === pid && !ci.details_confirmed)
      .reduce((sum, ci) => sum + ci.quantity, 0);
  };

  const showPurchaseItemName =
    purchaseDestination === "immediate" &&
    !creatingNew &&
    Boolean(purchaseProduct?.use_item_names);

  useEffect(() => {
    if (!pendingFocusItemName || !showPurchaseItemName) return;
    itemNameInputRef.current?.focus();
    setPendingFocusItemName(false);
  }, [pendingFocusItemName, showPurchaseItemName]);

  const applyPurchaseProduct = (
    p: Product,
    opts?: {
      variantId?: number | null;
      variantName?: string;
      barcode?: string;
      suggestedQty?: number;
      preserveScannedBarcode?: boolean;
      expandVariantSection?: boolean;
      destinationOverride?: PurchaseDestination;
      variantMeasurement?: MeasurementDraft;
    }
  ) => {
    pauseCameraForPurchase();
    const today = localTodayISO();
    const loc = effectiveLocations.find((l) => l.id === p.default_location_id);
    const defaultFreezer = Boolean(loc?.is_freezer);
    const effectiveDest = opts?.destinationOverride ?? purchaseDestination;
    const unreviewedQty = effectiveDest === "cart" ? unreviewedQtyForProductId(p.id) : 0;
    const baseQty = opts?.suggestedQty && opts.suggestedQty > 0 ? opts.suggestedQty : 1;

    setPurchaseProduct(p);
    setCreatingNew(false);
    setPurchaseItemName("");
    setLlmMatchedProduct(null);
    setLiveSimilarProducts([]);
    setPurchaseLocId(p.default_location_id);
    setSetAsDefaultLocation(false);
    setGoingToFreezer(defaultFreezer);
    setPurchasedOn(today);
    setDueManuallyEdited(false);
    userEditedItemMeasRef.current = false;
    setNewProdUseItemMeasurements(false);
    setItemMeasurement(
      p.use_item_measurements
        ? opts?.variantMeasurement && hasPositiveMeasurement(opts.variantMeasurement)
          ? opts.variantMeasurement
          : measurementFromEntity(p)
        : EMPTY_MEASUREMENT
    );
    setPriceMode(p.use_item_measurements ? "unit" : "each");
    setPurchaseDueDate(
      p.disable_due_date
        ? ""
        : computeDefaultDueISO(
            today,
            defaultFreezer,
            p.default_due_days ?? null,
            p.calculated_due_days ?? null,
            p.default_due_days_on_freeze ?? null
          )
    );
    printModeManuallyEditedRef.current = false;
    setPurchasePrintMode(p.label_print_mode);
    setPurchaseQty(Math.max(baseQty, unreviewedQty));
    if (!opts?.preserveScannedBarcode) {
      setVariantId(opts?.variantId ?? null);
      setVariantName(opts?.variantName ?? "");
      setPurchaseBarcode(opts?.barcode ?? "");
      setPurchaseBarcodeQty(opts?.suggestedQty ?? 1);
      setSecondBarcode("");
      setSecondBarcodeQty(1);
      userEditedVarMeasRef.current = false;
      setVariantMeasurement(
        opts?.variantMeasurement && hasPositiveMeasurement(opts.variantMeasurement)
          ? opts.variantMeasurement
          : p.use_item_measurements
            ? productDefaultUnitDraft(p)
            : EMPTY_MEASUREMENT
      );
    } else if (opts?.variantMeasurement && hasPositiveMeasurement(opts.variantMeasurement)) {
      setVariantMeasurement(opts.variantMeasurement);
    } else if (!userEditedVarMeasRef.current) {
      setVariantMeasurement((prev) =>
        hasPositiveMeasurement(prev)
          ? prev
          : p.use_item_measurements
            ? productDefaultUnitDraft(p)
            : EMPTY_MEASUREMENT
      );
    }
    setShowVariantSection(Boolean(opts?.expandVariantSection));
  };

  const handleSelectPurchaseShortcut = (p: Product) => {
    lookupSeqRef.current += 1;
    setLookupPhase("idle");
    setUpcHint(null);
    setClassifyWarning(null);
    setPurchaseSearchHits([]);
    setPurchaseExistingQuery("");
    setErrorMsg(null);
    setStatusMsg(null);
    const forceImmediate = Boolean(p.use_item_names);
    if (forceImmediate) {
      onPurchaseDestinationChange("immediate");
      setPendingFocusItemName(true);
    } else {
      setPendingFocusItemName(false);
    }
    applyPurchaseProduct(p, {
      destinationOverride: forceImmediate ? "immediate" : undefined,
    });
  };

  const handlePurchaseScan = async (raw: string, res: ScanResolution) => {
    if (res.kind === "barcode") {
      lookupSeqRef.current += 1;
      setLookupPhase("idle");
      setUpcHint(null);
      setClassifyWarning(null);
      setPurchaseSearchHits([]);
      setPurchaseExistingQuery("");
      applyPurchaseProduct(res.product, {
        variantId: res.variant_id,
        variantName: res.variant_name,
        barcode: res.barcode.barcode,
        suggestedQty: res.barcode.default_quantity || 1,
        variantMeasurement: res.variant ? measurementFromEntity(res.variant) : undefined,
      });
      setStatusMsg(
        t("scanner.matchedProductVariant", {
          product: res.product.name,
          variant: res.variant_name,
        })
      );
      return;
    }
    if (res.kind === "product" || res.kind === "item") {
      lookupSeqRef.current += 1;
      setLookupPhase("idle");
      setUpcHint(null);
      setClassifyWarning(null);
      setPurchaseSearchHits([]);
      setPurchaseExistingQuery("");
      applyPurchaseProduct(res.product);
      setStatusMsg(t("scanner.selectedProduct", { name: res.product.name }));
      return;
    }

    // Unknown barcode or text search
    const isNumericBarcode = /^\d{6,14}$/.test(raw.trim());
    if (isNumericBarcode) {
      pauseCameraForPurchase();
      const seq = ++lookupSeqRef.current;
      userEditedNameRef.current = false;
      userEditedCatRef.current = false;
      userEditedLocRef.current = false;
      userEditedProdMeasRef.current = false;
      userEditedVarMeasRef.current = false;

      setPurchaseProduct(null);
      setPurchaseSearchHits([]);
      setPurchaseExistingQuery("");
      setLlmMatchedProduct(null);
      setLiveSimilarProducts([]);
      setUpcHint(null);
      setClassifyWarning(null);
      setNewProdName("");
      setNewProdDueDays("");
      setNewProdUseAvg(true);
      setPurchasedOn(localTodayISO());
      setPurchaseDueDate("");
      setDueManuallyEdited(false);
      setGoingToFreezer(false);
      setPurchaseItemName("");
      setNotes("");
      setPurchaseCustomFields({});
      setNewProdCustomFields({});
      setVariantCustomFields({});
      setVariantName("");
      setNewProdMeasurement(EMPTY_MEASUREMENT);
      setVariantMeasurement(EMPTY_MEASUREMENT);
      setPurchaseBarcode(raw.trim());
      setPurchaseBarcodeQty(1);
      setSecondBarcode("");
      setSecondBarcodeQty(1);
      setPurchaseQty(1);
      printModeManuallyEditedRef.current = false;
      setPurchasePrintMode(defaultLabelPrintModeRef.current);
      setShowVariantSection(true);
      setVariantId(null);
      setNewProdCatId(0);
      setNewProdLocId(0);
      setPurchaseLocId(0);
      setLookupPhase("upc");

      try {
        const upcRes = await lookupUpcBarcode(raw.trim());
        if (lookupSeqRef.current !== seq) return;

        let suggestedName = "";
        let matchedExisting = false;
        if (upcRes.found && upcRes.result) {
          const title = upcRes.result.title || "";
          const description = upcRes.result.description || "";
          suggestedName = title;
          setUpcHint(formatUpcHint(upcRes.result));
          if (title) {
            setVariantName(title);
            if (!userEditedNameRef.current) {
              setNewProdName(title);
            }
          }
          setCreatingNew(true);
          setLookupPhase("classify");

          try {
            const clsRes = await classifyUpcProduct({
              title,
              description,
              quantity: upcRes.result.measurement || "",
            });
            if (lookupSeqRef.current !== seq) return;

            if (clsRes.warning) {
              setClassifyWarning(clsRes.warning);
            }
            if (clsRes.classification?.product_name && !userEditedNameRef.current) {
              suggestedName = clsRes.classification.product_name;
              setNewProdName(suggestedName);
            }
            const clsCatId = clsRes.classification?.category_id;
            if (
              clsCatId &&
              !userEditedCatRef.current &&
              effectiveCategoriesRef.current.some((c) => c.id === clsCatId)
            ) {
              setNewProdCatId(clsCatId);
              applyCategoryDefaultLocation(clsCatId);
            }
            const llmMeas = measurementFromLLM(
              clsRes.classification?.product_value,
              clsRes.classification?.product_unit_type,
              clsRes.classification?.product_unit
            );
            if (llmMeas.type) {
              if (!userEditedProdMeasRef.current) setNewProdMeasurement(llmMeas);
              if (!userEditedVarMeasRef.current) setVariantMeasurement(llmMeas);
            }
            if (clsRes.matched_product && clsRes.classification?.matched_product_id) {
              matchedExisting = true;
              const mp = clsRes.matched_product;
              applyPurchaseProduct(mp, {
                preserveScannedBarcode: true,
                expandVariantSection: true,
                variantMeasurement: hasPositiveMeasurement(llmMeas) ? llmMeas : undefined,
              });
              setLlmMatchedProduct(mp);
            }
          } catch (err) {
            if (lookupSeqRef.current === seq) {
              setClassifyWarning(err instanceof Error ? err.message : t("scanner.classificationFailed"));
            }
          }
        } else {
          setUpcHint(t("scanner.upcNotFound"));
          setCreatingNew(true);
        }

        if (lookupSeqRef.current !== seq) return;
        setLookupPhase("idle");

        if (suggestedName && !matchedExisting) {
          const search = await apiFetch<{ products: Product[] }>(`/api/products?status=all&q=${encodeURIComponent(suggestedName)}`);
          if (lookupSeqRef.current !== seq) return;
          setPurchaseSearchHits(search.products.slice(0, 5));
        }
      } finally {
        if (lookupSeqRef.current === seq) {
          setLookupPhase("idle");
        }
      }
      return;
    }

    // Text search for existing product
    lookupSeqRef.current += 1;
    userEditedNameRef.current = false;
    userEditedCatRef.current = false;
    userEditedLocRef.current = false;
    userEditedProdMeasRef.current = false;
    userEditedItemMeasRef.current = false;
    userEditedVarMeasRef.current = false;
    setLookupPhase("idle");
    setUpcHint(null);
    setClassifyWarning(null);
    setPurchaseProduct(null);
    setCreatingNew(false);
    setPurchaseExistingQuery("");
    setLlmMatchedProduct(null);
    setLiveSimilarProducts([]);
    setVariantId(null);
    setVariantName("");
    setPurchaseBarcode("");
    setPurchaseBarcodeQty(1);
    setSecondBarcode("");
    setSecondBarcodeQty(1);
    setPurchaseQty(1);
    setPurchaseLocId(0);
    setSetAsDefaultLocation(false);
    setPurchasedOn(localTodayISO());
    setPurchaseDueDate("");
    setDueManuallyEdited(false);
    setGoingToFreezer(false);
    setPurchaseStoreId(defaultStoreId);
    setItemPriceInput("");
    setPriceMode("each");
    setNewProdUseItemMeasurements(false);
    setItemMeasurement(EMPTY_MEASUREMENT);
    setPurchaseItemName("");
    setPendingFocusItemName(false);
    setNotes("");
    setPurchaseCustomFields({});
    setNewProdCustomFields({});
    setVariantCustomFields({});
    printModeManuallyEditedRef.current = false;
    setPurchasePrintMode(defaultLabelPrintModeRef.current);
    setShowVariantSection(false);
    setNewProdName("");
    setNewProdCatId(0);
    setNewProdLocId(0);
    setNewProdDueDays("");
    setNewProdUseAvg(true);
    setNewProdTrackDueDates(true);
    setNewProdDueMode("rolling");
    setNewProdMinStock("");
    setNewProdTrackPartialStock(false);
    setNewProdReplenishLeadDays("");
    setNewProdMeasurement(EMPTY_MEASUREMENT);
    setVariantMeasurement(EMPTY_MEASUREMENT);

    const search = await apiFetch<{ products: Product[] }>(`/api/products?status=all&q=${encodeURIComponent(raw)}`);
    setPurchaseSearchHits(search.products.slice(0, 8));
    if (search.products.length === 0) {
      setNewProdName(raw);
      setCreatingNew(true);
    }
    // Either matching products or create-new is shown; both are data entry screens.
    pauseCameraForPurchase();
  };

  const submitPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingPurchase) return;
    setErrorMsg(null);
    const missingCat = creatingNew && !newProdCatId;
    const effectiveNewLocId = newProdLocId || purchaseLocId;
    const missingLoc =
      purchaseDestination === "immediate"
        ? !purchaseLocId
        : creatingNew && !effectiveNewLocId;
    if (missingCat && missingLoc) {
      setErrorMsg(t("scanner.errors.selectCategoryAndLocation"));
      return;
    }
    if (missingCat) {
      setErrorMsg(t("scanner.errors.selectCategory"));
      return;
    }
    if (missingLoc) {
      setErrorMsg(t("scanner.errors.selectLocation"));
      return;
    }
    const parsedPriceInput = parsePriceInputToMinorUnits(itemPriceInput, currencyCode);
    if (parsedPriceInput === "invalid") {
      setErrorMsg(
        priceMode === "total"
          ? t("scanner.errors.invalidTotalPrice")
          : priceMode === "unit"
            ? t("scanner.errors.invalidUnitPrice")
            : t("scanner.errors.invalidItemPrice")
      );
      return;
    }
    const measurementValue = (() => {
      if (!itemMeasurement.type || !itemMeasurement.unit) return null;
      if (itemMeasurement.value.trim() === "") return null;
      const n = Number(itemMeasurement.value);
      return Number.isFinite(n) && n > 0 ? n : null;
    })();
    if (priceMode === "unit" && parsedPriceInput !== null && measurementValue == null) {
      setErrorMsg(t("scanner.errors.unitPriceRequiresMeasurement"));
      return;
    }
    const parsedPrice = computeItemPriceMinorUnits(
      parsedPriceInput,
      priceMode,
      purchaseQty,
      measurementValue
    );
    const itemMeasPayload = measurementToPayload(itemMeasurement);
    setSubmittingPurchase(true);
    try {
      let newProdCFPayload: Record<string, string | number | boolean> | undefined;
      if (creatingNew && purchaseProductCustomFields.length > 0) {
        const reqErr = validateRequiredCustomFieldsDraft(
          purchaseProductCustomFields,
          newProdCustomFields
        );
        if (reqErr) {
          setErrorMsg(reqErr);
          setSubmittingPurchase(false);
          return;
        }
        const cfSer = serializeCustomFieldsDraft(purchaseProductCustomFields, newProdCustomFields);
        if (cfSer.error) {
          setErrorMsg(cfSer.error);
          setSubmittingPurchase(false);
          return;
        }
        const cleaned: Record<string, string | number | boolean> = {};
        for (const [k, v] of Object.entries(cfSer.payload)) {
          if (v !== null) cleaned[k] = v;
        }
        if (Object.keys(cleaned).length > 0) {
          newProdCFPayload = cleaned;
        }
      }
      let variantCFPayload: Record<string, string | number | boolean> | undefined;
      const isCreatingVariant =
        variantId == null &&
        (Boolean(variantName.trim()) ||
          Boolean(purchaseBarcode.trim()) ||
          Boolean(secondBarcode.trim()) ||
          hasPositiveMeasurement(variantMeasurement) ||
          Object.values(variantCustomFields).some((v) => v !== ""));
      if (!creatingNew && isCreatingVariant && purchaseProductCustomFields.length > 0) {
        const reqErr = validateRequiredCustomFieldsDraft(
          purchaseProductCustomFields,
          variantCustomFields,
          {
            inheritedValues: purchaseProduct?.custom_fields,
            inheritedSensitiveSet: purchaseProduct?.sensitive_fields_set,
          }
        );
        if (reqErr) {
          setErrorMsg(reqErr);
          setSubmittingPurchase(false);
          return;
        }
      }
      if (variantId == null && purchaseProductCustomFields.length > 0) {
        const cfSer = serializeCustomFieldsDraft(purchaseProductCustomFields, variantCustomFields);
        if (cfSer.error) {
          setErrorMsg(cfSer.error);
          setSubmittingPurchase(false);
          return;
        }
        const cleaned: Record<string, string | number | boolean> = {};
        for (const [k, v] of Object.entries(cfSer.payload)) {
          if (v !== null) cleaned[k] = v;
        }
        if (Object.keys(cleaned).length > 0) {
          variantCFPayload = cleaned;
        }
      }

      const commonPayload: Record<string, unknown> = {
        variant_id: variantId,
        variant_name: variantName || undefined,
        ...(variantId == null ? measurementToVariantWorkflowPayload(variantMeasurement) : {}),
        ...(variantCFPayload ? { variant_custom_fields: variantCFPayload } : {}),
        barcode: purchaseBarcode || undefined,
        barcode_quantity: purchaseBarcodeQty,
        second_barcode: secondBarcode || undefined,
        second_barcode_quantity: secondBarcodeQty,
        ...(purchaseStoreId != null ? { store_id: purchaseStoreId } : {}),
        purchased_on_date: purchasedOn || undefined,
        due_on_date:
          (creatingNew ? !newProdTrackDueDates : Boolean(purchaseProduct?.disable_due_date))
            ? undefined
            : purchaseDueDate || undefined,
        quantity: purchaseQty,
        notes: notes.trim() || undefined,
        label_print_mode: purchasePrintMode,
        ...itemMeasPayload,
      };
      if (purchaseProduct && !creatingNew) {
        commonPayload.product_id = purchaseProduct.id;
      } else {
        commonPayload.new_product = {
          name: newProdName,
          category_id: newProdCatId,
          default_location_id: effectiveNewLocId,
          default_due_days: newProdDueMode === "fixed" && newProdDueDays ? Number(newProdDueDays) : null,
          use_average_for_due_date: newProdDueMode === "rolling",
          disable_due_date: !newProdTrackDueDates,
          minimum_value: newProdMinStock ? Number(newProdMinStock) : null,
          track_partial_stock: newProdTrackPartialStock,
          replenish_lead_days:
            newProdTrackPartialStock &&
            newProdMinStock &&
            Number(newProdMinStock) >= 1 &&
            newProdReplenishLeadDays
              ? Number(newProdReplenishLeadDays)
              : null,
          use_item_measurements: newProdUseItemMeasurements,
          label_print_mode: purchasePrintMode,
          ...measurementToPayload(newProdMeasurement, {
            allowUnitOnly: newProdUseItemMeasurements,
          }),
          ...(newProdCFPayload ? { custom_fields: newProdCFPayload } : {}),
        };
      }

      if (purchaseDestination === "cart") {
        const res = await apiFetch<{ cart_item_id: number; shopping: ShoppingState }>("/api/shopping/cart", {
          method: "POST",
          body: JSON.stringify({
            ...commonPayload,
            ...(parsedPrice != null ? { item_price_cents: parsedPrice } : {}),
            going_to_freezer: goingToFreezer,
            details_confirmed: true,
          }),
        });
        qc.setQueryData(["shopping"], { shopping: res.shopping });
        const labelName = purchaseProduct && !creatingNew ? purchaseProduct.name : newProdName;
        const addedQty = purchaseQty;
        resetSubState();
        const resumed = restoreCameraAfterPurchase();
        setStatusMsg(t("scanner.notices.addedToCart", { count: addedQty, name: labelName }));
        invalidateInventory();
        if (!resumed) focusScannerInputIfCameraOff();
      } else {
        const enteredItemName = purchaseItemName.trim();
        let immediateCFPayload: Record<string, string | number | boolean> | undefined;
        if (purchaseItemCustomFields.length > 0) {
          const reqErr = validateRequiredCustomFieldsDraft(
            purchaseItemCustomFields,
            purchaseCustomFields
          );
          if (reqErr) {
            setErrorMsg(reqErr);
            setSubmittingPurchase(false);
            return;
          }
          const cfSer = serializeCustomFieldsDraft(purchaseItemCustomFields, purchaseCustomFields);
          if (cfSer.error) {
            setErrorMsg(cfSer.error);
            setSubmittingPurchase(false);
            return;
          }
          const cleaned: Record<string, string | number | boolean> = {};
          for (const [k, v] of Object.entries(cfSer.payload)) {
            if (v !== null) cleaned[k] = v;
          }
          if (Object.keys(cleaned).length > 0) {
            immediateCFPayload = cleaned;
          }
        }
        const shouldSetAsDefault =
          setAsDefaultLocation &&
          !creatingNew &&
          purchaseProduct != null &&
          purchaseLocId > 0 &&
          purchaseLocId !== purchaseProduct.default_location_id;
        const res = await apiFetch<{ product: Product; items: Item[]; print_warnings?: string[]; pdf_urls?: string[] }>("/api/workflows/purchase", {
          method: "POST",
          body: JSON.stringify({
            ...commonPayload,
            ...(enteredItemName ? { name: enteredItemName } : {}),
            ...(immediateCFPayload ? { custom_fields: immediateCFPayload } : {}),
            ...(parsedPrice != null ? { price_cents: parsedPrice } : {}),
            location_id: purchaseLocId || undefined,
            ...(shouldSetAsDefault ? { set_as_default_location: true } : {}),
          }),
        });
        for (const pdfUrl of res.pdf_urls || []) {
          await openPDFForPrint(pdfUrl);
        }
        const warn = res.print_warnings?.length
          ? t("scanner.notices.printWarningSuffix", { warnings: res.print_warnings.join("; ") })
          : "";
        resetSubState();
        const resumed = restoreCameraAfterPurchase();
        setStatusMsg(
          t("scanner.notices.addedItems", {
            count: res.items.length,
            name: formatItemLabel(res.product.name, enteredItemName),
            warning: warn,
          })
        );
        invalidateInventory();
        if (!resumed) focusScannerInputIfCameraOff();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("scanner.errors.purchaseFailed"));
    } finally {
      setSubmittingPurchase(false);
    }
  };

  const cancelLevelCameraPause = () => {
    clearPendingPurchasePause(true);
    lastCameraScanAtRef.current = null;
  };

  const applyOpenProductItems = (
    product: Pick<Product, "id" | "name" | "track_partial_stock">,
    items: Item[],
    heading: string
  ) => {
    const tracked = Boolean(product.track_partial_stock ?? items[0]?.track_partial_stock);
    if (tracked) {
      setCandidateItems([]);
      setCandidateHeading(null);
      setSelectedItemIds([]);
      setOpenLevelHeading(heading);
      setOpenLevelItems(sortLevelItems(items));
      pauseCameraForPurchase();
      return;
    }
    cancelLevelCameraPause();
    const unopened = items.filter((it) => !it.opened_on_date);
    if (unopened.length === 0) {
      setCandidateItems([]);
      setCandidateHeading(null);
      setSelectedItemIds([]);
      setToast(null);
      const message =
        items.length === 1 && items[0].opened_on_date
          ? t("scanner.errors.alreadyOpened", { item: product.name, date: items[0].opened_on_date })
          : t("scanner.errors.allOpenedProduct", { name: product.name });
      setAlreadyOpenedEnablePrompt({
        message,
        productId: product.id,
        items,
        heading,
      });
      return;
    }
    setCandidateHeading(t("scanner.candidates.selectItemsOf", { name: product.name }));
    setCandidateItems(unopened);
    setSelectedItemIds([unopened[0].id]);
  };

  const loadProductCandidates = async (
    product: Product,
    targetMode: "used" | "spoiled" | "open" | "transfer"
  ) => {
    setErrorMsg(null);
    setStatusMsg(null);
    setActionSearchHits([]);
    setAlreadyOpenedEnablePrompt(null);
    setOpenLevelItems([]);
    setOpenLevelHeading(null);
    try {
      const detail = await apiFetch<{ product?: Product; items: Item[] }>(`/api/products/${product.id}`);
      const items = detail.items || [];
      if (items.length === 0) {
        if (targetMode === "open") cancelLevelCameraPause();
        setCandidateItems([]);
        setCandidateHeading(null);
        setSelectedItemIds([]);
        setStatusMsg(t("scanner.notices.noInStockItems", { name: product.name }));
        return;
      }
      if (targetMode === "open") {
        const effectiveProduct = {
          id: product.id,
          name: detail.product?.name || product.name,
          track_partial_stock: Boolean(
            detail.product?.track_partial_stock ?? product.track_partial_stock ?? items[0]?.track_partial_stock
          ),
        };
        applyOpenProductItems(
          effectiveProduct,
          items,
          t("scanner.openHeading.product", { name: effectiveProduct.name })
        );
        return;
      }
      setCandidateHeading(t("scanner.candidates.selectItemsOf", { name: product.name }));
      setCandidateItems(items);
      if (targetMode === "transfer") {
        const firstUnstaged = items.find((it) => !transferItems.some((t) => t.id === it.id));
        setSelectedItemIds(firstUnstaged ? [firstUnstaged.id] : []);
      } else {
        setSelectedItemIds([items[0].id]);
      }
    } catch (err) {
      if (targetMode === "open") cancelLevelCameraPause();
      setErrorMsg(err instanceof Error ? err.message : t("scanner.errors.loadProductItems"));
    }
  };

  const searchInStockProducts = async (
    raw: string,
    targetMode: "used" | "spoiled" | "open" | "transfer"
  ) => {
    const query = raw.trim();
    setCandidateItems([]);
    setCandidateHeading(null);
    setSelectedItemIds([]);
    setActionSearchHits([]);
    setOpenLevelItems([]);
    setOpenLevelHeading(null);
    setAlreadyOpenedEnablePrompt(null);
    const search = await apiFetch<{ products: Product[] }>(`/api/products?status=in_stock&q=${encodeURIComponent(query)}`);
    if (search.products.length === 0) {
      if (targetMode === "open") cancelLevelCameraPause();
      setStatusMsg(t("scanner.notices.noInStockMatching", { query }));
      return;
    }
    if (search.products.length === 1) {
      await loadProductCandidates(search.products[0], targetMode);
      return;
    }
    if (targetMode === "open") cancelLevelCameraPause();
    setActionSearchHits(search.products.slice(0, 8));
  };

  const handleOpenScan = async (raw: string, res: ScanResolution) => {
    setActionSearchHits([]);
    setCandidateItems([]);
    setCandidateHeading(null);
    setSelectedItemIds([]);
    setAlreadyOpenedEnablePrompt(null);
    setOpenLevelItems([]);
    setOpenLevelHeading(null);

    if (res.kind === "item") {
      const itemLabel = formatItemLabel(
        res.item.product_name || res.product?.name || t("scanner.fallbacks.itemId", { id: res.item.id }),
        res.item.name
      );
      if (res.item.consumed_on_date) {
        cancelLevelCameraPause();
        setToast(null);
        setErrorMsg(t("scanner.errors.alreadyConsumed", { item: itemLabel, date: res.item.consumed_on_date }));
        return;
      }
      const tracked = Boolean(res.product?.track_partial_stock ?? res.item.track_partial_stock);
      if (res.item.opened_on_date) {
        if (tracked) {
          setOpenLevelHeading(null);
          setOpenLevelItems([{ ...res.item, track_partial_stock: true }]);
          pauseCameraForPurchase();
          return;
        }
        cancelLevelCameraPause();
        setToast(null);
        setAlreadyOpenedEnablePrompt({
          message: t("scanner.errors.alreadyOpened", { item: itemLabel, date: res.item.opened_on_date }),
          productId: res.item.product_id,
          items: [res.item],
          heading: null,
        });
        return;
      }

      // Unopened item QR: zero-tap continuous open with clean Undo toast.
      cancelLevelCameraPause();
      const resp = await apiFetch<{ item: Item; previous: Item; already_opened?: boolean; pdf_urls?: string[] }>(
        `/api/items/${res.item.id}/open`,
        { method: "POST" }
      );
      if (resp.already_opened) {
        const respLabel = formatItemLabel(
          resp.item.product_name || res.product?.name || t("scanner.fallbacks.itemId", { id: resp.item.id }),
          resp.item.name
        );
        const respTracked = Boolean(
          res.product?.track_partial_stock ?? resp.item.track_partial_stock ?? res.item.track_partial_stock
        );
        if (respTracked) {
          setOpenLevelHeading(null);
          setOpenLevelItems([{ ...resp.item, track_partial_stock: true }]);
          pauseCameraForPurchase();
          return;
        }
        setToast(null);
        setAlreadyOpenedEnablePrompt({
          message: t("scanner.errors.alreadyOpened", { item: respLabel, date: resp.item.opened_on_date }),
          productId: resp.item.product_id,
          items: [resp.item],
          heading: null,
        });
        return;
      }
      for (const pdfUrl of resp.pdf_urls || []) {
        await openPDFForPrint(pdfUrl);
      }
      const actionLabel = formatItemLabel(resp.item.product_name, resp.item.name);
      setToast({
        message: t("scanner.toast.opened", { item: actionLabel }),
        itemId: resp.item.id,
        patch: { opened_on_date: resp.previous.opened_on_date, due_on_date: resp.previous.due_on_date },
      });
      invalidateInventory();
      return;
    }

    if (res.kind === "product" || res.kind === "barcode") {
      if (res.items.length === 0) {
        cancelLevelCameraPause();
        setStatusMsg(t("scanner.notices.noUnconsumedItems"));
        return;
      }
      const productName =
        res.product?.name || res.items[0]?.product_name || t("scanner.fallbacks.thisProduct");
      const heading =
        res.kind === "barcode" && res.variant_name
          ? t("scanner.openHeading.variant", { product: productName, variant: res.variant_name })
          : t("scanner.openHeading.product", { name: productName });
      applyOpenProductItems(
        {
          id: res.product.id,
          name: productName,
          track_partial_stock: Boolean(
            res.product?.track_partial_stock ?? res.items[0]?.track_partial_stock
          ),
        },
        res.items,
        heading
      );
      return;
    }

    if (res.kind === "location") {
      const locName =
        res.location?.hierarchy_name || res.location?.name || t("scanner.fallbacks.thisLocation");
      if (res.items.length === 0) {
        cancelLevelCameraPause();
        setStatusMsg(t("scanner.notices.noUnconsumedItems"));
        return;
      }
      const eligible = sortLevelItems(
        res.items.filter((it) => !it.opened_on_date || Boolean(it.track_partial_stock))
      );
      if (eligible.length === 0) {
        cancelLevelCameraPause();
        setToast(null);
        setErrorMsg(t("scanner.errors.allOpenedLocation", { name: locName }));
        return;
      }
      if (eligible.some((it) => Boolean(it.track_partial_stock))) {
        setOpenLevelHeading(t("scanner.openHeading.location", { name: locName }));
        setOpenLevelItems(eligible);
        pauseCameraForPurchase();
        return;
      }
      cancelLevelCameraPause();
      setCandidateHeading(null);
      setCandidateItems(eligible);
      setSelectedItemIds([eligible[0].id]);
      return;
    }

    if (/^\d{6,14}$/.test(raw.trim())) {
      cancelLevelCameraPause();
      setUnknownBarcodeForAssoc(raw.trim());
      setStatusMsg(t("scanner.notices.unrecognizedBarcodeAssoc", { code: raw.trim() }));
      return;
    }

    await searchInStockProducts(raw, "open");
  };

  const handleEnablePartialStockForLevel = async () => {
    if (!alreadyOpenedEnablePrompt || enablingPartialStock) return;
    setErrorMsg(null);
    setEnablingPartialStock(true);
    try {
      await apiFetch("/api/products/bulk", {
        method: "POST",
        body: JSON.stringify({
          action: "update",
          product_ids: [alreadyOpenedEnablePrompt.productId],
          fields: { track_partial_stock: true },
        }),
      });
      let enabledItems = alreadyOpenedEnablePrompt.items.map((it) => ({
        ...it,
        track_partial_stock: true,
      }));
      try {
        const detail = await apiFetch<{ items?: Item[] }>(
          `/api/products/${alreadyOpenedEnablePrompt.productId}`
        );
        if (Array.isArray(detail.items) && detail.items.length > 0) {
          if (
            alreadyOpenedEnablePrompt.heading === null &&
            alreadyOpenedEnablePrompt.items.length === 1
          ) {
            const targetId = alreadyOpenedEnablePrompt.items[0].id;
            const refreshed = detail.items.find((it) => it.id === targetId);
            if (refreshed) {
              enabledItems = [{ ...refreshed, track_partial_stock: true }];
            }
          } else {
            enabledItems = detail.items.map((it) => ({
              ...it,
              track_partial_stock: true,
            }));
          }
        }
      } catch {
        // Fall back cleanly to the buffered items with track_partial_stock enabled.
      }
      const heading = alreadyOpenedEnablePrompt.heading;
      setAlreadyOpenedEnablePrompt(null);
      setOpenLevelHeading(heading);
      setOpenLevelItems(sortLevelItems(enabledItems));
      invalidateInventory();
      pauseCameraForPurchase();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("scanner.errors.actionFailed"));
    } finally {
      setEnablingPartialStock(false);
    }
  };

  const handleOpenItemInline = async (item: Item) => {
    setErrorMsg(null);
    setStatusMsg(null);
    setUpdatingOpenLevelIds((prev) => (prev.includes(item.id) ? prev : [...prev, item.id]));
    try {
      const resp = await apiFetch<{ item: Item; previous: Item; already_opened?: boolean; pdf_urls?: string[] }>(
        `/api/items/${item.id}/open`,
        { method: "POST" }
      );
      for (const pdfUrl of resp.pdf_urls || []) {
        await openPDFForPrint(pdfUrl);
      }
      setOpenLevelItems([]);
      setOpenLevelHeading(null);
      setAlreadyOpenedEnablePrompt(null);
      const actionLabel = formatItemLabel(resp.item?.product_name || item.product_name, resp.item?.name ?? item.name);
      if (resp.already_opened) {
        setToast(null);
        setErrorMsg(t("scanner.errors.alreadyOpened", { item: actionLabel, date: resp.item.opened_on_date }));
      } else {
        setToast({
          message: t("scanner.toast.opened", { item: actionLabel }),
          itemId: resp.item.id,
          patch: { opened_on_date: resp.previous.opened_on_date, due_on_date: resp.previous.due_on_date },
        });
      }
      invalidateInventory();
      const resumed = restoreCameraAfterPurchase();
      if (!resumed) focusScannerInputIfCameraOff();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("scanner.errors.actionFailed"));
    } finally {
      setUpdatingOpenLevelIds((prev) => prev.filter((x) => x !== item.id));
    }
  };

  const handleUpdateLevel = async (item: Item, percent: number) => {
    setErrorMsg(null);
    setStatusMsg(null);
    setUpdatingOpenLevelIds((prev) => (prev.includes(item.id) ? prev : [...prev, item.id]));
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
      const itemLabel = formatItemLabel(res.item?.product_name || item.product_name, res.item?.name ?? item.name);
      setOpenLevelItems([]);
      setOpenLevelHeading(null);
      setAlreadyOpenedEnablePrompt(null);
      setToast({
        message: wasUnopened
          ? t("scanner.toast.levelOpenedAndSet", { item: itemLabel, percent })
          : t("scanner.toast.levelUpdated", { item: itemLabel, percent }),
        itemId: item.id,
        patch: {
          opened_on_date: item.opened_on_date ?? null,
          due_on_date: item.due_on_date ?? null,
          remaining_percent: item.remaining_percent ?? null,
          remaining_updated_at: item.remaining_updated_at ?? null,
        },
      });
      if (res.print_warnings?.length) {
        setErrorMsg(t("scanner.notices.printWarningSuffix", { warnings: res.print_warnings.join("; ") }).trim());
      }
      invalidateInventory();
      const resumed = restoreCameraAfterPurchase();
      if (!resumed) focusScannerInputIfCameraOff();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("partialStock.updateError"));
    } finally {
      setUpdatingOpenLevelIds((prev) => prev.filter((x) => x !== item.id));
    }
  };

  const handleConsumeScan = async (
    raw: string,
    res: ScanResolution,
    action: "used" | "spoiled"
  ) => {
    setActionSearchHits([]);
    if (res.kind === "item") {
      if (res.item.consumed_on_date) {
        const itemLabel = formatItemLabel(
          res.item.product_name || res.product?.name || t("scanner.fallbacks.itemId", { id: res.item.id }),
          res.item.name
        );
        setToast(null);
        setErrorMsg(t("scanner.errors.alreadyConsumed", { item: itemLabel, date: res.item.consumed_on_date }));
        return;
      }
      const resp = await apiFetch<{ item: Item; previous: Item; already_consumed?: boolean; pdf_urls?: string[] }>(`/api/items/${res.item.id}/consume`, {
        method: "POST",
        body: JSON.stringify({ reason: action }),
      });
      if (resp.already_consumed) {
        const itemLabel = formatItemLabel(
          resp.item.product_name || res.product?.name || t("scanner.fallbacks.itemId", { id: resp.item.id }),
          resp.item.name
        );
        setToast(null);
        setErrorMsg(t("scanner.errors.alreadyConsumed", { item: itemLabel, date: resp.item.consumed_on_date }));
        return;
      }
      for (const pdfUrl of resp.pdf_urls || []) {
        await openPDFForPrint(pdfUrl);
      }
      const actionLabel = formatItemLabel(resp.item.product_name, resp.item.name);
      setToast({
        message:
          action === "spoiled"
            ? t("scanner.toast.markedSpoiled", { item: actionLabel })
            : t("scanner.toast.consumed", { item: actionLabel }),
        itemId: resp.item.id,
        patch: { consumed_on_date: resp.previous.consumed_on_date },
      });
      invalidateInventory();
      return;
    }
    if (res.kind === "product" || res.kind === "barcode" || res.kind === "location") {
      setCandidateHeading(null);
      if (res.items.length === 0) {
        setCandidateItems([]);
        setSelectedItemIds([]);
        setStatusMsg(t("scanner.notices.noUnconsumedItems"));
        return;
      }
      setCandidateItems(res.items);
      setSelectedItemIds([res.items[0].id]);
      return;
    }
    if (/^\d{6,14}$/.test(raw.trim())) {
      setUnknownBarcodeForAssoc(raw.trim());
      setStatusMsg(t("scanner.notices.unrecognizedBarcodeAssoc", { code: raw.trim() }));
      return;
    }
    await searchInStockProducts(raw, action);
  };

  const applyCandidateItems = async () => {
    if (selectedItemIds.length === 0) return;
    try {
      const action = mode === "transfer" ? "transfer" : consumeAction === "open" ? "open" : "consume";
      const res = await apiFetch<PrintLabelResponse>("/api/items/bulk", {
        method: "POST",
        body: JSON.stringify({
          action,
          item_ids: selectedItemIds,
          location_id: mode === "transfer" ? transferDest?.id : undefined,
          ...(action === "consume" ? { reason: consumeAction } : {}),
        }),
      });
      for (const pdfUrl of res.pdf_urls || []) {
        await openPDFForPrint(pdfUrl);
      }
      setStatusMsg(t("scanner.notices.updatedItems", { count: selectedItemIds.length }));
      setActionSearchHits([]);
      setCandidateItems([]);
      setCandidateHeading(null);
      setSelectedItemIds([]);
      invalidateInventory();
      focusScannerInputIfCameraOff();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("scanner.errors.actionFailed"));
    }
  };

  const associateUnknownBarcode = async (product: Product) => {
    if (!unknownBarcodeForAssoc) return;
    try {
      const detail = await apiFetch<{ product?: Product; variants: Array<{ id: number }>; items: Item[] }>(`/api/products/${product.id}`);
      let vId = detail.variants[0]?.id;
      if (!vId) {
        const createdV = await apiFetch<{ variant: { id: number } }>(`/api/products/${product.id}/variants`, {
          method: "POST",
          body: JSON.stringify({ name: "Default" }),
        });
        vId = createdV.variant.id;
      }
      await apiFetch(`/api/variants/${vId}/barcodes`, {
        method: "POST",
        body: JSON.stringify({ barcode: unknownBarcodeForAssoc, default_quantity: 1 }),
      });
      setUnknownBarcodeForAssoc(null);
      if (mode === "consume" && consumeAction === "open") {
        setStatusMsg(t("scanner.notices.linkedBarcode", { name: product.name }));
        if (detail.items.length === 0) {
          cancelLevelCameraPause();
          setOpenLevelItems([]);
          setOpenLevelHeading(null);
          setCandidateItems([]);
          setSelectedItemIds([]);
          return;
        }
        const effectiveProduct = {
          id: product.id,
          name: detail.product?.name || product.name,
          track_partial_stock: Boolean(
            detail.product?.track_partial_stock ?? product.track_partial_stock ?? detail.items[0]?.track_partial_stock
          ),
        };
        applyOpenProductItems(
          effectiveProduct,
          detail.items,
          t("scanner.openHeading.product", { name: effectiveProduct.name })
        );
        return;
      }
      setCandidateItems(detail.items);
      setSelectedItemIds(detail.items.length > 0 ? [detail.items[0].id] : []);
      setStatusMsg(t("scanner.notices.linkedBarcode", { name: product.name }));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("scanner.errors.associationFailed"));
    }
  };

  const executeTransfer = async (dest: Location) => {
    if (transferItems.length === 0) {
      setErrorMsg(t("scanner.errors.scanItemsFirst"));
      return;
    }
    try {
      const res = await apiFetch<{ processed?: number; print_warnings?: string[]; pdf_urls?: string[] }>("/api/items/bulk", {
        method: "POST",
        body: JSON.stringify({
          action: "transfer",
          item_ids: transferItems.map((it) => it.id),
          location_id: dest.id,
        }),
      });
      for (const pdfUrl of res.pdf_urls || []) {
        await openPDFForPrint(pdfUrl);
      }
      const count = transferItems.length;
      const warn = res.print_warnings?.length
        ? t("scanner.notices.printWarningSuffix", { warnings: res.print_warnings.join("; ") })
        : "";
      setTransferItems([]);
      setTransferDest(null);
      setActionSearchHits([]);
      setCandidateItems([]);
      setCandidateHeading(null);
      setSelectedItemIds([]);
      setStatusMsg(
        t("scanner.notices.transferredItems", {
          count,
          location: dest.hierarchy_name || dest.name,
          warning: warn,
        })
      );
      invalidateInventory();
      focusScannerInputIfCameraOff();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("scanner.errors.transferFailed"));
    }
  };

  const addCandidatesToTransfer = () => {
    if (selectedItemIds.length === 0) return;
    const chosen = candidateItems.filter((it) => selectedItemIds.includes(it.id));
    const existingIds = new Set(transferItems.map((it) => it.id));
    const newlyAdded = chosen.filter((it) => !existingIds.has(it.id));
    if (newlyAdded.length > 0) {
      setTransferItems((prev) => {
        const seen = new Set(prev.map((it) => it.id));
        const next = [...prev];
        for (const it of newlyAdded) {
          if (!seen.has(it.id)) {
            seen.add(it.id);
            next.push(it);
          }
        }
        return next;
      });
      setStatusMsg(t("scanner.notices.addedToTransferList", { count: newlyAdded.length }));
    } else {
      setStatusMsg(t("scanner.notices.alreadyInTransferListSelected"));
    }
    setActionSearchHits([]);
    setCandidateItems([]);
    setCandidateHeading(null);
    setSelectedItemIds([]);
    focusScannerInputIfCameraOff();
  };

  const handleTransferScan = async (raw: string, res: ScanResolution) => {
    setActionSearchHits([]);
    if (res.kind === "location") {
      if (transferItems.length === 0) {
        setErrorMsg("Scan one or more items to transfer first.");
        return;
      }
      await executeTransfer(res.location);
      return;
    }
    if (res.kind === "item") {
      if (res.item.consumed_on_date) {
        const itemLabel = formatItemLabel(
          res.item.product_name || res.product?.name || t("scanner.fallbacks.itemId", { id: res.item.id }),
          res.item.name
        );
        setErrorMsg(t("scanner.errors.alreadyConsumed", { item: itemLabel, date: res.item.consumed_on_date }));
        return;
      }
      const transferLabel = formatItemLabel(res.item.product_name, res.item.name);
      if (transferItems.some((it) => it.id === res.item.id)) {
        setStatusMsg(
          t("scanner.notices.alreadyInTransferListItem", { item: transferLabel, id: res.item.id })
        );
        return;
      }
      setTransferItems((prev) => (prev.some((it) => it.id === res.item.id) ? prev : [...prev, res.item]));
      setStatusMsg(t("scanner.notices.addedItemToTransferList", { item: transferLabel }));
      return;
    }
    if (res.kind === "product") {
      const items = res.items || [];
      if (items.length === 0) {
        setCandidateItems([]);
        setCandidateHeading(null);
        setSelectedItemIds([]);
        setStatusMsg(t("scanner.notices.noInStockItems", { name: res.product.name }));
        return;
      }
      const firstUnstaged = items.find((it) => !transferItems.some((t) => t.id === it.id));
      setCandidateHeading(t("scanner.candidates.selectItemsOf", { name: res.product.name }));
      setCandidateItems(items);
      setSelectedItemIds(firstUnstaged ? [firstUnstaged.id] : []);
      return;
    }
    if (res.kind === "barcode") {
      const variantItems = (res.items || []).filter((it) => it.variant_id === res.variant_id);
      if (variantItems.length === 0) {
        setCandidateItems([]);
        setCandidateHeading(null);
        setSelectedItemIds([]);
        setStatusMsg(
          t("scanner.notices.noInStockItemsVariant", {
            product: res.product.name,
            variant: res.variant_name,
          })
        );
        return;
      }
      const firstUnstaged = variantItems.find((it) => !transferItems.some((t) => t.id === it.id));
      setCandidateHeading(
        t("scanner.candidates.selectItemsOfVariant", {
          product: res.product.name,
          variant: res.variant_name,
        })
      );
      setCandidateItems(variantItems);
      setSelectedItemIds(firstUnstaged ? [firstUnstaged.id] : []);
      return;
    }
    if (/^\d{6,14}$/.test(raw.trim())) {
      setErrorMsg(t("scanner.errors.unrecognizedCode"));
      return;
    }
    await searchInStockProducts(raw, "transfer");
  };

  const handleInventoryScan = async (_raw: string, res: ScanResolution) => {
    if (!invLocation) {
      if (res.kind === "location") {
        setInvLocation(res.location);
        setStatusMsg(t("scanner.notices.auditingLocation", { name: res.location.hierarchy_name }));
      } else {
        setErrorMsg(t("scanner.errors.selectAuditLocationFirst"));
      }
      return;
    }
    if (res.kind === "item") {
      setInvScannedItemIds((prev) => (prev.includes(res.item.id) ? prev : [...prev, res.item.id]));
      setStatusMsg(
        t("scanner.notices.scannedItem", {
          id: res.item.id,
          item: formatItemLabel(res.product.name, res.item.name),
        })
      );
      return;
    }
    if (res.kind === "product" || res.kind === "barcode") {
      const p = res.product;
      setInvScannedProducts((prev) => {
        const existing = prev.find((x) => x.product_id === p.id);
        if (existing) {
          return prev.map((x) => (x.product_id === p.id ? { ...x, quantity: x.quantity + 1 } : x));
        }
        return [...prev, { product_id: p.id, product_name: p.name, quantity: 1 }];
      });
      setStatusMsg(t("scanner.notices.countedProduct", { name: p.name }));
    }
  };

  const buildInventorySummary = async () => {
    if (!invLocation) return;
    try {
      const summary = await apiFetch<InventorySummary>("/api/workflows/inventory/summary", {
        method: "POST",
        body: JSON.stringify({
          location_id: invLocation.id,
          scanned_item_ids: invScannedItemIds,
          scanned_products: invScannedProducts.map((p) => ({ product_id: p.product_id, quantity: p.quantity })),
        }),
      });
      setInvSummary(summary);
      setInvConsumeIds(summary.to_consume.map((i) => i.id));
      setInvTransferIds(summary.to_transfer.map((i) => i.id));
      const cMap: Record<number, { selected: boolean; due_on_date: string }> = {};
      summary.to_create.forEach((c) => {
        cMap[c.product_id] = { selected: true, due_on_date: c.due_on_date || "" };
      });
      setInvCreateMap(cMap);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("scanner.errors.summaryFailed"));
    }
  };

  const applyInventoryAudit = async () => {
    if (!invLocation || !invSummary) return;
    try {
      const createItems = invSummary.to_create
        .filter((c) => invCreateMap[c.product_id]?.selected)
        .map((c) => ({
          product_id: c.product_id,
          quantity: c.quantity,
          due_on_date: invCreateMap[c.product_id]?.due_on_date || null,
        }));
      const res = await apiFetch<{ consumed: number; transferred: number; created: number }>("/api/workflows/inventory/apply", {
        method: "POST",
        body: JSON.stringify({
          location_id: invLocation.id,
          consume_item_ids: invConsumeIds,
          transfer_item_ids: invTransferIds,
          create_items: createItems,
        }),
      });
      setInvSummary(null);
      setInvScannedItemIds([]);
      setInvScannedProducts([]);
      setStatusMsg(
        t("scanner.notices.auditApplied", {
          consumed: res.consumed,
          transferred: res.transferred,
          created: res.created,
        })
      );
      invalidateInventory();
      void qc.invalidateQueries({ queryKey: ["locations"] });
      focusScannerInputIfCameraOff();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("scanner.errors.applyFailed"));
    }
  };

  const effectiveNewLocId = newProdLocId || purchaseLocId;
  const purchaseMissingRequired =
    submittingPurchase ||
    (creatingNew && !newProdCatId) ||
    (purchaseDestination === "immediate" ? !purchaseLocId : creatingNew && !effectiveNewLocId);

  const hasPurchaseContent =
    lookupPhase !== "idle" ||
    Boolean(upcHint) ||
    Boolean(classifyWarning && lookupPhase === "idle") ||
    (purchaseSearchHits.length > 0 && !purchaseProduct) ||
    Boolean(purchaseProduct || creatingNew);

  const scannerFooter: React.ReactNode = (() => {
    if (mode === "purchase" && (purchaseProduct || creatingNew)) {
      return (
        <button
          type="submit"
          form={SCANNER_PURCHASE_FORM_ID}
          disabled={purchaseMissingRequired}
          className="w-full rounded-lg bg-emerald-600 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-emerald-500"
        >
          {purchaseDestination === "cart"
            ? submittingPurchase
              ? t("scanner.footer.adding")
              : t("scanner.footer.addToCart", { count: purchaseQty })
            : submittingPurchase
            ? t("scanner.footer.adding")
            : t("scanner.footer.confirmAndAdd", { count: purchaseQty })}
        </button>
      );
    }
    if (mode === "consume" && candidateItems.length > 0) {
      return (
        <button
          type="button"
          onClick={applyCandidateItems}
          className="w-full rounded-lg bg-amber-600 py-2.5 text-sm font-semibold text-white hover:bg-amber-700 dark:hover:bg-amber-500"
        >
          {consumeAction === "open"
            ? t("scanner.footer.applyOpen", { count: selectedItemIds.length })
            : t("scanner.footer.applyConsume", { count: selectedItemIds.length })}
        </button>
      );
    }
    if (mode === "transfer") {
      if (candidateItems.length > 0) {
        return (
          <button
            type="button"
            disabled={selectedItemIds.length === 0}
            onClick={addCandidatesToTransfer}
            className="w-full rounded-lg bg-indigo-600 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-indigo-500"
          >
            {t("scanner.footer.addToTransferList", { count: selectedItemIds.length })}
          </button>
        );
      }
      return (
        <button
          type="button"
          disabled={transferItems.length === 0 || !transferDest}
          onClick={() => {
            if (transferDest) {
              void executeTransfer(transferDest);
            }
          }}
          className="w-full rounded-lg bg-indigo-600 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-indigo-500"
        >
          {t("scanner.footer.completeTransfer", { count: transferItems.length })}
        </button>
      );
    }
    if (mode === "inventory" && invSummary) {
      return (
        <button
          type="button"
          onClick={applyInventoryAudit}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-600 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500"
        >
          <Check className="h-4 w-4" /> {t("scanner.footer.applyReconciliation")}
        </button>
      );
    }
    return null;
  })();

  return (
    <ModalSheet onClose={onClose} ariaLabel={t("scanner.drawerAria")}>
        {/* Header & Underline Mode Tabs (matching mobile workspace nav) */}
        <div className="border-b border-slate-200 px-4 pt-3 dark:border-slate-800">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">{t("scanner.title")}</h2>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => openHelpForScreen("dialog/scanner")}
                aria-label={t("scanner.helpAria")}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-indigo-700 dark:text-indigo-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-indigo-800 dark:hover:text-indigo-200"
              >
                <HelpCircle className="h-4 w-4" /> {t("scanner.help")}
              </button>
              <button type="button" onClick={onClose} aria-label={t("scanner.closeAria")} className="rounded-lg p-1.5 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>
          <div className="grid grid-cols-4 gap-1">
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                aria-current={mode === m.id ? "page" : undefined}
                onClick={() => {
                  onModeChange(m.id);
                  resetSubState();
                  const resumed = restoreCameraAfterPurchase();
                  if (!resumed) focusScannerInputIfCameraOff();
                }}
                className={`-mb-px border-b-2 pb-2.5 pt-1 text-center text-sm font-semibold transition ${
                  mode === m.id
                    ? m.activeClass
                    : "border-transparent text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                }`}
              >
                {t(m.labelKey)}
              </button>
            ))}
          </div>
        </div>

        {/* Body */}
        <div data-testid="scanner-body" className="flex-1 space-y-4 overflow-y-auto p-4">
          {mode === "purchase" && (
            <div
              role="radiogroup"
              aria-label={t("scanner.purchaseDestinationAria")}
              className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-900"
            >
              <button
                type="button"
                role="radio"
                aria-checked={purchaseDestination === "immediate"}
                onClick={() => onPurchaseDestinationChange("immediate")}
                className={`rounded-lg py-1.5 text-xs font-medium transition ${
                  purchaseDestination === "immediate"
                    ? "bg-white text-emerald-700 shadow-xs dark:bg-slate-800 dark:text-emerald-300"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                {t("scanner.putAwayImmediately")}
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={purchaseDestination === "cart"}
                onClick={() => onPurchaseDestinationChange("cart")}
                className={`rounded-lg py-1.5 text-xs font-medium transition ${
                  purchaseDestination === "cart"
                    ? "bg-white text-emerald-700 shadow-xs dark:bg-slate-800 dark:text-emerald-300"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                {t("scanner.addToCart")}
              </button>
            </div>
          )}
          {mode === "consume" && (
            <div
              role="radiogroup"
              aria-label={t("scanner.consumeActionAria")}
              className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-900"
            >
              {CONSUME_ACTIONS.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  role="radio"
                  aria-checked={consumeAction === a.id}
                  onClick={() => {
                    onConsumeActionChange(a.id);
                    resetSubState();
                    const resumed = restoreCameraAfterPurchase();
                    if (!resumed) focusScannerInputIfCameraOff();
                  }}
                  className={`rounded-lg py-1.5 text-xs font-medium transition ${
                    consumeAction === a.id
                      ? a.activeClass
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                  }`}
                >
                  {t(a.labelKey)}
                </button>
              ))}
            </div>
          )}
          {/* Persistent single-stream scanner across all modes */}
          <BarcodeScanner
            ref={scannerRef}
            active={true}
            defaultCameraEnabled={initialCameraEnabled}
            cameraEnabled={cameraEnabled}
            onCameraEnabledChange={handleCameraEnabledChange}
            decodeLocked={decodeLocked}
            allowQrCodes={mode !== "purchase"}
            onScanCapture={({ source }) => {
              const autoPauseMode =
                mode === "purchase" || (mode === "consume" && consumeAction === "open");
              if (autoPauseMode && source === "camera" && cameraEnabledRef.current) {
                lastCameraScanAtRef.current = Date.now();
                setDecodeLocked(true);
              } else {
                lastCameraScanAtRef.current = null;
              }
            }}
            onScan={handleScan}
          />

          {toast && (
            <div className="flex items-center justify-between rounded-xl border border-emerald-200 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/15 px-3 py-2 text-sm text-emerald-800 dark:text-emerald-200">
              <span>{toast.message}</span>
              <button
                type="button"
                onClick={handleUndo}
                className="flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                <RotateCcw className="h-3.5 w-3.5" /> {t("scanner.undo")}
              </button>
            </div>
          )}

          {statusMsg && <div className="rounded-lg border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50/70 dark:bg-indigo-500/10 px-3 py-2 text-sm text-indigo-800 dark:text-indigo-200">{statusMsg}</div>}
          {errorMsg && <div className="rounded-lg border border-rose-200 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/15 px-3 py-2 text-sm text-rose-800 dark:text-rose-200">{errorMsg}</div>}

          {mode === "purchase" && !hasPurchaseContent && purchaseShortcuts.length > 0 && (
            <div data-testid="purchase-quick-add" className="space-y-1.5">
              <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {t("scanner.quickAdd")}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {purchaseShortcuts.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleSelectPurchaseShortcut(p)}
                    className="inline-flex max-w-full items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-emerald-500/50 dark:hover:bg-emerald-500/10 dark:hover:text-emerald-200"
                  >
                    <Plus className="h-3 w-3 shrink-0 text-slate-400 dark:text-slate-500" aria-hidden="true" />
                    <span className="truncate">{p.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* PURCHASE WORKFLOW */}
          {mode === "purchase" && hasPurchaseContent && (
            <div className="space-y-3">
              {lookupPhase === "upc" && (
                <div
                  role="status"
                  className="flex items-center gap-2 rounded-lg border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50/70 dark:bg-indigo-500/10 px-3 py-2 text-xs text-indigo-800 dark:text-indigo-200"
                >
                  <Loader2 className="h-4 w-4 animate-spin text-indigo-600 dark:text-indigo-400" />
                  <span>{t("scanner.lookingUpOpenFacts")}</span>
                </div>
              )}

              {upcHint && (
                <div className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-700 dark:text-slate-300">
                  <Sparkles className="h-4 w-4 text-amber-700 dark:text-amber-400" />
                  <span>{upcHint}</span>
                </div>
              )}

              {lookupPhase === "classify" && (
                <div
                  role="status"
                  className="flex items-center gap-2 rounded-lg border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200"
                >
                  <Loader2 className="h-4 w-4 animate-spin text-amber-700 dark:text-amber-400" />
                  <span>{t("scanner.classifyingProduct")}</span>
                </div>
              )}

              {classifyWarning && lookupPhase === "idle" && (
                <div className="rounded-lg border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
                  {t("scanner.classifierWarning", { warning: classifyWarning })}
                </div>
              )}

              {llmMatchedProduct && purchaseProduct && !creatingNew && (
                <div
                  data-testid="llm-matched-product-banner"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200"
                >
                  <span>
                    <Trans
                      t={t}
                      i18nKey="scanner.llmMatchedBanner"
                      values={{ name: llmMatchedProduct.name }}
                      components={{
                        strong: <strong className="font-semibold text-slate-900 dark:text-white" />,
                      }}
                    />
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setPurchaseProduct(null);
                      setLlmMatchedProduct(null);
                      userEditedLocRef.current = false;
                      setPurchaseLocId(0);
                      setNewProdLocId(0);
                      setCreatingNew(true);
                      printModeManuallyEditedRef.current = false;
                      setPurchasePrintMode(defaultLabelPrintModeRef.current);
                      if (newProdCatId) applyCategoryDefaultLocation(newProdCatId);
                    }}
                    className="rounded-md border border-emerald-200 dark:border-emerald-400/40 bg-emerald-100 dark:bg-emerald-500/20 px-2.5 py-1 text-xs font-medium text-emerald-900 dark:text-emerald-100 hover:bg-emerald-100 dark:hover:bg-emerald-500/30"
                  >
                    {t("scanner.createNewInstead")}
                  </button>
                </div>
              )}

              {creatingNew && purchaseBarcode && (
                <div className="space-y-1.5">
                  <input
                    value={purchaseExistingQuery}
                    onChange={(e) => setPurchaseExistingQuery(e.target.value)}
                    placeholder={t("scanner.searchExistingPlaceholder")}
                    aria-label={t("scanner.searchExistingAria")}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500"
                  />
                </div>
              )}

              {purchaseDestination === "cart" && unreviewedCartQtyForProduct > 0 && purchaseProduct && !creatingNew && (
                <div
                  data-testid="unreviewed-cart-match-banner"
                  className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
                >
                  <Trans
                    t={t}
                    i18nKey="scanner.unreviewedCartMatchBanner"
                    values={{ name: purchaseProduct.name, count: unreviewedCartQtyForProduct }}
                    components={{ strong: <strong className="font-semibold" /> }}
                  />
                </div>
              )}

              {purchaseSearchHits.length > 0 && !purchaseProduct && (
                <div className="space-y-1.5">
                  <div className="text-xs font-medium uppercase tracking-wider text-slate-600 dark:text-slate-400">{t("scanner.matchingProducts")}</div>
                  {purchaseSearchHits.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        applyPurchaseProduct(p, {
                          preserveScannedBarcode: Boolean(purchaseBarcode),
                          expandVariantSection: Boolean(purchaseBarcode),
                        });
                      }}
                      className="flex w-full items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-left text-sm hover:border-indigo-500"
                    >
                      <span className="font-medium text-slate-900 dark:text-slate-100">{p.name}</span>
                      <span className="text-xs text-slate-600 dark:text-slate-400">
                        {p.category_name ? <HierarchyPath name={p.category_name} /> : null}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {(purchaseProduct || creatingNew) && (
                <PurchaseItemForm
                  formId={SCANNER_PURCHASE_FORM_ID}
                  hideSubmit
                  heading={
                    creatingNew
                      ? purchaseDestination === "cart"
                        ? t("scanner.headingCreateAndCart")
                        : t("scanner.headingCreateAndAdd")
                      : t("scanner.headingConfirmAndAdd", { name: purchaseProduct?.name })
                  }
                  headerRight={
                    creatingNew && purchaseSearchHits.length > 0 ? (
                      <span className="text-xs text-slate-600 dark:text-slate-400">
                        {t("scanner.pickMatchAbove")}
                      </span>
                    ) : undefined
                  }
                  destination={purchaseDestination}
                  creatingNew={creatingNew}
                  onSubmit={submitPurchase}
                  printersEnabled={printersEnabled}
                  categories={effectiveCategories}
                  locations={effectiveLocations}
                  onCreateCategory={handleCreateCategory}
                  onCreateLocation={handleCreateLocation}
                  newProdName={newProdName}
                  onNewProdNameChange={(val) => {
                    userEditedNameRef.current = true;
                    setNewProdName(val);
                  }}
                  liveSimilarProducts={liveSimilarProducts}
                  onPickSimilarProduct={(p) => {
                    applyPurchaseProduct(p, {
                      preserveScannedBarcode: Boolean(purchaseBarcode),
                      expandVariantSection: Boolean(purchaseBarcode),
                    });
                  }}
                  newProdCatId={newProdCatId}
                  onNewProdCatIdChange={(id) => {
                    userEditedCatRef.current = true;
                    if (id !== newProdCatId) {
                      setNewProdCustomFields({});
                      setVariantCustomFields({});
                      setPurchaseCustomFields({});
                    }
                    setNewProdCatId(id);
                    applyCategoryDefaultLocation(id);
                  }}
                  newProdLocId={newProdLocId}
                  onNewProdLocIdChange={(id) => {
                    userEditedLocRef.current = true;
                    setNewProdLocId(id);
                    setPurchaseLocId(id);
                    const loc = effectiveLocations.find((l) => l.id === id);
                    if (loc) setGoingToFreezer(loc.is_freezer);
                  }}
                  newProdDueDays={newProdDueDays}
                  onNewProdDueDaysChange={setNewProdDueDays}
                  newProdUseAvg={newProdUseAvg}
                  onNewProdUseAvgChange={setNewProdUseAvg}
                  newProdTrackDueDates={newProdTrackDueDates}
                  onNewProdTrackDueDatesChange={setNewProdTrackDueDates}
                  newProdDueMode={newProdDueMode}
                  onNewProdDueModeChange={(nextMode) => {
                    setNewProdDueMode(nextMode);
                    setNewProdUseAvg(nextMode === "rolling");
                  }}
                  newProdMinStock={newProdMinStock}
                  onNewProdMinStockChange={setNewProdMinStock}
                  newProdTrackPartialStock={newProdTrackPartialStock}
                  onNewProdTrackPartialStockChange={setNewProdTrackPartialStock}
                  newProdReplenishLeadDays={newProdReplenishLeadDays}
                  onNewProdReplenishLeadDaysChange={setNewProdReplenishLeadDays}
                  newProdMeasurement={newProdMeasurement}
                  onNewProdMeasurementChange={(next) => {
                    userEditedProdMeasRef.current = true;
                    setNewProdMeasurement(next);
                    if (newProdUseItemMeasurements && !userEditedItemMeasRef.current) {
                      setItemMeasurement((prev) => ({
                        type: next.type,
                        unit: next.unit,
                        value: prev.value,
                      }));
                    }
                    if (newProdUseItemMeasurements && !userEditedVarMeasRef.current) {
                      setVariantMeasurement(
                        next.type && next.unit
                          ? { type: next.type, value: "", unit: next.unit }
                          : EMPTY_MEASUREMENT
                      );
                    }
                  }}
                  newProdUseItemMeasurements={newProdUseItemMeasurements}
                  onNewProdUseItemMeasurementsChange={(checked) => {
                    setNewProdUseItemMeasurements(checked);
                    if (checked) {
                      setPriceMode("unit");
                      setNewProdMeasurement((prev) => ({ ...prev, value: "" }));
                      if (!userEditedItemMeasRef.current) {
                        if (hasPositiveMeasurement(variantMeasurement)) {
                          setItemMeasurement(variantMeasurement);
                        } else {
                          setItemMeasurement((prev) => ({
                            type: newProdMeasurement.type || prev.type,
                            unit: newProdMeasurement.unit || prev.unit,
                            value: prev.value,
                          }));
                        }
                      }
                      if (!userEditedVarMeasRef.current) {
                        setVariantMeasurement((prev) =>
                          hasPositiveMeasurement(prev)
                            ? prev
                            : newProdMeasurement.type && newProdMeasurement.unit
                              ? {
                                  type: newProdMeasurement.type,
                                  value: "",
                                  unit: newProdMeasurement.unit,
                                }
                              : EMPTY_MEASUREMENT
                        );
                      }
                    } else {
                      setPriceMode("each");
                      if (creatingNew) setItemMeasurement(EMPTY_MEASUREMENT);
                      if (creatingNew && !userEditedVarMeasRef.current) {
                        setVariantMeasurement((prev) =>
                          hasPositiveMeasurement(prev) ? prev : EMPTY_MEASUREMENT
                        );
                      }
                    }
                  }}
                  useItemMeasurements={
                    creatingNew
                      ? newProdUseItemMeasurements
                      : Boolean(purchaseProduct?.use_item_measurements)
                  }
                  itemMeasurement={itemMeasurement}
                  onItemMeasurementChange={(next) => {
                    userEditedItemMeasRef.current = true;
                    setItemMeasurement(next);
                  }}
                  quantity={purchaseQty}
                  onQuantityChange={setPurchaseQty}
                  purchasedOn={purchasedOn}
                  onPurchasedOnChange={setPurchasedOn}
                  dueOn={purchaseDueDate}
                  onDueOnChange={(val) => {
                    setPurchaseDueDate(val);
                    setDueManuallyEdited(true);
                  }}
                  disableDueDate={Boolean(purchaseProduct?.disable_due_date)}
                  labelPrintMode={purchasePrintMode}
                  onLabelPrintModeChange={(next) => {
                    printModeManuallyEditedRef.current = true;
                    setPurchasePrintMode(next);
                  }}
                  goingToFreezer={goingToFreezer}
                  onGoingToFreezerChange={setGoingToFreezer}
                  defaultDueDaysOnFreeze={purchaseProduct?.default_due_days_on_freeze}
                  purchaseLocId={purchaseLocId}
                  onPurchaseLocIdChange={(id) => {
                    userEditedLocRef.current = true;
                    setPurchaseLocId(id);
                    setNewProdLocId(id);
                    const loc = effectiveLocations.find((l) => l.id === id);
                    if (loc) setGoingToFreezer(loc.is_freezer);
                    if (!id || id === purchaseProduct?.default_location_id) {
                      setSetAsDefaultLocation(false);
                    }
                  }}
                  defaultLocationId={purchaseProduct?.default_location_id}
                  productName={purchaseProduct?.name}
                  setAsDefaultLocation={setAsDefaultLocation}
                  onSetAsDefaultLocationChange={setSetAsDefaultLocation}
                  stores={effectiveStores}
                  storeId={purchaseStoreId}
                  onStoreIdChange={setPurchaseStoreId}
                  onStoreCreated={(s) => setCreatedStores((prev) => [...prev, s])}
                  itemPriceInput={itemPriceInput}
                  onItemPriceInputChange={setItemPriceInput}
                  priceMode={priceMode}
                  onPriceModeChange={setPriceMode}
                  currencyCode={currencyCode}
                  notes={notes}
                  onNotesChange={setNotes}
                  showItemName={showPurchaseItemName}
                  itemName={purchaseItemName}
                  onItemNameChange={setPurchaseItemName}
                  itemNameInputRef={itemNameInputRef}
                  itemCustomFields={purchaseDestination === "immediate" ? purchaseItemCustomFields : []}
                  itemCustomFieldValues={purchaseCustomFields}
                  onItemCustomFieldChange={(key, value) =>
                    setPurchaseCustomFields((prev) => ({ ...prev, [key]: value }))
                  }
                  productCustomFields={purchaseProductCustomFields}
                  newProdCustomFieldValues={newProdCustomFields}
                  onNewProdCustomFieldChange={(key, value) =>
                    setNewProdCustomFields((prev) => ({ ...prev, [key]: value }))
                  }
                  variantCustomFieldValues={variantCustomFields}
                  onVariantCustomFieldChange={(key, value) =>
                    setVariantCustomFields((prev) => ({ ...prev, [key]: value }))
                  }
                  inheritedProductCustomFields={inheritedForNewVariant}
                  inheritedProductSensitiveFieldsSet={
                    creatingNew ? undefined : purchaseProduct?.sensitive_fields_set
                  }
                  variants={purchaseProductVariants}
                  variantId={variantId}
                  onVariantIdChange={(id) => {
                    setVariantId(id);
                    if (id != null) {
                      setVariantCustomFields({});
                    } else if (!creatingNew && !userEditedVarMeasRef.current) {
                      setVariantMeasurement(
                        purchaseProduct?.use_item_measurements
                          ? productDefaultUnitDraft(purchaseProduct)
                          : EMPTY_MEASUREMENT
                      );
                    }
                    if (
                      !creatingNew &&
                      purchaseProduct?.use_item_measurements &&
                      !userEditedItemMeasRef.current
                    ) {
                      const match =
                        id != null
                          ? purchaseProductVariants.find((v) => v.id === id) ?? null
                          : null;
                      setItemMeasurement(resolveItemMeasurementDraft(purchaseProduct, match));
                    }
                  }}
                  showVariantSection={showVariantSection}
                  onToggleVariantSection={() => setShowVariantSection((v) => !v)}
                  variantName={variantName}
                  onVariantNameChange={setVariantName}
                  primaryBarcode={purchaseBarcode}
                  onPrimaryBarcodeChange={setPurchaseBarcode}
                  primaryBarcodeQty={purchaseBarcodeQty}
                  onPrimaryBarcodeQtyChange={setPurchaseBarcodeQty}
                  secondBarcode={secondBarcode}
                  onSecondBarcodeChange={setSecondBarcode}
                  secondBarcodeQty={secondBarcodeQty}
                  onSecondBarcodeQtyChange={setSecondBarcodeQty}
                  variantMeasurement={variantMeasurement}
                  onVariantMeasurementChange={(next) => {
                    userEditedVarMeasRef.current = true;
                    setVariantMeasurement(next);
                    const effectiveUseItemMeas = creatingNew
                      ? newProdUseItemMeasurements
                      : Boolean(purchaseProduct?.use_item_measurements);
                    if (
                      effectiveUseItemMeas &&
                      variantId == null &&
                      !userEditedItemMeasRef.current
                    ) {
                      if (hasPositiveMeasurement(next)) {
                        setItemMeasurement(next);
                      } else if (creatingNew) {
                        setItemMeasurement(
                          newProdMeasurement.type && newProdMeasurement.unit
                            ? {
                                type: newProdMeasurement.type,
                                unit: newProdMeasurement.unit,
                                value: "",
                              }
                            : EMPTY_MEASUREMENT
                        );
                      } else if (purchaseProduct) {
                        setItemMeasurement(measurementFromEntity(purchaseProduct));
                      }
                    }
                  }}
                  scanTarget={scanTarget}
                  onToggleScanTarget={setScanTarget}
                  submitLabel={
                    purchaseDestination === "cart"
                      ? submittingPurchase
                        ? t("scanner.footer.adding")
                        : t("scanner.footer.addToCart", { count: purchaseQty })
                      : submittingPurchase
                      ? t("scanner.footer.adding")
                      : t("scanner.footer.confirmAndAdd", { count: purchaseQty })
                  }
                  submitDisabled={purchaseMissingRequired}
                  submitTone="emerald"
                />
              )}
            </div>
          )}

          {/* MATCHING PRODUCTS (Consume / Transfer) */}
          {actionSearchHits.length > 0 && (mode === "consume" || mode === "transfer") && (
            <div className="space-y-1.5">
              <div className="text-xs font-medium uppercase tracking-wider text-slate-600 dark:text-slate-400">{t("scanner.matchingProducts")}</div>
              {actionSearchHits.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() =>
                    void loadProductCandidates(p, mode === "transfer" ? "transfer" : consumeAction)
                  }
                  className="flex w-full items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-left text-sm hover:border-indigo-500"
                >
                  <span className="font-medium text-slate-900 dark:text-slate-100">{p.name}</span>
                  <span className="text-xs text-slate-600 dark:text-slate-400">
                    {p.category_name ? <HierarchyPath name={p.category_name} /> : null}
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* TRANSFER STAGED LIST & DESTINATION COMPLETION */}
          {mode === "transfer" && (
            <div className="space-y-3">
              <div className="space-y-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-3">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-medium uppercase tracking-wider text-slate-600 dark:text-slate-400">
                    {t("scanner.transfer.itemsHeading", { count: transferItems.length })}
                  </div>
                  {transferItems.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setTransferItems([])}
                      className="text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                    >
                      {t("common.clear")}
                    </button>
                  )}
                </div>
                {transferItems.length === 0 ? (
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {t("scanner.transfer.empty")}
                  </p>
                ) : (
                  <div className="space-y-1.5" data-testid="transfer-staged-list">
                    {transferItems.map((it) => (
                      <div
                        key={it.id}
                        className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium text-slate-900 dark:text-slate-100">
                            {it.product_name}
                            {it.name ? (
                              <span className="ml-1.5 font-normal text-indigo-700 dark:text-indigo-300">— {it.name}</span>
                            ) : null}
                            {it.variant_name ? (
                              <span className="ml-1.5 text-xs font-normal text-slate-600 dark:text-slate-400">({it.variant_name})</span>
                            ) : null}
                          </div>
                          <div className="text-xs text-slate-600 dark:text-slate-400">
                            {it.location_name ? (
                              <HierarchyPath name={it.location_name} />
                            ) : (
                              t("scanner.transfer.noLocation")
                            )}{" "}
                            {it.due_on_date ? t("scanner.transfer.due", { date: it.due_on_date }) : ""}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setTransferItems((prev) => prev.filter((x) => x.id !== it.id))}
                          aria-label={t("scanner.transfer.removeItemAria", { name: it.product_name, id: it.id })}
                          className="ml-2 rounded p-1 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-rose-700 dark:hover:text-rose-300"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-3">
                <div className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  {t("scanner.transfer.destinationLabel")}
                </div>
                <HierarchySelect
                  items={locations}
                  value={transferDest?.id ?? null}
                  onChange={(v) => setTransferDest(locations.find((l) => l.id === v) || null)}
                  allowEmpty
                  emptyLabel={t("scanner.transfer.chooseDestination")}
                  ariaLabel={t("scanner.transfer.destinationAria")}
                  inlineMenu
                />
              </div>
            </div>
          )}

          {/* UNKNOWN BARCODE INLINE ASSOCIATION (Consume) */}
          {unknownBarcodeForAssoc && mode === "consume" && (
            <div className="space-y-2 rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 p-3">
              <div className="text-xs font-medium text-amber-900 dark:text-amber-200">
                <Trans
                  t={t}
                  i18nKey="scanner.assoc.prompt"
                  values={{ code: unknownBarcodeForAssoc }}
                  components={{ code: <code /> }}
                />
              </div>
              <div className="flex gap-2">
                <input
                  value={assocQuery}
                  onChange={(e) => setAssocQuery(e.target.value)}
                  placeholder={t("scanner.assoc.placeholder")}
                  className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-sm text-slate-900 dark:text-white"
                />
                <button
                  type="button"
                  onClick={async () => {
                    const r = await apiFetch<{ products: Product[] }>(`/api/products?status=all&q=${encodeURIComponent(assocQuery)}`);
                    setAssocMatches(r.products.slice(0, 5));
                  }}
                  className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  {t("scanner.assoc.find")}
                </button>
              </div>
              {assocMatches.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => associateUnknownBarcode(p)}
                  className="flex w-full items-center justify-between rounded-lg bg-white dark:bg-slate-900 px-3 py-2 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <span>{p.name}</span>
                  <span className="text-xs text-indigo-600 dark:text-indigo-400">{t("scanner.assoc.link")}</span>
                </button>
              ))}
            </div>
          )}

          {/* ALREADY-OPENED NON-TRACKED PROMPT (Consume -> Open) */}
          {alreadyOpenedEnablePrompt && mode === "consume" && consumeAction === "open" && (
            <div
              data-testid="open-enable-partial-stock-prompt"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-200"
            >
              <span>{alreadyOpenedEnablePrompt.message}</span>
              <button
                type="button"
                disabled={enablingPartialStock}
                onClick={() => void handleEnablePartialStockForLevel()}
                className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50 dark:hover:bg-amber-500"
              >
                {enablingPartialStock
                  ? t("scanner.enablingPartialStock")
                  : t("scanner.enablePartialStock")}
              </button>
            </div>
          )}

          {/* OPEN & LEVEL ADJUSTMENT LIST (Consume -> Open) */}
          {openLevelItems.length > 0 && mode === "consume" && consumeAction === "open" && (
            <div
              data-testid="scanner-open-level-list"
              className="space-y-2 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900/60"
            >
              {openLevelHeading && (
                <div className="text-xs font-medium uppercase tracking-wider text-slate-600 dark:text-slate-400">
                  {openLevelHeading}
                </div>
              )}
              {openLevelItems.map((it) => {
                const isUpdating = updatingOpenLevelIds.includes(it.id);
                return (
                  <div
                    key={it.id}
                    data-testid={`scanner-level-item-${it.id}`}
                    className="rounded-lg border border-slate-200 bg-white p-3 text-sm dark:border-slate-800 dark:bg-slate-950"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {it.product_name}
                          {it.name ? (
                            <span className="ml-1.5 font-normal text-indigo-700 dark:text-indigo-300">— {it.name}</span>
                          ) : null}
                          {it.variant_name ? (
                            <span className="ml-1.5 text-xs font-normal text-slate-600 dark:text-slate-400">({it.variant_name})</span>
                          ) : null}
                        </div>
                        <div className="text-xs text-slate-600 dark:text-slate-400">
                          {it.location_name ? (
                            <HierarchyPath name={it.location_name} />
                          ) : (
                            t("scanner.candidates.noLocation")
                          )}{" "}
                          {it.due_on_date ? t("scanner.transfer.due", { date: it.due_on_date }) : ""}
                        </div>
                      </div>
                      {!it.opened_on_date && (
                        <button
                          type="button"
                          disabled={isUpdating}
                          aria-label={t("scanner.openItemAria", {
                            item: formatItemLabel(it.product_name, it.name),
                          })}
                          onClick={() => void handleOpenItemInline(it)}
                          className="shrink-0 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50 dark:hover:bg-amber-500"
                        >
                          {t("scanner.modes.open")}
                        </button>
                      )}
                    </div>
                    {it.track_partial_stock && (
                      <PartialStockControl
                        item={it}
                        variant="card"
                        disabled={isUpdating}
                        onUpdatePercent={handleUpdateLevel}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* ITEM SELECTION LIST (Consume / Transfer) */}
          {candidateItems.length > 0 && mode !== "purchase" && mode !== "inventory" && !(mode === "consume" && openLevelItems.length > 0) && (
            <div className="space-y-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-3">
              <div className="text-xs font-medium uppercase tracking-wider text-slate-600 dark:text-slate-400">
                {candidateHeading || t("scanner.candidates.defaultHeading")}
              </div>
              {candidateItems.map((it) => {
                const checked = selectedItemIds.includes(it.id);
                const alreadyStaged = mode === "transfer" && transferItems.some((t) => t.id === it.id);
                return (
                  <label key={it.id} className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedItemIds((prev) =>
                            checked ? prev.filter((x) => x !== it.id) : [...prev, it.id]
                          )
                        }
                      />
                      <div>
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {it.product_name}
                          {it.name ? (
                            <span className="ml-1.5 font-normal text-indigo-700 dark:text-indigo-300">— {it.name}</span>
                          ) : null}
                          {it.variant_name ? (
                            <span className="ml-1.5 text-xs font-normal text-slate-600 dark:text-slate-400">({it.variant_name})</span>
                          ) : null}
                        </div>
                        <div className="text-xs text-slate-600 dark:text-slate-400">
                          {it.location_name ? (
                            <HierarchyPath name={it.location_name} />
                          ) : (
                            t("scanner.candidates.noLocation")
                          )}{" "}
                          {it.due_on_date ? t("scanner.transfer.due", { date: it.due_on_date }) : ""}
                        </div>
                      </div>
                    </div>
                    {alreadyStaged && (
                      <span className="rounded bg-indigo-50 dark:bg-indigo-500/20 px-1.5 py-0.5 text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
                        {t("scanner.candidates.inList")}
                      </span>
                    )}
                  </label>
                );
              })}
            </div>
          )}

          {/* INVENTORY AUDIT WORKFLOW */}
          {mode === "inventory" && (
            <div className="space-y-3">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-3">
                <div className="mb-1 text-xs font-medium text-slate-600 dark:text-slate-400">{t("scanner.inventory.locationLabel")}</div>
                <HierarchySelect
                  items={locations}
                  value={invLocation?.id ?? null}
                  onChange={(v) => {
                    const loc = locations.find((l) => l.id === v) || null;
                    setInvLocation(loc);
                    setInvSummary(null);
                    setInvScannedItemIds([]);
                    setInvScannedProducts([]);
                  }}
                  allowEmpty
                  emptyLabel={t("scanner.inventory.chooseLocation")}
                  ariaLabel={t("scanner.inventory.locationAria")}
                  inlineMenu
                />
              </div>

              {invLocation && !invSummary && (
                <div className="space-y-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-3">
                  <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                    <span>
                      {t("scanner.inventory.scannedSummary", {
                        items: invScannedItemIds.length,
                        units: invScannedProducts.reduce((s, p) => s + p.quantity, 0),
                      })}
                    </span>
                    <button
                      type="button"
                      onClick={buildInventorySummary}
                      className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500"
                    >
                      {t("scanner.inventory.reviewReconciliation")}
                    </button>
                  </div>
                  {invScannedProducts.map((sp) => (
                    <div key={sp.product_id} className="flex items-center justify-between rounded bg-white dark:bg-slate-950 px-3 py-1.5 text-sm">
                      <span>{sp.product_name}</span>
                      <NumberInput
                        min={1}
                        value={sp.quantity}
                        onChange={(qty) =>
                          setInvScannedProducts((prev) =>
                            prev.map((x) => (x.product_id === sp.product_id ? { ...x, quantity: qty } : x))
                          )
                        }
                        className="w-16 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-0.5 text-right text-xs"
                      />
                    </div>
                  ))}
                </div>
              )}

              {invSummary && (
                <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-3 text-sm">
                  <h3 className="font-semibold text-slate-900 dark:text-white">{t("scanner.inventory.reconciliationSummary")}</h3>
                  <div>
                    <div className="text-xs font-semibold text-rose-700 dark:text-rose-300">
                      {t("scanner.inventory.consumeMissing", { count: invSummary.to_consume.length })}
                    </div>
                    {invSummary.to_consume.map((it) => (
                      <label key={it.id} className="mt-1 flex items-center gap-2 text-xs">
                        <input
                          type="checkbox"
                          checked={invConsumeIds.includes(it.id)}
                          onChange={() =>
                            setInvConsumeIds((prev) => (prev.includes(it.id) ? prev.filter((x) => x !== it.id) : [...prev, it.id]))
                          }
                        />
                        <span>{formatItemLabel(it.product_name, it.name)} (#{it.id})</span>
                      </label>
                    ))}
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                      {t("scanner.inventory.transferHere", { count: invSummary.to_transfer.length })}
                    </div>
                    {invSummary.to_transfer.map((it) => (
                      <label key={it.id} className="mt-1 flex items-center gap-2 text-xs">
                        <input
                          type="checkbox"
                          checked={invTransferIds.includes(it.id)}
                          onChange={() =>
                            setInvTransferIds((prev) => (prev.includes(it.id) ? prev.filter((x) => x !== it.id) : [...prev, it.id]))
                          }
                        />
                        <span>
                          {formatItemLabel(it.product_name, it.name)} (
                          {t("scanner.inventory.fromLocation", {
                            location: it.location_name || t("scanner.fallbacks.unknownLocation"),
                          })}
                          )
                        </span>
                      </label>
                    ))}
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                      {t("scanner.inventory.confirmed", { count: invSummary.to_confirm.length })}
                    </div>
                  </div>
                  {invSummary.to_create.length > 0 && (
                    <div>
                      <div className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                        {t("scanner.inventory.createNew", { count: invSummary.to_create.length })}
                      </div>
                      {invSummary.to_create.map((c) => (
                        <div key={c.product_id} className="mt-1 flex items-center justify-between gap-2 text-xs">
                          <label className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={Boolean(invCreateMap[c.product_id]?.selected)}
                              onChange={(e) =>
                                setInvCreateMap((prev) => ({
                                  ...prev,
                                  [c.product_id]: { ...prev[c.product_id], selected: e.target.checked },
                                }))
                              }
                            />
                            <span>{c.quantity} × {c.product_name}</span>
                          </label>
                          <input
                            type="date"
                            value={invCreateMap[c.product_id]?.due_on_date || ""}
                            onChange={(e) =>
                              setInvCreateMap((prev) => ({
                                ...prev,
                                [c.product_id]: { ...prev[c.product_id], due_on_date: e.target.value },
                              }))
                            }
                            className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-0.5 text-xs"
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {scannerFooter && (
          <div
            data-testid="scanner-modal-footer"
            className="shrink-0 border-t border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-950"
          >
            {scannerFooter}
          </div>
        )}
    </ModalSheet>
  );
};
