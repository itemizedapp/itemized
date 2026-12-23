import React, { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, ChevronRight, Loader2, Plus, ReceiptText, Trash2, X } from "lucide-react";
import {
  applyReceipt,
  ReceiptApplyUpdate,
  ReceiptMatchLine,
  ReceiptMatchResult,
  matchReceipt,
  ShoppingCartItem,
  ShoppingState,
  StoreLayout,
  useCurrencyCode,
} from "../../api";
import {
  computeItemPriceMinorUnits,
  formatMinorUnits,
  formatUnitLabel,
  minorUnitsToInputString,
  parsePriceInputToMinorUnits,
  PriceEntryMode,
  resolvePriceDraftOnBlur,
} from "../../utils/currency";
import { downscaleImage } from "../../utils/imageResize";
import { parseDecimalString } from "../../utils/numberFormat";
import {
  EMPTY_MEASUREMENT,
  MEASUREMENT_UNITS,
  MeasurementDraft,
  MeasurementFields,
  measurementFromEntity,
  measurementToPayload,
} from "../MeasurementFields";
import { ModalSheet } from "../ModalBackdrop";
import { StoreSelect } from "./StoreSelect";

interface ReceiptMatchModalProps {
  stores: StoreLayout[];
  cartItems: ShoppingCartItem[];
  onClose: () => void;
  onApplied: (shopping: ShoppingState) => void;
  currencyCode?: string;
}

interface PhotoItem {
  file: File;
  url: string;
}

interface PriceDraft {
  input: string;
  mode: PriceEntryMode;
}

type RecordMap<T> = Record<number, T>;

function makePreview(file: File): string {
  try {
    if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
      return URL.createObjectURL(file);
    }
  } catch {
    // Ignore preview failures and render a filename chip instead.
  }
  return "";
}

function draftForLine(line: ReceiptMatchLine, fallbackQuantity: number, currencyCode?: string): PriceDraft {
  const hasPrintedQuantity = line.quantity != null && line.quantity > 0;
  // A single printed price with no printed quantity is the line total, not an item price.
  if (!hasPrintedQuantity && line.total_price_cents != null) {
    return { input: minorUnitsToInputString(line.total_price_cents, currencyCode), mode: "total" };
  }
  if (line.item_price_cents != null) {
    return { input: minorUnitsToInputString(line.item_price_cents, currencyCode), mode: "each" };
  }
  if (line.total_price_cents != null) {
    return { input: minorUnitsToInputString(line.total_price_cents, currencyCode), mode: "total" };
  }
  void fallbackQuantity;
  return { input: "", mode: "each" };
}

function cartItemMeasurement(item: ShoppingCartItem): MeasurementDraft {
  return measurementFromEntity({
    volume_value: item.volume_value ?? null,
    volume_unit: item.volume_unit ?? null,
    weight_value: item.weight_value ?? null,
    weight_unit: item.weight_unit ?? null,
    length_value: item.length_value ?? null,
    length_unit: item.length_unit ?? null,
    count_value: item.count_value ?? null,
    count_unit: item.count_unit ?? null,
  });
}

function productDefaultMeasurement(item: ShoppingCartItem): MeasurementDraft {
  return measurementFromEntity({
    volume_value: item.product_volume_value ?? null,
    volume_unit: item.product_volume_unit ?? null,
    weight_value: item.product_weight_value ?? null,
    weight_unit: item.product_weight_unit ?? null,
    length_value: item.product_length_value ?? null,
    length_unit: item.product_length_unit ?? null,
    count_value: item.product_count_value ?? null,
    count_unit: item.product_count_unit ?? null,
  });
}

function measurementDraftForLine(
  line: ReceiptMatchLine | null | undefined,
  item: ShoppingCartItem
): MeasurementDraft {
  if (
    line &&
    line.measurement_value != null &&
    line.measurement_value > 0 &&
    line.measurement_unit
  ) {
    const unit = line.measurement_unit;
    for (const [type, units] of Object.entries(MEASUREMENT_UNITS)) {
      if ((units as string[]).includes(unit)) {
        return { type: type as MeasurementDraft["type"], value: String(line.measurement_value), unit };
      }
    }
  }
  const existing = cartItemMeasurement(item);
  if (existing.type && existing.unit) return existing;
  if (item.use_item_measurements) {
    const defaultMeas = productDefaultMeasurement(item);
    if (defaultMeas.type && defaultMeas.unit) {
      return { ...defaultMeas, value: "" };
    }
  }
  return { ...EMPTY_MEASUREMENT };
}

function measurementNumericValue(draft: MeasurementDraft): number | null {
  if (!draft.type || !draft.unit || draft.value.trim() === "") return null;
  const n = parseDecimalString(draft.value);
  return n !== null && n > 0 ? n : null;
}

function compactMeasurementPayload(draft: MeasurementDraft) {
  const numeric = measurementNumericValue(draft);
  if (draft.type && draft.unit && numeric != null) {
    switch (draft.type) {
      case "volume":
        return { volume_value: numeric, volume_unit: draft.unit };
      case "weight":
        return { weight_value: numeric, weight_unit: draft.unit };
      case "length":
        return { length_value: numeric, length_unit: draft.unit };
      case "count":
        return { count_value: numeric, count_unit: draft.unit };
    }
  }
  return measurementToPayload(draft);
}

export const ReceiptMatchModal: React.FC<ReceiptMatchModalProps> = ({
  stores,
  cartItems,
  onClose,
  onApplied,
  currencyCode: currencyCodeProp,
}) => {
  const { t } = useTranslation();
  const detectedCurrency = useCurrencyCode();
  const currencyCode = currencyCodeProp ?? detectedCurrency;

  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const photosRef = useRef<PhotoItem[]>([]);
  photosRef.current = photos;

  const [phase, setPhase] = useState<"select" | "review">("select");
  const [matching, setMatching] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ReceiptMatchResult | null>(null);

  const [selectedStoreId, setSelectedStoreId] = useState<number | null>(null);
  const [clearStore, setClearStore] = useState(false);
  const [assignments, setAssignments] = useState<RecordMap<number>>({});
  const [included, setIncluded] = useState<RecordMap<boolean>>({});
  const [priceDrafts, setPriceDrafts] = useState<RecordMap<PriceDraft>>({});
  const [measurementDrafts, setMeasurementDrafts] = useState<RecordMap<MeasurementDraft>>({});
  const [unmatchedOpen, setUnmatchedOpen] = useState(false);

  useEffect(() => {
    return () => {
      for (const photo of photosRef.current) {
        if (photo.url) URL.revokeObjectURL(photo.url);
      }
    };
  }, []);

  const cartById = useMemo(() => {
    const map = new Map<number, ShoppingCartItem>();
    for (const item of cartItems) map.set(item.id, item);
    return map;
  }, [cartItems]);

  const initializeReview = (parsed: ReceiptMatchResult) => {
    const nextAssignments: RecordMap<number> = {};
    const nextIncluded: RecordMap<boolean> = {};
    const nextDrafts: RecordMap<PriceDraft> = {};
    const nextMeasurements: RecordMap<MeasurementDraft> = {};

    parsed.lines.forEach((line, index) => {
      if (line.cart_item_id == null) return;
      const cartItem = cartById.get(line.cart_item_id);
      if (!cartItem || nextAssignments[cartItem.id] !== undefined) return;
      nextAssignments[cartItem.id] = index;
      nextIncluded[cartItem.id] = true;
      nextDrafts[cartItem.id] = draftForLine(line, cartItem.quantity, currencyCode);
      nextMeasurements[cartItem.id] = measurementDraftForLine(line, cartItem);
    });

    for (const item of cartItems) {
      if (!nextDrafts[item.id]) nextDrafts[item.id] = { input: "", mode: "each" };
      if (!nextMeasurements[item.id]) {
        nextMeasurements[item.id] = measurementDraftForLine(
          nextAssignments[item.id] != null ? parsed.lines[nextAssignments[item.id]] : null,
          item
        );
      }
    }

    setSelectedStoreId(parsed.matched_store_id ?? null);
    setClearStore(false);
    setAssignments(nextAssignments);
    setIncluded(nextIncluded);
    setPriceDrafts(nextDrafts);
    setMeasurementDrafts(nextMeasurements);
    setUnmatchedOpen(false);
    setResult(parsed);
    setPhase("review");
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const available = Math.max(0, 4 - photos.length);
    if (available === 0) {
      setError(t("receipt.maxPhotosError"));
      return;
    }
    const selected = Array.from(files).slice(0, available);
    setError(null);
    const resized = await Promise.all(selected.map((file) => downscaleImage(file)));
    setPhotos((prev) =>
      [...prev, ...resized.map((file) => ({ file, url: makePreview(file) }))].slice(0, 4)
    );
  };

  const removePhoto = (index: number) => {
    setPhotos((prev) => {
      const target = prev[index];
      if (target?.url) URL.revokeObjectURL(target.url);
      return prev.filter((_, i) => i !== index);
    });
  };

  const handleAnalyze = async () => {
    if (photos.length === 0 || matching) return;
    setMatching(true);
    setError(null);
    try {
      const parsed = await matchReceipt(photos.map((p) => p.file));
      initializeReview(parsed);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("receipt.matchFailed"));
    } finally {
      setMatching(false);
    }
  };

  const assignLine = (cartItemId: number, lineIndex: number | null) => {
    setAssignments((prev) => {
      const next = { ...prev };
      if (lineIndex == null) {
        delete next[cartItemId];
      } else {
        next[cartItemId] = lineIndex;
      }
      return next;
    });
    if (lineIndex != null && result) {
      const line = result.lines[lineIndex];
      const cartItem = cartById.get(cartItemId);
      setIncluded((prev) => ({ ...prev, [cartItemId]: true }));
      setPriceDrafts((prev) => ({
        ...prev,
        [cartItemId]: draftForLine(line, cartItem?.quantity ?? 1, currencyCode),
      }));
      if (cartItem) {
        setMeasurementDrafts((prev) => ({
          ...prev,
          [cartItemId]: measurementDraftForLine(line, cartItem),
        }));
      }
    }
  };

  const assignedLineIndices = useMemo(() => new Set(Object.values(assignments)), [assignments]);
  const unmatchedIndices = useMemo(
    () => (result ? result.lines.map((_, i) => i).filter((i) => !assignedLineIndices.has(i)) : []),
    [result, assignedLineIndices]
  );

  const updateDraft = (cartItemId: number, patch: Partial<PriceDraft>) => {
    setPriceDrafts((prev) => ({
      ...prev,
      [cartItemId]: { ...(prev[cartItemId] ?? { input: "", mode: "each" }), ...patch },
    }));
  };

  const updateMeasurementDraft = (cartItemId: number, next: MeasurementDraft) => {
    setMeasurementDrafts((prev) => ({ ...prev, [cartItemId]: next }));
  };

  const handleApply = async () => {
    if (!result || applying) return;
    setApplying(true);
    setError(null);
    try {
      const updates: ReceiptApplyUpdate[] = [];
      for (const item of cartItems) {
        if (!included[item.id]) continue;
        const lineIndex = assignments[item.id];
        if (lineIndex == null) continue;
        const line = result.lines[lineIndex];
        const draft = priceDrafts[item.id] ?? { input: "", mode: "each" as PriceEntryMode };
        const parsed = parsePriceInputToMinorUnits(draft.input, currencyCode);
        if (parsed === "invalid") {
          setError(
            draft.mode === "unit"
              ? t("receipt.invalidUnitPrice", { name: item.product_name })
              : t("receipt.invalidPrice", { name: item.product_name })
          );
          return;
        }
        const measurementDraft = measurementDrafts[item.id] ?? { ...EMPTY_MEASUREMENT };
        const measurementValue = measurementNumericValue(measurementDraft);
        if (draft.mode === "unit" && parsed !== null && measurementValue == null) {
          setError(t("receipt.unitPriceRequiresMeasurement", { name: item.product_name }));
          return;
        }
        const quantity = line.quantity != null && line.quantity > 0 ? line.quantity : item.quantity;
        const itemHasMeasurement = Boolean(cartItemMeasurement(item).type);
        const includeMeasurement =
          Boolean(measurementDraft.type && measurementDraft.unit) &&
          (Boolean(item.use_item_measurements) ||
            line.measurement_value != null ||
            itemHasMeasurement);
        updates.push({
          cart_item_id: item.id,
          item_price_cents: computeItemPriceMinorUnits(
            parsed,
            draft.mode,
            quantity,
            measurementValue
          ),
          ...(includeMeasurement ? compactMeasurementPayload(measurementDraft) : {}),
        });
      }
      const res = await applyReceipt({
        store_id: selectedStoreId,
        ...(clearStore ? { clear_store: true } : {}),
        updates,
      });
      onApplied(res.shopping);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("receipt.applyError"));
    } finally {
      setApplying(false);
    }
  };

  const lineLabel = (line: ReceiptMatchLine, index: number) =>
    line.description
      ? t("receipt.lineLabelWithDesc", { index: index + 1, description: line.description })
      : t("receipt.lineLabel", { index: index + 1 });

  return (
    <ModalSheet onClose={onClose} ariaLabel={t("receipt.title")}>
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              {phase === "select" ? t("receipt.title") : t("receipt.reviewTitle")}
              <span
                aria-hidden="true"
                className="ml-2 inline-flex align-middle rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
              >
                {t("receipt.beta")}
              </span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {phase === "select"
                ? t("receipt.selectSubtitle")
                : t("receipt.reviewSubtitle")}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("receipt.closeAria")}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-300"
            >
              {error}
            </div>
          )}

          {phase === "select" && (
            <div className="space-y-3">
              <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900/50 dark:hover:bg-slate-900">
                <ReceiptText className="h-7 w-7 text-indigo-600 dark:text-indigo-400" />
                <span className="text-sm font-medium text-slate-800 dark:text-slate-200">
                  {t("receipt.addPhotos")}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {t("receipt.addPhotosHint")}
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  className="sr-only"
                  aria-label={t("receipt.photosAria")}
                  onChange={(e) => {
                    void handleFiles(e.target.files);
                    e.target.value = "";
                  }}
                />
              </label>

              {photos.length > 0 && (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {photos.map((photo, index) => (
                    <div
                      key={`${photo.file.name}-${index}`}
                      className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-900"
                    >
                      {photo.url ? (
                        <img
                          src={photo.url}
                          alt={t("receipt.photoAlt", { index: index + 1 })}
                          className="h-24 w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-24 items-center justify-center px-2 text-center text-[11px] text-slate-500">
                          {photo.file.name}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => removePhoto(index)}
                        aria-label={t("receipt.removePhotoAria", { index: index + 1 })}
                        className="absolute right-1 top-1 rounded-full bg-slate-950/70 p-1 text-white hover:bg-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {phase === "review" && result && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {t("receipt.detectedStore")}
                </div>
                {result.store_name && (
                  <p className="text-sm text-slate-700 dark:text-slate-300">{result.store_name}</p>
                )}
                <StoreSelect
                  stores={stores}
                  value={selectedStoreId}
                  onChange={(id) => {
                    setSelectedStoreId(id);
                    setClearStore(id === null);
                  }}
                  placeholder={t("receipt.noStore")}
                />
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {t("receipt.cartItems")}
                </div>
                <div className="space-y-2">
                  {cartItems.map((item) => {
                    const lineIndex = assignments[item.id];
                    const line = lineIndex != null ? result.lines[lineIndex] : null;
                    const draft = priceDrafts[item.id] ?? { input: "", mode: "each" as PriceEntryMode };
                    const measurementDraft =
                      measurementDrafts[item.id] ?? measurementDraftForLine(line, item);
                    const itemHasMeasurement = Boolean(cartItemMeasurement(item).type);
                    const showMeasurement =
                      Boolean(item.use_item_measurements) ||
                      line?.measurement_value != null ||
                      itemHasMeasurement;
                    const showUnitMode =
                      Boolean(item.use_item_measurements) ||
                      itemHasMeasurement ||
                      line?.measurement_value != null ||
                      draft.mode === "unit";
                    const unitLabel = measurementDraft.unit
                      ? formatUnitLabel(measurementDraft.unit)
                      : t("receipt.unitFallback");
                    return (
                      <div
                        key={item.id}
                        data-testid={`receipt-row-${item.id}`}
                        className="rounded-xl border border-slate-200 p-3 dark:border-slate-800"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="flex min-w-0 items-start gap-2">
                            <input
                              type="checkbox"
                              aria-label={t("receipt.includeItemAria", { name: item.product_name })}
                              checked={included[item.id] ?? false}
                              onChange={(e) =>
                                setIncluded((prev) => ({ ...prev, [item.id]: e.target.checked }))
                              }
                              className="mt-1 h-4 w-4 rounded border-slate-300"
                            />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-medium text-slate-900 dark:text-white">
                                  {item.product_name}
                                </span>
                                {item.variant_name && item.variant_name !== "Default" && (
                                  <span className="text-xs text-slate-500 dark:text-slate-400">
                                    {item.variant_name}
                                  </span>
                                )}
                                {line && (
                                  <span
                                    data-testid={`receipt-confidence-${item.id}`}
                                    className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
                                  >
                                    {t("receipt.confidenceMatch", {
                                      percent: Math.round(line.confidence * 100),
                                    })}
                                  </span>
                                )}
                              </div>
                              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                                {line ? line.description : t("receipt.noLineAssigned")}
                              </div>
                            </div>
                          </div>
                          <select
                            aria-label={t("receipt.lineForAria", { name: item.product_name })}
                            value={lineIndex != null ? String(lineIndex) : ""}
                            onChange={(e) =>
                              assignLine(item.id, e.target.value === "" ? null : Number(e.target.value))
                            }
                            className="max-w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                          >
                            <option value="">{t("receipt.noMatch")}</option>
                            {result.lines.map((candidate, index) => (
                              <option key={index} value={String(index)}>
                                {lineLabel(candidate, index)}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <input
                            aria-label={t("receipt.priceForAria", { name: item.product_name })}
                            value={draft.input}
                            onChange={(e) => updateDraft(item.id, { input: e.target.value })}
                            onBlur={(e) =>
                              updateDraft(item.id, {
                                input: resolvePriceDraftOnBlur(e.target.value, currencyCode),
                              })
                            }
                            placeholder={t("receipt.pricePlaceholder")}
                            inputMode="decimal"
                            className="w-28 rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                          />
                          <div className="inline-flex overflow-hidden rounded-lg border border-slate-300 dark:border-slate-700">
                            {(showUnitMode
                              ? (["each", "total", "unit"] as PriceEntryMode[])
                              : (["each", "total"] as PriceEntryMode[])
                            ).map((mode) => (
                              <button
                                key={mode}
                                type="button"
                                aria-pressed={draft.mode === mode}
                                onClick={() => updateDraft(item.id, { mode })}
                                className={`px-2.5 py-1 text-xs font-medium ${
                                  draft.mode === mode
                                    ? "bg-indigo-600 text-white"
                                    : "bg-white text-slate-600 hover:bg-slate-50 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-900"
                                }`}
                              >
                                {mode === "each"
                                  ? t("receipt.priceModeEach")
                                  : mode === "total"
                                    ? t("receipt.priceModeTotal")
                                    : t("receipt.priceModeUnit")}
                              </button>
                            ))}
                          </div>
                          {draft.mode === "unit" && (
                            <span className="text-xs text-slate-500 dark:text-slate-400">
                              {t("receipt.unitPriceLabel", {
                                currency: currencyCode,
                                unit: unitLabel,
                              })}
                            </span>
                          )}
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            {t("receipt.qty", { count: item.quantity })}
                          </span>
                          {line?.discount_cents != null && line.discount_cents > 0 && (
                            <span
                              data-testid={`receipt-discount-${item.id}`}
                              className="text-xs font-medium text-emerald-700 dark:text-emerald-400"
                            >
                              {t("receipt.includesDiscount", {
                                amount: formatMinorUnits(line.discount_cents, currencyCode),
                              })}
                            </span>
                          )}
                        </div>
                        {showMeasurement && (
                          <div className="mt-2">
                            <MeasurementFields
                              value={measurementDraft}
                              onChange={(next) => updateMeasurementDraft(item.id, next)}
                              label={t("receipt.measurementLabel")}
                              ariaPrefix={t("receipt.measurementAriaPrefix", {
                                name: item.product_name,
                              })}
                              defaultOpen
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {unmatchedIndices.length > 0 && (
                <div className="rounded-xl border border-amber-300/80 dark:border-amber-500/40">
                  <button
                    type="button"
                    onClick={() => setUnmatchedOpen((v) => !v)}
                    className="flex w-full items-center justify-between px-3 py-2 text-xs font-semibold text-amber-800 dark:text-amber-200"
                  >
                    <span className="flex items-center gap-1.5">
                      {unmatchedOpen ? (
                        <ChevronDown className="h-4 w-4" />
                      ) : (
                        <ChevronRight className="h-4 w-4" />
                      )}
                      {t("receipt.unmatchedLines", { count: unmatchedIndices.length })}
                    </span>
                  </button>
                  {unmatchedOpen && (
                    <div className="space-y-2 border-t border-amber-200 px-3 py-2 dark:border-amber-500/30">
                      {unmatchedIndices.map((index) => {
                        const line = result.lines[index];
                        return (
                          <div
                            key={index}
                            className="flex flex-wrap items-center justify-between gap-2 text-xs"
                          >
                            <span className="min-w-0 flex-1 truncate text-slate-700 dark:text-slate-300">
                              {lineLabel(line, index)}
                              {line.total_price_cents != null
                                ? ` · ${minorUnitsToInputString(line.total_price_cents, currencyCode)}`
                                : ""}
                              {line.discount_cents != null && line.discount_cents > 0
                                ? ` ${t("receipt.unmatchedDiscount", {
                                    amount: formatMinorUnits(line.discount_cents, currencyCode),
                                  })}`
                                : ""}
                            </span>
                            <select
                              aria-label={t("receipt.assignLineAria", {
                                line: lineLabel(line, index),
                              })}
                              value=""
                              onChange={(e) => {
                                if (e.target.value) assignLine(Number(e.target.value), index);
                              }}
                              className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                            >
                              <option value="">{t("receipt.assignToCartItem")}</option>
                              {cartItems.map((item) => (
                                <option key={item.id} value={String(item.id)}>
                                  {item.product_name}
                                </option>
                              ))}
                            </select>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-slate-200 px-4 py-3 dark:border-slate-800">
          {phase === "select" ? (
            <>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {t("receipt.photoCount", { count: photos.length })}
              </span>
              <button
                type="button"
                disabled={photos.length === 0 || matching}
                onClick={() => void handleAnalyze()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {matching ? <Loader2 className="h-4 w-4 animate-spin" /> : <ReceiptText className="h-4 w-4" />}
                {matching ? t("receipt.analyzing") : t("receipt.analyzeReceipt")}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  setPhase("select");
                  setResult(null);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Plus className="h-4 w-4" />
                {t("receipt.photosButton")}
              </button>
              <button
                type="button"
                disabled={applying}
                onClick={() => void handleApply()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {applying && <Loader2 className="h-4 w-4 animate-spin" />}
                {applying ? t("receipt.applying") : t("receipt.applyPrices")}
              </button>
            </>
          )}
        </div>
    </ModalSheet>
  );
};
