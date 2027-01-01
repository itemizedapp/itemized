import React from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, ChevronRight, Plus, ScanBarcode, Snowflake } from "lucide-react";
import { Category, CategoryCustomField, CustomFieldsMap, Location, Product, ShoppingPriceHint, StoreLayout, Variant } from "../../api";
import { CustomFieldDraftMap, CustomFieldInputs } from "../CustomFieldsInputs";
import {
  computeItemPriceMinorUnits,
  formatMinorUnits,
  formatUnitLabel,
  getCurrencyMinorUnits,
  parsePriceInputToMinorUnits,
  PriceEntryMode,
  resolvePriceDraftOnBlur,
} from "../../utils/currency";
import { HierarchyCreateInput, HierarchySelect } from "../HierarchySelect";
import { EMPTY_MEASUREMENT, hasPositiveMeasurement, MeasurementDraft, MeasurementFields } from "../MeasurementFields";
import { NumberInput, OptionalNumberInput } from "../NumberInput";
import { StoreSelect } from "./StoreSelect";

export type PurchaseDestination = "cart" | "immediate";

export interface PurchaseItemFormProps {
  heading: string;
  headerRight?: React.ReactNode;
  destination: PurchaseDestination;
  creatingNew: boolean;
  onSubmit: (e: React.FormEvent) => void;
  printersEnabled: boolean;
  categories: Category[];
  locations: Location[];
  onCreateCategory?: (input: HierarchyCreateInput) => Promise<Category>;
  onCreateLocation?: (input: HierarchyCreateInput) => Promise<Location>;

  // New product fields
  newProdName: string;
  onNewProdNameChange: (name: string) => void;
  liveSimilarProducts?: Product[];
  onPickSimilarProduct?: (product: Product) => void;
  newProdCatId: number;
  onNewProdCatIdChange: (id: number) => void;
  newProdLocId: number;
  onNewProdLocIdChange: (id: number) => void;
  newProdDueDays: string;
  onNewProdDueDaysChange: (days: string) => void;
  newProdUseAvg: boolean;
  onNewProdUseAvgChange: (useAvg: boolean) => void;
  newProdTrackDueDates?: boolean;
  onNewProdTrackDueDatesChange?: (checked: boolean) => void;
  newProdDueMode?: "rolling" | "fixed" | "manual";
  onNewProdDueModeChange?: (mode: "rolling" | "fixed" | "manual") => void;
  newProdMinStock?: string;
  onNewProdMinStockChange?: (val: string) => void;
  newProdTrackPartialStock?: boolean;
  onNewProdTrackPartialStockChange?: (checked: boolean) => void;
  newProdReplenishLeadDays?: string;
  onNewProdReplenishLeadDaysChange?: (val: string) => void;
  newProdMeasurement: MeasurementDraft;
  onNewProdMeasurementChange: (next: MeasurementDraft) => void;
  newProdUseItemMeasurements?: boolean;
  onNewProdUseItemMeasurementsChange?: (checked: boolean) => void;

  // Per-item variable measurement (optional)
  useItemMeasurements?: boolean;
  itemMeasurement?: MeasurementDraft;
  onItemMeasurementChange?: (next: MeasurementDraft) => void;

  // Core shared fields
  quantity: number;
  onQuantityChange: (qty: number) => void;
  purchasedOn: string;
  onPurchasedOnChange: (date: string) => void;
  dueOn: string;
  onDueOnChange: (date: string) => void;
  disableDueDate?: boolean;
  labelPrintMode: "none" | "single" | "per_item";
  onLabelPrintModeChange: (mode: "none" | "single" | "per_item") => void;

  // Placement slot
  goingToFreezer: boolean;
  onGoingToFreezerChange: (checked: boolean) => void;
  defaultDueDaysOnFreeze?: number | null;
  purchaseLocId: number;
  onPurchaseLocIdChange: (id: number) => void;
  defaultLocationId?: number | null;
  productName?: string;
  setAsDefaultLocation?: boolean;
  onSetAsDefaultLocationChange?: (checked: boolean) => void;

  // Store & Item Price (optional)
  stores?: StoreLayout[];
  storeId?: number | null;
  onStoreIdChange?: (id: number | null) => void;
  onStoreCreated?: (store: StoreLayout) => void;
  itemPriceInput?: string;
  onItemPriceInputChange?: (val: string) => void;
  priceMode?: PriceEntryMode;
  onPriceModeChange?: (mode: PriceEntryMode) => void;
  currencyCode?: string;
  priceError?: string | null;
  priceHint?: ShoppingPriceHint | null;

  // Notes & optional per-item name
  notes: string;
  onNotesChange: (notes: string) => void;
  showItemName?: boolean;
  itemName?: string;
  onItemNameChange?: (name: string) => void;
  itemNameInputRef?: React.RefObject<HTMLInputElement | null>;

  // Item-scoped custom fields (optional)
  itemCustomFields?: CategoryCustomField[];
  itemCustomFieldValues?: CustomFieldDraftMap;
  onItemCustomFieldChange?: (key: string, value: string) => void;

  // Product-scoped custom fields (optional; shown when creating a new product or attaching a new variant)
  productCustomFields?: CategoryCustomField[];
  newProdCustomFieldValues?: CustomFieldDraftMap;
  onNewProdCustomFieldChange?: (key: string, value: string) => void;
  variantCustomFieldValues?: CustomFieldDraftMap;
  onVariantCustomFieldChange?: (key: string, value: string) => void;
  inheritedProductCustomFields?: CustomFieldsMap;
  inheritedProductSensitiveFieldsSet?: string[];

  // Variant & Barcode Details
  variants?: Variant[];
  variantId: number | null;
  onVariantIdChange?: (id: number | null) => void;
  showVariantSelectorInline?: boolean;
  showVariantSection: boolean;
  onToggleVariantSection: () => void;
  variantName: string;
  onVariantNameChange: (name: string) => void;
  primaryBarcode: string;
  onPrimaryBarcodeChange: (val: string) => void;
  primaryBarcodeQty: number;
  onPrimaryBarcodeQtyChange: (qty: number) => void;
  secondBarcode: string;
  onSecondBarcodeChange: (val: string) => void;
  secondBarcodeQty: number;
  onSecondBarcodeQtyChange: (qty: number) => void;
  variantMeasurement: MeasurementDraft;
  onVariantMeasurementChange: (next: MeasurementDraft) => void;
  scanTarget?: null | "primary_barcode" | "second_barcode";
  onToggleScanTarget?: (target: "primary_barcode" | "second_barcode" | null) => void;

  // Submit / footer
  formId?: string;
  hideSubmit?: boolean;
  submitLabel: string;
  submitDisabled?: boolean;
  submitTone?: "indigo" | "emerald";
  footer?: React.ReactNode;
}

export const PurchaseItemForm: React.FC<PurchaseItemFormProps> = ({
  heading,
  headerRight,
  destination,
  creatingNew,
  onSubmit,
  printersEnabled,
  categories,
  locations,
  onCreateCategory,
  onCreateLocation,
  newProdName,
  onNewProdNameChange,
  liveSimilarProducts = [],
  onPickSimilarProduct,
  newProdCatId,
  onNewProdCatIdChange,
  newProdLocId,
  onNewProdLocIdChange,
  newProdDueDays,
  onNewProdDueDaysChange,
  newProdUseAvg,
  onNewProdUseAvgChange,
  newProdTrackDueDates,
  onNewProdTrackDueDatesChange,
  newProdDueMode,
  onNewProdDueModeChange,
  newProdMinStock,
  onNewProdMinStockChange,
  newProdTrackPartialStock,
  onNewProdTrackPartialStockChange,
  newProdReplenishLeadDays,
  onNewProdReplenishLeadDaysChange,
  newProdMeasurement,
  onNewProdMeasurementChange,
  newProdUseItemMeasurements,
  onNewProdUseItemMeasurementsChange,
  useItemMeasurements = false,
  itemMeasurement,
  onItemMeasurementChange,
  quantity,
  onQuantityChange,
  purchasedOn,
  onPurchasedOnChange,
  dueOn,
  onDueOnChange,
  disableDueDate = false,
  labelPrintMode,
  onLabelPrintModeChange,
  goingToFreezer,
  onGoingToFreezerChange,
  defaultDueDaysOnFreeze,
  purchaseLocId,
  onPurchaseLocIdChange,
  defaultLocationId = null,
  productName = "",
  setAsDefaultLocation = false,
  onSetAsDefaultLocationChange,
  stores = [],
  storeId = null,
  onStoreIdChange,
  onStoreCreated,
  itemPriceInput = "",
  onItemPriceInputChange,
  priceMode: priceModeProp,
  onPriceModeChange,
  currencyCode = "USD",
  priceError,
  priceHint,
  notes,
  onNotesChange,
  showItemName = false,
  itemName = "",
  onItemNameChange,
  itemNameInputRef,
  itemCustomFields = [],
  itemCustomFieldValues = {},
  onItemCustomFieldChange,
  productCustomFields = [],
  newProdCustomFieldValues = {},
  onNewProdCustomFieldChange,
  variantCustomFieldValues = {},
  onVariantCustomFieldChange,
  inheritedProductCustomFields,
  inheritedProductSensitiveFieldsSet,
  variants = [],
  variantId,
  onVariantIdChange,
  showVariantSelectorInline = false,
  showVariantSection,
  onToggleVariantSection,
  variantName,
  onVariantNameChange,
  primaryBarcode,
  onPrimaryBarcodeChange,
  primaryBarcodeQty,
  onPrimaryBarcodeQtyChange,
  secondBarcode,
  onSecondBarcodeChange,
  secondBarcodeQty,
  onSecondBarcodeQtyChange,
  variantMeasurement,
  onVariantMeasurementChange,
  scanTarget = null,
  onToggleScanTarget,
  formId,
  hideSubmit = false,
  submitLabel,
  submitDisabled = false,
  submitTone = "indigo",
  footer,
}) => {
  const { t } = useTranslation();
  const [localNewProdUseItemMeasurements, setLocalNewProdUseItemMeasurements] = React.useState(false);
  const [localNewProdMinStock, setLocalNewProdMinStock] = React.useState("");
  const [localNewProdTrackPartialStock, setLocalNewProdTrackPartialStock] = React.useState(false);
  const [localNewProdReplenishLeadDays, setLocalNewProdReplenishLeadDays] = React.useState("");
  const effectiveNewProdMinStock = newProdMinStock ?? localNewProdMinStock;
  const effectiveNewProdTrackPartialStock =
    newProdTrackPartialStock ?? localNewProdTrackPartialStock;
  const effectiveNewProdReplenishLeadDays =
    newProdReplenishLeadDays ?? localNewProdReplenishLeadDays;
  const minStockNum = effectiveNewProdMinStock ? Number(effectiveNewProdMinStock) : 0;
  const canSetNewProdLeadDays =
    effectiveNewProdTrackPartialStock && Number.isFinite(minStockNum) && minStockNum >= 1;
  const [localNewProdTrackDueDates, setLocalNewProdTrackDueDates] = React.useState(true);
  const [localNewProdDueMode, setLocalNewProdDueMode] = React.useState<"rolling" | "fixed" | "manual">(
    newProdUseAvg ? "rolling" : newProdDueDays ? "fixed" : "manual"
  );
  const effectiveTrackDueDates = newProdTrackDueDates ?? localNewProdTrackDueDates;
  const effectiveDueMode: "rolling" | "fixed" | "manual" =
    newProdDueMode ?? (newProdUseAvg ? "rolling" : localNewProdDueMode === "rolling" ? "fixed" : localNewProdDueMode);
  const dueDateDisabled = creatingNew ? !effectiveTrackDueDates : Boolean(disableDueDate);
  const coreGridCols = (() => {
    const count = 2 + (!dueDateDisabled ? 1 : 0) + (printersEnabled ? 1 : 0);
    if (count === 4) return "sm:grid-cols-4";
    if (count === 3) return "sm:grid-cols-3";
    return "sm:grid-cols-2";
  })();
  const useNewProdItemMeasurements =
    newProdUseItemMeasurements ?? localNewProdUseItemMeasurements;
  const effectiveItemMeasurement = itemMeasurement ?? EMPTY_MEASUREMENT;
  const hasItemMeasurement = Boolean(
    effectiveItemMeasurement.type &&
      effectiveItemMeasurement.unit &&
      effectiveItemMeasurement.value.trim() !== ""
  );
  const priceMode: PriceEntryMode =
    priceModeProp ?? (useItemMeasurements ? "unit" : "each");
  const showItemMeasurementFields = Boolean(
    onItemMeasurementChange &&
      (useItemMeasurements ||
        (effectiveItemMeasurement.type && effectiveItemMeasurement.unit))
  );
  const unitPriceAvailable =
    useItemMeasurements || hasItemMeasurement || priceMode === "unit";
  const measurementNumericValue = (() => {
    if (!effectiveItemMeasurement.type || !effectiveItemMeasurement.unit) return null;
    if (effectiveItemMeasurement.value.trim() === "") return null;
    const n = Number(effectiveItemMeasurement.value);
    return Number.isFinite(n) && n > 0 ? n : null;
  })();
  const [localPriceError, setLocalPriceError] = React.useState<string | null>(null);

  const handleFormSubmit = (e: React.FormEvent) => {
    if (
      priceMode === "unit" &&
      itemPriceInput.trim() !== "" &&
      measurementNumericValue == null
    ) {
      e.preventDefault();
      setLocalPriceError(t("shopping.form.unitPriceRequiresMeasurement"));
      return;
    }
    setLocalPriceError(null);
    onSubmit(e);
  };

  const scopedProductFields = productCustomFields.filter((f) => f.scope === "product");
  const scopedItemFields = itemCustomFields.filter((f) => f.scope === "item");
  const isCreatingVariant =
    variantId == null &&
    (Boolean(variantName.trim()) ||
      Boolean(primaryBarcode.trim()) ||
      Boolean(secondBarcode.trim()) ||
      hasPositiveMeasurement(variantMeasurement) ||
      Object.values(variantCustomFieldValues).some((v) => v !== ""));
  const hasRequiredProductField = scopedProductFields.some((f) => f.required);
  const hasRequiredVariantField =
    !creatingNew &&
    isCreatingVariant &&
    scopedProductFields.some(
      (f) =>
        f.required &&
        inheritedProductCustomFields?.[f.key] === undefined &&
        !inheritedProductSensitiveFieldsSet?.includes(f.key)
    );
  const hasRequiredItemField = scopedItemFields.some((f) => f.required);

  return (
    <form
      id={formId}
      onSubmit={handleFormSubmit}
      className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/60"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{heading}</h3>
        {headerRight}
      </div>

      {creatingNew && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <input
              required
              value={newProdName}
              onChange={(e) => onNewProdNameChange(e.target.value)}
              placeholder={t("shopping.form.productName")}
              aria-label={t("shopping.form.productName")}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
            {liveSimilarProducts.length > 0 && onPickSimilarProduct && (
              <div
                data-testid="scanner-similar-products"
                className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 p-2 dark:border-amber-500/30 dark:bg-amber-500/10"
              >
                <div className="text-[11px] font-medium text-amber-900 dark:text-amber-200">
                  {t("shopping.form.similarProducts")}
                </div>
                {liveSimilarProducts.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onPickSimilarProduct(p)}
                    className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-xs text-slate-900 hover:bg-amber-100 dark:text-slate-100 dark:hover:bg-amber-500/20"
                  >
                    <span className="font-medium">{p.name}</span>
                    <span className="text-[11px] text-amber-900 dark:text-amber-200">
                      {t("shopping.form.useExisting")}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <HierarchySelect
            items={categories}
            value={newProdCatId || null}
            onChange={(v) => onNewProdCatIdChange(v || 0)}
            placeholder={t("shopping.form.selectCategory")}
            ariaLabel={t("shopping.form.newProductCategoryAria")}
            onCreate={onCreateCategory}
            createEntityLabel={t("shopping.form.createCategoryLabel")}
          />
          {destination === "cart" && (
            <div className="sm:col-span-2">
              <div className="mb-1 text-xs text-slate-600 dark:text-slate-400">
                {t("shopping.form.defaultLocation")}
              </div>
              <HierarchySelect
                items={locations}
                value={newProdLocId || null}
                onChange={(v) => onNewProdLocIdChange(v || 0)}
                placeholder={t("shopping.form.selectLocation")}
                ariaLabel={t("shopping.form.defaultLocationAria")}
                onCreate={onCreateLocation}
                createEntityLabel={t("shopping.form.createLocationLabel")}
                showFreezerOption
              />
            </div>
          )}
          <div
            data-testid="purchase-new-product-due-tracking"
            className="flex flex-wrap items-center gap-x-3 gap-y-2 sm:col-span-2"
          >
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={effectiveTrackDueDates}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setLocalNewProdTrackDueDates(checked);
                  onNewProdTrackDueDatesChange?.(checked);
                }}
              />
              {t("shopping.form.trackDueDates")}
            </label>
            {effectiveTrackDueDates && (
              <div className="flex flex-wrap items-center gap-2">
                <div
                  role="radiogroup"
                  aria-label={t("shopping.form.dueDateModeAria")}
                  className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-800 dark:bg-slate-950"
                >
                  {(
                    [
                      { value: "rolling", label: t("shopping.form.dueModeRolling") },
                      { value: "fixed", label: t("shopping.form.dueModeFixed") },
                      { value: "manual", label: t("shopping.form.dueModeManual") },
                    ] as const
                  ).map((opt) => {
                    const active = effectiveDueMode === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => {
                          setLocalNewProdDueMode(opt.value);
                          onNewProdDueModeChange?.(opt.value);
                          onNewProdUseAvgChange(opt.value === "rolling");
                        }}
                        className={`rounded-md px-2 py-1 text-[11px] font-medium transition ${
                          active
                            ? "bg-indigo-600 text-white"
                            : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
                {effectiveDueMode === "fixed" && (
                  <OptionalNumberInput
                    value={newProdDueDays}
                    onChange={onNewProdDueDaysChange}
                    aria-label={t("shopping.form.dueDaysAria")}
                    placeholder={t("shopping.form.dueDaysPlaceholder")}
                    className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                )}
              </div>
            )}
          </div>
          <div
            data-testid="purchase-new-product-stock-settings"
            className="flex flex-wrap items-center gap-x-3 gap-y-2 sm:col-span-2"
          >
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={effectiveNewProdTrackPartialStock}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setLocalNewProdTrackPartialStock(checked);
                  onNewProdTrackPartialStockChange?.(checked);
                  if (!checked) {
                    setLocalNewProdReplenishLeadDays("");
                    onNewProdReplenishLeadDaysChange?.("");
                  }
                }}
              />
              {t("shopping.form.trackPartialStock")}
            </label>
            <label className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
              <span>{t("shopping.form.minStock")}</span>
              <OptionalNumberInput
                value={effectiveNewProdMinStock}
                onChange={(v) => {
                  setLocalNewProdMinStock(v);
                  onNewProdMinStockChange?.(v);
                }}
                aria-label={t("shopping.form.minStockAria")}
                placeholder="—"
                className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </label>
            {effectiveNewProdTrackPartialStock && (
              <label
                title={canSetNewProdLeadDays ? undefined : t("shopping.form.leadDaysRequiresMin")}
                className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300"
              >
                <span>{t("shopping.form.leadDays")}</span>
                <OptionalNumberInput
                  value={canSetNewProdLeadDays ? effectiveNewProdReplenishLeadDays : ""}
                  onChange={(v) => {
                    setLocalNewProdReplenishLeadDays(v);
                    onNewProdReplenishLeadDaysChange?.(v);
                  }}
                  disabled={!canSetNewProdLeadDays}
                  aria-label={t("shopping.form.leadDaysAria")}
                  placeholder="7"
                  className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </label>
            )}
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 sm:col-span-2">
            <input
              type="checkbox"
              checked={useNewProdItemMeasurements}
              onChange={(e) => {
                setLocalNewProdUseItemMeasurements(e.target.checked);
                onNewProdUseItemMeasurementsChange?.(e.target.checked);
              }}
            />
            {t("shopping.form.variableMeasurementPerItem")}
          </label>
          <div className="sm:col-span-2">
            <MeasurementFields
              value={newProdMeasurement}
              onChange={onNewProdMeasurementChange}
              label={t("shopping.form.productMeasurementLabel")}
              ariaPrefix={t("shopping.form.productMeasurementAriaPrefix")}
              allowUnitOnly={useNewProdItemMeasurements}
            />
          </div>
          {scopedProductFields.length > 0 &&
            onNewProdCustomFieldChange && (
              <div
                data-testid="purchase-new-product-custom-fields"
                className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800 sm:col-span-2"
              >
                <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {hasRequiredProductField
                    ? t("shopping.form.productCustomFields")
                    : t("shopping.form.productCustomFieldsOptional")}
                </div>
                <CustomFieldInputs
                  fields={scopedProductFields}
                  draft={newProdCustomFieldValues}
                  onChange={onNewProdCustomFieldChange}
                  onClear={(key) => onNewProdCustomFieldChange(key, "")}
                  ariaPrefix={t("shopping.form.productCustomFieldAriaPrefix")}
                  enforceRequired={true}
                />
              </div>
            )}
        </div>
      )}

      {/* Optional Individual Item Name (when product has Name individual items enabled & putting away immediately) */}
      {showItemName && destination === "immediate" && !creatingNew && (
        <label className="block text-xs text-slate-600 dark:text-slate-400">
          {t("shopping.form.itemNameLabel")}
          <input
            ref={itemNameInputRef}
            type="text"
            value={itemName}
            onChange={(e) => onItemNameChange?.(e.target.value)}
            placeholder={t("shopping.form.itemNamePlaceholder")}
            aria-label={t("shopping.form.itemNameAria")}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:placeholder-slate-500"
          />
        </label>
      )}

      {/* Core Unified Grid: Quantity, Purchased Date, conditional Due Date, conditional Label Mode */}
      <div className={`grid grid-cols-2 gap-3 ${coreGridCols}`}>
        <label className="block min-w-0 text-xs text-slate-600 dark:text-slate-400">
          {t("shopping.form.quantity")}
          <NumberInput
            min={1}
            max={500}
            required
            value={quantity}
            onChange={(val) => onQuantityChange(Math.max(1, Math.round(val ?? 1)))}
            className="mt-1 h-10 w-full min-w-0 max-w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          />
        </label>
        <label className="block min-w-0 text-xs text-slate-600 dark:text-slate-400">
          {t("shopping.form.purchasedDate")}
          <input
            type="date"
            value={purchasedOn}
            onChange={(e) => onPurchasedOnChange(e.target.value)}
            className="mt-1 block h-10 w-full min-w-0 max-w-full appearance-none rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          />
        </label>
        {!dueDateDisabled && (
          <label className="block min-w-0 text-xs text-slate-600 dark:text-slate-400">
            {t("shopping.form.dueDate")}
            <input
              type="date"
              value={dueOn}
              onChange={(e) => onDueOnChange(e.target.value)}
              className="mt-1 block h-10 w-full min-w-0 max-w-full appearance-none rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>
        )}
        {printersEnabled && (
          <label className="block min-w-0 text-xs text-slate-600 dark:text-slate-400">
            {t("shopping.form.labelMode")}
            <select
              value={labelPrintMode}
              onChange={(e) =>
                onLabelPrintModeChange(e.target.value as "none" | "single" | "per_item")
              }
              className="mt-1 h-10 w-full min-w-0 max-w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            >
              <option value="per_item">{t("shopping.form.labelModePerItem")}</option>
              <option value="single">{t("shopping.form.labelModeSingle")}</option>
              <option value="none">{t("shopping.form.labelModeNone")}</option>
            </select>
          </label>
        )}
      </div>

      {/* Placement Slot */}
      {destination === "cart" ? (
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-900/60">
          <input
            type="checkbox"
            checked={goingToFreezer}
            onChange={(e) => onGoingToFreezerChange(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
          />
          <div className="min-w-0 flex-1 text-xs">
            <div className="flex items-center gap-1.5 font-medium text-slate-900 dark:text-white">
              <Snowflake className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
              {t("shopping.form.goingToFreezer")}
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {dueDateDisabled
                ? t("shopping.form.freezerHintDisabled")
                : goingToFreezer && defaultDueDaysOnFreeze != null && defaultDueDaysOnFreeze > 0
                  ? t("shopping.form.freezerHintDays", { days: defaultDueDaysOnFreeze })
                  : t("shopping.form.freezerHintDefault")}
            </p>
          </div>
        </label>
      ) : (
        <div className="space-y-2.5">
          <div className="block min-w-0 text-xs text-slate-600 dark:text-slate-400">
            <div className="mb-1">{t("shopping.form.location")}</div>
            <HierarchySelect
              items={locations}
              value={purchaseLocId || null}
              onChange={(v) => onPurchaseLocIdChange(v || 0)}
              placeholder={t("shopping.form.selectLocation")}
              ariaLabel={t("shopping.form.purchaseLocationAria")}
              onCreate={onCreateLocation}
              createEntityLabel={t("shopping.form.createLocationLabel")}
              showFreezerOption
            />
          </div>
          {!creatingNew &&
            onSetAsDefaultLocationChange &&
            purchaseLocId > 0 &&
            defaultLocationId != null &&
            purchaseLocId !== defaultLocationId && (
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-900/60">
                <input
                  type="checkbox"
                  checked={setAsDefaultLocation}
                  onChange={(e) => onSetAsDefaultLocationChange(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <div className="min-w-0 flex-1 text-xs">
                  <div className="font-medium text-slate-900 dark:text-white">
                    {productName
                      ? t("shopping.form.setAsDefaultForProduct", { name: productName })
                      : t("shopping.form.setAsDefaultGeneric")}
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {t("shopping.form.setAsDefaultHint")}
                  </p>
                </div>
              </label>
            )}
        </div>
      )}

      {/* Inline Variant Selector when pre-mapped to an existing product with variants */}
      {showVariantSelectorInline && !creatingNew && variants.length > 0 && onVariantIdChange && (
        <label className="block text-xs text-slate-600 dark:text-slate-400">
          {t("shopping.form.variantOptional")}
          <select
            aria-label={t("shopping.form.existingVariantAria")}
            value={variantId ? String(variantId) : ""}
            onChange={(e) =>
              onVariantIdChange(e.target.value ? Number(e.target.value) : null)
            }
            className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          >
            <option value="">{t("shopping.form.defaultOrCreateVariant")}</option>
            {variants.map((v) => (
              <option key={v.id} value={String(v.id)}>
                {v.name}
              </option>
            ))}
          </select>
        </label>
      )}

      {showItemMeasurementFields && onItemMeasurementChange && (
        <div>
          <MeasurementFields
            value={effectiveItemMeasurement}
            onChange={onItemMeasurementChange}
            label={t("shopping.form.itemMeasurementLabel")}
            ariaPrefix={t("shopping.form.itemMeasurementAriaPrefix")}
            defaultOpen
          />
        </div>
      )}

      {/* Optional Store & Item Price */}
      {(onStoreIdChange || onItemPriceInputChange) && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {onStoreIdChange && (
            <div className="block min-w-0 text-xs text-slate-600 dark:text-slate-400">
              <div className="mb-1">{t("shopping.form.storeOptional")}</div>
              <StoreSelect
                ariaLabel={t("shopping.form.storeAria")}
                stores={stores}
                value={storeId}
                onChange={onStoreIdChange}
                onStoreCreated={onStoreCreated}
                className="h-10 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
          )}
          {onItemPriceInputChange && (() => {
            const parsedDraft = itemPriceInput
              ? parsePriceInputToMinorUnits(itemPriceInput, currencyCode)
              : null;
            const parsedValidMinor =
              parsedDraft !== null && parsedDraft !== "invalid" ? parsedDraft : null;
            const derivedItemMinor =
              priceMode === "total" &&
              quantity > 1 &&
              parsedValidMinor !== null
                ? computeItemPriceMinorUnits(parsedValidMinor, "total", quantity)
                : priceMode === "unit" &&
                    parsedValidMinor !== null &&
                    measurementNumericValue !== null
                  ? computeItemPriceMinorUnits(
                      parsedValidMinor,
                      "unit",
                      quantity,
                      measurementNumericValue
                    )
                  : null;
            const unitLabel = effectiveItemMeasurement.unit
              ? formatUnitLabel(effectiveItemMeasurement.unit)
              : t("shopping.form.unitFallback");
            const priceFieldLabel =
              priceMode === "total"
                ? t("shopping.form.totalPriceLabel", { currency: currencyCode })
                : priceMode === "unit"
                  ? t("shopping.form.unitPriceLabel", { currency: currencyCode, unit: unitLabel })
                  : t("shopping.form.itemPriceLabel", { currency: currencyCode });
            const priceInputAria =
              priceMode === "total"
                ? t("shopping.form.totalPriceAria")
                : priceMode === "unit"
                  ? t("shopping.form.unitPriceAria")
                  : t("shopping.form.itemPriceAria");
            const availableModes: PriceEntryMode[] = unitPriceAvailable
              ? ["each", "total", "unit"]
              : ["each", "total"];
            return (
              <div className="block min-w-0 text-xs text-slate-600 dark:text-slate-400">
                <div className="mb-1">{priceFieldLabel}</div>
                <div className="flex items-stretch gap-1.5">
                  <input
                    type="text"
                    inputMode="text"
                    value={itemPriceInput}
                    onChange={(e) => {
                      setLocalPriceError(null);
                      onItemPriceInputChange(e.target.value);
                    }}
                    onBlur={() =>
                      onItemPriceInputChange(resolvePriceDraftOnBlur(itemPriceInput, currencyCode))
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        const resolved = resolvePriceDraftOnBlur(itemPriceInput, currencyCode);
                        if (resolved !== itemPriceInput) {
                          e.preventDefault();
                          onItemPriceInputChange(resolved);
                        }
                      }
                    }}
                    placeholder={
                      getCurrencyMinorUnits(currencyCode) === 0
                        ? t("shopping.form.pricePlaceholderZeroMinor")
                        : t("shopping.form.pricePlaceholderMinor")
                    }
                    aria-label={priceInputAria}
                    className="h-10 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                  {onPriceModeChange && (
                    <div
                      role="radiogroup"
                      aria-label={t("shopping.form.priceEntryModeAria")}
                      className="inline-flex h-10 shrink-0 items-center rounded-lg border border-slate-300 bg-slate-100 p-1 dark:border-slate-700 dark:bg-slate-900"
                    >
                      {availableModes.map((mode) => {
                        const selected = priceMode === mode;
                        return (
                          <button
                            key={mode}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            onClick={() => onPriceModeChange(mode)}
                            className={`inline-flex h-full items-center rounded-md px-2.5 text-xs font-medium transition-colors ${
                              selected
                                ? "bg-white text-indigo-700 shadow-xs dark:bg-slate-800 dark:text-indigo-300"
                                : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                            }`}
                          >
                            {mode === "each"
                              ? t("shopping.form.priceModeEach")
                              : mode === "total"
                                ? t("shopping.form.priceModeTotal")
                                : t("shopping.form.priceModeUnit")}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
                {derivedItemMinor !== null && priceMode === "total" && (
                  <span
                    data-testid="derived-unit-price"
                    className="mt-1 block text-[11px] text-slate-600 dark:text-slate-300"
                  >
                    {t("shopping.form.derivedTotalPrice", {
                      price: formatMinorUnits(derivedItemMinor, currencyCode),
                      quantity,
                    })}
                  </span>
                )}
                {derivedItemMinor !== null && priceMode === "unit" && parsedValidMinor !== null && (
                  <span
                    data-testid="derived-unit-price"
                    className="mt-1 block text-[11px] text-slate-600 dark:text-slate-300"
                  >
                    {t("shopping.form.derivedUnitPrice", {
                      price: formatMinorUnits(derivedItemMinor, currencyCode),
                      value: effectiveItemMeasurement.value.trim(),
                      unit: unitLabel,
                      unitPrice: formatMinorUnits(parsedValidMinor, currencyCode),
                    })}
                  </span>
                )}
                {(priceError || localPriceError) && (
                  <span className="mt-1 block text-[11px] text-rose-600 dark:text-rose-400">
                    {priceError || localPriceError}
                  </span>
                )}
                {priceHint && (() => {
                  const lastPrice = formatMinorUnits(priceHint.last_price_cents, currencyCode);
                  const lowestPrice = formatMinorUnits(priceHint.lowest_price_cents, currencyCode);
                  const lastPart = priceHint.last_store_name
                    ? t("shopping.form.priceHintLastWithStore", {
                        price: lastPrice,
                        store: priceHint.last_store_name,
                      })
                    : t("shopping.form.priceHintLast", { price: lastPrice });
                  const lowestPart = priceHint.lowest_store_name
                    ? t("shopping.form.priceHintLowestWithStore", {
                        price: lowestPrice,
                        store: priceHint.lowest_store_name,
                      })
                    : t("shopping.form.priceHintLowest", { price: lowestPrice });
                  return (
                    <span
                      data-testid="price-history-hint"
                      className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400"
                    >
                      {t("shopping.form.priceHintCombined", { last: lastPart, lowest: lowestPart })}
                    </span>
                  );
                })()}
              </div>
            );
          })()}
        </div>
      )}

      {/* Notes */}
      <label className="block text-xs text-slate-600 dark:text-slate-400">
        {t("shopping.form.notesOptional")}
        <input
          type="text"
          value={notes}
          onChange={(e) => onNotesChange(e.target.value)}
          placeholder={t("shopping.form.notesPlaceholder")}
          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
        />
      </label>

      {/* Expandable Variant & Barcode Details */}
      <div className="border-t border-slate-200 pt-2 dark:border-slate-800">
        <button
          type="button"
          onClick={onToggleVariantSection}
          className="flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-800 dark:text-indigo-400 dark:hover:text-indigo-300"
        >
          {showVariantSection ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
          {t("shopping.form.variantAndBarcodeDetails")}
        </button>
        {showVariantSection && (
          <div className="mt-2 space-y-2">
            {!showVariantSelectorInline && !creatingNew && variants.length > 0 && onVariantIdChange && (
              <label className="block text-xs text-slate-600 dark:text-slate-400">
                {t("shopping.form.existingVariant")}
                <select
                  aria-label={t("shopping.form.existingVariantAria")}
                  value={variantId ? String(variantId) : ""}
                  onChange={(e) =>
                    onVariantIdChange(e.target.value ? Number(e.target.value) : null)
                  }
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                >
                  <option value="">{t("shopping.form.createOrDefaultVariant")}</option>
                  {variants.map((v) => (
                    <option key={v.id} value={String(v.id)}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {scanTarget && (
              <div className="flex items-center justify-between rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs text-indigo-800 dark:border-indigo-500/40 dark:bg-indigo-500/15 dark:text-indigo-200">
                <span>
                  {t("shopping.form.readyToScanInto", {
                    target:
                      scanTarget === "primary_barcode"
                        ? t("shopping.form.primaryBarcodeTarget")
                        : t("shopping.form.secondBarcodeTarget"),
                  })}
                </span>
                {onToggleScanTarget && (
                  <button
                    type="button"
                    onClick={() => onToggleScanTarget(null)}
                    className="font-semibold text-indigo-700 hover:text-slate-900 dark:text-indigo-300 dark:hover:text-white"
                  >
                    {t("common.cancel")}
                  </button>
                )}
              </div>
            )}
            <input
              value={variantName}
              onChange={(e) => onVariantNameChange(e.target.value)}
              placeholder={t("shopping.form.variantNamePlaceholder")}
              aria-label={t("shopping.form.variantNameAria")}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
            <div className="flex items-center gap-2" data-testid="primary-barcode-row">
              <div className="relative flex flex-1 items-center">
                <input
                  value={primaryBarcode}
                  onChange={(e) => onPrimaryBarcodeChange(e.target.value)}
                  placeholder={t("shopping.form.primaryBarcodePlaceholder")}
                  aria-label={t("shopping.form.primaryBarcodeAria")}
                  className={`w-full rounded-lg border bg-white py-1.5 pl-3 pr-9 text-sm text-slate-900 dark:bg-slate-950 dark:text-white ${
                    scanTarget === "primary_barcode"
                      ? "border-indigo-500 ring-1 ring-indigo-500"
                      : "border-slate-300 dark:border-slate-700"
                  }`}
                />
                {onToggleScanTarget && (
                  <button
                    type="button"
                    aria-label={t("shopping.form.scanPrimaryBarcode")}
                    title={t("shopping.form.scanPrimaryBarcode")}
                    onClick={() =>
                      onToggleScanTarget(
                        scanTarget === "primary_barcode" ? null : "primary_barcode"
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
                value={primaryBarcodeQty}
                onChange={onPrimaryBarcodeQtyChange}
                placeholder={t("shopping.form.qtyPlaceholder")}
                aria-label={t("shopping.form.primaryPackQty")}
                title={t("shopping.form.primaryPackQty")}
                className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-center text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div className="flex items-center gap-2" data-testid="second-barcode-row">
              <div className="relative flex flex-1 items-center">
                <input
                  value={secondBarcode}
                  onChange={(e) => onSecondBarcodeChange(e.target.value)}
                  placeholder={t("shopping.form.secondBarcodePlaceholder")}
                  aria-label={t("shopping.form.secondBarcodeAria")}
                  className={`w-full rounded-lg border bg-white py-1.5 pl-3 pr-9 text-sm text-slate-900 dark:bg-slate-950 dark:text-white ${
                    scanTarget === "second_barcode"
                      ? "border-indigo-500 ring-1 ring-indigo-500"
                      : "border-slate-300 dark:border-slate-700"
                  }`}
                />
                {onToggleScanTarget && (
                  <button
                    type="button"
                    aria-label={t("shopping.form.scanSecondBarcode")}
                    title={t("shopping.form.scanSecondBarcode")}
                    onClick={() =>
                      onToggleScanTarget(
                        scanTarget === "second_barcode" ? null : "second_barcode"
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
                onChange={onSecondBarcodeQtyChange}
                placeholder={t("shopping.form.qtyPlaceholder")}
                aria-label={t("shopping.form.secondPackQty")}
                title={t("shopping.form.secondPackQty")}
                className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-center text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            {variantId == null && (
              <MeasurementFields
                value={variantMeasurement}
                onChange={onVariantMeasurementChange}
                label={t("shopping.form.variantMeasurementLabel")}
                ariaPrefix={t("shopping.form.variantMeasurementAriaPrefix")}
              />
            )}
            {variantId == null &&
              scopedProductFields.length > 0 &&
              onVariantCustomFieldChange && (
                <div
                  data-testid="purchase-variant-custom-fields"
                  className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800"
                >
                  <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    {hasRequiredVariantField
                      ? t("shopping.form.variantCustomFields")
                      : t("shopping.form.variantCustomFieldsOptional")}
                  </div>
                  <CustomFieldInputs
                    fields={scopedProductFields}
                    draft={variantCustomFieldValues}
                    onChange={onVariantCustomFieldChange}
                    onClear={(key) => onVariantCustomFieldChange(key, "")}
                    inheritedValues={inheritedProductCustomFields}
                    inheritedSensitiveSet={inheritedProductSensitiveFieldsSet}
                    ariaPrefix={t("shopping.form.variantCustomFieldAriaPrefix")}
                    enforceRequired={!creatingNew && isCreatingVariant}
                  />
                </div>
              )}
          </div>
        )}
      </div>

      {scopedItemFields.length > 0 && onItemCustomFieldChange && (
        <div
          data-testid="purchase-item-custom-fields"
          className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800"
        >
          <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
            {hasRequiredItemField ? t("shopping.form.itemDetails") : t("shopping.form.itemDetailsOptional")}
          </div>
          <CustomFieldInputs
            fields={scopedItemFields}
            draft={itemCustomFieldValues}
            onChange={onItemCustomFieldChange}
            onClear={(key) => onItemCustomFieldChange(key, "")}
            ariaPrefix={t("shopping.form.itemCustomFieldAriaPrefix")}
            enforceRequired={true}
          />
        </div>
      )}

      {!hideSubmit && (footer ? (
        footer
      ) : (
        <button
          type="submit"
          disabled={submitDisabled}
          className={`w-full rounded-lg py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 ${
            submitTone === "emerald"
              ? "bg-emerald-600 hover:bg-emerald-700 dark:hover:bg-emerald-500"
              : "bg-indigo-600 hover:bg-indigo-700 dark:hover:bg-indigo-500"
          }`}
        >
          {submitLabel}
        </button>
      ))}
    </form>
  );
};
