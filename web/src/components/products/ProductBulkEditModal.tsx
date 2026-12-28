import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, X } from "lucide-react";
import {
  apiFetch,
  Category,
  invalidateInventoryQueries,
  LabelPrintMode,
  Location,
  Product,
} from "../../api";
import { BulkFieldRow } from "../BulkFieldRow";
import { HierarchyCreateInput, HierarchySelect } from "../HierarchySelect";
import { ModalSheet } from "../ModalBackdrop";
import { OptionalNumberInput } from "../NumberInput";

type BulkProductFieldKey =
  | "category_id"
  | "default_location_id"
  | "due_policy"
  | "default_due_days_on_open"
  | "default_due_days_on_freeze"
  | "default_due_days_on_thaw"
  | "track_partial_stock"
  | "minimum_value"
  | "replenish_lead_days"
  | "label_print_mode";

type DuePolicy = "rolling" | "fixed" | "manual" | "disabled";
type DuePolicySelectValue = DuePolicy | "__varies__";
type PartialStockSelectValue = "enabled" | "disabled" | "__varies__";
type LabelModeSelectValue = LabelPrintMode | "__varies__";

interface FieldConsensus<T> {
  mixed: boolean;
  value: T;
}

function getConsensus<T>(items: Product[], pick: (p: Product) => T): FieldConsensus<T> {
  const first = pick(items[0]);
  for (let i = 1; i < items.length; i++) {
    if (pick(items[i]) !== first) {
      return { mixed: true, value: first };
    }
  }
  return { mixed: false, value: first };
}

function productDuePolicy(p: Product): DuePolicy {
  if (p.disable_due_date) return "disabled";
  if (p.use_average_for_due_date) return "rolling";
  if (p.default_due_days != null) return "fixed";
  return "manual";
}

function parseIntegerString(raw: string, min: number): number | "invalid" | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  if (!/^\d+$/.test(trimmed)) return "invalid";
  const num = Number(trimmed);
  if (!Number.isSafeInteger(num) || num < min || num > 2147483647) return "invalid";
  return num;
}

export interface ProductBulkEditModalProps {
  products: Product[];
  categories: Category[];
  locations: Location[];
  printersEnabled: boolean;
  onCreateCategory?: (input: HierarchyCreateInput) => Promise<Category>;
  onCreateLocation?: (input: HierarchyCreateInput) => Promise<Location>;
  onClose: () => void;
  onSaved: (result: { count: number }) => void;
}

export const ProductBulkEditModal: React.FC<ProductBulkEditModalProps> = ({
  products,
  categories,
  locations,
  printersEnabled,
  onCreateCategory,
  onCreateLocation,
  onClose,
  onSaved,
}) => {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const isBulk = products.length > 1;

  const initial = useMemo(() => {
    const catC = getConsensus(products, (p) => p.category_id);
    const locC = getConsensus(products, (p) => p.default_location_id);
    const policyC = getConsensus(products, productDuePolicy);
    const dueDaysC = getConsensus(products, (p) => p.default_due_days ?? null);
    const openDaysC = getConsensus(products, (p) => p.default_due_days_on_open ?? null);
    const freezeDaysC = getConsensus(products, (p) => p.default_due_days_on_freeze ?? null);
    const thawDaysC = getConsensus(products, (p) => p.default_due_days_on_thaw ?? null);
    const partialC = getConsensus(products, (p) => Boolean(p.track_partial_stock));
    const minValC = getConsensus(products, (p) => p.minimum_value ?? null);
    const leadDaysC = getConsensus(products, (p) => p.replenish_lead_days ?? null);
    const printModeC = getConsensus(products, (p) => p.label_print_mode);
    const anyLifecycleSet = products.some(
      (p) =>
        p.default_due_days_on_open != null ||
        p.default_due_days_on_freeze != null ||
        p.default_due_days_on_thaw != null
    );
    const initialPolicy: DuePolicySelectValue = policyC.mixed ? "__varies__" : policyC.value;
    const initialDueDays =
      !policyC.mixed && policyC.value === "fixed" && !dueDaysC.mixed && dueDaysC.value != null
        ? String(dueDaysC.value)
        : "";
    const initialOpenDays =
      !openDaysC.mixed && openDaysC.value != null ? String(openDaysC.value) : "";
    const initialFreezeDays =
      !freezeDaysC.mixed && freezeDaysC.value != null ? String(freezeDaysC.value) : "";
    const initialThawDays =
      !thawDaysC.mixed && thawDaysC.value != null ? String(thawDaysC.value) : "";
    const initialPartial: PartialStockSelectValue = partialC.mixed
      ? "__varies__"
      : partialC.value
        ? "enabled"
        : "disabled";
    const initialMinVal = !minValC.mixed && minValC.value != null ? String(minValC.value) : "";
    const initialLeadDays =
      !leadDaysC.mixed && leadDaysC.value != null ? String(leadDaysC.value) : "";
    const initialPrintMode: LabelModeSelectValue = printModeC.mixed
      ? "__varies__"
      : printModeC.value;

    return {
      catC,
      locC,
      policyC,
      dueDaysC,
      openDaysC,
      freezeDaysC,
      thawDaysC,
      partialC,
      minValC,
      leadDaysC,
      printModeC,
      anyLifecycleSet,
      initialPolicy,
      initialDueDays,
      initialOpenDays,
      initialFreezeDays,
      initialThawDays,
      initialPartial,
      initialMinVal,
      initialLeadDays,
      initialPrintMode,
    };
  }, [products]);

  const [categoryId, setCategoryId] = useState<number | null>(() =>
    initial.catC.mixed ? null : initial.catC.value
  );
  const [locationId, setLocationId] = useState<number | null>(() =>
    initial.locC.mixed ? null : initial.locC.value
  );
  const [duePolicy, setDuePolicy] = useState<DuePolicySelectValue>(initial.initialPolicy);
  const [dueDays, setDueDays] = useState<string>(initial.initialDueDays);
  const [openDays, setOpenDays] = useState<string>(initial.initialOpenDays);
  const [freezeDays, setFreezeDays] = useState<string>(initial.initialFreezeDays);
  const [thawDays, setThawDays] = useState<string>(initial.initialThawDays);
  const [lifecycleOpen, setLifecycleOpen] = useState<boolean>(initial.anyLifecycleSet);
  const [trackPartialStock, setTrackPartialStock] = useState<PartialStockSelectValue>(
    initial.initialPartial
  );
  const [minVal, setMinVal] = useState<string>(initial.initialMinVal);
  const [replenishLeadDays, setReplenishLeadDays] = useState<string>(initial.initialLeadDays);
  const [labelPrintMode, setLabelPrintMode] = useState<LabelModeSelectValue>(
    initial.initialPrintMode
  );

  const [checkedFields, setCheckedFields] = useState<Set<BulkProductFieldKey>>(() => new Set());
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const markChecked = (key: BulkProductFieldKey) => {
    setCheckedFields((prev) => {
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  };

  const restoreField = (key: BulkProductFieldKey) => {
    switch (key) {
      case "category_id":
        setCategoryId(initial.catC.mixed ? null : initial.catC.value);
        break;
      case "default_location_id":
        setLocationId(initial.locC.mixed ? null : initial.locC.value);
        break;
      case "due_policy":
        setDuePolicy(initial.initialPolicy);
        setDueDays(initial.initialDueDays);
        break;
      case "default_due_days_on_open":
        setOpenDays(initial.initialOpenDays);
        break;
      case "default_due_days_on_freeze":
        setFreezeDays(initial.initialFreezeDays);
        break;
      case "default_due_days_on_thaw":
        setThawDays(initial.initialThawDays);
        break;
      case "track_partial_stock":
        setTrackPartialStock(initial.initialPartial);
        break;
      case "minimum_value":
        setMinVal(initial.initialMinVal);
        break;
      case "replenish_lead_days":
        setReplenishLeadDays(initial.initialLeadDays);
        break;
      case "label_print_mode":
        setLabelPrintMode(initial.initialPrintMode);
        break;
    }
  };

  const setFieldChecked = (key: BulkProductFieldKey, nextChecked: boolean) => {
    setCheckedFields((prev) => {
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

  const effectiveAllTrackPartial = isBulk
    ? checkedFields.has("track_partial_stock")
      ? trackPartialStock === "enabled"
      : products.every((p) => Boolean(p.track_partial_stock))
    : trackPartialStock === "enabled";

  const effectiveAllMinAtLeastOne = useMemo(() => {
    if (checkedFields.has("minimum_value")) {
      const parsed = parseIntegerString(minVal, 0);
      return typeof parsed === "number" && parsed >= 1;
    }
    return products.every((p) => p.minimum_value != null && p.minimum_value >= 1);
  }, [checkedFields, minVal, products]);
  const canEditLeadDays = effectiveAllTrackPartial && effectiveAllMinAtLeastOne;

  const lifecycleSummaryParts: string[] = [];
  if (openDays) lifecycleSummaryParts.push(t("productForm.lifecycleOpen", { days: openDays }));
  if (freezeDays) lifecycleSummaryParts.push(t("productForm.lifecycleFreeze", { days: freezeDays }));
  if (thawDays) lifecycleSummaryParts.push(t("productForm.lifecycleThaw", { days: thawDays }));
  const lifecycleSummary =
    lifecycleSummaryParts.length > 0
      ? lifecycleSummaryParts.join(" · ")
      : initial.openDaysC.mixed || initial.freezeDaysC.mixed || initial.thawDaysC.mixed
        ? t("bulk.varies")
        : t("productForm.lifecycleNone");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setErrorMsg(null);

    if (checkedFields.size === 0) {
      onClose();
      return;
    }

    const fields: Record<string, unknown> = {};

    if (checkedFields.has("category_id")) {
      if (!categoryId) {
        setErrorMsg(t("products.editModal.selectCategoryError"));
        return;
      }
      fields.category_id = categoryId;
    }

    if (checkedFields.has("default_location_id")) {
      if (!locationId) {
        setErrorMsg(t("products.editModal.selectLocationError"));
        return;
      }
      fields.default_location_id = locationId;
    }

    if (checkedFields.has("due_policy")) {
      if (duePolicy === "__varies__") {
        setErrorMsg(t("bulk.selectValueError", { field: t("productForm.dueDateTracking") }));
        return;
      }
      if (duePolicy === "disabled") {
        fields.disable_due_date = true;
      } else if (duePolicy === "rolling") {
        fields.disable_due_date = false;
        fields.use_average_for_due_date = true;
        fields.default_due_days = null;
      } else if (duePolicy === "manual") {
        fields.disable_due_date = false;
        fields.use_average_for_due_date = false;
        fields.default_due_days = null;
      } else if (duePolicy === "fixed") {
        const parsed = parseIntegerString(dueDays, 1);
        if (parsed === null || parsed === "invalid") {
          setErrorMsg(t("products.editModal.invalidDueDays"));
          return;
        }
        fields.disable_due_date = false;
        fields.use_average_for_due_date = false;
        fields.default_due_days = parsed;
      }
    }

    if (duePolicy !== "disabled") {
      const lifecycleSpecs: Array<{
        key: "default_due_days_on_open" | "default_due_days_on_freeze" | "default_due_days_on_thaw";
        raw: string;
        label: string;
      }> = [
        {
          key: "default_due_days_on_open",
          raw: openDays,
          label: t("productForm.onOpenDays"),
        },
        {
          key: "default_due_days_on_freeze",
          raw: freezeDays,
          label: t("productForm.onFreezeDays"),
        },
        {
          key: "default_due_days_on_thaw",
          raw: thawDays,
          label: t("productForm.onThawDays"),
        },
      ];
      for (const spec of lifecycleSpecs) {
        if (!checkedFields.has(spec.key)) continue;
        const parsed = parseIntegerString(spec.raw, 1);
        if (parsed === "invalid") {
          setErrorMsg(t("products.editModal.invalidPositiveDays", { field: spec.label }));
          return;
        }
        fields[spec.key] = parsed;
      }
    }

    if (checkedFields.has("track_partial_stock")) {
      if (trackPartialStock === "__varies__") {
        setErrorMsg(t("bulk.selectValueError", { field: t("productForm.trackPartialStock") }));
        return;
      }
      fields.track_partial_stock = trackPartialStock === "enabled";
    }

    if (checkedFields.has("minimum_value")) {
      const parsed = parseIntegerString(minVal, 0);
      if (parsed === "invalid") {
        setErrorMsg(t("products.editModal.invalidMinimumValue"));
        return;
      }
      fields.minimum_value = parsed;
    }

    if (checkedFields.has("replenish_lead_days") && canEditLeadDays) {
      const parsed = parseIntegerString(replenishLeadDays, 1);
      if (parsed === "invalid") {
        setErrorMsg(t("products.editModal.invalidReplenishLeadDays"));
        return;
      }
      fields.replenish_lead_days = parsed;
    }

    if (printersEnabled && checkedFields.has("label_print_mode")) {
      if (labelPrintMode === "__varies__") {
        setErrorMsg(t("bulk.selectValueError", { field: t("productForm.labelPrintMode") }));
        return;
      }
      fields.label_print_mode = labelPrintMode;
    }

    if (Object.keys(fields).length === 0) {
      onClose();
      return;
    }

    setSaving(true);
    try {
      await apiFetch("/api/products/bulk", {
        method: "POST",
        body: JSON.stringify({
          action: "update",
          product_ids: products.map((p) => p.id),
          fields,
        }),
      });
      invalidateInventoryQueries(qc);
      void qc.invalidateQueries({ queryKey: ["product"] });
      onSaved({ count: products.length });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("products.editModal.failed"));
    } finally {
      setSaving(false);
    }
  };

  const title = isBulk
    ? t("products.editModal.titleBulk", { count: products.length })
    : t("products.editModal.titleSingle");

  const mutedSelectClass = (isVaries: boolean) =>
    isVaries
      ? "text-slate-400 dark:text-slate-500"
      : "text-slate-900 dark:text-white";

  return (
    <ModalSheet
      onClose={() => {
        if (!saving) onClose();
      }}
      ariaLabel={title}
      maxWidthClassName="max-w-xl"
      testId="product-bulk-edit-modal"
      onSubmit={(e) => void handleSubmit(e)}
    >
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
        <div className="min-w-0">
          <h2 className="truncate text-base font-semibold text-slate-900 dark:text-white">
            {title}
          </h2>
          {isBulk && (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t("products.editModal.bulkHint")}
            </p>
          )}
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={onClose}
          aria-label={t("products.editModal.closeAria")}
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

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <BulkFieldRow
            isBulk={isBulk}
            label={t("productForm.category")}
            checked={checkedFields.has("category_id")}
            onCheckedChange={(c) => setFieldChecked("category_id", c)}
            checkboxAriaLabel={t("bulk.applyFieldAria", { label: t("productForm.category") })}
          >
            <HierarchySelect
              items={categories}
              value={categoryId}
              onChange={(id) => {
                if (!id) return;
                markChecked("category_id");
                setCategoryId(id);
              }}
              placeholder={
                isBulk && initial.catC.mixed && !checkedFields.has("category_id")
                  ? t("bulk.varies")
                  : t("productForm.selectCategory")
              }
              ariaLabel={t("productForm.category")}
              onCreate={onCreateCategory}
              createEntityLabel={t("productForm.createCategoryLabel")}
            />
          </BulkFieldRow>

          <BulkFieldRow
            isBulk={isBulk}
            label={t("productForm.defaultLocation")}
            checked={checkedFields.has("default_location_id")}
            onCheckedChange={(c) => setFieldChecked("default_location_id", c)}
            checkboxAriaLabel={t("bulk.applyFieldAria", {
              label: t("productForm.defaultLocation"),
            })}
          >
            <HierarchySelect
              items={locations}
              value={locationId}
              onChange={(id) => {
                if (!id) return;
                markChecked("default_location_id");
                setLocationId(id);
              }}
              placeholder={
                isBulk && initial.locC.mixed && !checkedFields.has("default_location_id")
                  ? t("bulk.varies")
                  : t("productForm.selectLocation")
              }
              ariaLabel={t("productForm.defaultLocation")}
              onCreate={onCreateLocation}
              createEntityLabel={t("productForm.createLocationLabel")}
              showFreezerOption
            />
          </BulkFieldRow>
        </div>

        <div
          data-testid="bulk-due-date-tracking-card"
          className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 dark:border-slate-800 dark:bg-slate-950/40"
        >
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            {t("productForm.dueDateTracking")}
          </h3>

          <BulkFieldRow
            isBulk={isBulk}
            label={t("products.editModal.duePolicyLabel")}
            checked={checkedFields.has("due_policy")}
            onCheckedChange={(c) => setFieldChecked("due_policy", c)}
            checkboxAriaLabel={t("bulk.applyFieldAria", {
              label: t("products.editModal.duePolicyAria"),
            })}
            alignTop={duePolicy === "fixed"}
          >
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <select
                aria-label={t("products.editModal.duePolicyAria")}
                value={duePolicy}
                onChange={(e) => {
                  const val = e.target.value as DuePolicySelectValue;
                  if (val === "__varies__") return;
                  markChecked("due_policy");
                  setDuePolicy(val);
                }}
                className={`h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-medium sm:flex-1 dark:border-slate-700 dark:bg-slate-950 ${mutedSelectClass(
                  duePolicy === "__varies__"
                )}`}
              >
                {duePolicy === "__varies__" && (
                  <option value="__varies__">{t("bulk.varies")}</option>
                )}
                <option value="rolling" className="text-slate-900 dark:text-white">
                  {t("productForm.dueModeRolling")}
                </option>
                <option value="fixed" className="text-slate-900 dark:text-white">
                  {t("productForm.dueModeFixed")}
                </option>
                <option value="manual" className="text-slate-900 dark:text-white">
                  {t("productForm.dueModeManual")}
                </option>
                <option value="disabled" className="text-slate-900 dark:text-white">
                  {t("products.editModal.dueModeDisabled")}
                </option>
              </select>

              {duePolicy === "fixed" && (
                <div className="sm:w-36">
                  <OptionalNumberInput
                    min={1}
                    aria-label={t("productForm.dueDays")}
                    value={dueDays}
                    onChange={(val) => {
                      markChecked("due_policy");
                      setDueDays(val);
                    }}
                    placeholder={
                      isBulk && initial.dueDaysC.mixed && !checkedFields.has("due_policy")
                        ? t("bulk.varies")
                        : t("productForm.dueDaysPlaceholder")
                    }
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:placeholder-slate-500"
                  />
                </div>
              )}
            </div>
          </BulkFieldRow>

          {duePolicy === "disabled" && (
            <p className={`text-xs text-slate-500 dark:text-slate-400 ${isBulk ? "pl-6" : ""}`}>
              {t("productForm.dueDateDisabledHint")}
            </p>
          )}

          {duePolicy !== "disabled" && (
            <div className="border-t border-slate-200 pt-2.5 dark:border-slate-800">
              <button
                type="button"
                aria-expanded={lifecycleOpen}
                onClick={() => setLifecycleOpen((open) => !open)}
                className="flex w-full items-center justify-between gap-2 text-left text-xs font-medium text-slate-700 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
              >
                <span className="inline-flex items-center gap-1.5">
                  {lifecycleOpen ? (
                    <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 text-slate-500" />
                  )}
                  {t("productForm.lifecycleRules")}
                </span>
                <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                  {lifecycleSummary}
                </span>
              </button>

              {lifecycleOpen && (
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {(
                    [
                      {
                        key: "default_due_days_on_open" as const,
                        label: t("productForm.onOpenDays"),
                        value: openDays,
                        setValue: setOpenDays,
                        mixed: initial.openDaysC.mixed,
                      },
                      {
                        key: "default_due_days_on_freeze" as const,
                        label: t("productForm.onFreezeDays"),
                        value: freezeDays,
                        setValue: setFreezeDays,
                        mixed: initial.freezeDaysC.mixed,
                      },
                      {
                        key: "default_due_days_on_thaw" as const,
                        label: t("productForm.onThawDays"),
                        value: thawDays,
                        setValue: setThawDays,
                        mixed: initial.thawDaysC.mixed,
                      },
                    ] as const
                  ).map((f) => {
                    const isChecked = checkedFields.has(f.key);
                    const willClear = isBulk && isChecked && f.value.trim() === "";
                    return (
                      <BulkFieldRow
                        key={f.key}
                        isBulk={isBulk}
                        label={f.label}
                        labelRight={
                          !isBulk && f.value !== "" ? (
                            <button
                              type="button"
                              aria-label={t("products.editModal.clearFieldAria", {
                                label: f.label,
                              })}
                              onClick={() => {
                                markChecked(f.key);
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
                          willClear ? (
                            <span className="block text-[11px] text-amber-700 dark:text-amber-300">
                              {t("bulk.willClear")}
                            </span>
                          ) : undefined
                        }
                      >
                        <OptionalNumberInput
                          min={1}
                          aria-label={f.label}
                          value={f.value}
                          onChange={(val) => {
                            markChecked(f.key);
                            f.setValue(val);
                          }}
                          placeholder={
                            isBulk && f.mixed && !isChecked ? t("bulk.varies") : undefined
                          }
                          className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:placeholder-slate-500"
                        />
                      </BulkFieldRow>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        <div
          data-testid="bulk-stock-replenishment-card"
          className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 dark:border-slate-800 dark:bg-slate-950/40"
        >
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            {t("productForm.stockAndReplenishment")}
          </h3>

          <BulkFieldRow
            isBulk={isBulk}
            label={t("productForm.trackPartialStock")}
            checked={checkedFields.has("track_partial_stock")}
            onCheckedChange={(c) => setFieldChecked("track_partial_stock", c)}
            checkboxAriaLabel={t("bulk.applyFieldAria", {
              label: t("products.editModal.trackPartialStockAria"),
            })}
          >
            <select
              aria-label={t("products.editModal.trackPartialStockAria")}
              value={trackPartialStock}
              onChange={(e) => {
                const val = e.target.value as PartialStockSelectValue;
                if (val === "__varies__") return;
                markChecked("track_partial_stock");
                setTrackPartialStock(val);
              }}
              className={`h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-medium dark:border-slate-700 dark:bg-slate-950 ${mutedSelectClass(
                trackPartialStock === "__varies__"
              )}`}
            >
              {trackPartialStock === "__varies__" && (
                <option value="__varies__">{t("bulk.varies")}</option>
              )}
              <option value="enabled" className="text-slate-900 dark:text-white">
                {t("products.editModal.partialStockEnabled")}
              </option>
              <option value="disabled" className="text-slate-900 dark:text-white">
                {t("products.editModal.partialStockDisabled")}
              </option>
            </select>
          </BulkFieldRow>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <BulkFieldRow
              isBulk={isBulk}
              label={t("productForm.minStockShortLabel")}
              labelRight={
                !isBulk && minVal !== "" ? (
                  <button
                    type="button"
                    aria-label={t("products.editModal.clearFieldAria", {
                      label: t("productForm.minStockShortLabel"),
                    })}
                    onClick={() => {
                      markChecked("minimum_value");
                      setMinVal("");
                    }}
                    className="text-[11px] font-medium text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400"
                  >
                    {t("common.clear")}
                  </button>
                ) : undefined
              }
              checked={checkedFields.has("minimum_value")}
              onCheckedChange={(c) => setFieldChecked("minimum_value", c)}
              checkboxAriaLabel={t("bulk.applyFieldAria", {
                label: t("productForm.minStockShortLabel"),
              })}
              hint={
                isBulk && checkedFields.has("minimum_value") && minVal.trim() === "" ? (
                  <span className="block text-[11px] text-amber-700 dark:text-amber-300">
                    {t("bulk.willClear")}
                  </span>
                ) : (
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                    {t("productForm.minStockHint")}
                  </span>
                )
              }
            >
              <OptionalNumberInput
                min={0}
                aria-label={t("productForm.minStockShortLabel")}
                value={minVal}
                onChange={(val) => {
                  markChecked("minimum_value");
                  setMinVal(val);
                }}
                placeholder={
                  isBulk && initial.minValC.mixed && !checkedFields.has("minimum_value")
                    ? t("bulk.varies")
                    : undefined
                }
                className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:placeholder-slate-500"
              />
            </BulkFieldRow>

            <BulkFieldRow
              isBulk={isBulk}
              label={t("productForm.replenishLeadDays")}
              labelRight={
                !isBulk && canEditLeadDays && replenishLeadDays !== "" ? (
                  <button
                    type="button"
                    aria-label={t("products.editModal.clearFieldAria", {
                      label: t("productForm.replenishLeadDays"),
                    })}
                    onClick={() => {
                      markChecked("replenish_lead_days");
                      setReplenishLeadDays("");
                    }}
                    className="text-[11px] font-medium text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400"
                  >
                    {t("common.clear")}
                  </button>
                ) : undefined
              }
              checked={canEditLeadDays && checkedFields.has("replenish_lead_days")}
              onCheckedChange={(c) => setFieldChecked("replenish_lead_days", c)}
              checkboxAriaLabel={t("bulk.applyFieldAria", {
                label: t("productForm.replenishLeadDays"),
              })}
              disabled={!canEditLeadDays}
              hint={
                isBulk &&
                canEditLeadDays &&
                checkedFields.has("replenish_lead_days") &&
                replenishLeadDays.trim() === "" ? (
                  <span className="block text-[11px] text-amber-700 dark:text-amber-300">
                    {t("bulk.willClear")}
                  </span>
                ) : (
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                    {canEditLeadDays
                      ? t("productForm.replenishLeadDaysHint")
                      : t("products.editModal.replenishLeadDaysDisabledHint")}
                  </span>
                )
              }
            >
              <OptionalNumberInput
                min={1}
                disabled={!canEditLeadDays}
                aria-label={t("productForm.replenishLeadDays")}
                value={canEditLeadDays ? replenishLeadDays : ""}
                onChange={(val) => {
                  markChecked("replenish_lead_days");
                  setReplenishLeadDays(val);
                }}
                placeholder={
                  isBulk &&
                  canEditLeadDays &&
                  initial.leadDaysC.mixed &&
                  !checkedFields.has("replenish_lead_days")
                    ? t("bulk.varies")
                    : t("productForm.replenishLeadDaysPlaceholder")
                }
                className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder-slate-400 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:placeholder-slate-500"
              />
            </BulkFieldRow>
          </div>
        </div>

        {printersEnabled && (
          <BulkFieldRow
            isBulk={isBulk}
            label={t("productForm.labelPrintMode")}
            checked={checkedFields.has("label_print_mode")}
            onCheckedChange={(c) => setFieldChecked("label_print_mode", c)}
            checkboxAriaLabel={t("bulk.applyFieldAria", {
              label: t("productForm.labelPrintMode"),
            })}
            className="max-w-xs"
          >
            <select
              aria-label={t("productForm.labelPrintMode")}
              value={labelPrintMode}
              onChange={(e) => {
                const val = e.target.value as LabelModeSelectValue;
                if (val === "__varies__") return;
                markChecked("label_print_mode");
                setLabelPrintMode(val);
              }}
              className={`h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950 ${mutedSelectClass(
                labelPrintMode === "__varies__"
              )}`}
            >
              {labelPrintMode === "__varies__" && (
                <option value="__varies__">{t("bulk.varies")}</option>
              )}
              <option value="per_item" className="text-slate-900 dark:text-white">
                {t("productForm.labelModes.per_item")}
              </option>
              <option value="single" className="text-slate-900 dark:text-white">
                {t("productForm.labelModes.single")}
              </option>
              <option value="none" className="text-slate-900 dark:text-white">
                {t("productForm.labelModes.none")}
              </option>
            </select>
          </BulkFieldRow>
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
          disabled={saving || checkedFields.size === 0}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 dark:hover:bg-indigo-500"
        >
          {saving
            ? t("common.saving")
            : isBulk
              ? t("products.editModal.saveChangesBulk", { count: products.length })
              : t("products.editModal.saveChanges")}
        </button>
      </div>
    </ModalSheet>
  );
};
