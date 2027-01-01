import React, { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, SkipForward, X } from "lucide-react";
import {
  apiFetch,
  Category,
  invalidateInventoryQueries,
  Location,
  ProductDetailResponse,
  ScanResolution,
  ShoppingCartItem,
  ShoppingListItemView,
  ShoppingState,
  StoreLayout,
  useCurrencyCode,
  usePrintersEnabled,
  Variant,
} from "../../api";
import {
  CustomFieldDraftMap,
  serializeCustomFieldsDraft,
  validateRequiredCustomFieldsDraft,
} from "../CustomFieldsInputs";
import {
  computeItemPriceMinorUnits,
  minorUnitsToInputString,
  parsePriceInputToMinorUnits,
  PriceEntryMode,
} from "../../utils/currency";
import { BarcodeScanner } from "../BarcodeScanner";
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
} from "../MeasurementFields";
import { ModalSheet } from "../ModalBackdrop";
import { computeDefaultDueISO, localTodayISO } from "../../utils/dueDate";
import { classifyUpcProduct, formatUpcHint, lookupUpcBarcode } from "../../utils/upcLookup";
import { PurchaseItemForm } from "./PurchaseItemForm";

export type CartReviewTarget =
  | { kind: "single"; cartItem: ShoppingCartItem }
  | { kind: "queue"; cartItems: ShoppingCartItem[]; initialIndex?: number }
  | { kind: "add_from_list"; item: ShoppingListItemView };

interface CartReviewModalProps {
  target: CartReviewTarget;
  categories: Category[];
  locations: Location[];
  stores?: StoreLayout[];
  defaultStoreId?: number | null;
  onClose: () => void;
  onShoppingUpdated: (shopping: ShoppingState) => void;
  onFinishAndPrint?: () => Promise<void> | void;
}

function measurementDraftFromVariant(variant: Variant): MeasurementDraft {
  return measurementFromEntity(variant);
}

export const CartReviewModal: React.FC<CartReviewModalProps> = ({
  target,
  categories,
  locations,
  stores: storesProp,
  defaultStoreId = null,
  onClose,
  onShoppingUpdated,
  onFinishAndPrint,
}) => {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const printersEnabled = usePrintersEnabled();
  const currencyCode = useCurrencyCode();

  const { data: fetchedStoresData } = useQuery({
    queryKey: ["store-layouts"],
    queryFn: () => apiFetch<{ store_layouts: StoreLayout[] }>("/api/store-layouts"),
    enabled: !storesProp,
  });
  const [createdStores, setCreatedStores] = useState<StoreLayout[]>([]);
  const stores = useMemo(() => {
    const base = storesProp ?? fetchedStoresData?.store_layouts ?? [];
    const map = new Map<number, StoreLayout>();
    for (const s of base) map.set(s.id, s);
    for (const s of createdStores) if (!map.has(s.id)) map.set(s.id, s);
    return Array.from(map.values());
  }, [storesProp, fetchedStoresData, createdStores]);

  const queueItems = useMemo(
    () => (target.kind === "queue" ? target.cartItems : []),
    [target]
  );
  const [queueIndex, setQueueIndex] = useState<number>(
    target.kind === "queue" ? target.initialIndex ?? 0 : 0
  );

  // Reset queue index when modal target changes.
  useEffect(() => {
    if (target.kind === "queue") {
      setQueueIndex(target.initialIndex ?? 0);
    } else {
      setQueueIndex(0);
    }
  }, [target]);

  const activeCartItem: ShoppingCartItem | null =
    target.kind === "single"
      ? target.cartItem
      : target.kind === "queue"
        ? queueItems[queueIndex] ?? null
        : null;

  const activeListItem: ShoppingListItemView | null =
    target.kind === "add_from_list" ? target.item : null;

  const activeProductId = activeCartItem?.product_id ?? activeListItem?.product_id ?? 0;
  const activeProductName =
    activeCartItem?.product_name ??
    activeListItem?.name ??
    t("shopping.review.fallbackItemName");
  const activePriceHint = activeCartItem?.price_hint ?? activeListItem?.price_hint ?? null;
  const activeMeta = useMemo(() => {
    if (activeCartItem) {
      return {
        defaultDueDays: activeCartItem.default_due_days,
        calculatedDueDays: activeCartItem.calculated_due_days,
        defaultDueDaysOnFreeze: activeCartItem.default_due_days_on_freeze,
        disableDueDate: Boolean(activeCartItem.disable_due_date),
        defaultLocationIsFreezer: activeCartItem.default_location_is_freezer,
        labelPrintMode: activeCartItem.label_print_mode,
      };
    }
    if (activeListItem) {
      return {
        defaultDueDays: activeListItem.default_due_days,
        calculatedDueDays: activeListItem.calculated_due_days,
        defaultDueDaysOnFreeze: activeListItem.default_due_days_on_freeze,
        disableDueDate: Boolean(activeListItem.disable_due_date),
        defaultLocationIsFreezer: activeListItem.default_location_is_freezer,
        labelPrintMode: activeListItem.label_print_mode,
      };
    }
    return {
      defaultDueDays: null,
      calculatedDueDays: null,
      defaultDueDaysOnFreeze: null,
      disableDueDate: false,
      defaultLocationIsFreezer: false,
      labelPrintMode: "per_item" as const,
    };
  }, [activeCartItem, activeListItem]);

  // --- Form state ---
  const [quantity, setQuantity] = useState<number>(1);
  const [purchasedOn, setPurchasedOn] = useState<string>(localTodayISO());
  const [dueOn, setDueOn] = useState<string>("");
  const [dueManuallyEdited, setDueManuallyEdited] = useState<boolean>(false);
  const [goingToFreezer, setGoingToFreezer] = useState<boolean>(false);
  const [labelPrintMode, setLabelPrintMode] = useState<"none" | "single" | "per_item">("per_item");
  const [storeId, setStoreId] = useState<number | null>(null);
  const [itemPriceInput, setItemPriceInput] = useState<string>("");
  const [priceMode, setPriceMode] = useState<PriceEntryMode>("each");
  const [itemMeasurement, setItemMeasurement] = useState<MeasurementDraft>(EMPTY_MEASUREMENT);
  const [notes, setNotes] = useState<string>("");

  const [variantId, setVariantId] = useState<number | null>(null);
  const [variantName, setVariantName] = useState<string>("");
  const [primaryBarcode, setPrimaryBarcode] = useState<string>("");
  const [primaryBarcodeQty, setPrimaryBarcodeQty] = useState<number>(1);
  const [secondBarcode, setSecondBarcode] = useState<string>("");
  const [secondBarcodeQty, setSecondBarcodeQty] = useState<number>(1);
  const [variantMeasurement, setVariantMeasurement] = useState<MeasurementDraft>(EMPTY_MEASUREMENT);
  const [variantCustomFields, setVariantCustomFields] = useState<CustomFieldDraftMap>({});
  const [showVariantSection, setShowVariantSection] = useState<boolean>(false);
  const [scanTarget, setScanTarget] = useState<null | "primary_barcode" | "second_barcode">(null);

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [upcHint, setUpcHint] = useState<string | null>(null);
  const [lookupPhase, setLookupPhase] = useState<"idle" | "upc" | "classify">("idle");
  const [submitting, setSubmitting] = useState<boolean>(false);

  const lookupSeqRef = useRef(0);
  const userEditedVarNameRef = useRef(false);
  const userEditedVarMeasRef = useRef(false);
  const userEditedItemMeasRef = useRef(false);
  const itemMeasInitializedKeyRef = useRef<string>("");
  const varMeasInitializedKeyRef = useRef<string>("");

  useEffect(() => {
    return () => {
      lookupSeqRef.current += 1;
    };
  }, []);

  const { data: productDetail } = useQuery({
    queryKey: ["product", String(activeProductId)],
    queryFn: () => apiFetch<ProductDetailResponse>(`/api/products/${activeProductId}`),
    enabled: activeProductId > 0,
  });
  const variants = productDetail?.variants || [];
  const effectiveUseItemMeasurements = Boolean(
    productDetail?.product?.use_item_measurements ?? activeCartItem?.use_item_measurements
  );
  const productMeasSource = useMemo(() => {
    if (productDetail?.product) return productDetail.product;
    if (activeCartItem) {
      return {
        volume_value: activeCartItem.product_volume_value ?? null,
        volume_unit: activeCartItem.product_volume_unit ?? null,
        weight_value: activeCartItem.product_weight_value ?? null,
        weight_unit: activeCartItem.product_weight_unit ?? null,
        length_value: activeCartItem.product_length_value ?? null,
        length_unit: activeCartItem.product_length_unit ?? null,
        count_value: activeCartItem.product_count_value ?? null,
        count_unit: activeCartItem.product_count_unit ?? null,
      };
    }
    return null;
  }, [productDetail?.product, activeCartItem]);
  const productCustomFields = useMemo(
    () => (productDetail?.category_custom_fields ?? []).filter((f) => f.scope === "product"),
    [productDetail?.category_custom_fields]
  );

  // Re-initialize form whenever the active item or queue step changes.
  const activeKey = activeCartItem
    ? `cart-${activeCartItem.id}-${queueIndex}`
    : activeListItem
      ? `list-${activeListItem.product_id}`
      : "none";

  useEffect(() => {
    lookupSeqRef.current += 1;
    userEditedVarNameRef.current = false;
    userEditedVarMeasRef.current = false;
    userEditedItemMeasRef.current = false;
    itemMeasInitializedKeyRef.current = "";
    varMeasInitializedKeyRef.current = "";
    setStatusMsg(null);
    setErrorMsg(null);
    setUpcHint(null);
    setLookupPhase("idle");
    setScanTarget(null);
    setPriceMode("each");
    setItemMeasurement(EMPTY_MEASUREMENT);
    setVariantMeasurement(EMPTY_MEASUREMENT);

    const today = localTodayISO();
    if (activeCartItem) {
      const pDate = activeCartItem.purchased_on_date || today;
      setQuantity(Math.max(1, activeCartItem.quantity));
      setPurchasedOn(pDate);
      setGoingToFreezer(activeCartItem.going_to_freezer);
      if (activeCartItem.disable_due_date) {
        setDueOn("");
        setDueManuallyEdited(false);
      } else if (activeCartItem.due_on_date) {
        setDueOn(activeCartItem.due_on_date);
        setDueManuallyEdited(true);
      } else {
        setDueOn(
          computeDefaultDueISO(
            pDate,
            activeCartItem.going_to_freezer,
            activeCartItem.default_due_days,
            activeCartItem.calculated_due_days,
            activeCartItem.default_due_days_on_freeze
          )
        );
        setDueManuallyEdited(false);
      }
      setLabelPrintMode(activeCartItem.label_print_mode);
      setStoreId(activeCartItem.store_id ?? null);
      setItemPriceInput(minorUnitsToInputString(activeCartItem.item_price_cents, currencyCode));
      const cartMeas = measurementFromEntity({
        volume_value: activeCartItem.volume_value ?? null,
        volume_unit: activeCartItem.volume_unit ?? null,
        weight_value: activeCartItem.weight_value ?? null,
        weight_unit: activeCartItem.weight_unit ?? null,
        length_value: activeCartItem.length_value ?? null,
        length_unit: activeCartItem.length_unit ?? null,
        count_value: activeCartItem.count_value ?? null,
        count_unit: activeCartItem.count_unit ?? null,
      });
      const prodDefault = activeCartItem.use_item_measurements
        ? productDefaultUnitDraft({
            volume_value: activeCartItem.product_volume_value ?? null,
            volume_unit: activeCartItem.product_volume_unit ?? null,
            weight_value: activeCartItem.product_weight_value ?? null,
            weight_unit: activeCartItem.product_weight_unit ?? null,
            length_value: activeCartItem.product_length_value ?? null,
            length_unit: activeCartItem.product_length_unit ?? null,
            count_value: activeCartItem.product_count_value ?? null,
            count_unit: activeCartItem.product_count_unit ?? null,
          })
        : EMPTY_MEASUREMENT;
      if (cartMeas.type && cartMeas.unit) {
        setItemMeasurement(cartMeas);
        itemMeasInitializedKeyRef.current = activeKey;
        if (hasPositiveMeasurement(cartMeas)) {
          userEditedItemMeasRef.current = true;
        }
      } else if (activeCartItem.use_item_measurements) {
        if (prodDefault.type && prodDefault.unit) {
          setItemMeasurement(prodDefault);
          itemMeasInitializedKeyRef.current = activeKey;
        } else {
          setItemMeasurement(EMPTY_MEASUREMENT);
        }
      } else {
        setItemMeasurement(EMPTY_MEASUREMENT);
        itemMeasInitializedKeyRef.current = activeKey;
      }
      setPriceMode(
        activeCartItem.item_price_cents != null
          ? "each"
          : activeCartItem.use_item_measurements
            ? "unit"
            : "each"
      );
      setNotes(activeCartItem.notes ?? "");
      setVariantId(activeCartItem.variant_id ?? null);
      setVariantName(
        activeCartItem.variant_name && activeCartItem.variant_name !== "Default"
          ? activeCartItem.variant_name
          : ""
      );
      setPrimaryBarcode("");
      setPrimaryBarcodeQty(1);
      setSecondBarcode("");
      setSecondBarcodeQty(1);
      if (activeCartItem.variant_id == null && activeCartItem.use_item_measurements) {
        setVariantMeasurement(prodDefault);
        if (prodDefault.type && prodDefault.unit) {
          varMeasInitializedKeyRef.current = activeKey;
        }
      } else {
        setVariantMeasurement(EMPTY_MEASUREMENT);
        if (!activeCartItem.use_item_measurements) {
          varMeasInitializedKeyRef.current = activeKey;
        }
      }
      setVariantCustomFields({});
      setShowVariantSection(
        Boolean(activeCartItem.variant_id) ||
          Boolean(
            activeCartItem.variant_name && activeCartItem.variant_name !== "Default"
          )
      );
    } else if (activeListItem) {
      setQuantity(
        Math.max(1, (activeListItem.needed_quantity || 1) - activeListItem.in_cart_quantity)
      );
      setPurchasedOn(today);
      setGoingToFreezer(activeListItem.default_location_is_freezer);
      setDueOn(
        activeListItem.disable_due_date
          ? ""
          : computeDefaultDueISO(
              today,
              activeListItem.default_location_is_freezer,
              activeListItem.default_due_days,
              activeListItem.calculated_due_days,
              activeListItem.default_due_days_on_freeze
            )
      );
      setDueManuallyEdited(false);
      setLabelPrintMode(activeListItem.label_print_mode);
      setStoreId(defaultStoreId ?? null);
      setItemPriceInput("");
      setNotes("");
      setVariantId(null);
      setVariantName("");
      setPrimaryBarcode("");
      setPrimaryBarcodeQty(1);
      setSecondBarcode("");
      setSecondBarcodeQty(1);
      setVariantMeasurement(EMPTY_MEASUREMENT);
      setVariantCustomFields({});
      setShowVariantSection(false);
    }
  }, [activeKey]);

  // Keep Due Date synced with Purchased Date & Going to Freezer until manually edited.
  useEffect(() => {
    if (dueManuallyEdited || activeProductId <= 0 || activeMeta.disableDueDate) return;
    setDueOn(
      computeDefaultDueISO(
        purchasedOn || localTodayISO(),
        goingToFreezer,
        activeMeta.defaultDueDays,
        activeMeta.calculatedDueDays,
        activeMeta.defaultDueDaysOnFreeze
      )
    );
  }, [
    purchasedOn,
    goingToFreezer,
    dueManuallyEdited,
    activeProductId,
    activeMeta.disableDueDate,
    activeMeta.defaultDueDays,
    activeMeta.calculatedDueDays,
    activeMeta.defaultDueDaysOnFreeze,
  ]);

  // Pre-fill the per-item measurement (and inline variant default unit) once
  // async productDetail loads when variable measurements apply and untouched.
  useEffect(() => {
    const prod = productDetail?.product;
    if (!prod && !activeCartItem) return;
    const useVariable = Boolean(
      prod?.use_item_measurements ?? activeCartItem?.use_item_measurements
    );
    const defaultMeas = productDefaultUnitDraft(
      prod ??
        (activeCartItem
          ? {
              volume_value: activeCartItem.product_volume_value ?? null,
              volume_unit: activeCartItem.product_volume_unit ?? null,
              weight_value: activeCartItem.product_weight_value ?? null,
              weight_unit: activeCartItem.product_weight_unit ?? null,
              length_value: activeCartItem.product_length_value ?? null,
              length_unit: activeCartItem.product_length_unit ?? null,
              count_value: activeCartItem.product_count_value ?? null,
              count_unit: activeCartItem.product_count_unit ?? null,
            }
          : null)
    );

    if (itemMeasInitializedKeyRef.current !== activeKey && !userEditedItemMeasRef.current) {
      if (!useVariable) {
        itemMeasInitializedKeyRef.current = activeKey;
      } else if (prod || activeCartItem) {
        if (defaultMeas.type && defaultMeas.unit) {
          setItemMeasurement(defaultMeas);
        }
        if (activeCartItem?.item_price_cents == null) {
          setPriceMode("unit");
        }
        if (prod) {
          itemMeasInitializedKeyRef.current = activeKey;
        }
      }
    }

    if (
      varMeasInitializedKeyRef.current !== activeKey &&
      !userEditedVarMeasRef.current &&
      variantId == null
    ) {
      if (!useVariable) {
        varMeasInitializedKeyRef.current = activeKey;
      } else if (prod || activeCartItem) {
        if (defaultMeas.type && defaultMeas.unit) {
          setVariantMeasurement(defaultMeas);
        }
        if (prod) {
          varMeasInitializedKeyRef.current = activeKey;
        }
      }
    }
  }, [activeKey, productDetail?.product, activeCartItem, variantId]);

  // Populate variant (and variable item) measurement drafts if a variant is selected and loaded.
  useEffect(() => {
    if (!variantId) return;
    const match = variants.find((v) => v.id === variantId);
    if (!match) return;
    const draft = measurementDraftFromVariant(match);
    if (!hasPositiveMeasurement(draft)) return;
    if (!userEditedVarMeasRef.current) {
      setVariantMeasurement(draft);
    }
    if (effectiveUseItemMeasurements && !userEditedItemMeasRef.current) {
      setItemMeasurement(draft);
    }
  }, [variantId, variants, effectiveUseItemMeasurements]);

  const handleBarcodeScan = async (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    setErrorMsg(null);
    setStatusMsg(null);

    if (scanTarget === "primary_barcode") {
      setPrimaryBarcode(trimmed);
      setScanTarget(null);
      setShowVariantSection(true);
      setStatusMsg(t("shopping.review.capturedBarcode", { code: trimmed }));
      return;
    }
    if (scanTarget === "second_barcode") {
      setSecondBarcode(trimmed);
      setScanTarget(null);
      setShowVariantSection(true);
      setStatusMsg(t("shopping.review.capturedSecondBarcode", { code: trimmed }));
      return;
    }

    const seq = ++lookupSeqRef.current;
    try {
      const res = await apiFetch<ScanResolution>("/api/scan/resolve", {
        method: "POST",
        body: JSON.stringify({ input: trimmed }),
      });
      if (lookupSeqRef.current !== seq) return;

      if (res.kind === "barcode") {
        if (res.product.id !== activeProductId) {
          setErrorMsg(
            t("shopping.review.wrongProductBarcode", {
              actual: res.product.name,
              expected: activeProductName,
            })
          );
          return;
        }
        setVariantId(res.variant_id);
        setVariantName(res.variant_name);
        setPrimaryBarcode(res.barcode.barcode);
        const suggested = res.barcode.default_quantity || 1;
        setPrimaryBarcodeQty(suggested);
        if (suggested > 1 && quantity === 1) {
          setQuantity(suggested);
        }
        const matchedVar = res.variant ?? variants.find((v) => v.id === res.variant_id) ?? null;
        if (matchedVar) {
          setVariantMeasurement(measurementFromEntity(matchedVar));
        }
        if (effectiveUseItemMeasurements && !userEditedItemMeasRef.current) {
          setItemMeasurement(resolveItemMeasurementDraft(productMeasSource, matchedVar));
        }
        setShowVariantSection(true);
        setUpcHint(null);
        setStatusMsg(t("shopping.review.matchedVariant", { name: res.variant_name }));
        return;
      }

      if (res.kind === "product" || res.kind === "item") {
        if (res.product.id !== activeProductId) {
          setErrorMsg(
            t("shopping.review.wrongProductCode", {
              actual: res.product.name,
              expected: activeProductName,
            })
          );
          return;
        }
        setStatusMsg(t("shopping.review.confirmedProduct", { name: res.product.name }));
        return;
      }

      if (/^\d{6,14}$/.test(trimmed)) {
        setVariantId(null);
        setVariantCustomFields({});
        setPrimaryBarcode(trimmed);
        setShowVariantSection(true);
        setLookupPhase("upc");
        setUpcHint(null);
        try {
          const upcRes = await lookupUpcBarcode(trimmed);
          if (lookupSeqRef.current !== seq) return;
          let title = "";
          let description = "";
          if (upcRes.found && upcRes.result) {
            title = upcRes.result.title || "";
            description = upcRes.result.description || "";
            setUpcHint(formatUpcHint(upcRes.result));
            if (title && !userEditedVarNameRef.current) {
              setVariantName(title);
            }
          }
          const classified = await classifyUpcProduct({
            title: title || trimmed,
            description,
            quantity: upcRes.result?.measurement || "",
          });
          if (lookupSeqRef.current !== seq) return;
          if (classified.enabled && classified.classification) {
            const llmMeas = measurementFromLLM(
              classified.classification.product_value,
              classified.classification.product_unit_type,
              classified.classification.product_unit
            );
            if (!userEditedVarMeasRef.current && llmMeas.type && llmMeas.unit && llmMeas.value) {
              setVariantMeasurement(llmMeas);
            }
            if (
              effectiveUseItemMeasurements &&
              !userEditedItemMeasRef.current &&
              hasPositiveMeasurement(llmMeas)
            ) {
              setItemMeasurement(llmMeas);
            }
            if (
              !userEditedVarNameRef.current &&
              !title &&
              classified.classification.product_name
            ) {
              setVariantName(classified.classification.product_name);
            }
          }
          setStatusMsg(t("shopping.review.capturedBarcodeReady", { code: trimmed }));
        } catch {
          if (lookupSeqRef.current === seq) {
            setStatusMsg(t("shopping.review.capturedBarcode", { code: trimmed }));
          }
        } finally {
          if (lookupSeqRef.current === seq) {
            setLookupPhase("idle");
          }
        }
        return;
      }

      setStatusMsg(t("shopping.review.noBarcodeMatch", { code: trimmed }));
    } catch (err) {
      if (lookupSeqRef.current === seq) {
        setLookupPhase("idle");
        setErrorMsg(err instanceof Error ? err.message : t("shopping.review.scanLookupFailed"));
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || activeProductId <= 0) return;

    const parsedPriceInput = parsePriceInputToMinorUnits(itemPriceInput, currencyCode);
    if (parsedPriceInput === "invalid") {
      setErrorMsg(
        priceMode === "total"
          ? t("shopping.review.invalidTotalPrice")
          : priceMode === "unit"
            ? t("shopping.review.invalidUnitPrice")
            : t("shopping.review.invalidItemPrice")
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
      setErrorMsg(t("shopping.review.unitPriceRequiresMeasurement"));
      return;
    }
    const parsedItemPrice = computeItemPriceMinorUnits(
      parsedPriceInput,
      priceMode,
      quantity,
      measurementValue
    );
    const itemMeasPayload = measurementToPayload(itemMeasurement);

    const isCreatingVariant =
      variantId == null &&
      (Boolean(variantName.trim()) ||
        Boolean(primaryBarcode.trim()) ||
        Boolean(secondBarcode.trim()) ||
        hasPositiveMeasurement(variantMeasurement) ||
        Object.values(variantCustomFields).some((v) => v !== ""));
    if (isCreatingVariant && productCustomFields.length > 0) {
      const reqErr = validateRequiredCustomFieldsDraft(
        productCustomFields,
        variantCustomFields,
        {
          inheritedValues: productDetail?.product?.custom_fields,
          inheritedSensitiveSet: productDetail?.product?.sensitive_fields_set,
        }
      );
      if (reqErr) {
        setErrorMsg(reqErr);
        return;
      }
    }

    const variantCFPayload: Record<string, string | number | boolean> = {};
    if (variantId == null && productCustomFields.length > 0) {
      const cfSer = serializeCustomFieldsDraft(productCustomFields, variantCustomFields);
      if (cfSer.error) {
        setErrorMsg(cfSer.error);
        return;
      }
      for (const [k, v] of Object.entries(cfSer.payload)) {
        if (v !== null) variantCFPayload[k] = v;
      }
    }

    setSubmitting(true);
    setErrorMsg(null);
    const variantMeasPayload = measurementToVariantWorkflowPayload(variantMeasurement);
    try {
      if (activeCartItem) {
        const res = await apiFetch<{ shopping: ShoppingState }>(
          `/api/shopping/cart/${activeCartItem.id}`,
          {
            method: "PATCH",
            body: JSON.stringify({
              variant_id: variantId,
              store_id: storeId,
              item_price_cents: parsedItemPrice,
              quantity,
              purchased_on_date: purchasedOn || null,
              due_on_date: activeMeta.disableDueDate ? null : dueOn || null,
              going_to_freezer: goingToFreezer,
              notes: notes.trim() || null,
              label_print_mode: labelPrintMode,
              details_confirmed: true,
              ...(variantName.trim() ? { variant_name: variantName.trim() } : {}),
              ...(primaryBarcode.trim()
                ? {
                    barcode: primaryBarcode.trim(),
                    barcode_quantity: primaryBarcodeQty,
                  }
                : {}),
              ...(secondBarcode.trim()
                ? {
                    second_barcode: secondBarcode.trim(),
                    second_barcode_quantity: secondBarcodeQty,
                  }
                : {}),
              ...(variantId == null && Object.keys(variantCFPayload).length > 0
                ? { variant_custom_fields: variantCFPayload }
                : {}),
              ...variantMeasPayload,
              ...itemMeasPayload,
            }),
          }
        );
        onShoppingUpdated(res.shopping);
        invalidateInventoryQueries(qc);

        if (target.kind === "queue") {
          if (queueIndex < queueItems.length - 1) {
            setQueueIndex((i) => i + 1);
          } else {
            await onFinishAndPrint?.();
            onClose();
          }
        } else {
          onClose();
        }
      } else if (activeListItem) {
        const res = await apiFetch<{ cart_item_id: number; shopping: ShoppingState }>(
          "/api/shopping/cart",
          {
            method: "POST",
            body: JSON.stringify({
              product_id: activeListItem.product_id,
              variant_id: variantId,
              store_id: storeId,
              item_price_cents: parsedItemPrice,
              quantity,
              purchased_on_date: purchasedOn || localTodayISO(),
              due_on_date: activeMeta.disableDueDate ? null : dueOn || null,
              going_to_freezer: goingToFreezer,
              notes: notes.trim() || null,
              label_print_mode: labelPrintMode,
              details_confirmed: true,
              ...(variantName.trim() ? { variant_name: variantName.trim() } : {}),
              ...(primaryBarcode.trim()
                ? {
                    barcode: primaryBarcode.trim(),
                    barcode_quantity: primaryBarcodeQty,
                  }
                : {}),
              ...(secondBarcode.trim()
                ? {
                    second_barcode: secondBarcode.trim(),
                    second_barcode_quantity: secondBarcodeQty,
                  }
                : {}),
              ...(variantId == null && Object.keys(variantCFPayload).length > 0
                ? { variant_custom_fields: variantCFPayload }
                : {}),
              ...variantMeasPayload,
              ...itemMeasPayload,
            }),
          }
        );
        onShoppingUpdated(res.shopping);
        invalidateInventoryQueries(qc);
        onClose();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("shopping.review.saveFailed"));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSkip = () => {
    if (target.kind !== "queue") return;
    if (queueIndex < queueItems.length - 1) {
      setQueueIndex((i) => i + 1);
    } else {
      onClose();
    }
  };

  const isQueueLast =
    target.kind === "queue" && queueIndex >= queueItems.length - 1;

  const headerTitle =
    target.kind === "queue"
      ? t("shopping.review.titleQueue", { current: queueIndex + 1, total: queueItems.length })
      : target.kind === "add_from_list"
        ? t("shopping.review.titleAddFromList", { name: activeProductName })
        : activeCartItem && !activeCartItem.details_confirmed
          ? t("shopping.review.titleReview", { name: activeProductName })
          : t("shopping.review.titleEdit", { name: activeProductName });

  const submitLabel = submitting
    ? t("common.saving")
    : target.kind === "queue"
      ? isQueueLast
        ? t("shopping.review.submitSaveFinishPrint")
        : t("shopping.review.submitSaveNext")
      : target.kind === "add_from_list"
        ? t("shopping.review.submitAddToCart", { count: quantity })
        : t("shopping.review.submitSaveDetails");

  if (target.kind === "queue" && !activeCartItem) {
    return null;
  }

  return (
    <ModalSheet onClose={onClose} ariaLabel={headerTitle}>
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-base font-semibold text-slate-900 dark:text-white">
                {headerTitle}
              </h2>
              {activeCartItem && !activeCartItem.details_confirmed && (
                <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                  {t("shopping.review.needsDetailsBadge")}
                </span>
              )}
              {activeCartItem && activeCartItem.details_confirmed && (
                <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">
                  {t("shopping.review.confirmedBadge")}
                </span>
              )}
            </div>
            {target.kind === "queue" && (
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                {activeProductName}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("shopping.review.closeAria")}
            className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          <BarcodeScanner
            active={true}
            defaultCameraEnabled={false}
            allowQrCodes={false}
            placeholder={t("shopping.review.scannerPlaceholder")}
            onScan={handleBarcodeScan}
          />

          {lookupPhase !== "idle" && (
            <div className="flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs text-indigo-800 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-200">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>
                {lookupPhase === "upc"
                  ? t("shopping.review.lookingUpBarcode")
                  : t("shopping.review.extractingVariant")}
              </span>
            </div>
          )}

          {upcHint && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
              {upcHint}
            </div>
          )}

          {statusMsg && (
            <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-sm text-indigo-800 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-200">
              {statusMsg}
            </div>
          )}

          {errorMsg && (
            <div className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-200">
              {errorMsg}
            </div>
          )}

          <PurchaseItemForm
            formId="cart-review-modal-form"
            hideSubmit
            heading={activeProductName}
            destination="cart"
            creatingNew={false}
            onSubmit={handleSubmit}
            printersEnabled={printersEnabled}
            categories={categories}
            locations={locations}
            newProdName=""
            onNewProdNameChange={() => {}}
            newProdCatId={0}
            onNewProdCatIdChange={() => {}}
            newProdLocId={0}
            onNewProdLocIdChange={() => {}}
            newProdDueDays=""
            onNewProdDueDaysChange={() => {}}
            newProdUseAvg={true}
            onNewProdUseAvgChange={() => {}}
            newProdMeasurement={EMPTY_MEASUREMENT}
            onNewProdMeasurementChange={() => {}}
            quantity={quantity}
            onQuantityChange={setQuantity}
            purchasedOn={purchasedOn}
            onPurchasedOnChange={setPurchasedOn}
            dueOn={dueOn}
            onDueOnChange={(val) => {
              setDueOn(val);
              setDueManuallyEdited(true);
            }}
            disableDueDate={activeMeta.disableDueDate}
            labelPrintMode={labelPrintMode}
            onLabelPrintModeChange={setLabelPrintMode}
            goingToFreezer={goingToFreezer}
            onGoingToFreezerChange={setGoingToFreezer}
            defaultDueDaysOnFreeze={activeMeta.defaultDueDaysOnFreeze}
            purchaseLocId={
              activeCartItem?.default_location_id ??
              activeListItem?.default_location_id ??
              0
            }
            onPurchaseLocIdChange={() => {}}
            stores={stores}
            storeId={storeId}
            onStoreIdChange={setStoreId}
            onStoreCreated={(s) => setCreatedStores((prev) => [...prev, s])}
            itemPriceInput={itemPriceInput}
            onItemPriceInputChange={setItemPriceInput}
            priceMode={priceMode}
            onPriceModeChange={setPriceMode}
            currencyCode={currencyCode}
            priceHint={activePriceHint}
            useItemMeasurements={Boolean(
              productDetail?.product?.use_item_measurements ??
                activeCartItem?.use_item_measurements
            )}
            itemMeasurement={itemMeasurement}
            onItemMeasurementChange={(next) => {
              userEditedItemMeasRef.current = true;
              setItemMeasurement(next);
            }}
            notes={notes}
            onNotesChange={setNotes}
            productCustomFields={productCustomFields}
            variantCustomFieldValues={variantCustomFields}
            onVariantCustomFieldChange={(key, value) =>
              setVariantCustomFields((prev) => ({ ...prev, [key]: value }))
            }
            inheritedProductCustomFields={productDetail?.product?.custom_fields}
            inheritedProductSensitiveFieldsSet={productDetail?.product?.sensitive_fields_set}
            variants={variants}
            variantId={variantId}
            onVariantIdChange={(id) => {
              setVariantId(id);
              if (id != null) {
                setVariantCustomFields({});
              }
              const match = id != null ? variants.find((v) => v.id === id) ?? null : null;
              if (match) {
                setVariantName(match.name === "Default" ? "" : match.name);
                setVariantMeasurement(measurementDraftFromVariant(match));
              } else {
                if (!userEditedVarNameRef.current) {
                  setVariantName("");
                }
                if (!userEditedVarMeasRef.current) {
                  setVariantMeasurement(
                    effectiveUseItemMeasurements
                      ? productDefaultUnitDraft(productMeasSource)
                      : EMPTY_MEASUREMENT
                  );
                }
              }
              if (effectiveUseItemMeasurements && !userEditedItemMeasRef.current) {
                setItemMeasurement(resolveItemMeasurementDraft(productMeasSource, match));
              }
            }}
            showVariantSection={showVariantSection}
            onToggleVariantSection={() => setShowVariantSection((v) => !v)}
            variantName={variantName}
            onVariantNameChange={(name) => {
              userEditedVarNameRef.current = true;
              setVariantName(name);
            }}
            primaryBarcode={primaryBarcode}
            onPrimaryBarcodeChange={setPrimaryBarcode}
            primaryBarcodeQty={primaryBarcodeQty}
            onPrimaryBarcodeQtyChange={setPrimaryBarcodeQty}
            secondBarcode={secondBarcode}
            onSecondBarcodeChange={setSecondBarcode}
            secondBarcodeQty={secondBarcodeQty}
            onSecondBarcodeQtyChange={setSecondBarcodeQty}
            variantMeasurement={variantMeasurement}
            onVariantMeasurementChange={(next) => {
              userEditedVarMeasRef.current = true;
              setVariantMeasurement(next);
              if (
                effectiveUseItemMeasurements &&
                variantId == null &&
                !userEditedItemMeasRef.current
              ) {
                setItemMeasurement(
                  hasPositiveMeasurement(next)
                    ? next
                    : resolveItemMeasurementDraft(productMeasSource, null)
                );
              }
            }}
            scanTarget={scanTarget}
            onToggleScanTarget={setScanTarget}
            submitLabel={submitLabel}
            submitDisabled={submitting}
          />
        </div>

        <div
          data-testid="cart-review-modal-footer"
          className="shrink-0 border-t border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-950"
        >
          {target.kind === "queue" ? (
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleSkip}
                disabled={submitting}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <SkipForward className="h-3.5 w-3.5" />
                {t("shopping.review.skip")}
              </button>
              <button
                type="submit"
                form="cart-review-modal-form"
                disabled={submitting}
                className="inline-flex flex-1 items-center justify-center rounded-lg bg-indigo-600 py-2 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                {submitLabel}
              </button>
            </div>
          ) : (
            <button
              type="submit"
              form="cart-review-modal-form"
              disabled={submitting}
              className="w-full rounded-lg bg-indigo-600 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-indigo-500"
            >
              {submitLabel}
            </button>
          )}
        </div>
    </ModalSheet>
  );
};
