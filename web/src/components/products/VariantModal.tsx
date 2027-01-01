import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, ScanBarcode, Sparkles, Trash2, X } from "lucide-react";
import { apiFetch, CategoryCustomField, CustomFieldsMap, invalidateInventoryQueries, ScanResolution, Variant } from "../../api";
import {
  CustomFieldDraftMap,
  CustomFieldInputs,
  customFieldsToDraft,
  serializeCustomFieldsDraft,
  validateRequiredCustomFieldsDraft,
} from "../CustomFieldsInputs";
import { classifyUpcProduct, formatUpcHint, lookupUpcBarcode } from "../../utils/upcLookup";
import { BarcodeScanner } from "../BarcodeScanner";
import { shouldAutoStartCamera } from "../../utils/scannerPreferences";
import {
  EMPTY_MEASUREMENT,
  MeasurementDraft,
  MeasurementFields,
  measurementFromEntity,
  measurementFromLLM,
  measurementToPayload,
} from "../MeasurementFields";
import { ModalSheet } from "../ModalBackdrop";
import { NumberInput } from "../NumberInput";

interface BarcodeRowDraft {
  id: number;
  barcode: string;
  default_quantity: number;
}

interface VariantModalProps {
  productId: number;
  variant: Variant | null;
  defaultMeasurement?: MeasurementDraft;
  productFields?: CategoryCustomField[];
  productCustomFields?: CustomFieldsMap;
  productSensitiveFieldsSet?: string[];
  revealedVariantCustomFields?: CustomFieldsMap;
  onRevealSensitive?: () => Promise<void> | void;
  revealingSensitive?: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
}

export const VariantModal: React.FC<VariantModalProps> = ({
  productId,
  variant,
  defaultMeasurement,
  productFields = [],
  productCustomFields,
  productSensitiveFieldsSet,
  revealedVariantCustomFields,
  onRevealSensitive,
  revealingSensitive = false,
  onClose,
  onSaved,
}) => {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const isEdit = variant !== null;
  const existingMeasurement = variant ? measurementFromEntity(variant) : EMPTY_MEASUREMENT;
  const initialMeasurement: MeasurementDraft =
    existingMeasurement.type && existingMeasurement.unit
      ? existingMeasurement
      : defaultMeasurement?.type && defaultMeasurement.unit
        ? { type: defaultMeasurement.type, value: "", unit: defaultMeasurement.unit }
        : EMPTY_MEASUREMENT;

  const [name, setName] = useState(variant?.name ?? "");
  const [measurement, setMeasurement] = useState<MeasurementDraft>(initialMeasurement);
  const [measurementDefaultOpen, setMeasurementDefaultOpen] = useState(Boolean(initialMeasurement.type));
  const [measurementKey, setMeasurementKey] = useState(0);
  const [cfDraft, setCfDraft] = useState<CustomFieldDraftMap>(() =>
    customFieldsToDraft(productFields, variant?.custom_fields)
  );
  const [cfDirtyKeys, setCfDirtyKeys] = useState<Set<string>>(() => new Set());
  const sensitiveRevealed = revealedVariantCustomFields !== undefined;

  useEffect(() => {
    if (!revealedVariantCustomFields) return;
    setCfDraft((prev) => {
      const next = { ...prev };
      for (const f of productFields) {
        if (!cfDirtyKeys.has(f.key) && revealedVariantCustomFields[f.key] !== undefined) {
          const val = revealedVariantCustomFields[f.key];
          next[f.key] = f.field_type === "boolean" ? (val ? "true" : "false") : String(val);
        }
      }
      return next;
    });
  }, [revealedVariantCustomFields, productFields, cfDirtyKeys]);

  // Add-mode scanner, UPC/LLM lookup, and multi-barcode row state
  const [initialCameraEnabled] = useState(() => !isEdit && shouldAutoStartCamera());
  const [cameraEnabled, setCameraEnabled] = useState(initialCameraEnabled);
  const [barcodeRows, setBarcodeRows] = useState<BarcodeRowDraft[]>([
    { id: 1, barcode: "", default_quantity: 1 },
  ]);
  const nextRowIdRef = useRef(2);
  const [scanTargetId, setScanTargetId] = useState<number | null>(null);
  const [lookupPhase, setLookupPhase] = useState<"idle" | "upc" | "classify">("idle");
  const [upcHint, setUpcHint] = useState<string | null>(null);
  const [classifyWarning, setClassifyWarning] = useState<string | null>(null);
  const [scanStatus, setScanStatus] = useState<string | null>(null);

  const lookupSeqRef = useRef(0);
  const hasLookedUpRef = useRef(false);
  const userEditedNameRef = useRef(false);
  const userEditedMeasRef = useRef(false);

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      lookupSeqRef.current += 1;
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        if (!saving) {
          onClose();
        }
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [saving, onClose]);

  const addBarcodeRow = () => {
    const id = nextRowIdRef.current++;
    setBarcodeRows((prev) => [...prev, { id, barcode: "", default_quantity: 1 }]);
  };

  const removeBarcodeRow = (id: number) => {
    setBarcodeRows((prev) => {
      const next = prev.filter((r) => r.id !== id);
      return next.length > 0 ? next : [{ id: nextRowIdRef.current++, barcode: "", default_quantity: 1 }];
    });
    if (scanTargetId === id) {
      setScanTargetId(null);
    }
  };

  const updateBarcodeRow = (id: number, patch: Partial<Omit<BarcodeRowDraft, "id">>) => {
    setBarcodeRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const handleBarcodeScan = async (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;

    setCameraEnabled(false);
    setErrorMsg(null);
    setScanStatus(null);

    const targetId = scanTargetId;
    const duplicateInForm = barcodeRows.some(
      (r) => r.id !== targetId && r.barcode.trim() === trimmed
    );
    if (duplicateInForm) {
      setScanStatus(t("variants.modal.barcodeAlreadyInList", { barcode: trimmed }));
      setScanTargetId(null);
      return;
    }

    try {
      const resolved = await apiFetch<ScanResolution>("/api/scan/resolve", {
        method: "POST",
        body: JSON.stringify({ input: trimmed }),
      });
      if (resolved.kind === "barcode") {
        setErrorMsg(
          t("variants.modal.barcodeAlreadyLinked", {
            barcode: trimmed,
            product: resolved.product.name,
            variant: resolved.variant_name,
          })
        );
        setScanTargetId(null);
        return;
      }
    } catch {
      // Allow manual/offline capture fallback if resolve fails transiently; server enforces uniqueness on save.
    }

    if (targetId !== null) {
      setBarcodeRows((prev) =>
        prev.map((r) => (r.id === targetId ? { ...r, barcode: trimmed } : r))
      );
      setScanTargetId(null);
    } else {
      setBarcodeRows((prev) => {
        const emptyIdx = prev.findIndex((r) => r.barcode.trim() === "");
        if (emptyIdx >= 0) {
          return prev.map((r, idx) => (idx === emptyIdx ? { ...r, barcode: trimmed } : r));
        }
        return [...prev, { id: nextRowIdRef.current++, barcode: trimmed, default_quantity: 1 }];
      });
    }
    setScanStatus(t("variants.modal.barcodeCaptured", { barcode: trimmed }));

    const isNumericBarcode = /^\d{6,14}$/.test(trimmed);
    if (!isNumericBarcode || hasLookedUpRef.current) {
      return;
    }

    hasLookedUpRef.current = true;
    const seq = ++lookupSeqRef.current;
    setLookupPhase("upc");
    setUpcHint(null);
    setClassifyWarning(null);

    try {
      const upcRes = await lookupUpcBarcode(trimmed);
      if (lookupSeqRef.current !== seq) return;

      let title = "";
      let description = "";
      if (upcRes.found && upcRes.result) {
        title = upcRes.result.title || "";
        description = upcRes.result.description || "";
        setUpcHint(formatUpcHint(upcRes.result));
        if (title && !userEditedNameRef.current) {
          setName(title);
        }
      } else {
        setUpcHint(t("variants.modal.notFoundHint"));
      }

      if (title || upcRes.result?.measurement) {
        setLookupPhase("classify");
        try {
          const clsRes = await classifyUpcProduct({
            title: title || trimmed,
            description,
            quantity: upcRes.result?.measurement || "",
          });
          if (lookupSeqRef.current !== seq) return;

          if (clsRes.warning) {
            setClassifyWarning(clsRes.warning);
          }
          if (clsRes.classification?.product_name && !title && !userEditedNameRef.current) {
            setName(clsRes.classification.product_name);
          }
          const llmMeas = measurementFromLLM(
            clsRes.classification?.product_value,
            clsRes.classification?.product_unit_type,
            clsRes.classification?.product_unit
          );
          if (llmMeas.type && !userEditedMeasRef.current) {
            setMeasurement(llmMeas);
            setMeasurementDefaultOpen(true);
            setMeasurementKey((k) => k + 1);
          }
        } catch (err) {
          if (lookupSeqRef.current === seq) {
            setClassifyWarning(
              err instanceof Error ? err.message : t("variants.modal.classificationFailed")
            );
          }
        }
      }
    } catch {
      if (lookupSeqRef.current === seq) {
        setUpcHint(t("variants.modal.upcUnavailable"));
      }
    } finally {
      if (lookupSeqRef.current === seq) {
        setLookupPhase("idle");
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setErrorMsg(t("variants.modal.nameRequired"));
      return;
    }

    const normalizedBarcodes: Array<{ barcode: string; default_quantity: number }> = [];
    if (!isEdit) {
      const seen = new Set<string>();
      for (const row of barcodeRows) {
        const code = row.barcode.trim();
        if (!code) continue;
        if (seen.has(code)) {
          setErrorMsg(t("variants.modal.duplicateBarcode", { barcode: code }));
          return;
        }
        seen.add(code);
        normalizedBarcodes.push({
          barcode: code,
          default_quantity: row.default_quantity > 0 ? row.default_quantity : 1,
        });
      }
    }

    const reqErr = validateRequiredCustomFieldsDraft(productFields, cfDraft, {
      dirtyKeys: isEdit ? cfDirtyKeys : undefined,
      existingSensitiveSet: isEdit ? variant?.sensitive_fields_set : undefined,
      inheritedValues: productCustomFields,
      inheritedSensitiveSet: productSensitiveFieldsSet,
    });
    if (reqErr) {
      setErrorMsg(reqErr);
      return;
    }

    const cfSerialized = serializeCustomFieldsDraft(
      productFields,
      cfDraft,
      isEdit ? cfDirtyKeys : undefined
    );
    if (cfSerialized.error) {
      setErrorMsg(cfSerialized.error);
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    try {
      const payload: Record<string, unknown> = {
        name: trimmed,
        ...measurementToPayload(measurement),
      };
      if (Object.keys(cfSerialized.payload).length > 0) {
        payload.custom_fields = cfSerialized.payload;
      }
      if (!isEdit && normalizedBarcodes.length > 0) {
        payload.barcodes = normalizedBarcodes;
      }

      if (isEdit && variant) {
        await apiFetch(`/api/variants/${variant.id}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        invalidateInventoryQueries(qc);
        onSaved(t("variants.updated"));
      } else {
        await apiFetch(`/api/products/${productId}/variants`, {
          method: "POST",
          body: JSON.stringify(payload),
        });
        invalidateInventoryQueries(qc);
        onSaved(t("variants.created"));
      }
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEdit
            ? t("variants.updateError")
            : t("variants.createError")
      );
    } finally {
      setSaving(false);
    }
  };

  const title = isEdit ? t("variants.modal.editTitle") : t("variants.modal.addTitle");
  const targetIdx = scanTargetId != null ? barcodeRows.findIndex((r) => r.id === scanTargetId) : -1;

  return (
    <ModalSheet
      onClose={() => {
        if (!saving) onClose();
      }}
      ariaLabel={title}
      maxWidthClassName="max-w-xl"
      testId="variant-modal"
    >
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">{title}</h2>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label={t("variants.modal.closeAria")}
            className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {!isEdit && (
            <BarcodeScanner
              active={true}
              defaultCameraEnabled={initialCameraEnabled}
              cameraEnabled={cameraEnabled}
              onCameraEnabledChange={setCameraEnabled}
              allowQrCodes={false}
              placeholder={t("variants.modal.scannerPlaceholder")}
              onScan={(code) => void handleBarcodeScan(code)}
            />
          )}

          {lookupPhase !== "idle" && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-xs text-indigo-800 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-200"
            >
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>
                {lookupPhase === "upc"
                  ? t("variants.modal.lookingUpUpc")
                  : t("variants.modal.extractingDetails")}
              </span>
            </div>
          )}

          {upcHint && (
            <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
              <Sparkles className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
              <span>{upcHint}</span>
            </div>
          )}

          {classifyWarning && lookupPhase === "idle" && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
              {t("variants.modal.classifierWarning", { warning: classifyWarning })}
            </div>
          )}

          {scanStatus && (
            <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-xs text-indigo-800 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-200">
              {scanStatus}
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-200"
            >
              {errorMsg}
            </div>
          )}

          <form
            id="variant-modal-form"
            onSubmit={(e) => void handleSubmit(e)}
            className="space-y-3"
          >
            <label className="block text-xs text-slate-600 dark:text-slate-400">
              {t("variants.modal.nameLabel")}
              <input
                required
                autoFocus={isEdit}
                value={name}
                onChange={(e) => {
                  userEditedNameRef.current = true;
                  setName(e.target.value);
                }}
                placeholder={t("variants.modal.namePlaceholder")}
                aria-label={t("variants.modal.nameAria")}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </label>

            <MeasurementFields
              key={measurementKey}
              value={measurement}
              onChange={(next) => {
                userEditedMeasRef.current = true;
                setMeasurement(next);
              }}
              label={t("measurement.labelOptional")}
              ariaPrefix={t("variants.modal.measurementAriaPrefix")}
              defaultOpen={measurementDefaultOpen}
            />

            {productFields.length > 0 && (
              <div
                data-testid="variant-custom-fields"
                className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800"
              >
                <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {productFields.some(
                    (f) =>
                      f.required &&
                      productCustomFields?.[f.key] === undefined &&
                      !productSensitiveFieldsSet?.includes(f.key)
                  )
                    ? t("variants.modal.customFieldOverrides")
                    : t("variants.modal.customFieldOverridesOptional")}
                </div>
                <CustomFieldInputs
                  fields={productFields}
                  draft={cfDraft}
                  dirtyKeys={cfDirtyKeys}
                  onChange={(key, val) => {
                    setCfDirtyKeys((prev) => {
                      const next = new Set(prev);
                      next.add(key);
                      return next;
                    });
                    setCfDraft((prev) => ({ ...prev, [key]: val }));
                  }}
                  onClear={(key) => {
                    setCfDirtyKeys((prev) => {
                      const next = new Set(prev);
                      next.add(key);
                      return next;
                    });
                    setCfDraft((prev) => ({ ...prev, [key]: "" }));
                  }}
                  inheritedValues={productCustomFields}
                  inheritedSensitiveSet={productSensitiveFieldsSet}
                  sensitiveSet={variant?.sensitive_fields_set}
                  sensitiveRevealed={sensitiveRevealed}
                  revealingSensitive={revealingSensitive}
                  onRevealSensitive={isEdit && onRevealSensitive ? () => void onRevealSensitive() : undefined}
                  ariaPrefix={t("variants.modal.customFieldAriaPrefix")}
                />
              </div>
            )}

            {!isEdit && (
              <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    {t("variants.modal.barcodesHeading")}
                  </span>
                </div>

                {scanTargetId !== null && targetIdx >= 0 && (
                  <div className="flex items-center justify-between rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs text-indigo-800 dark:border-indigo-500/40 dark:bg-indigo-500/15 dark:text-indigo-200">
                    <span>{t("variants.modal.readyToScan", { index: targetIdx + 1 })}</span>
                    <button
                      type="button"
                      onClick={() => setScanTargetId(null)}
                      className="font-semibold text-indigo-700 hover:text-slate-900 dark:text-indigo-300 dark:hover:text-white"
                    >
                      {t("common.cancel")}
                    </button>
                  </div>
                )}

                <div className="space-y-2">
                  {barcodeRows.map((row, idx) => {
                    const isTargeted = scanTargetId === row.id;
                    return (
                      <div
                        key={row.id}
                        data-testid={`variant-barcode-row-${idx}`}
                        className="flex items-center gap-2"
                      >
                        <div className="relative flex flex-1 items-center">
                          <input
                            value={row.barcode}
                            onChange={(e) => updateBarcodeRow(row.id, { barcode: e.target.value })}
                            placeholder={
                              idx === 0
                                ? t("variants.modal.primaryBarcodePlaceholder")
                                : t("variants.modal.barcodeNumberPlaceholder", { index: idx + 1 })
                            }
                            aria-label={
                              idx === 0
                                ? t("variants.modal.primaryBarcodeAria")
                                : t("variants.modal.barcodeNumberAria", { index: idx + 1 })
                            }
                            className={`w-full rounded-lg border bg-white py-1.5 pl-3 pr-9 text-sm text-slate-900 dark:bg-slate-950 dark:text-white ${
                              isTargeted
                                ? "border-indigo-500 ring-1 ring-indigo-500"
                                : "border-slate-300 dark:border-slate-700"
                            }`}
                          />
                          <button
                            type="button"
                            aria-label={t("variants.modal.scanBarcodeAria", { index: idx + 1 })}
                            title={t("variants.modal.scanBarcodeAria", { index: idx + 1 })}
                            onClick={() => {
                              if (isTargeted) {
                                setScanTargetId(null);
                              } else {
                                setScanTargetId(row.id);
                                if (shouldAutoStartCamera()) {
                                  setCameraEnabled(true);
                                }
                              }
                            }}
                            className={`absolute right-1.5 rounded p-1 ${
                              isTargeted
                                ? "bg-indigo-600 text-white"
                                : "text-slate-600 hover:bg-slate-100 hover:text-indigo-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-indigo-300"
                            }`}
                          >
                            <ScanBarcode className="h-4 w-4" />
                          </button>
                        </div>

                        <NumberInput
                          min={1}
                          value={row.default_quantity}
                          onChange={(qty) => updateBarcodeRow(row.id, { default_quantity: qty })}
                          placeholder={t("variants.modal.qtyPlaceholder")}
                          aria-label={
                            idx === 0
                              ? t("variants.modal.primaryPackQtyAria")
                              : t("variants.modal.packQtyAria", { index: idx + 1 })
                          }
                          title={t("variants.packQuantityTitle")}
                          className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-center text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        />

                        {barcodeRows.length > 1 && (
                          <button
                            type="button"
                            aria-label={t("variants.modal.removeBarcodeAria", { index: idx + 1 })}
                            title={t("variants.modal.removeBarcodeTitle")}
                            onClick={() => removeBarcodeRow(row.id)}
                            className="shrink-0 rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700 dark:text-slate-400 dark:hover:bg-rose-500/20 dark:hover:text-rose-300"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={addBarcodeRow}
                  className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-800 dark:text-indigo-400 dark:hover:text-indigo-300"
                >
                  <Plus className="h-3.5 w-3.5" /> {t("variants.modal.addAnotherBarcode")}
                </button>
              </div>
            )}
          </form>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-4 py-3 dark:border-slate-800">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {t("common.cancel")}
          </button>
          <button
            type="submit"
            form="variant-modal-form"
            disabled={saving}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 dark:hover:bg-indigo-500"
          >
            {saving ? t("common.saving") : isEdit ? t("common.save") : t("variants.modal.saveVariant")}
          </button>
        </div>
    </ModalSheet>
  );
};
