import React, { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown,
  ChevronRight,
  Loader2,
  Plus,
  ScanBarcode,
  Snowflake,
  Sparkles,
  X,
} from "lucide-react";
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
import { HierarchyCreateInput, HierarchySelect } from "../HierarchySelect";
import {
  EMPTY_MEASUREMENT,
  MeasurementDraft,
  MeasurementFields,
  measurementFromLLM,
  measurementToPayload,
  measurementToVariantWorkflowPayload,
} from "../MeasurementFields";
import { ModalBackdrop } from "../ModalBackdrop";
import { NumberInput, OptionalNumberInput } from "../NumberInput";
import { classifyUpcProduct, formatUpcHint, lookupUpcBarcode } from "../../utils/upcLookup";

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

interface SelectedProductMeta {
  id: number;
  name: string;
  defaultLocationIsFreezer: boolean;
  defaultDueDays: number | null;
  calculatedDueDays: number | null;
  defaultDueDaysOnFreeze: number | null;
  defaultLabelPrintMode: "none" | "single" | "per_item";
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

function productToMeta(p: Product, locations: Location[]): SelectedProductMeta {
  const loc = locations.find((l) => l.id === p.default_location_id);
  return {
    id: p.id,
    name: p.name,
    defaultLocationIsFreezer: Boolean(loc?.is_freezer),
    defaultDueDays: p.default_due_days,
    calculatedDueDays: p.calculated_due_days ?? null,
    defaultDueDaysOnFreeze: p.default_due_days_on_freeze,
    defaultLabelPrintMode: p.label_print_mode,
  };
}

export const ShoppingPurchaseModal: React.FC<ShoppingPurchaseModalProps> = ({
  sessionId,
  target: initialTarget,
  categories,
  locations,
  onClose,
  onSessionUpdated,
}) => {
  const qc = useQueryClient();
  const printersEnabled = usePrintersEnabled();
  const isScanMode = initialTarget.kind === "scan_or_search";
  const isEditCart = initialTarget.kind === "edit_cart";

  const [createdCategories, setCreatedCategories] = useState<Category[]>([]);
  const [createdLocations, setCreatedLocations] = useState<Location[]>([]);

  const effectiveCategories = useMemo(() => {
    const map = new Map<number, Category>();
    for (const c of categories) map.set(c.id, c);
    for (const c of createdCategories) if (!map.has(c.id)) map.set(c.id, c);
    return Array.from(map.values());
  }, [categories, createdCategories]);

  const effectiveLocations = useMemo(() => {
    const map = new Map<number, Location>();
    for (const l of locations) map.set(l.id, l);
    for (const l of createdLocations) if (!map.has(l.id)) map.set(l.id, l);
    return Array.from(map.values());
  }, [locations, createdLocations]);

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

  // --- Workflow & Banner State ---
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [liveQuery, setLiveQuery] = useState("");
  const [resolvingScan, setResolvingScan] = useState(false);

  // --- Purchase / Product Selection State ---
  const [selectedProduct, setSelectedProduct] = useState<SelectedProductMeta | null>(null);
  const [creatingNew, setCreatingNew] = useState(false);
  const [newProdName, setNewProdName] = useState("");
  const [newProdCatId, setNewProdCatId] = useState<number | null>(null);
  const [newProdLocId, setNewProdLocId] = useState<number | null>(null);
  const [newProdDueDays, setNewProdDueDays] = useState("");
  const [newProdUseAvg, setNewProdUseAvg] = useState(true);
  const [newProdMeasurement, setNewProdMeasurement] = useState<MeasurementDraft>(EMPTY_MEASUREMENT);

  // --- Variant & Barcode Details State ---
  const [variantId, setVariantId] = useState<number | null>(null);
  const [variantName, setVariantName] = useState("");
  const [purchaseBarcode, setPurchaseBarcode] = useState("");
  const [purchaseBarcodeQty, setPurchaseBarcodeQty] = useState(1);
  const [secondBarcode, setSecondBarcode] = useState("");
  const [secondBarcodeQty, setSecondBarcodeQty] = useState(1);
  const [variantMeasurement, setVariantMeasurement] = useState<MeasurementDraft>(EMPTY_MEASUREMENT);
  const [showVariantSection, setShowVariantSection] = useState(false);
  const [scanTarget, setScanTarget] = useState<null | "primary_barcode" | "second_barcode">(null);

  // --- UPC Lookup, LLM Classification & Inline Matching State ---
  const [lookupPhase, setLookupPhase] = useState<"idle" | "upc" | "classify">("idle");
  const [upcHint, setUpcHint] = useState<string | null>(null);
  const [classifyWarning, setClassifyWarning] = useState<string | null>(null);
  const [llmMatchedProduct, setLlmMatchedProduct] = useState<Product | null>(null);
  const [searchHits, setSearchHits] = useState<Product[]>([]);
  const [attachSearchQuery, setAttachSearchQuery] = useState("");
  const [liveSimilarProducts, setLiveSimilarProducts] = useState<Product[]>([]);

  const lookupSeqRef = useRef(0);
  const userEditedNameRef = useRef(false);
  const userEditedCatRef = useRef(false);
  const userEditedProdMeasRef = useRef(false);
  const userEditedVarMeasRef = useRef(false);

  // --- Shopping Cart Item Fields ---
  const [quantity, setQuantity] = useState<number>(1);
  const [purchasedOn, setPurchasedOn] = useState<string>(todayISO());
  const [dueOn, setDueOn] = useState<string>("");
  const [dueManuallyEdited, setDueManuallyEdited] = useState<boolean>(false);
  const [goingToFreezer, setGoingToFreezer] = useState<boolean>(false);
  const [notes, setNotes] = useState<string>("");
  const [labelPrintMode, setLabelPrintMode] = useState<"none" | "single" | "per_item">("per_item");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    return () => {
      lookupSeqRef.current += 1;
    };
  }, []);

  const resetSubState = () => {
    lookupSeqRef.current += 1;
    userEditedNameRef.current = false;
    userEditedCatRef.current = false;
    userEditedProdMeasRef.current = false;
    userEditedVarMeasRef.current = false;
    setErrorMsg(null);
    setStatusMsg(null);
    setLiveQuery("");
    setSelectedProduct(null);
    setCreatingNew(false);
    setNewProdName("");
    setNewProdCatId(null);
    setNewProdLocId(null);
    setNewProdDueDays("");
    setNewProdUseAvg(true);
    setNewProdMeasurement(EMPTY_MEASUREMENT);
    setVariantId(null);
    setVariantName("");
    setPurchaseBarcode("");
    setPurchaseBarcodeQty(1);
    setSecondBarcode("");
    setSecondBarcodeQty(1);
    setVariantMeasurement(EMPTY_MEASUREMENT);
    setShowVariantSection(false);
    setScanTarget(null);
    setLookupPhase("idle");
    setUpcHint(null);
    setClassifyWarning(null);
    setLlmMatchedProduct(null);
    setSearchHits([]);
    setAttachSearchQuery("");
    setLiveSimilarProducts([]);
    setQuantity(1);
    setPurchasedOn(todayISO());
    setDueOn("");
    setDueManuallyEdited(false);
    setGoingToFreezer(false);
    setNotes("");
    setLabelPrintMode("per_item");
  };

  const applySelectedProduct = (
    meta: SelectedProductMeta,
    opts?: {
      variantId?: number | null;
      variantName?: string;
      barcode?: string;
      barcodeQty?: number;
      suggestedQuantity?: number;
      preserveScannedBarcode?: boolean;
      expandVariantSection?: boolean;
      llmMatch?: Product | null;
      statusMessage?: string | null;
    }
  ) => {
    const pDate = todayISO();
    setSelectedProduct(meta);
    setCreatingNew(false);
    setLlmMatchedProduct(opts?.llmMatch ?? null);
    setLiveSimilarProducts([]);
    setSearchHits([]);
    setAttachSearchQuery("");
    setLiveQuery("");
    setPurchasedOn(pDate);
    setGoingToFreezer(meta.defaultLocationIsFreezer);
    setDueManuallyEdited(false);
    setDueOn(
      computeDefaultDueISO(
        pDate,
        meta.defaultLocationIsFreezer,
        meta.defaultDueDays,
        meta.calculatedDueDays,
        meta.defaultDueDaysOnFreeze
      )
    );
    setLabelPrintMode(meta.defaultLabelPrintMode);
    setNotes("");

    if (!opts?.preserveScannedBarcode) {
      setVariantId(opts?.variantId ?? null);
      setVariantName(opts?.variantName ?? "");
      setPurchaseBarcode(opts?.barcode ?? "");
      setPurchaseBarcodeQty(opts?.barcodeQty ?? 1);
      setSecondBarcode("");
      setSecondBarcodeQty(1);
      setVariantMeasurement(EMPTY_MEASUREMENT);
      setShowVariantSection(Boolean(opts?.expandVariantSection));
      setQuantity(Math.max(1, opts?.suggestedQuantity ?? 1));
    } else {
      setVariantId(null);
      if (opts?.expandVariantSection !== undefined) {
        setShowVariantSection(opts.expandVariantSection);
      }
    }

    if (opts?.statusMessage !== undefined) {
      setStatusMsg(opts.statusMessage);
    }
  };

  const runUnknownBarcodeLookup = async (barcode: string) => {
    const seq = ++lookupSeqRef.current;
    userEditedNameRef.current = false;
    userEditedCatRef.current = false;
    userEditedProdMeasRef.current = false;
    userEditedVarMeasRef.current = false;

    setSelectedProduct(null);
    setCreatingNew(false);
    setSearchHits([]);
    setAttachSearchQuery("");
    setLlmMatchedProduct(null);
    setLiveSimilarProducts([]);
    setUpcHint(null);
    setClassifyWarning(null);
    setNewProdName("");
    setNewProdCatId(null);
    setNewProdLocId(null);
    setNewProdDueDays("");
    setNewProdUseAvg(true);
    setNewProdMeasurement(EMPTY_MEASUREMENT);
    setVariantId(null);
    setVariantName("");
    setVariantMeasurement(EMPTY_MEASUREMENT);
    setPurchaseBarcode(barcode);
    setPurchaseBarcodeQty(1);
    setSecondBarcode("");
    setSecondBarcodeQty(1);
    setQuantity(1);
    setPurchasedOn(todayISO());
    setDueOn("");
    setDueManuallyEdited(false);
    setGoingToFreezer(false);
    setNotes("");
    setLabelPrintMode("per_item");
    setShowVariantSection(true);
    setLookupPhase("upc");

    try {
      const upcRes = await lookupUpcBarcode(barcode);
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
          if (clsCatId && !userEditedCatRef.current && effectiveCategories.some((c) => c.id === clsCatId)) {
            setNewProdCatId(clsCatId);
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
            applySelectedProduct(productToMeta(mp, effectiveLocations), {
              preserveScannedBarcode: true,
              expandVariantSection: true,
              llmMatch: mp,
            });
          }
        } catch (err) {
          if (lookupSeqRef.current === seq) {
            setClassifyWarning(err instanceof Error ? err.message : "Classification failed");
          }
        }
      } else {
        setUpcHint("Barcode not found in OpenFoodFacts. Pick an existing product or create a new one.");
        setCreatingNew(true);
      }

      if (lookupSeqRef.current !== seq) return;
      setLookupPhase("idle");

      if (suggestedName && !matchedExisting) {
        try {
          const search = await apiFetch<{ products: Product[] }>(
            `/api/products?status=all&q=${encodeURIComponent(suggestedName)}`
          );
          if (lookupSeqRef.current !== seq) return;
          setSearchHits((search.products || []).slice(0, 5));
        } catch {
          // Ignore transient search errors
        }
      }
    } catch {
      if (lookupSeqRef.current === seq) {
        setUpcHint("Barcode lookup failed. Pick an existing product or create a new one.");
        setCreatingNew(true);
      }
    } finally {
      if (lookupSeqRef.current === seq) {
        setLookupPhase("idle");
      }
    }
  };

  // Initialize state from initialTarget on mount or when caller switches target.
  useEffect(() => {
    resetSubState();
    if (initialTarget.kind === "edit_cart") {
      setSelectedProduct({
        id: initialTarget.cartItem.product_id,
        name: initialTarget.cartItem.product_name,
        defaultLocationIsFreezer: initialTarget.cartItem.default_location_is_freezer,
        defaultDueDays: null,
        calculatedDueDays: null,
        defaultDueDaysOnFreeze: null,
        defaultLabelPrintMode: initialTarget.cartItem.label_print_mode,
      });
      setVariantId(initialTarget.cartItem.variant_id ?? null);
      setQuantity(initialTarget.cartItem.quantity);
      setPurchasedOn(initialTarget.cartItem.purchased_on_date || todayISO());
      setDueOn(initialTarget.cartItem.due_on_date || initialTarget.cartItem.effective_due_on_date || "");
      setDueManuallyEdited(true);
      setGoingToFreezer(initialTarget.cartItem.going_to_freezer);
      setNotes(initialTarget.cartItem.notes || "");
      setLabelPrintMode(initialTarget.cartItem.label_print_mode);
    } else if (initialTarget.kind === "product") {
      applySelectedProduct(
        {
          id: initialTarget.productId,
          name: initialTarget.productName,
          defaultLocationIsFreezer: initialTarget.defaultLocationIsFreezer,
          defaultDueDays: initialTarget.defaultDueDays,
          calculatedDueDays: initialTarget.calculatedDueDays,
          defaultDueDaysOnFreeze: initialTarget.defaultDueDaysOnFreeze,
          defaultLabelPrintMode: initialTarget.defaultLabelPrintMode,
        },
        {
          variantId: initialTarget.variantId ?? null,
          barcode: initialTarget.barcode || "",
          suggestedQuantity: initialTarget.suggestedQuantity,
        }
      );
    } else if (initialTarget.kind === "unknown_barcode") {
      if (initialTarget.barcode) {
        void runUnknownBarcodeLookup(initialTarget.barcode);
      } else {
        setCreatingNew(true);
        setNewProdName(initialTarget.initialName || "");
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTarget]);

  // Live search while typing in the top BarcodeScanner input (only when no form/lookup is active).
  const liveSearchEnabled =
    isScanMode &&
    !selectedProduct &&
    !creatingNew &&
    lookupPhase === "idle" &&
    liveQuery.trim().length > 0 &&
    !/^\d{6,14}$/.test(liveQuery.trim());

  const { data: liveSearchData, isFetching: searchingLive } = useQuery({
    queryKey: ["shopping-drawer-search", liveQuery.trim()],
    queryFn: () =>
      apiFetch<{ products: Product[] }>(
        `/api/products?status=all&q=${encodeURIComponent(liveQuery.trim())}`
      ),
    enabled: liveSearchEnabled,
  });

  // Load full product detail (for variants and due-day metadata) when an existing product is active.
  const existingProductId = selectedProduct?.id ?? null;
  const { data: productDetail } = useQuery({
    queryKey: ["product", existingProductId],
    queryFn: () =>
      apiFetch<{ product: Product; variants: Variant[] }>(`/api/products/${existingProductId}`),
    enabled: existingProductId != null,
  });

  // Live debounced similar-product lookup while typing a new product name.
  useEffect(() => {
    if (!creatingNew || !userEditedNameRef.current) {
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
  }, [creatingNew, newProdName]);

  // Inline search for existing products when an unknown barcode has no auto-match.
  useEffect(() => {
    if (!creatingNew || !purchaseBarcode) return;
    const trimmed = attachSearchQuery.trim();
    if (trimmed.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const search = await apiFetch<{ products: Product[] }>(
          `/api/products?status=all&q=${encodeURIComponent(trimmed)}`
        );
        if (!cancelled) {
          setSearchHits((search.products || []).slice(0, 5));
        }
      } catch {
        // Ignore transient search errors
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [creatingNew, purchaseBarcode, attachSearchQuery]);

  // Keep Due Date synced to computed default when purchasedOn, goingToFreezer, or loaded product metadata changes (unless user manually edited it).
  const resolvedDefaultDueDays =
    selectedProduct?.defaultDueDays ?? productDetail?.product.default_due_days ?? null;
  const resolvedCalculatedDueDays =
    selectedProduct?.calculatedDueDays ?? productDetail?.product.calculated_due_days ?? null;
  const resolvedFreezeDays =
    selectedProduct?.defaultDueDaysOnFreeze ?? productDetail?.product.default_due_days_on_freeze ?? null;

  useEffect(() => {
    if (!selectedProduct || isEditCart || dueManuallyEdited) return;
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
    selectedProduct,
    isEditCart,
    dueManuallyEdited,
    purchasedOn,
    goingToFreezer,
    resolvedDefaultDueDays,
    resolvedCalculatedDueDays,
    resolvedFreezeDays,
  ]);

  // Sync default freezer state when choosing Default Location on a new product.
  useEffect(() => {
    if (!creatingNew || newProdLocId == null) return;
    const loc = effectiveLocations.find((l) => l.id === newProdLocId);
    if (loc) setGoingToFreezer(Boolean(loc.is_freezer));
  }, [creatingNew, newProdLocId, effectiveLocations]);

  const freezePreviewDate = useMemo(() => {
    if (!goingToFreezer || !resolvedFreezeDays || resolvedFreezeDays <= 0 || !purchasedOn) return null;
    return addDaysISO(purchasedOn, resolvedFreezeDays);
  }, [goingToFreezer, resolvedFreezeDays, purchasedOn]);

  const handleScan = async (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    setErrorMsg(null);
    setStatusMsg(null);

    if (scanTarget === "primary_barcode") {
      setPurchaseBarcode(trimmed);
      setScanTarget(null);
      setStatusMsg(`Captured primary barcode: ${trimmed}`);
      return;
    }
    if (scanTarget === "second_barcode") {
      setSecondBarcode(trimmed);
      setScanTarget(null);
      setStatusMsg(`Captured second barcode: ${trimmed}`);
      return;
    }

    setResolvingScan(true);
    try {
      const resolved = await apiFetch<ScanResolution>("/api/scan/resolve", {
        method: "POST",
        body: JSON.stringify({ input: trimmed }),
      });

      if (resolved.kind === "barcode") {
        lookupSeqRef.current += 1;
        setLookupPhase("idle");
        setUpcHint(null);
        setClassifyWarning(null);
        applySelectedProduct(productToMeta(resolved.product, effectiveLocations), {
          variantId: resolved.variant_id,
          variantName: resolved.variant_name,
          barcode: resolved.barcode.barcode,
          barcodeQty: resolved.barcode.default_quantity || 1,
          suggestedQuantity: resolved.barcode.default_quantity || 1,
          expandVariantSection: false,
          statusMessage: `Matched ${resolved.product.name} (${resolved.variant_name})`,
        });
        return;
      }

      if (resolved.kind === "product" || resolved.kind === "item") {
        lookupSeqRef.current += 1;
        setLookupPhase("idle");
        setUpcHint(null);
        setClassifyWarning(null);
        applySelectedProduct(productToMeta(resolved.product, effectiveLocations), {
          expandVariantSection: false,
          statusMessage: `Selected ${resolved.product.name}`,
        });
        return;
      }

      if (resolved.kind === "location") {
        setErrorMsg("That is a location QR code. Scan a product barcode or search by name.");
        return;
      }

      // Unknown numeric barcode -> OpenFoodFacts lookup + opt-in LLM classification
      const isNumericBarcode = /^\d{6,14}$/.test(trimmed);
      if (isNumericBarcode) {
        await runUnknownBarcodeLookup(resolved.barcode || trimmed);
        return;
      }

      // Text search for existing product
      lookupSeqRef.current += 1;
      userEditedNameRef.current = false;
      userEditedCatRef.current = false;
      userEditedProdMeasRef.current = false;
      userEditedVarMeasRef.current = false;
      setLookupPhase("idle");
      setUpcHint(null);
      setClassifyWarning(null);
      setSelectedProduct(null);
      setCreatingNew(false);
      setLlmMatchedProduct(null);
      setLiveSimilarProducts([]);
      setAttachSearchQuery("");
      setVariantId(null);
      setVariantName("");
      setPurchaseBarcode("");
      setPurchaseBarcodeQty(1);
      setSecondBarcode("");
      setSecondBarcodeQty(1);
      setVariantMeasurement(EMPTY_MEASUREMENT);
      setShowVariantSection(false);
      setNewProdName("");
      setNewProdCatId(null);
      setNewProdLocId(null);
      setNewProdDueDays("");
      setNewProdUseAvg(true);
      setNewProdMeasurement(EMPTY_MEASUREMENT);
      setQuantity(1);
      setPurchasedOn(todayISO());
      setDueOn("");
      setDueManuallyEdited(false);
      setGoingToFreezer(false);
      setNotes("");
      setLabelPrintMode("per_item");

      const search = await apiFetch<{ products: Product[] }>(
        `/api/products?status=all&q=${encodeURIComponent(trimmed)}`
      );
      const hits = search.products || [];
      setSearchHits(hits.slice(0, 8));
      if (hits.length === 0) {
        setNewProdName(trimmed);
        setCreatingNew(true);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Unable to resolve scan or search.");
    } finally {
      setResolvingScan(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (creatingNew) {
      const missingCat = !newProdCatId;
      const missingLoc = !newProdLocId;
      if (missingCat && missingLoc) {
        setErrorMsg("Please select a category and default location.");
        return;
      }
      if (missingCat) {
        setErrorMsg("Please select a category.");
        return;
      }
      if (missingLoc) {
        setErrorMsg("Please select a default location.");
        return;
      }
      if (!newProdName.trim()) {
        setErrorMsg("Please enter a product name.");
        return;
      }
    }

    setSaving(true);
    try {
      if (initialTarget.kind === "edit_cart") {
        const res = await apiFetch<{ session: ShoppingSessionDetail }>(
          `/api/shopping/sessions/${sessionId}/cart/${initialTarget.cartItem.id}`,
          {
            method: "PATCH",
            body: JSON.stringify({
              variant_id: variantId,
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

      const payload: Record<string, unknown> = {
        variant_id: variantId,
        variant_name: variantName.trim() || undefined,
        ...(variantId == null ? measurementToVariantWorkflowPayload(variantMeasurement) : {}),
        barcode: purchaseBarcode.trim() || undefined,
        barcode_quantity: purchaseBarcodeQty,
        second_barcode: secondBarcode.trim() || undefined,
        second_barcode_quantity: secondBarcodeQty,
        quantity,
        purchased_on_date: purchasedOn || null,
        due_on_date: dueOn || null,
        going_to_freezer: goingToFreezer,
        notes: notes.trim() || null,
        label_print_mode: labelPrintMode,
      };

      let addedName = "";
      if (selectedProduct && !creatingNew) {
        payload.product_id = selectedProduct.id;
        addedName = selectedProduct.name;
      } else {
        addedName = newProdName.trim();
        payload.new_product = {
          name: addedName,
          category_id: newProdCatId,
          default_location_id: newProdLocId,
          default_due_days: newProdUseAvg ? null : newProdDueDays ? Number(newProdDueDays) : null,
          use_average_for_due_date: newProdUseAvg,
          label_print_mode: labelPrintMode,
          ...measurementToPayload(newProdMeasurement),
        };
      }

      const res = await apiFetch<{ session: ShoppingSessionDetail }>(
        `/api/shopping/sessions/${sessionId}/cart`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        }
      );
      onSessionUpdated(res.session);

      if (isScanMode) {
        const addedQty = quantity;
        resetSubState();
        setStatusMsg(`Added ${addedQty} × ${addedName} to cart`);
      } else {
        onClose();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Unable to update cart.");
    } finally {
      setSaving(false);
    }
  };

  const title = isScanMode
    ? "Scan & Add to Cart"
    : initialTarget.kind === "edit_cart"
    ? `Edit Cart Item — ${initialTarget.cartItem.product_name}`
    : initialTarget.kind === "unknown_barcode"
    ? initialTarget.barcode
      ? `New Barcode (${initialTarget.barcode})`
      : "New Product"
    : initialTarget.productName;

  const subtitle = isScanMode
    ? "Scan a barcode or search by product name to stage items in your cart."
    : isEditCart
    ? "Update staged quantity, due date, or freezer setting."
    : "Staged in cart until you finish shopping. Labels print at checkout.";

  const variants = productDetail?.variants || [];
  const displayedHits = liveSearchEnabled
    ? (liveSearchData?.products || []).slice(0, 8)
    : searchHits;

  const missingRequired = creatingNew && (!newProdCatId || !newProdLocId);
  const showForm = Boolean(selectedProduct || creatingNew);

  return (
    <ModalBackdrop
      onClose={onClose}
      ariaLabel={title}
      className="flex items-end justify-center sm:items-center"
    >
      <div className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950 sm:rounded-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold text-slate-900 dark:text-white">
              {title}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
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

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {/* Persistent single-stream scanner in Scan / Add mode */}
          {isScanMode && (
            <BarcodeScanner
              active
              allowQrCodes
              defaultCameraEnabled={isMobileDevice()}
              placeholder="Scan barcode or type to search..."
              onInputChange={setLiveQuery}
              onScan={(code) => void handleScan(code)}
            />
          )}

          {statusMsg && (
            <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-sm text-indigo-800 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-200">
              {statusMsg}
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-200"
            >
              {errorMsg}
            </div>
          )}

          {(resolvingScan || searchingLive) && lookupPhase === "idle" && (
            <div className="text-xs text-slate-500 dark:text-slate-400">Searching...</div>
          )}

          {/* UPC lookup & LLM classification status banners */}
          {lookupPhase === "upc" && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-xs text-indigo-800 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-200"
            >
              <Loader2 className="h-4 w-4 animate-spin text-indigo-600 dark:text-indigo-400" />
              <span>Looking up barcode in OpenFoodFacts...</span>
            </div>
          )}

          {upcHint && (
            <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
              <Sparkles className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
              <span>{upcHint}</span>
            </div>
          )}

          {lookupPhase === "classify" && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
            >
              <Loader2 className="h-4 w-4 animate-spin text-amber-700 dark:text-amber-400" />
              <span>Classifying product...</span>
            </div>
          )}

          {classifyWarning && lookupPhase === "idle" && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
              Product classifier warning: {classifyWarning}
            </div>
          )}

          {llmMatchedProduct && selectedProduct && !creatingNew && (
            <div
              data-testid="llm-matched-product-banner"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-200"
            >
              <span>
                Matched existing product:{" "}
                <strong className="font-semibold text-slate-900 dark:text-white">
                  {llmMatchedProduct.name}
                </strong>
              </span>
              <button
                type="button"
                onClick={() => {
                  setSelectedProduct(null);
                  setLlmMatchedProduct(null);
                  setNewProdLocId(null);
                  setGoingToFreezer(false);
                  setDueOn("");
                  setDueManuallyEdited(false);
                  setCreatingNew(true);
                }}
                className="rounded-md border border-emerald-200 bg-emerald-100 px-2.5 py-1 text-xs font-medium text-emerald-900 hover:bg-emerald-200/70 dark:border-emerald-400/40 dark:bg-emerald-500/20 dark:text-emerald-100 dark:hover:bg-emerald-500/30"
              >
                Create new product instead
              </button>
            </div>
          )}

          {/* Inline search for existing products when creating from an unknown barcode */}
          {creatingNew && purchaseBarcode && (
            <div className="space-y-1.5">
              <input
                value={attachSearchQuery}
                onChange={(e) => setAttachSearchQuery(e.target.value)}
                placeholder="Search existing products to attach this barcode..."
                aria-label="Search existing products"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:placeholder-slate-500"
              />
            </div>
          )}

          {/* Matching Products list (from live typing, text search, or unknown barcode suggestions) */}
          {!selectedProduct && (displayedHits.length > 0 || liveSearchEnabled) && (
            <div className="space-y-1.5">
              {displayedHits.length > 0 && (
                <div className="text-xs font-medium uppercase tracking-wider text-slate-600 dark:text-slate-400">
                  Matching Products
                </div>
              )}
              {displayedHits.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    applySelectedProduct(productToMeta(p, effectiveLocations), {
                      preserveScannedBarcode: Boolean(purchaseBarcode),
                      expandVariantSection: Boolean(purchaseBarcode),
                    });
                  }}
                  className="flex w-full items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-left text-sm hover:border-indigo-500 dark:border-slate-800 dark:bg-slate-900"
                >
                  <span className="font-medium text-slate-900 dark:text-slate-100">{p.name}</span>
                  <span className="text-xs text-slate-600 dark:text-slate-400">
                    {p.category_name}
                  </span>
                </button>
              ))}
              {liveSearchEnabled && (
                <button
                  type="button"
                  onClick={() => {
                    setNewProdName(liveQuery.trim());
                    setCreatingNew(true);
                    setLiveQuery("");
                  }}
                  className="flex w-full items-center gap-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-left text-xs font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-slate-700 dark:bg-slate-900/60 dark:text-indigo-300 dark:hover:bg-indigo-500/15"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Create new product &ldquo;{liveQuery.trim()}&rdquo;
                </button>
              )}
            </div>
          )}

          {/* Inline Confirm & Add / Create Product form */}
          {showForm && (
            <form
              onSubmit={handleSubmit}
              className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/60"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  {creatingNew
                    ? "Create Product & Add to Cart"
                    : isEditCart
                    ? `Edit Cart Item: ${selectedProduct?.name}`
                    : `Confirm & Add: ${selectedProduct?.name}`}
                </h3>
                {creatingNew && displayedHits.length > 0 && (
                  <span className="text-xs text-slate-600 dark:text-slate-400">
                    Or pick a match above
                  </span>
                )}
              </div>

              {creatingNew && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <input
                      required
                      value={newProdName}
                      onChange={(e) => {
                        userEditedNameRef.current = true;
                        setNewProdName(e.target.value);
                      }}
                      placeholder="Product name"
                      aria-label="Product name"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                    {liveSimilarProducts.length > 0 && (
                      <div
                        data-testid="scanner-similar-products"
                        className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 p-2 dark:border-amber-500/30 dark:bg-amber-500/10"
                      >
                        <div className="text-[11px] font-medium text-amber-900 dark:text-amber-200">
                          Similar existing products
                        </div>
                        {liveSimilarProducts.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => {
                              applySelectedProduct(productToMeta(p, effectiveLocations), {
                                preserveScannedBarcode: Boolean(purchaseBarcode),
                                expandVariantSection: Boolean(purchaseBarcode),
                              });
                            }}
                            className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-xs text-slate-900 hover:bg-amber-100 dark:text-slate-100 dark:hover:bg-amber-500/20"
                          >
                            <span className="font-medium">{p.name}</span>
                            <span className="text-[11px] text-amber-900 dark:text-amber-200">
                              Use existing
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <HierarchySelect
                    items={effectiveCategories}
                    value={newProdCatId}
                    onChange={(v) => {
                      userEditedCatRef.current = true;
                      setNewProdCatId(v);
                    }}
                    placeholder="Select category"
                    ariaLabel="New product category"
                    onCreate={handleCreateCategory}
                    createEntityLabel="category"
                  />
                  <div className="sm:col-span-2">
                    <div className="mb-1 text-xs text-slate-600 dark:text-slate-400">
                      Default Location
                    </div>
                    <HierarchySelect
                      items={effectiveLocations}
                      value={newProdLocId}
                      onChange={setNewProdLocId}
                      placeholder="Select location"
                      ariaLabel="Default location"
                      onCreate={handleCreateLocation}
                      createEntityLabel="location"
                      showFreezerOption
                    />
                  </div>
                  <OptionalNumberInput
                    disabled={newProdUseAvg}
                    value={newProdUseAvg ? "" : newProdDueDays}
                    onChange={setNewProdDueDays}
                    placeholder={
                      newProdUseAvg ? "Due days (auto rolling avg)" : "Default due days (optional)"
                    }
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                  <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={newProdUseAvg}
                      onChange={(e) => setNewProdUseAvg(e.target.checked)}
                    />
                    Use rolling average for due date
                  </label>
                  <div className="sm:col-span-2">
                    <MeasurementFields
                      value={newProdMeasurement}
                      onChange={(next) => {
                        userEditedProdMeasRef.current = true;
                        setNewProdMeasurement(next);
                      }}
                      label="Product Measurement (Optional)"
                      ariaPrefix="Product measurement"
                    />
                  </div>
                </div>
              )}

              {/* Existing variant picker for edit_cart */}
              {isEditCart && variants.length > 0 && (
                <div>
                  <label className="mb-1 block text-xs text-slate-600 dark:text-slate-400">
                    Variant
                    <select
                      value={variantId ? String(variantId) : ""}
                      onChange={(e) => setVariantId(e.target.value ? Number(e.target.value) : null)}
                      className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    >
                      <option value="">No variant</option>
                      {variants.map((v) => (
                        <option key={v.id} value={String(v.id)}>
                          {v.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}

              {/* Core Shopping Cart Row: Quantity, Purchased Date, Due Date, Label Mode */}
              <div
                className={`grid grid-cols-2 gap-3 ${
                  printersEnabled ? "sm:grid-cols-4" : "sm:grid-cols-3"
                }`}
              >
                <label className="block min-w-0 text-xs text-slate-600 dark:text-slate-400">
                  Quantity
                  <NumberInput
                    min={1}
                    max={500}
                    required
                    value={quantity}
                    onChange={(val) => setQuantity(Math.max(1, Math.round(val ?? 1)))}
                    className="mt-1 h-10 w-full min-w-0 max-w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </label>
                <label className="block min-w-0 text-xs text-slate-600 dark:text-slate-400">
                  Purchased Date
                  <input
                    type="date"
                    value={purchasedOn}
                    onChange={(e) => setPurchasedOn(e.target.value)}
                    className="mt-1 block h-10 w-full min-w-0 max-w-full appearance-none rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </label>
                <label className="block min-w-0 text-xs text-slate-600 dark:text-slate-400">
                  Due Date
                  <input
                    type="date"
                    value={dueOn}
                    onChange={(e) => {
                      setDueOn(e.target.value);
                      setDueManuallyEdited(true);
                    }}
                    className="mt-1 block h-10 w-full min-w-0 max-w-full appearance-none rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </label>
                {printersEnabled && (
                  <label className="block min-w-0 text-xs text-slate-600 dark:text-slate-400">
                    Label Mode
                    <select
                      value={labelPrintMode}
                      onChange={(e) =>
                        setLabelPrintMode(e.target.value as "none" | "single" | "per_item")
                      }
                      className="mt-1 h-10 w-full min-w-0 max-w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    >
                      <option value="per_item">Per Item</option>
                      <option value="single">Single Label</option>
                      <option value="none">No Label</option>
                    </select>
                  </label>
                )}
              </div>

              {/* Shopping Mode: Going to freezer */}
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-900/60">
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

              {/* Shopping Mode: Notes */}
              <div>
                <label className="block text-xs text-slate-600 dark:text-slate-400">
                  Notes (optional)
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="e.g., Family pack, split into 2 bags"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </label>
              </div>

              {/* Expandable Variant & Barcode Details (Purchase mode parity) */}
              {!isEditCart && (
                <div className="border-t border-slate-200 pt-2 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setShowVariantSection((v) => !v)}
                    className="flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-800 dark:text-indigo-400 dark:hover:text-indigo-300"
                  >
                    {showVariantSection ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                    Variant &amp; Barcode Details
                  </button>
                  {showVariantSection && (
                    <div className="mt-2 space-y-2">
                      {scanTarget && (
                        <div className="flex items-center justify-between rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs text-indigo-800 dark:border-indigo-500/40 dark:bg-indigo-500/15 dark:text-indigo-200">
                          <span>
                            Ready to scan into{" "}
                            {scanTarget === "primary_barcode" ? "primary barcode" : "second barcode"}
                            ...
                          </span>
                          <button
                            type="button"
                            onClick={() => setScanTarget(null)}
                            className="font-semibold text-indigo-700 hover:text-slate-900 dark:text-indigo-300 dark:hover:text-white"
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                      {existingProductId != null && variants.length > 0 && !purchaseBarcode && (
                        <select
                          aria-label="Existing variant"
                          value={variantId ? String(variantId) : ""}
                          onChange={(e) => {
                            const val = e.target.value ? Number(e.target.value) : null;
                            setVariantId(val);
                            if (val != null) {
                              const found = variants.find((v) => v.id === val);
                              if (found) setVariantName(found.name);
                            }
                          }}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        >
                          <option value="">New or no variant</option>
                          {variants.map((v) => (
                            <option key={v.id} value={String(v.id)}>
                              {v.name}
                            </option>
                          ))}
                        </select>
                      )}
                      <input
                        value={variantName}
                        onChange={(e) => {
                          setVariantName(e.target.value);
                          if (variantId != null) setVariantId(null);
                        }}
                        placeholder="Variant name (e.g. 16 oz)"
                        aria-label="Variant name"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                      />
                      <div className="flex items-center gap-2" data-testid="primary-barcode-row">
                        <div className="relative flex flex-1 items-center">
                          <input
                            value={purchaseBarcode}
                            onChange={(e) => setPurchaseBarcode(e.target.value)}
                            placeholder="Primary barcode"
                            aria-label="Primary barcode"
                            className={`w-full rounded-lg border bg-white py-1.5 pl-3 ${
                              isScanMode ? "pr-9" : "pr-3"
                            } text-sm text-slate-900 dark:bg-slate-950 dark:text-white ${
                              scanTarget === "primary_barcode"
                                ? "border-indigo-500 ring-1 ring-indigo-500"
                                : "border-slate-300 dark:border-slate-700"
                            }`}
                          />
                          {isScanMode && (
                            <button
                              type="button"
                              aria-label="Scan primary barcode"
                              title="Scan primary barcode"
                              onClick={() =>
                                setScanTarget((cur) =>
                                  cur === "primary_barcode" ? null : "primary_barcode"
                                )
                              }
                              className={`absolute right-1.5 rounded p-1 ${
                                scanTarget === "primary_barcode"
                                  ? "bg-indigo-600 text-white"
                                  : "text-slate-600 hover:bg-slate-100 hover:text-indigo-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-indigo-300"
                              }`}
                            >
                              <ScanBarcode className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                        <NumberInput
                          min={1}
                          value={purchaseBarcodeQty}
                          onChange={(val) => setPurchaseBarcodeQty(Math.max(1, Math.round(val ?? 1)))}
                          placeholder="Qty"
                          aria-label="Primary pack quantity"
                          title="Primary pack quantity"
                          className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-center text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        />
                      </div>
                      <div className="flex items-center gap-2" data-testid="second-barcode-row">
                        <div className="relative flex flex-1 items-center">
                          <input
                            value={secondBarcode}
                            onChange={(e) => setSecondBarcode(e.target.value)}
                            placeholder="Second barcode (optional)"
                            aria-label="Second barcode"
                            className={`w-full rounded-lg border bg-white py-1.5 pl-3 ${
                              isScanMode ? "pr-9" : "pr-3"
                            } text-sm text-slate-900 dark:bg-slate-950 dark:text-white ${
                              scanTarget === "second_barcode"
                                ? "border-indigo-500 ring-1 ring-indigo-500"
                                : "border-slate-300 dark:border-slate-700"
                            }`}
                          />
                          {isScanMode && (
                            <button
                              type="button"
                              aria-label="Scan second barcode"
                              title="Scan second barcode"
                              onClick={() =>
                                setScanTarget((cur) =>
                                  cur === "second_barcode" ? null : "second_barcode"
                                )
                              }
                              className={`absolute right-1.5 rounded p-1 ${
                                scanTarget === "second_barcode"
                                  ? "bg-indigo-600 text-white"
                                  : "text-slate-600 hover:bg-slate-100 hover:text-indigo-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-indigo-300"
                              }`}
                            >
                              <ScanBarcode className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                        <NumberInput
                          min={1}
                          value={secondBarcodeQty}
                          onChange={(val) => setSecondBarcodeQty(Math.max(1, Math.round(val ?? 1)))}
                          placeholder="Qty"
                          aria-label="Second pack quantity"
                          title="Second pack quantity"
                          className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-center text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        />
                      </div>
                      <MeasurementFields
                        value={variantMeasurement}
                        onChange={(next) => {
                          userEditedVarMeasRef.current = true;
                          setVariantMeasurement(next);
                        }}
                        label="Variant Measurement (Optional)"
                        ariaPrefix="Variant measurement"
                      />
                    </div>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={saving || missingRequired}
                className="w-full rounded-xl bg-indigo-600 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saving
                  ? "Saving..."
                  : isEditCart
                  ? "Save Changes"
                  : `Add to Cart (${quantity})`}
              </button>
            </form>
          )}
        </div>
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
