import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import {
  apiFetch,
  CategoryCustomField,
  CustomFieldsMap,
  invalidateInventoryQueries,
  Item,
  Location,
  openPDFForPrint,
  PrintLabelResponse,
  StoreLayout,
  Variant,
} from "../../api";
import {
  CustomFieldDraftMap,
  CustomFieldInputs,
  customFieldsToDraft,
  serializeCustomFieldsDraft,
  validateRequiredCustomFieldsDraft,
} from "../CustomFieldsInputs";
import {
  computeItemPriceMinorUnits,
  formatMinorUnits,
  formatUnitLabel,
  getCurrencyMinorUnits,
  minorUnitsToInputString,
  parsePriceInputToMinorUnits,
  PriceEntryMode,
  resolvePriceDraftOnBlur,
} from "../../utils/currency";
import { BulkFieldRow } from "../BulkFieldRow";
import { HierarchyCreateInput, HierarchySelect } from "../HierarchySelect";
import {
  EMPTY_MEASUREMENT,
  MeasurementDraft,
  MeasurementFields,
  measurementFromEntity,
  measurementToPayload,
} from "../MeasurementFields";
import { ModalSheet } from "../ModalBackdrop";
import { StoreSelect } from "../shopping/StoreSelect";

type EditFieldKey =
  | "name"
  | "variant_id"
  | "location_id"
  | "purchased_on_date"
  | "opened_on_date"
  | "due_on_date"
  | "store_id"
  | "price_cents"
  | "notes"
  | "measurement"
  | "remaining_percent";

interface FieldConsensus<T> {
  mixed: boolean;
  value: T;
}

function getConsensus<T>(items: Item[], pick: (it: Item) => T): FieldConsensus<T> {
  const first = pick(items[0]);
  for (let i = 1; i < items.length; i++) {
    if (pick(items[i]) !== first) {
      return { mixed: true, value: first };
    }
  }
  return { mixed: false, value: first };
}

function measurementFromItem(it: Item): MeasurementDraft {
  return measurementFromEntity({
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

interface ItemEditModalProps {
  items: Item[];
  useItemNames?: boolean;
  useItemMeasurements?: boolean;
  disableDueDate?: boolean;
  trackPartialStock?: boolean;
  defaultMeasurement?: MeasurementDraft;
  variants: Variant[];
  locations: Location[];
  stores: StoreLayout[];
  currencyCode: string;
  itemCustomFields?: CategoryCustomField[];
  revealedItemCustomFields?: CustomFieldsMap;
  onRevealSensitive?: () => Promise<void> | void;
  revealingSensitive?: boolean;
  onCreateLocation?: (input: HierarchyCreateInput) => Promise<Location>;
  onStoreCreated?: (store: StoreLayout) => void;
  onClose: () => void;
  onSaved: (result: { count: number; printWarnings?: string[] }) => void;
}

export const ItemEditModal: React.FC<ItemEditModalProps> = ({
  items,
  useItemNames = false,
  useItemMeasurements = false,
  disableDueDate = false,
  trackPartialStock = false,
  defaultMeasurement,
  variants,
  locations,
  stores,
  currencyCode,
  itemCustomFields = [],
  revealedItemCustomFields,
  onRevealSensitive,
  revealingSensitive = false,
  onCreateLocation,
  onStoreCreated,
  onClose,
  onSaved,
}) => {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const isBulk = items.length > 1;

  const initial = useMemo(() => {
    const nameC = getConsensus(items, (it) => it.name ?? "");
    const varC = getConsensus(items, (it) => it.variant_id ?? null);
    const locC = getConsensus(items, (it) => it.location_id ?? null);
    const purchC = getConsensus(items, (it) => it.purchased_on_date ?? "");
    const openC = getConsensus(items, (it) => it.opened_on_date ?? "");
    const dueC = getConsensus(items, (it) => it.due_on_date ?? "");
    const storeC = getConsensus(items, (it) => it.store_id ?? null);
    const priceC = getConsensus(items, (it) => it.price_cents ?? null);
    const notesC = getConsensus(items, (it) => it.notes ?? "");
    const measKey = (it: Item) => {
      const d = measurementFromItem(it);
      return `${d.type}|${d.value}|${d.unit}`;
    };
    const measC = getConsensus(items, measKey);
    const measDraft = measC.mixed ? { ...EMPTY_MEASUREMENT } : measurementFromItem(items[0]);
    return { nameC, varC, locC, purchC, openC, dueC, storeC, priceC, notesC, measC, measDraft };
  }, [items]);

  const showItemName = Boolean(useItemNames) || items.some((it) => Boolean(it.name?.trim()));
  const anyItemHasMeasurement = items.some((it) => Boolean(measurementFromItem(it).type));
  const showMeasurement =
    Boolean(useItemMeasurements) ||
    anyItemHasMeasurement ||
    initial.measC.mixed ||
    Boolean(defaultMeasurement?.type);
  const initialItemMeasurement: MeasurementDraft = useMemo(() => {
    if (initial.measC.mixed) return { ...EMPTY_MEASUREMENT };
    if (initial.measDraft.type && initial.measDraft.unit) return initial.measDraft;
    if (useItemMeasurements && defaultMeasurement?.type && defaultMeasurement.unit) {
      return { ...defaultMeasurement, value: "" };
    }
    return { ...EMPTY_MEASUREMENT };
  }, [initial.measC.mixed, initial.measDraft, useItemMeasurements, defaultMeasurement]);
  const initialItemName = initial.nameC.mixed ? "" : initial.nameC.value;
  const initialVariantSelection = initial.varC.mixed
    ? "__varies__"
    : initial.varC.value != null
      ? String(initial.varC.value)
      : "";
  const initialLocationId = initial.locC.mixed ? null : initial.locC.value;
  const initialPurchasedOn = initial.purchC.mixed ? "" : initial.purchC.value;
  const initialOpenedOn = initial.openC.mixed ? "" : initial.openC.value;
  const initialDueOn = initial.dueC.mixed ? "" : initial.dueC.value;
  const initialStoreId = initial.storeC.mixed ? null : initial.storeC.value;
  const initialPriceInput = initial.priceC.mixed
    ? ""
    : minorUnitsToInputString(initial.priceC.value, currencyCode);
  const initialNotes = initial.notesC.mixed ? "" : initial.notesC.value;

  const [itemMeasurement, setItemMeasurement] = useState<MeasurementDraft>(initialItemMeasurement);
  const [itemName, setItemName] = useState<string>(initialItemName);
  const [variantSelection, setVariantSelection] = useState<string>(initialVariantSelection);
  const [locationId, setLocationId] = useState<number | null>(initialLocationId);
  const [purchasedOn, setPurchasedOn] = useState<string>(initialPurchasedOn);
  const [openedOn, setOpenedOn] = useState<string>(initialOpenedOn);
  const [dueOn, setDueOn] = useState<string>(initialDueOn);
  const [storeId, setStoreId] = useState<number | null>(initialStoreId);
  const [priceInput, setPriceInput] = useState<string>(initialPriceInput);
  const [priceMode, setPriceMode] = useState<PriceEntryMode>("each");
  const [notes, setNotes] = useState<string>(initialNotes);
  const [remainingPercent, setRemainingPercent] = useState<string>(() =>
    !isBulk && items[0]?.remaining_percent != null ? String(items[0].remaining_percent) : ""
  );

  const [dirtyFields, setDirtyFields] = useState<Set<EditFieldKey>>(() => new Set());
  const scopedItemFields = useMemo(
    () => itemCustomFields.filter((f) => f.scope === "item"),
    [itemCustomFields]
  );
  const [cfDraft, setCfDraft] = useState<CustomFieldDraftMap>(() =>
    !isBulk ? customFieldsToDraft(scopedItemFields, items[0]?.custom_fields) : {}
  );
  const [cfDirtyKeys, setCfDirtyKeys] = useState<Set<string>>(() => new Set());
  const sensitiveRevealed = revealedItemCustomFields !== undefined;

  useEffect(() => {
    if (isBulk || !revealedItemCustomFields) return;
    setCfDraft((prev) => {
      const next = { ...prev };
      for (const f of scopedItemFields) {
        if (!cfDirtyKeys.has(f.key) && revealedItemCustomFields[f.key] !== undefined) {
          const val = revealedItemCustomFields[f.key];
          next[f.key] = f.field_type === "boolean" ? (val ? "true" : "false") : String(val);
        }
      }
      return next;
    });
  }, [isBulk, revealedItemCustomFields, scopedItemFields, cfDirtyKeys]);

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const markDirty = (key: EditFieldKey) => {
    setDirtyFields((prev) => {
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  };

  const restoreField = (key: EditFieldKey) => {
    switch (key) {
      case "name":
        setItemName(initialItemName);
        break;
      case "variant_id":
        setVariantSelection(initialVariantSelection);
        break;
      case "location_id":
        setLocationId(initialLocationId);
        break;
      case "purchased_on_date":
        setPurchasedOn(initialPurchasedOn);
        break;
      case "opened_on_date":
        setOpenedOn(initialOpenedOn);
        break;
      case "due_on_date":
        setDueOn(initialDueOn);
        break;
      case "store_id":
        setStoreId(initialStoreId);
        break;
      case "price_cents":
        setPriceInput(initialPriceInput);
        setPriceMode("each");
        break;
      case "notes":
        setNotes(initialNotes);
        break;
      case "measurement":
        setItemMeasurement(initialItemMeasurement);
        break;
      case "remaining_percent":
        setRemainingPercent(
          !isBulk && items[0]?.remaining_percent != null ? String(items[0].remaining_percent) : ""
        );
        break;
    }
  };

  const setFieldChecked = (key: EditFieldKey, nextChecked: boolean) => {
    setDirtyFields((prev) => {
      const next = new Set(prev);
      if (nextChecked) {
        next.add(key);
      } else {
        next.delete(key);
      }
      return next;
    });
    if (!nextChecked) {
      restoreField(key);
    }
  };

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

  const parsedPriceDraft = priceInput ? parsePriceInputToMinorUnits(priceInput, currencyCode) : null;
  const measurementNumericValue = (() => {
    if (!itemMeasurement.type || !itemMeasurement.unit) return null;
    if (itemMeasurement.value.trim() === "") return null;
    const n = Number(itemMeasurement.value);
    return Number.isFinite(n) && n > 0 ? n : null;
  })();
  const unitPriceAvailable =
    Boolean(useItemMeasurements) ||
    anyItemHasMeasurement ||
    initial.measC.mixed ||
    Boolean(itemMeasurement.type && itemMeasurement.unit) ||
    priceMode === "unit";
  const unitLabel = itemMeasurement.unit
    ? formatUnitLabel(itemMeasurement.unit)
    : t("items.editModal.unitFallback");
  const derivedUnitMinor =
    parsedPriceDraft !== null &&
    parsedPriceDraft !== "invalid" &&
    isBulk &&
    priceMode === "total"
      ? computeItemPriceMinorUnits(parsedPriceDraft, "total", items.length)
      : parsedPriceDraft !== null &&
          parsedPriceDraft !== "invalid" &&
          priceMode === "unit" &&
          measurementNumericValue !== null
        ? computeItemPriceMinorUnits(
            parsedPriceDraft,
            "unit",
            items.length,
            measurementNumericValue
          )
        : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setErrorMsg(null);

    if (!isBulk) {
      const reqErr = validateRequiredCustomFieldsDraft(scopedItemFields, cfDraft, {
        dirtyKeys: cfDirtyKeys,
        existingSensitiveSet: items[0]?.sensitive_fields_set,
      });
      if (reqErr) {
        setErrorMsg(reqErr);
        return;
      }
    }

    const hasCFChanges = !isBulk && cfDirtyKeys.size > 0;
    if (dirtyFields.size === 0 && !hasCFChanges) {
      onClose();
      return;
    }

    const fields: Record<string, unknown> = {};

    if (dirtyFields.has("name")) {
      const trimmed = itemName.trim();
      fields.name = trimmed || null;
    }
    if (dirtyFields.has("variant_id")) {
      if (variantSelection === "__varies__") {
        setErrorMsg(t("bulk.selectValueError", { field: t("items.editModal.variant") }));
        return;
      }
      fields.variant_id = variantSelection ? Number(variantSelection) : null;
    }
    if (dirtyFields.has("location_id")) {
      if (!locationId) {
        setErrorMsg(t("items.addModal.selectLocationError"));
        return;
      }
      fields.location_id = locationId;
    }
    if (dirtyFields.has("purchased_on_date")) {
      fields.purchased_on_date = purchasedOn || null;
    }
    if (dirtyFields.has("opened_on_date")) {
      fields.opened_on_date = openedOn || null;
    }
    if (!disableDueDate && dirtyFields.has("due_on_date")) {
      fields.due_on_date = dueOn || null;
    }
    if (dirtyFields.has("store_id")) {
      fields.store_id = storeId;
    }
    if (dirtyFields.has("price_cents")) {
      const parsed = parsePriceInputToMinorUnits(priceInput, currencyCode);
      if (parsed === "invalid") {
        setErrorMsg(
          priceMode === "total"
            ? t("items.addModal.invalidTotalPrice")
            : priceMode === "unit"
              ? t("items.addModal.invalidUnitPrice")
              : t("items.addModal.invalidItemPrice")
        );
        return;
      }
      if (priceMode === "unit" && parsed !== null && measurementNumericValue == null) {
        setErrorMsg(t("items.addModal.invalidUnitMeasurement"));
        return;
      }
      fields.price_cents =
        parsed === null
          ? null
          : computeItemPriceMinorUnits(
              parsed,
              priceMode,
              items.length,
              measurementNumericValue
            );
    }
    if (dirtyFields.has("notes")) {
      const trimmed = notes.trim();
      fields.notes = trimmed || null;
    }
    if (dirtyFields.has("measurement")) {
      Object.assign(fields, measurementToPayload(itemMeasurement));
    }
    if (!isBulk && trackPartialStock && dirtyFields.has("remaining_percent")) {
      if (remainingPercent.trim() === "") {
        fields.remaining_percent = null;
      } else {
        const parsedPct = Number(remainingPercent);
        if (!Number.isInteger(parsedPct) || parsedPct < 1 || parsedPct > 100) {
          setErrorMsg(t("items.editModal.invalidRemainingPercent"));
          return;
        }
        fields.remaining_percent = parsedPct;
      }
    }
    if (hasCFChanges) {
      const cfSerialized = serializeCustomFieldsDraft(scopedItemFields, cfDraft, cfDirtyKeys);
      if (cfSerialized.error) {
        setErrorMsg(cfSerialized.error);
        return;
      }
      if (Object.keys(cfSerialized.payload).length > 0) {
        fields.custom_fields = cfSerialized.payload;
      }
    }

    setSaving(true);
    try {
      let printWarnings: string[] | undefined;
      if (items.length === 1) {
        await apiFetch(`/api/items/${items[0].id}`, {
          method: "PATCH",
          body: JSON.stringify(fields),
        });
      } else {
        const res = await apiFetch<PrintLabelResponse>("/api/items/bulk", {
          method: "POST",
          body: JSON.stringify({
            action: "update",
            item_ids: items.map((it) => it.id),
            fields,
          }),
        });
        for (const pdfUrl of res.pdf_urls || []) {
          await openPDFForPrint(pdfUrl);
        }
        printWarnings = res.print_warnings;
      }

      invalidateInventoryQueries(qc);
      onSaved({ count: items.length, printWarnings });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("items.editModal.failed"));
    } finally {
      setSaving(false);
    }
  };

  const title = isBulk
    ? t("items.editModal.titleBulk", { count: items.length })
    : t("items.editModal.titleSingle");
  const mixedNameUntouched = isBulk && initial.nameC.mixed && !dirtyFields.has("name");
  const mixedLocationUntouched = isBulk && initial.locC.mixed && !dirtyFields.has("location_id");
  const mixedStoreUntouched = isBulk && initial.storeC.mixed && !dirtyFields.has("store_id");
  const mixedPriceUntouched = isBulk && initial.priceC.mixed && !dirtyFields.has("price_cents");
  const mixedNotesUntouched = isBulk && initial.notesC.mixed && !dirtyFields.has("notes");
  const mixedMeasurementUntouched = isBulk && initial.measC.mixed && !dirtyFields.has("measurement");
  const isMeasurementEmpty = !itemMeasurement.type && !itemMeasurement.unit && !itemMeasurement.value;

  return (
    <ModalSheet
      onClose={() => {
        if (!saving) onClose();
      }}
      ariaLabel={title}
      maxWidthClassName="max-w-xl"
      testId="item-edit-modal"
      onSubmit={(e) => void handleSubmit(e)}
    >
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold text-slate-900 dark:text-white">
              {title}
            </h2>
            {isBulk && (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t("items.editModal.bulkHint")}
              </p>
            )}
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label={t("items.editModal.closeAria")}
            className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-200"
            >
              {errorMsg}
            </div>
          )}

          {showItemName && (
            <BulkFieldRow
              isBulk={isBulk}
              label={t("items.editModal.itemNameLabel")}
              labelRight={
                !isBulk && itemName !== "" ? (
                  <button
                    type="button"
                    aria-label={t("items.editModal.clearItemNameAria")}
                    onClick={() => {
                      markDirty("name");
                      setItemName("");
                    }}
                    className="text-[11px] font-medium text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400"
                  >
                    {t("common.clear")}
                  </button>
                ) : undefined
              }
              checked={dirtyFields.has("name")}
              onCheckedChange={(c) => setFieldChecked("name", c)}
              checkboxAriaLabel={t("bulk.applyFieldAria", { label: t("items.editModal.itemNameLabel") })}
              hint={
                isBulk && dirtyFields.has("name") && itemName.trim() === "" ? (
                  <span className="block text-[11px] text-amber-700 dark:text-amber-300">
                    {t("bulk.willClear")}
                  </span>
                ) : undefined
              }
            >
              <input
                type="text"
                aria-label={t("items.editModal.editItemNameAria")}
                value={itemName}
                onChange={(e) => {
                  markDirty("name");
                  setItemName(e.target.value);
                }}
                placeholder={
                  mixedNameUntouched
                    ? t("bulk.varies")
                    : t("items.editModal.itemNamePlaceholder")
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:placeholder-slate-500"
              />
            </BulkFieldRow>
          )}

          {variants.length > 0 && (
            <BulkFieldRow
              isBulk={isBulk}
              label={t("items.editModal.variant")}
              checked={dirtyFields.has("variant_id")}
              onCheckedChange={(c) => setFieldChecked("variant_id", c)}
              checkboxAriaLabel={t("bulk.applyFieldAria", { label: t("items.editModal.variant") })}
            >
              <select
                aria-label={t("items.editModal.editVariantAria")}
                value={variantSelection}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === "__varies__") return;
                  markDirty("variant_id");
                  setVariantSelection(val);
                }}
                className={`h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950 ${
                  variantSelection === "__varies__"
                    ? "text-slate-400 dark:text-slate-500"
                    : "text-slate-900 dark:text-white"
                }`}
              >
                {variantSelection === "__varies__" && (
                  <option value="__varies__">{t("bulk.varies")}</option>
                )}
                <option value="" className="text-slate-900 dark:text-white">
                  {t("common.none")}
                </option>
                {variants.map((v) => (
                  <option key={v.id} value={String(v.id)} className="text-slate-900 dark:text-white">
                    {v.name}
                  </option>
                ))}
              </select>
            </BulkFieldRow>
          )}

          <BulkFieldRow
            isBulk={isBulk}
            label={t("items.editModal.location")}
            checked={dirtyFields.has("location_id")}
            onCheckedChange={(c) => setFieldChecked("location_id", c)}
            checkboxAriaLabel={t("bulk.applyFieldAria", { label: t("items.editModal.location") })}
          >
            <HierarchySelect
              items={locations}
              value={locationId}
              onChange={(id) => {
                if (!id) return;
                markDirty("location_id");
                setLocationId(id);
              }}
              placeholder={mixedLocationUntouched ? t("bulk.varies") : t("items.editModal.selectLocation")}
              ariaLabel={t("items.editModal.editLocationAria")}
              onCreate={onCreateLocation}
              createEntityLabel={t("productForm.createLocationLabel")}
              showFreezerOption
            />
          </BulkFieldRow>

          <div className={`grid grid-cols-1 gap-3 ${disableDueDate ? "sm:grid-cols-2" : "sm:grid-cols-3"}`}>
            {(
              [
                {
                  key: "purchased_on_date" as const,
                  label: t("items.editModal.purchasedDate"),
                  value: purchasedOn,
                  setValue: setPurchasedOn,
                  mixed: initial.purchC.mixed,
                },
                {
                  key: "opened_on_date" as const,
                  label: t("items.editModal.openedDate"),
                  value: openedOn,
                  setValue: setOpenedOn,
                  mixed: initial.openC.mixed,
                },
                ...(!disableDueDate
                  ? [
                      {
                        key: "due_on_date" as const,
                        label: t("items.editModal.dueDate"),
                        value: dueOn,
                        setValue: setDueOn,
                        mixed: initial.dueC.mixed,
                      },
                    ]
                  : []),
              ] as const
            ).map((f) => {
              const isChecked = dirtyFields.has(f.key);
              const isMixedUntouched = isBulk && f.mixed && !isChecked;
              const willClear = isBulk && isChecked && f.value === "";
              return (
                <BulkFieldRow
                  key={f.key}
                  isBulk={isBulk}
                  label={f.label}
                  labelRight={
                    !isBulk && f.value !== "" ? (
                      <button
                        type="button"
                        aria-label={t("items.editModal.clearFieldAria", { label: f.label })}
                        onClick={() => {
                          markDirty(f.key);
                          f.setValue("");
                        }}
                        className="text-[11px] font-medium text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400"
                      >
                        {t("common.clear")}
                      </button>
                    ) : undefined
                  }
                  checked={isChecked}
                  onCheckedChange={(c) => setFieldChecked(f.key, c)}
                  checkboxAriaLabel={t("bulk.applyFieldAria", { label: f.label })}
                  hint={
                    isMixedUntouched ? (
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                        {t("bulk.varies")}
                      </span>
                    ) : willClear ? (
                      <span className="block text-[11px] text-amber-700 dark:text-amber-300">
                        {t("bulk.willClear")}
                      </span>
                    ) : undefined
                  }
                >
                  <input
                    type="date"
                    aria-label={f.label}
                    value={f.value}
                    onChange={(e) => {
                      markDirty(f.key);
                      f.setValue(e.target.value);
                    }}
                    className="block h-10 w-full min-w-0 max-w-full appearance-none rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </BulkFieldRow>
              );
            })}
          </div>

          {!isBulk && trackPartialStock && (
            <div className="space-y-1.5 rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/50">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="item-edit-remaining-percent"
                  className="text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  {t("items.editModal.remainingPercent")}
                </label>
                {remainingPercent !== "" && (
                  <button
                    type="button"
                    aria-label={t("items.editModal.clearRemainingPercentAria")}
                    onClick={() => {
                      markDirty("remaining_percent");
                      setRemainingPercent("");
                    }}
                    className="text-[11px] font-medium text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400"
                  >
                    {t("common.clear")}
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <input
                  id="item-edit-remaining-percent"
                  type="range"
                  min={1}
                  max={100}
                  step={1}
                  aria-label={t("items.editModal.remainingPercentAria")}
                  value={remainingPercent !== "" ? Math.max(1, Math.min(100, Number(remainingPercent) || 100)) : 100}
                  onChange={(e) => {
                    markDirty("remaining_percent");
                    setRemainingPercent(e.target.value);
                  }}
                  className="h-1.5 flex-1 cursor-pointer accent-indigo-600"
                />
                <input
                  type="number"
                  min={1}
                  max={100}
                  step={1}
                  placeholder="—"
                  aria-label={t("items.editModal.remainingPercentInputAria")}
                  value={remainingPercent}
                  onChange={(e) => {
                    markDirty("remaining_percent");
                    setRemainingPercent(e.target.value);
                  }}
                  className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
              {!items[0]?.opened_on_date && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {t("items.editModal.remainingPercentAutoOpenHint")}
                </p>
              )}
            </div>
          )}

          {showMeasurement && (
            <BulkFieldRow
              isBulk={isBulk}
              alignTop
              label={
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  {t("items.editModal.itemMeasurement")}
                </span>
              }
              labelRight={
                !isBulk && !isMeasurementEmpty ? (
                  <button
                    type="button"
                    aria-label={t("items.editModal.clearMeasurementAria")}
                    onClick={() => {
                      markDirty("measurement");
                      setItemMeasurement({ ...EMPTY_MEASUREMENT });
                    }}
                    className="text-[11px] font-medium text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400"
                  >
                    {t("common.clear")}
                  </button>
                ) : undefined
              }
              checked={dirtyFields.has("measurement")}
              onCheckedChange={(c) => setFieldChecked("measurement", c)}
              checkboxAriaLabel={t("bulk.applyFieldAria", { label: t("items.editModal.itemMeasurement") })}
              hint={
                mixedMeasurementUntouched ? (
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                    {t("bulk.varies")}
                  </span>
                ) : isBulk && dirtyFields.has("measurement") && isMeasurementEmpty ? (
                  <span className="block text-[11px] text-amber-700 dark:text-amber-300">
                    {t("bulk.willClear")}
                  </span>
                ) : undefined
              }
            >
              <MeasurementFields
                value={itemMeasurement}
                onChange={(next) => {
                  markDirty("measurement");
                  setItemMeasurement(next);
                }}
                label={t("items.editModal.measurementLabel")}
                ariaPrefix={t("items.editModal.measurementAriaPrefix")}
                defaultOpen
              />
            </BulkFieldRow>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <BulkFieldRow
              isBulk={isBulk}
              label={t("items.editModal.store")}
              labelRight={
                !isBulk && storeId != null ? (
                  <button
                    type="button"
                    aria-label={t("items.editModal.clearStoreAria")}
                    onClick={() => {
                      markDirty("store_id");
                      setStoreId(null);
                    }}
                    className="text-[11px] font-medium text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400"
                  >
                    {t("common.clear")}
                  </button>
                ) : undefined
              }
              checked={dirtyFields.has("store_id")}
              onCheckedChange={(c) => setFieldChecked("store_id", c)}
              checkboxAriaLabel={t("bulk.applyFieldAria", { label: t("items.editModal.store") })}
              hint={
                isBulk && dirtyFields.has("store_id") && storeId == null ? (
                  <span className="block text-[11px] text-amber-700 dark:text-amber-300">
                    {t("bulk.willClear")}
                  </span>
                ) : undefined
              }
            >
              <StoreSelect
                ariaLabel={t("items.editModal.editStoreAria")}
                stores={stores}
                value={storeId}
                placeholder={mixedStoreUntouched ? t("bulk.varies") : t("items.editModal.noStore")}
                onChange={(id) => {
                  markDirty("store_id");
                  setStoreId(id);
                }}
                onStoreCreated={onStoreCreated}
                className="h-10 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </BulkFieldRow>

            <BulkFieldRow
              isBulk={isBulk}
              label={
                priceMode === "total"
                  ? t("items.editModal.totalPriceLabel", { currency: currencyCode })
                  : priceMode === "unit"
                    ? t("items.editModal.unitPriceLabel", { currency: currencyCode, unit: unitLabel })
                    : t("items.editModal.itemPriceLabel", { currency: currencyCode })
              }
              labelRight={
                !isBulk && priceInput !== "" ? (
                  <button
                    type="button"
                    aria-label={t("items.editModal.clearPriceAria")}
                    onClick={() => {
                      markDirty("price_cents");
                      setPriceInput("");
                    }}
                    className="text-[11px] font-medium text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400"
                  >
                    {t("common.clear")}
                  </button>
                ) : undefined
              }
              checked={dirtyFields.has("price_cents")}
              onCheckedChange={(c) => setFieldChecked("price_cents", c)}
              checkboxAriaLabel={t("bulk.applyFieldAria", {
                label: t("items.editModal.itemPriceLabel", { currency: currencyCode }),
              })}
              hint={
                <>
                  {derivedUnitMinor !== null && priceMode === "total" && (
                    <span
                      data-testid="edit-derived-unit-price"
                      className="block text-[11px] text-slate-600 dark:text-slate-300"
                    >
                      {t("items.editModal.derivedTotalPrice", {
                        price: formatMinorUnits(derivedUnitMinor, currencyCode),
                        count: items.length,
                      })}
                    </span>
                  )}
                  {derivedUnitMinor !== null &&
                    priceMode === "unit" &&
                    parsedPriceDraft !== null &&
                    parsedPriceDraft !== "invalid" && (
                      <span
                        data-testid="edit-derived-unit-price"
                        className="block text-[11px] text-slate-600 dark:text-slate-300"
                      >
                        {t("items.editModal.derivedUnitPrice", {
                          price: formatMinorUnits(derivedUnitMinor, currencyCode),
                          value: itemMeasurement.value.trim(),
                          unit: unitLabel,
                          unitPrice: formatMinorUnits(parsedPriceDraft, currencyCode),
                        })}
                      </span>
                    )}
                  {isBulk && dirtyFields.has("price_cents") && priceInput.trim() === "" && (
                    <span className="block text-[11px] text-amber-700 dark:text-amber-300">
                      {t("bulk.willClear")}
                    </span>
                  )}
                </>
              }
            >
              <div className="flex items-stretch gap-1.5">
                <input
                  type="text"
                  inputMode="text"
                  aria-label={
                    priceMode === "total"
                      ? t("items.editModal.editTotalPriceAria")
                      : priceMode === "unit"
                        ? t("items.editModal.editUnitPriceAria")
                        : t("items.editModal.editItemPriceAria")
                  }
                  value={priceInput}
                  onChange={(e) => {
                    markDirty("price_cents");
                    setPriceInput(e.target.value);
                  }}
                  onBlur={() => {
                    const resolved = resolvePriceDraftOnBlur(priceInput, currencyCode);
                    if (resolved !== priceInput) {
                      markDirty("price_cents");
                      setPriceInput(resolved);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      const resolved = resolvePriceDraftOnBlur(priceInput, currencyCode);
                      if (resolved !== priceInput) {
                        e.preventDefault();
                        markDirty("price_cents");
                        setPriceInput(resolved);
                      }
                    }
                  }}
                  placeholder={
                    mixedPriceUntouched
                      ? t("bulk.varies")
                      : getCurrencyMinorUnits(currencyCode) === 0
                        ? t("items.editModal.pricePlaceholderZeroMinor")
                        : t("items.editModal.pricePlaceholder")
                  }
                  className="h-10 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
                {(isBulk || unitPriceAvailable) && (
                  <div
                    role="radiogroup"
                    aria-label={t("items.editModal.priceModeAria")}
                    className="inline-flex h-10 shrink-0 items-center rounded-lg border border-slate-300 bg-slate-100 p-1 dark:border-slate-700 dark:bg-slate-900"
                  >
                    {(unitPriceAvailable
                      ? (["each", "total", "unit"] as PriceEntryMode[])
                      : (["each", "total"] as PriceEntryMode[])
                    ).map((mode) => {
                      const selected = priceMode === mode;
                      return (
                        <button
                          key={mode}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          onClick={() => {
                            setPriceMode(mode);
                            if (priceInput.trim() !== "") {
                              markDirty("price_cents");
                            }
                          }}
                          className={`inline-flex h-full items-center rounded-md px-2.5 text-xs font-medium transition-colors ${
                            selected
                              ? "bg-white text-indigo-700 shadow-xs dark:bg-slate-800 dark:text-indigo-300"
                              : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                          }`}
                        >
                          {mode === "each"
                            ? t("items.editModal.priceModeEach")
                            : mode === "total"
                              ? t("items.editModal.priceModeTotal")
                              : t("items.editModal.priceModeUnit")}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </BulkFieldRow>
          </div>

          <BulkFieldRow
            isBulk={isBulk}
            alignTop
            label={t("common.notes")}
            labelRight={
              !isBulk && notes !== "" ? (
                <button
                  type="button"
                  aria-label={t("items.editModal.clearNotesAria")}
                  onClick={() => {
                    markDirty("notes");
                    setNotes("");
                  }}
                  className="text-[11px] font-medium text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400"
                >
                  {t("common.clear")}
                </button>
              ) : undefined
            }
            checked={dirtyFields.has("notes")}
            onCheckedChange={(c) => setFieldChecked("notes", c)}
            checkboxAriaLabel={t("bulk.applyFieldAria", { label: t("common.notes") })}
            hint={
              isBulk && dirtyFields.has("notes") && notes.trim() === "" ? (
                <span className="block text-[11px] text-amber-700 dark:text-amber-300">
                  {t("bulk.willClear")}
                </span>
              ) : undefined
            }
          >
            <textarea
              rows={3}
              aria-label={t("items.editModal.editNotesAria")}
              value={notes}
              onChange={(e) => {
                markDirty("notes");
                setNotes(e.target.value);
              }}
              placeholder={
                mixedNotesUntouched ? t("bulk.varies") : t("items.editModal.notesPlaceholder")
              }
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:placeholder-slate-500"
            />
          </BulkFieldRow>

          {!isBulk && scopedItemFields.length > 0 && (
            <div
              data-testid="item-edit-custom-fields"
              className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800"
            >
              <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {scopedItemFields.some((f) => f.required)
                  ? t("items.editModal.customFields")
                  : t("items.editModal.customFieldsOptional")}
              </div>
              <CustomFieldInputs
                fields={scopedItemFields}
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
                sensitiveSet={items[0]?.sensitive_fields_set}
                sensitiveRevealed={sensitiveRevealed}
                revealingSensitive={revealingSensitive}
                onRevealSensitive={onRevealSensitive ? () => void onRevealSensitive() : undefined}
                ariaPrefix={t("items.editModal.customFieldAriaPrefix")}
              />
            </div>
          )}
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
            disabled={saving || (dirtyFields.size === 0 && (isBulk || cfDirtyKeys.size === 0))}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 dark:hover:bg-indigo-500"
          >
            {saving
              ? t("common.saving")
              : isBulk
                ? t("items.editModal.saveChangesBulk", { count: items.length })
                : t("items.editModal.saveChanges")}
          </button>
        </div>
    </ModalSheet>
  );
};
