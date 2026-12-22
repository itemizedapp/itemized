import React, { useEffect, useMemo, useState } from "react";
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
import { HierarchyCreateInput, HierarchySelect } from "../HierarchySelect";
import {
  EMPTY_MEASUREMENT,
  MeasurementDraft,
  MeasurementFields,
  measurementFromEntity,
  measurementToPayload,
} from "../MeasurementFields";
import { ModalBackdrop } from "../ModalBackdrop";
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
  | "measurement";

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
  const [itemMeasurement, setItemMeasurement] = useState<MeasurementDraft>(() => {
    if (initial.measC.mixed) return { ...EMPTY_MEASUREMENT };
    if (initial.measDraft.type && initial.measDraft.unit) return initial.measDraft;
    if (useItemMeasurements && defaultMeasurement?.type && defaultMeasurement.unit) {
      return { ...defaultMeasurement, value: "" };
    }
    return { ...EMPTY_MEASUREMENT };
  });
  const [itemName, setItemName] = useState<string>(() =>
    initial.nameC.mixed ? "" : initial.nameC.value
  );
  const [variantId, setVariantId] = useState<number | null>(() =>
    initial.varC.mixed ? null : initial.varC.value
  );
  const [locationId, setLocationId] = useState<number | null>(() =>
    initial.locC.mixed ? null : initial.locC.value
  );
  const [purchasedOn, setPurchasedOn] = useState<string>(() =>
    initial.purchC.mixed ? "" : initial.purchC.value
  );
  const [openedOn, setOpenedOn] = useState<string>(() =>
    initial.openC.mixed ? "" : initial.openC.value
  );
  const [dueOn, setDueOn] = useState<string>(() =>
    initial.dueC.mixed ? "" : initial.dueC.value
  );
  const [storeId, setStoreId] = useState<number | null>(() =>
    initial.storeC.mixed ? null : initial.storeC.value
  );
  const [priceInput, setPriceInput] = useState<string>(() =>
    initial.priceC.mixed ? "" : minorUnitsToInputString(initial.priceC.value, currencyCode)
  );
  const [priceMode, setPriceMode] = useState<PriceEntryMode>("each");
  const [notes, setNotes] = useState<string>(() =>
    initial.notesC.mixed ? "" : initial.notesC.value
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
    : "unit";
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
      fields.variant_id = variantId;
    }
    if (dirtyFields.has("location_id")) {
      if (!locationId) {
        setErrorMsg("Please select a location.");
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
            ? "Enter a valid non-negative total price."
            : priceMode === "unit"
              ? "Enter a valid non-negative unit price."
              : "Enter a valid non-negative item price."
        );
        return;
      }
      if (priceMode === "unit" && parsed !== null && measurementNumericValue == null) {
        setErrorMsg("Enter a positive measurement value for Unit price.");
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
      setErrorMsg(err instanceof Error ? err.message : "Failed to save item changes");
    } finally {
      setSaving(false);
    }
  };

  const title = isBulk ? `Edit ${items.length} Items` : "Edit Item";
  const mixedNameUntouched = initial.nameC.mixed && !dirtyFields.has("name");
  const mixedVariantUntouched = initial.varC.mixed && !dirtyFields.has("variant_id");
  const mixedLocationUntouched = initial.locC.mixed && !dirtyFields.has("location_id");
  const mixedStoreUntouched = initial.storeC.mixed && !dirtyFields.has("store_id");
  const mixedPriceUntouched = initial.priceC.mixed && !dirtyFields.has("price_cents");
  const mixedNotesUntouched = initial.notesC.mixed && !dirtyFields.has("notes");
  const mixedMeasurementUntouched = initial.measC.mixed && !dirtyFields.has("measurement");

  return (
    <ModalBackdrop
      onClose={() => {
        if (!saving) onClose();
      }}
      ariaLabel={title}
      className="flex items-end justify-center sm:items-center"
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        data-testid="item-edit-modal"
        className="flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950 sm:rounded-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold text-slate-900 dark:text-white">
              {title}
            </h2>
            {isBulk && (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Only fields you change or clear will be updated across selected items.
              </p>
            )}
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Close edit item modal"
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
            <div className="block text-xs text-slate-600 dark:text-slate-400">
              <div className="mb-1 flex items-center justify-between gap-1">
                <span>Item Name (Optional)</span>
                {(itemName !== "" || mixedNameUntouched) && (
                  <button
                    type="button"
                    aria-label="Clear Item Name"
                    onClick={() => {
                      markDirty("name");
                      setItemName("");
                    }}
                    className="text-[11px] font-medium text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400"
                  >
                    Clear
                  </button>
                )}
              </div>
              <input
                type="text"
                aria-label="Edit item name"
                value={itemName}
                onChange={(e) => {
                  markDirty("name");
                  setItemName(e.target.value);
                }}
                placeholder={
                  mixedNameUntouched
                    ? "Multiple values (unchanged)"
                    : "e.g. Chicken Tortilla Soup (optional)"
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:placeholder-slate-500"
              />
              {dirtyFields.has("name") && itemName.trim() === "" && initial.nameC.mixed && (
                <span className="mt-0.5 block text-[11px] text-amber-700 dark:text-amber-300">
                  Will be cleared
                </span>
              )}
            </div>
          )}

          {variants.length > 0 && (
            <label className="block text-xs text-slate-600 dark:text-slate-400">
              Variant
              <select
                aria-label="Edit variant"
                value={
                  mixedVariantUntouched
                    ? "__mixed__"
                    : variantId != null
                      ? String(variantId)
                      : ""
                }
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === "__mixed__") return;
                  markDirty("variant_id");
                  setVariantId(val ? Number(val) : null);
                }}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                {mixedVariantUntouched && (
                  <option value="__mixed__">Multiple values (unchanged)</option>
                )}
                <option value="">None</option>
                {variants.map((v) => (
                  <option key={v.id} value={String(v.id)}>
                    {v.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <div className="block text-xs text-slate-600 dark:text-slate-400">
            <div className="mb-1">Location</div>
            <HierarchySelect
              items={locations}
              value={locationId}
              onChange={(id) => {
                if (!id) return;
                markDirty("location_id");
                setLocationId(id);
              }}
              placeholder={mixedLocationUntouched ? "Multiple values (unchanged)" : "Select location"}
              ariaLabel="Edit location"
              onCreate={onCreateLocation}
              createEntityLabel="location"
              showFreezerOption
            />
          </div>

          <div className={`grid grid-cols-1 gap-3 ${disableDueDate ? "sm:grid-cols-2" : "sm:grid-cols-3"}`}>
            {(
              [
                {
                  key: "purchased_on_date" as const,
                  label: "Purchased Date",
                  value: purchasedOn,
                  setValue: setPurchasedOn,
                  mixed: initial.purchC.mixed,
                },
                {
                  key: "opened_on_date" as const,
                  label: "Opened Date",
                  value: openedOn,
                  setValue: setOpenedOn,
                  mixed: initial.openC.mixed,
                },
                ...(!disableDueDate
                  ? [
                      {
                        key: "due_on_date" as const,
                        label: "Due Date",
                        value: dueOn,
                        setValue: setDueOn,
                        mixed: initial.dueC.mixed,
                      },
                    ]
                  : []),
              ] as const
            ).map((f) => {
              const isDirty = dirtyFields.has(f.key);
              const isMixedUntouched = f.mixed && !isDirty;
              const isCleared = isDirty && f.value === "";
              return (
                <div key={f.key} className="block min-w-0 text-xs text-slate-600 dark:text-slate-400">
                  <div className="mb-1 flex items-center justify-between gap-1">
                    <span>{f.label}</span>
                    {(f.value !== "" || isMixedUntouched) && (
                      <button
                        type="button"
                        aria-label={`Clear ${f.label}`}
                        onClick={() => {
                          markDirty(f.key);
                          f.setValue("");
                        }}
                        className="text-[11px] font-medium text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400"
                      >
                        Clear
                      </button>
                    )}
                  </div>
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
                  {isMixedUntouched && (
                    <span className="mt-0.5 block text-[11px] text-slate-500 dark:text-slate-400">
                      Multiple values (unchanged)
                    </span>
                  )}
                  {isCleared && f.mixed && (
                    <span className="mt-0.5 block text-[11px] text-amber-700 dark:text-amber-300">
                      Will be cleared
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {showMeasurement && (
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Item Measurement
                </span>
                {(itemMeasurement.type ||
                  itemMeasurement.unit ||
                  itemMeasurement.value ||
                  mixedMeasurementUntouched) && (
                  <button
                    type="button"
                    aria-label="Clear Measurement"
                    onClick={() => {
                      markDirty("measurement");
                      setItemMeasurement({ ...EMPTY_MEASUREMENT });
                    }}
                    className="text-[11px] font-medium text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400"
                  >
                    Clear
                  </button>
                )}
              </div>
              {mixedMeasurementUntouched && (
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                  Multiple values (unchanged)
                </span>
              )}
              <MeasurementFields
                value={itemMeasurement}
                onChange={(next) => {
                  markDirty("measurement");
                  setItemMeasurement(next);
                }}
                label="Measurement (Optional)"
                ariaPrefix="Item measurement"
                defaultOpen
              />
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="block min-w-0 text-xs text-slate-600 dark:text-slate-400">
              <div className="mb-1 flex items-center justify-between gap-1">
                <span>Store</span>
                {(storeId != null || mixedStoreUntouched) && (
                  <button
                    type="button"
                    aria-label="Clear Store"
                    onClick={() => {
                      markDirty("store_id");
                      setStoreId(null);
                    }}
                    className="text-[11px] font-medium text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400"
                  >
                    Clear
                  </button>
                )}
              </div>
              <StoreSelect
                ariaLabel="Edit store"
                stores={stores}
                value={storeId}
                placeholder={mixedStoreUntouched ? "Multiple values (unchanged)" : "No store"}
                onChange={(id) => {
                  markDirty("store_id");
                  setStoreId(id);
                }}
                onStoreCreated={onStoreCreated}
                className="h-10 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              {dirtyFields.has("store_id") && storeId == null && initial.storeC.mixed && (
                <span className="mt-0.5 block text-[11px] text-amber-700 dark:text-amber-300">
                  Will be cleared
                </span>
              )}
            </div>

            <div className="block min-w-0 text-xs text-slate-600 dark:text-slate-400">
              <div className="mb-1 flex items-center justify-between gap-1">
                <span>
                  {priceMode === "total"
                    ? `Total Price (${currencyCode})`
                    : priceMode === "unit"
                      ? `Unit Price (${currencyCode} / ${unitLabel})`
                      : `Item Price (${currencyCode})`}
                </span>
                {(priceInput !== "" || mixedPriceUntouched) && (
                  <button
                    type="button"
                    aria-label="Clear Price"
                    onClick={() => {
                      markDirty("price_cents");
                      setPriceInput("");
                    }}
                    className="text-[11px] font-medium text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400"
                  >
                    Clear
                  </button>
                )}
              </div>
              <div className="flex items-stretch gap-1.5">
                <input
                  type="text"
                  inputMode="text"
                  aria-label={
                    priceMode === "total"
                      ? "Edit total price"
                      : priceMode === "unit"
                        ? "Edit unit price"
                        : "Edit item price"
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
                      ? "Multiple values (unchanged)"
                      : getCurrencyMinorUnits(currencyCode) === 0
                        ? "e.g. 500 or 1000/2"
                        : "e.g. 4.99 or 9.99/3"
                  }
                  className="h-10 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
                {(isBulk || unitPriceAvailable) && (
                  <div
                    role="radiogroup"
                    aria-label="Price entry mode"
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
                          onClick={() => setPriceMode(mode)}
                          className={`inline-flex h-full items-center rounded-md px-2.5 text-xs font-medium transition-colors ${
                            selected
                              ? "bg-white text-indigo-700 shadow-xs dark:bg-slate-800 dark:text-indigo-300"
                              : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                          }`}
                        >
                          {mode === "each" ? "Each" : mode === "total" ? "Total" : "Unit"}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              {derivedUnitMinor !== null && priceMode === "total" && (
                <span
                  data-testid="edit-derived-unit-price"
                  className="mt-1 block text-[11px] text-slate-600 dark:text-slate-300"
                >
                  {`= ${formatMinorUnits(derivedUnitMinor, currencyCode)} each (÷ ${items.length})`}
                </span>
              )}
              {derivedUnitMinor !== null &&
                priceMode === "unit" &&
                parsedPriceDraft !== null &&
                parsedPriceDraft !== "invalid" && (
                  <span
                    data-testid="edit-derived-unit-price"
                    className="mt-1 block text-[11px] text-slate-600 dark:text-slate-300"
                  >
                    {`= ${formatMinorUnits(derivedUnitMinor, currencyCode)} item (${itemMeasurement.value.trim()} ${unitLabel} @ ${formatMinorUnits(parsedPriceDraft, currencyCode)} / ${unitLabel})`}
                  </span>
                )}
              {dirtyFields.has("price_cents") && priceInput === "" && initial.priceC.mixed && (
                <span className="mt-0.5 block text-[11px] text-amber-700 dark:text-amber-300">
                  Will be cleared
                </span>
              )}
            </div>
          </div>

          <div className="block text-xs text-slate-600 dark:text-slate-400">
            <div className="mb-1 flex items-center justify-between gap-1">
              <span>Notes</span>
              {(notes !== "" || mixedNotesUntouched) && (
                <button
                  type="button"
                  aria-label="Clear Notes"
                  onClick={() => {
                    markDirty("notes");
                    setNotes("");
                  }}
                  className="text-[11px] font-medium text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400"
                >
                  Clear
                </button>
              )}
            </div>
            <textarea
              rows={3}
              aria-label="Edit notes"
              value={notes}
              onChange={(e) => {
                markDirty("notes");
                setNotes(e.target.value);
              }}
              placeholder={
                mixedNotesUntouched
                  ? "Multiple values (unchanged)"
                  : "Optional notes for this item..."
              }
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:placeholder-slate-500"
            />
            {dirtyFields.has("notes") && notes.trim() === "" && initial.notesC.mixed && (
              <span className="mt-0.5 block text-[11px] text-amber-700 dark:text-amber-300">
                Will be cleared
              </span>
            )}
          </div>

          {!isBulk && scopedItemFields.length > 0 && (
            <div
              data-testid="item-edit-custom-fields"
              className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800"
            >
              <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {scopedItemFields.some((f) => f.required)
                  ? "Custom Fields"
                  : "Custom Fields (Optional)"}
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
                ariaPrefix="Edit custom field"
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
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || (dirtyFields.size === 0 && (isBulk || cfDirtyKeys.size === 0))}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 dark:hover:bg-indigo-500"
          >
            {saving ? "Saving..." : isBulk ? `Save Changes (${items.length})` : "Save Changes"}
          </button>
        </div>
      </form>
    </ModalBackdrop>
  );
};
