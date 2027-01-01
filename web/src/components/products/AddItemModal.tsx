import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import {
  apiFetch,
  CategoryCustomField,
  fetchCategoryFields,
  invalidateInventoryQueries,
  Item,
  Location,
  openPDFForPrint,
  Product,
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
import { computeItemPriceMinorUnits, parsePriceInputToMinorUnits, PriceEntryMode } from "../../utils/currency";
import { computeDefaultDueISO, localTodayISO } from "../../utils/dueDate";
import { HierarchyCreateInput } from "../HierarchySelect";
import {
  EMPTY_MEASUREMENT,
  hasPositiveMeasurement,
  MeasurementDraft,
  measurementFromEntity,
  measurementToPayload,
  measurementToVariantWorkflowPayload,
  productDefaultUnitDraft,
  resolveItemMeasurementDraft,
} from "../MeasurementFields";
import { ModalSheet } from "../ModalBackdrop";
import { PurchaseItemForm } from "../shopping/PurchaseItemForm";

interface AddItemModalProps {
  product: Product;
  variants: Variant[];
  locations: Location[];
  stores: StoreLayout[];
  itemCustomFields?: CategoryCustomField[];
  productCustomFields?: CategoryCustomField[];
  onCreateLocation?: (input: HierarchyCreateInput) => Promise<Location>;
  onStoreCreated?: (store: StoreLayout) => void;
  onClose: () => void;
  onAdded: (result: { count: number; printWarnings?: string[] }) => void;
}

export const AddItemModal: React.FC<AddItemModalProps> = ({
  product,
  variants,
  locations,
  stores,
  itemCustomFields: propItemCustomFields,
  productCustomFields: propProductCustomFields,
  onCreateLocation,
  onStoreCreated,
  onClose,
  onAdded,
}) => {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const printersEnabled = usePrintersEnabled();
  const currencyCode = useCurrencyCode();
  const { data: fetchedCatFields } = useQuery({
    queryKey: ["category-fields", product.category_id],
    queryFn: () => fetchCategoryFields(product.category_id),
    enabled:
      (propItemCustomFields === undefined || propProductCustomFields === undefined) &&
      product.category_id > 0,
  });
  const itemCustomFields = (propItemCustomFields ?? fetchedCatFields?.fields ?? []).filter(
    (f) => f.scope === "item"
  );
  const productCustomFields = (propProductCustomFields ?? fetchedCatFields?.fields ?? []).filter(
    (f) => f.scope === "product"
  );

  const [quantity, setQuantity] = useState(1);
  const [purchasedOn, setPurchasedOn] = useState(() => localTodayISO());
  const [purchaseLocId, setPurchaseLocId] = useState<number>(product.default_location_id || 0);
  const [setAsDefaultLocation, setSetAsDefaultLocation] = useState<boolean>(false);
  const [dueManuallyEdited, setDueManuallyEdited] = useState(false);
  const [dueOn, setDueOn] = useState(() => {
    if (product.disable_due_date) return "";
    const loc = locations.find((l) => l.id === product.default_location_id);
    return computeDefaultDueISO(
      localTodayISO(),
      Boolean(loc?.is_freezer),
      product.default_due_days ?? null,
      product.calculated_due_days ?? null,
      product.default_due_days_on_freeze ?? null
    );
  });
  const [labelPrintMode, setLabelPrintMode] = useState<"none" | "single" | "per_item">(product.label_print_mode);
  const [storeId, setStoreId] = useState<number | null>(null);
  const [itemPriceInput, setItemPriceInput] = useState("");
  const [priceMode, setPriceMode] = useState<PriceEntryMode>(
    product.use_item_measurements ? "unit" : "each"
  );
  const [itemMeasurement, setItemMeasurement] = useState<MeasurementDraft>(() =>
    product.use_item_measurements ? measurementFromEntity(product) : EMPTY_MEASUREMENT
  );
  const [itemName, setItemName] = useState("");
  const [notes, setNotes] = useState("");
  const [customFieldDraft, setCustomFieldDraft] = useState<CustomFieldDraftMap>({});
  const [variantCustomFieldDraft, setVariantCustomFieldDraft] = useState<CustomFieldDraftMap>({});

  const [variantId, setVariantId] = useState<number | null>(null);
  const [showVariantSection, setShowVariantSection] = useState(false);
  const [variantName, setVariantName] = useState("");
  const [primaryBarcode, setPrimaryBarcode] = useState("");
  const [primaryBarcodeQty, setPrimaryBarcodeQty] = useState(1);
  const [secondBarcode, setSecondBarcode] = useState("");
  const [secondBarcodeQty, setSecondBarcodeQty] = useState(1);
  const [variantMeasurement, setVariantMeasurement] = useState<MeasurementDraft>(() =>
    product.use_item_measurements ? productDefaultUnitDraft(product) : EMPTY_MEASUREMENT
  );

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const userEditedItemMeasRef = useRef(false);
  const userEditedVarMeasRef = useRef(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        if (!submitting) {
          onClose();
        }
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [submitting, onClose]);

  useEffect(() => {
    if (dueManuallyEdited || product.disable_due_date) return;
    const loc = locations.find((l) => l.id === purchaseLocId);
    setDueOn(
      computeDefaultDueISO(
        purchasedOn || localTodayISO(),
        Boolean(loc?.is_freezer),
        product.default_due_days ?? null,
        product.calculated_due_days ?? null,
        product.default_due_days_on_freeze ?? null
      )
    );
  }, [
    dueManuallyEdited,
    purchasedOn,
    purchaseLocId,
    locations,
    product.disable_due_date,
    product.default_due_days,
    product.calculated_due_days,
    product.default_due_days_on_freeze,
  ]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg(null);

    if (!purchaseLocId) {
      setErrorMsg(t("items.addModal.selectLocationError"));
      return;
    }

    const parsedPriceInput = parsePriceInputToMinorUnits(itemPriceInput, currencyCode);
    if (parsedPriceInput === "invalid") {
      setErrorMsg(
        priceMode === "total"
          ? t("items.addModal.invalidTotalPrice")
          : priceMode === "unit"
            ? t("items.addModal.invalidUnitPrice")
            : t("items.addModal.invalidItemPrice")
      );
      return;
    }
    const measurementValue = (() => {
      if (!itemMeasurement.type || !itemMeasurement.unit) return null;
      const n = Number(itemMeasurement.value);
      return itemMeasurement.value.trim() !== "" && Number.isFinite(n) && n > 0 ? n : null;
    })();
    if (
      priceMode === "unit" &&
      parsedPriceInput !== null &&
      measurementValue == null
    ) {
      setErrorMsg(t("items.addModal.invalidUnitMeasurement"));
      return;
    }
    const parsedPrice = computeItemPriceMinorUnits(
      parsedPriceInput,
      priceMode,
      quantity,
      measurementValue
    );
    const itemMeasurementPayload =
      itemMeasurement.type && itemMeasurement.unit
        ? measurementToPayload(itemMeasurement)
        : measurementToPayload(EMPTY_MEASUREMENT);

    const itemReqErr = validateRequiredCustomFieldsDraft(itemCustomFields, customFieldDraft);
    if (itemReqErr) {
      setErrorMsg(itemReqErr);
      return;
    }

    const cfSerialized = serializeCustomFieldsDraft(itemCustomFields, customFieldDraft);
    if (cfSerialized.error) {
      setErrorMsg(cfSerialized.error);
      return;
    }
    const cfPayload: Record<string, string | number | boolean> = {};
    for (const [k, v] of Object.entries(cfSerialized.payload)) {
      if (v !== null) cfPayload[k] = v;
    }

    const isCreatingVariant =
      variantId == null &&
      (Boolean(variantName.trim()) ||
        Boolean(primaryBarcode.trim()) ||
        Boolean(secondBarcode.trim()) ||
        hasPositiveMeasurement(variantMeasurement) ||
        Object.values(variantCustomFieldDraft).some((v) => v !== ""));
    if (isCreatingVariant && productCustomFields.length > 0) {
      const varReqErr = validateRequiredCustomFieldsDraft(
        productCustomFields,
        variantCustomFieldDraft,
        {
          inheritedValues: product.custom_fields,
          inheritedSensitiveSet: product.sensitive_fields_set,
        }
      );
      if (varReqErr) {
        setErrorMsg(varReqErr);
        return;
      }
    }

    const variantCFPayload: Record<string, string | number | boolean> = {};
    if (variantId == null && productCustomFields.length > 0) {
      const vcfSer = serializeCustomFieldsDraft(productCustomFields, variantCustomFieldDraft);
      if (vcfSer.error) {
        setErrorMsg(vcfSer.error);
        return;
      }
      for (const [k, v] of Object.entries(vcfSer.payload)) {
        if (v !== null) variantCFPayload[k] = v;
      }
    }

    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        product_id: product.id,
        variant_id: variantId,
        variant_name: variantName.trim() || undefined,
        ...(variantId == null ? measurementToVariantWorkflowPayload(variantMeasurement) : {}),
        ...(variantId == null && Object.keys(variantCFPayload).length > 0
          ? { variant_custom_fields: variantCFPayload }
          : {}),
        barcode: primaryBarcode.trim() || undefined,
        barcode_quantity: primaryBarcodeQty,
        second_barcode: secondBarcode.trim() || undefined,
        second_barcode_quantity: secondBarcodeQty,
        ...(storeId != null ? { store_id: storeId } : {}),
        ...(parsedPrice != null ? { price_cents: parsedPrice } : {}),
        ...itemMeasurementPayload,
        location_id: purchaseLocId,
        ...(setAsDefaultLocation && purchaseLocId !== product.default_location_id
          ? { set_as_default_location: true }
          : {}),
        purchased_on_date: purchasedOn || undefined,
        ...(product.disable_due_date ? {} : { due_on_date: dueOn || undefined }),
        quantity,
        name: itemName.trim() || undefined,
        notes: notes.trim() || undefined,
        ...(Object.keys(cfPayload).length > 0 ? { custom_fields: cfPayload } : {}),
        label_print_mode: labelPrintMode,
      };

      const res = await apiFetch<{ product: Product; items: Item[]; print_warnings?: string[]; pdf_urls?: string[] }>(
        "/api/workflows/purchase",
        {
          method: "POST",
          body: JSON.stringify(payload),
        }
      );

      for (const pdfUrl of res.pdf_urls || []) {
        await openPDFForPrint(pdfUrl);
      }

      invalidateInventoryQueries(qc);
      onAdded({ count: res.items?.length ?? quantity, printWarnings: res.print_warnings });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("items.addModal.failed"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalSheet
      onClose={() => {
        if (!submitting) onClose();
      }}
      ariaLabel={t("items.addModal.ariaLabel", { name: product.name })}
      testId="add-item-modal"
    >
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <h2 className="truncate text-base font-semibold text-slate-900 dark:text-white">
            {t("items.addModal.title")}
          </h2>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label={t("items.addModal.closeAria")}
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

          <PurchaseItemForm
            formId="add-item-modal-form"
            hideSubmit
            heading={product.name}
            destination="immediate"
            creatingNew={false}
            onSubmit={(e) => void handleSubmit(e)}
            printersEnabled={printersEnabled}
            categories={[]}
            locations={locations}
            onCreateLocation={onCreateLocation}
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
            disableDueDate={Boolean(product.disable_due_date)}
            labelPrintMode={labelPrintMode}
            onLabelPrintModeChange={setLabelPrintMode}
            goingToFreezer={false}
            onGoingToFreezerChange={() => {}}
            purchaseLocId={purchaseLocId}
            onPurchaseLocIdChange={(id) => {
              setPurchaseLocId(id);
              if (!id || id === product.default_location_id) {
                setSetAsDefaultLocation(false);
              }
            }}
            defaultLocationId={product.default_location_id}
            productName={product.name}
            setAsDefaultLocation={setAsDefaultLocation}
            onSetAsDefaultLocationChange={setSetAsDefaultLocation}
            stores={stores}
            storeId={storeId}
            onStoreIdChange={setStoreId}
            onStoreCreated={onStoreCreated}
            itemPriceInput={itemPriceInput}
            onItemPriceInputChange={setItemPriceInput}
            priceMode={priceMode}
            onPriceModeChange={setPriceMode}
            currencyCode={currencyCode}
            useItemMeasurements={Boolean(product.use_item_measurements)}
            itemMeasurement={itemMeasurement}
            onItemMeasurementChange={(next) => {
              userEditedItemMeasRef.current = true;
              setItemMeasurement(next);
            }}
            notes={notes}
            onNotesChange={setNotes}
            showItemName={Boolean(product.use_item_names)}
            itemName={itemName}
            onItemNameChange={setItemName}
            itemCustomFields={itemCustomFields}
            itemCustomFieldValues={customFieldDraft}
            onItemCustomFieldChange={(key, value) =>
              setCustomFieldDraft((prev) => ({ ...prev, [key]: value }))
            }
            productCustomFields={productCustomFields}
            variantCustomFieldValues={variantCustomFieldDraft}
            onVariantCustomFieldChange={(key, value) =>
              setVariantCustomFieldDraft((prev) => ({ ...prev, [key]: value }))
            }
            inheritedProductCustomFields={product.custom_fields}
            inheritedProductSensitiveFieldsSet={product.sensitive_fields_set}
            variants={variants}
            variantId={variantId}
            onVariantIdChange={(id) => {
              setVariantId(id);
              if (id != null) {
                setVariantName("");
                setVariantCustomFieldDraft({});
              } else if (!userEditedVarMeasRef.current) {
                setVariantMeasurement(
                  product.use_item_measurements ? productDefaultUnitDraft(product) : EMPTY_MEASUREMENT
                );
              }
              if (product.use_item_measurements && !userEditedItemMeasRef.current) {
                const match = id != null ? variants.find((v) => v.id === id) ?? null : null;
                setItemMeasurement(resolveItemMeasurementDraft(product, match));
              }
            }}
            showVariantSelectorInline={true}
            showVariantSection={showVariantSection}
            onToggleVariantSection={() => setShowVariantSection((v) => !v)}
            variantName={variantName}
            onVariantNameChange={setVariantName}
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
                product.use_item_measurements &&
                variantId == null &&
                !userEditedItemMeasRef.current
              ) {
                setItemMeasurement(
                  hasPositiveMeasurement(next) ? next : measurementFromEntity(product)
                );
              }
            }}
            submitLabel={submitting ? t("items.addModal.adding") : t("items.addModal.submit", { count: quantity })}
            submitDisabled={submitting || !purchaseLocId}
          />
        </div>

        <div
          data-testid="add-item-modal-footer"
          className="shrink-0 border-t border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-950"
        >
          <button
            type="submit"
            form="add-item-modal-form"
            disabled={submitting || !purchaseLocId}
            className="w-full rounded-lg bg-indigo-600 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-indigo-500"
          >
            {submitting ? t("items.addModal.adding") : t("items.addModal.submit", { count: quantity })}
          </button>
        </div>
    </ModalSheet>
  );
};
