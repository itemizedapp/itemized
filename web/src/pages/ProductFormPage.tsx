import React, { useEffect, useMemo, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight } from "lucide-react";
import { ApiError, apiFetch, Category, fetchCategoryFields, invalidateInventoryQueries, LabelPrintMode, Location, Product, ProductDetailResponse, useDefaultLabelPrintMode, usePrintersEnabled } from "../api";
import {
  CustomFieldDraftMap,
  CustomFieldInputs,
  customFieldsToDraft,
  serializeCustomFieldsDraft,
  validateRequiredCustomFieldsDraft,
} from "../components/CustomFieldsInputs";
import { HierarchyCreateInput, HierarchySelect } from "../components/HierarchySelect";
import { OptionalNumberInput } from "../components/NumberInput";
import {
  EMPTY_MEASUREMENT,
  MeasurementDraft,
  MeasurementFields,
  measurementFromEntity,
  measurementToPayload,
} from "../components/MeasurementFields";

export const ProductFormPage: React.FC = () => {
  const { t } = useTranslation();
  const { id } = useParams();
  const isEdit = Boolean(id);
  const location = useLocation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const printersEnabled = usePrintersEnabled();
  const defaultLabelPrintMode = useDefaultLabelPrintMode();

  const { data: catData } = useQuery({
    queryKey: ["categories"],
    queryFn: () => apiFetch<{ categories: Category[] }>("/api/categories"),
  });
  const { data: locData } = useQuery({
    queryKey: ["locations"],
    queryFn: () => apiFetch<{ locations: Location[] }>("/api/locations"),
  });
  const { data: existing } = useQuery({
    queryKey: ["product", id],
    queryFn: () => apiFetch<{ product: Product }>(`/api/products/${id}`),
    enabled: isEdit,
  });

  const [name, setName] = useState("");
  const [categoryId, setCategoryId] = useState<number>(0);
  const [locationId, setLocationId] = useState<number>(0);
  const [dueDays, setDueDays] = useState("");
  const [openDays, setOpenDays] = useState("");
  const [freezeDays, setFreezeDays] = useState("");
  const [thawDays, setThawDays] = useState("");
  const [trackDueDates, setTrackDueDates] = useState(true);
  const [dueMode, setDueMode] = useState<"rolling" | "fixed" | "manual">("rolling");
  const [lifecycleOpen, setLifecycleOpen] = useState(false);
  const [useItemNames, setUseItemNames] = useState(false);
  const [useItemMeasurements, setUseItemMeasurements] = useState(false);
  const [minVal, setMinVal] = useState("");
  const [trackPartialStock, setTrackPartialStock] = useState(false);
  const [replenishLeadDays, setReplenishLeadDays] = useState("");
  const [printMode, setPrintMode] = useState<LabelPrintMode>(() => defaultLabelPrintMode);
  const printModeManuallyEditedRef = useRef(false);
  const [measurement, setMeasurement] = useState<MeasurementDraft>(EMPTY_MEASUREMENT);
  const [cfDraft, setCfDraft] = useState<CustomFieldDraftMap>({});
  const [cfDirtyKeys, setCfDirtyKeys] = useState<Set<string>>(() => new Set());
  const [cfSensitiveRevealed, setCfSensitiveRevealed] = useState(false);
  const [cfRevealing, setCfRevealing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const locationManuallyEditedRef = useRef(false);

  const { data: catFieldsData } = useQuery({
    queryKey: ["category-fields", categoryId],
    queryFn: () => fetchCategoryFields(categoryId),
    enabled: categoryId > 0,
  });
  const productFields = useMemo(
    () => (catFieldsData?.fields ?? []).filter((f) => f.scope === "product"),
    [catFieldsData]
  );
  const [conflictProduct, setConflictProduct] = useState<{ id: number; name: string } | null>(null);
  const [similarProducts, setSimilarProducts] = useState<Product[]>([]);

  useEffect(() => {
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      setSimilarProducts([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await apiFetch<{ products: Product[] }>(
          `/api/products?status=all&q=${encodeURIComponent(trimmed)}`
        );
        if (!cancelled) {
          const editId = id ? Number(id) : null;
          setSimilarProducts(
            (res.products || []).filter((p) => p.id !== editId).slice(0, 5)
          );
        }
      } catch {
        if (!cancelled) setSimilarProducts([]);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [name, id]);

  useEffect(() => {
    if (existing?.product) {
      const p = existing.product;
      setName(p.name);
      setCategoryId(p.category_id);
      setLocationId(p.default_location_id);
      setDueDays(p.default_due_days != null ? String(p.default_due_days) : "");
      setOpenDays(p.default_due_days_on_open != null ? String(p.default_due_days_on_open) : "");
      setFreezeDays(p.default_due_days_on_freeze != null ? String(p.default_due_days_on_freeze) : "");
      setThawDays(p.default_due_days_on_thaw != null ? String(p.default_due_days_on_thaw) : "");
      setTrackDueDates(!p.disable_due_date);
      setDueMode(
        p.use_average_for_due_date
          ? "rolling"
          : p.default_due_days != null
            ? "fixed"
            : "manual"
      );
      setLifecycleOpen(
        p.default_due_days_on_open != null ||
          p.default_due_days_on_freeze != null ||
          p.default_due_days_on_thaw != null
      );
      setUseItemNames(Boolean(p.use_item_names));
      setUseItemMeasurements(Boolean(p.use_item_measurements));
      setMinVal(p.minimum_value != null ? String(p.minimum_value) : "");
      setTrackPartialStock(Boolean(p.track_partial_stock));
      setReplenishLeadDays(p.replenish_lead_days != null ? String(p.replenish_lead_days) : "");
      setPrintMode(p.label_print_mode);
      setMeasurement(measurementFromEntity(p));
    }
  }, [existing]);

  useEffect(() => {
    if (!isEdit && !printModeManuallyEditedRef.current) {
      setPrintMode(defaultLabelPrintMode);
    }
  }, [isEdit, defaultLabelPrintMode]);

  useEffect(() => {
    const p = existing?.product;
    if (!p?.custom_fields || productFields.length === 0) return;
    if (cfDirtyKeys.size > 0 || cfSensitiveRevealed) return;
    setCfDraft(customFieldsToDraft(productFields, p.custom_fields));
  }, [existing?.product, productFields, cfDirtyKeys.size, cfSensitiveRevealed]);

  const handleRevealSensitive = async () => {
    if (!id || cfRevealing) return;
    setCfRevealing(true);
    setError(null);
    try {
      const res = await apiFetch<ProductDetailResponse>(`/api/products/${id}?include_sensitive=true`);
      setCfSensitiveRevealed(true);
      setCfDraft((prev) => {
        const next = { ...prev };
        for (const f of productFields) {
          if (!cfDirtyKeys.has(f.key) && res.product.custom_fields?.[f.key] !== undefined) {
            const val = res.product.custom_fields[f.key];
            next[f.key] = f.field_type === "boolean" ? (val ? "true" : "false") : String(val);
          }
        }
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : t("productForm.revealSensitiveError"));
    } finally {
      setCfRevealing(false);
    }
  };

  useEffect(() => {
    if (!isEdit) {
      if (!categoryId && catData?.categories?.[0]) {
        const firstCat = catData.categories[0];
        setCategoryId(firstCat.id);
        if (!locationManuallyEditedRef.current) {
          const effLocId = firstCat.effective_default_location_id;
          if (effLocId && locData?.locations?.some((l) => l.id === effLocId)) {
            setLocationId(effLocId);
          } else if (!locationId && locData?.locations?.[0]) {
            setLocationId(locData.locations[0].id);
          }
        }
        return;
      }
      if (!locationId && !locationManuallyEditedRef.current && locData?.locations?.[0]) {
        const selectedCat = catData?.categories?.find((c) => c.id === categoryId);
        const effLocId = selectedCat?.effective_default_location_id;
        if (effLocId && locData.locations.some((l) => l.id === effLocId)) {
          setLocationId(effLocId);
        } else {
          setLocationId(locData.locations[0].id);
        }
      }
    }
  }, [isEdit, categoryId, locationId, catData, locData]);

  const handleCategoryChange = (nextCategoryId: number) => {
    setCategoryId(nextCategoryId);
    if (!isEdit && !locationManuallyEditedRef.current) {
      const selectedCat = catData?.categories?.find((c) => c.id === nextCategoryId);
      const effLocId = selectedCat?.effective_default_location_id;
      if (effLocId && locData?.locations?.some((l) => l.id === effLocId)) {
        setLocationId(effLocId);
      }
    }
  };

  const handleCreateCategory = async (input: HierarchyCreateInput): Promise<Category> => {
    const res = await apiFetch<{ category: Category }>("/api/categories", {
      method: "POST",
      body: JSON.stringify({ name: input.name, parent_id: input.parent_id }),
    });
    qc.setQueryData<{ categories: Category[] }>(["categories"], (prev) => ({
      categories: [...(prev?.categories || []), res.category],
    }));
    void qc.invalidateQueries({ queryKey: ["categories"] });
    return res.category;
  };

  const handleCreateLocation = async (input: HierarchyCreateInput): Promise<Location> => {
    locationManuallyEditedRef.current = true;
    const res = await apiFetch<{ location: Location }>("/api/locations", {
      method: "POST",
      body: JSON.stringify({
        name: input.name,
        parent_id: input.parent_id,
        is_freezer: Boolean(input.is_freezer),
      }),
    });
    qc.setQueryData<{ locations: Location[] }>(["locations"], (prev) => ({
      locations: [...(prev?.locations || []), res.location],
    }));
    void qc.invalidateQueries({ queryKey: ["locations"] });
    return res.location;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setConflictProduct(null);
    const reqErr = validateRequiredCustomFieldsDraft(productFields, cfDraft, {
      dirtyKeys: isEdit ? cfDirtyKeys : undefined,
      existingSensitiveSet: isEdit ? existing?.product?.sensitive_fields_set : undefined,
    });
    if (reqErr) {
      setError(reqErr);
      return;
    }
    const cfSerialized = serializeCustomFieldsDraft(
      productFields,
      cfDraft,
      isEdit ? cfDirtyKeys : undefined
    );
    if (cfSerialized.error) {
      setError(cfSerialized.error);
      return;
    }
    const customFieldsPayload = isEdit
      ? cfSerialized.payload
      : Object.fromEntries(
          Object.entries(cfSerialized.payload).filter(([, v]) => v !== null)
        );
    const body = {
      name,
      category_id: categoryId,
      default_location_id: locationId,
      default_due_days: dueMode === "fixed" && dueDays ? Number(dueDays) : null,
      default_due_days_on_open: openDays ? Number(openDays) : null,
      default_due_days_on_freeze: freezeDays ? Number(freezeDays) : null,
      default_due_days_on_thaw: thawDays ? Number(thawDays) : null,
      use_average_for_due_date: dueMode === "rolling",
      disable_due_date: !trackDueDates,
      use_item_names: useItemNames,
      use_item_measurements: useItemMeasurements,
      minimum_value: minVal ? Number(minVal) : null,
      manually_added_to_shopping_list: existing?.product?.manually_added_to_shopping_list ?? false,
      track_partial_stock: trackPartialStock,
      replenish_lead_days:
        trackPartialStock && minVal && Number(minVal) >= 1 && replenishLeadDays
          ? Number(replenishLeadDays)
          : null,
      label_print_mode: printMode,
      ...measurementToPayload(measurement, { allowUnitOnly: useItemMeasurements }),
      ...(Object.keys(customFieldsPayload).length > 0 ? { custom_fields: customFieldsPayload } : {}),
    };
    try {
      const res = await apiFetch<{ product: Product }>(isEdit ? `/api/products/${id}` : "/api/products", {
        method: isEdit ? "PATCH" : "POST",
        body: JSON.stringify(body),
      });
      if (isEdit && res.product) {
        qc.setQueryData<{ product: Product; variants?: unknown[]; items?: unknown[] }>(
          ["product", String(res.product.id)],
          (prev) => (prev ? { ...prev, product: res.product } : prev)
        );
      }
      invalidateInventoryQueries(qc);
      navigate(`/products/${res.product.id}`, { state: location.state });
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.data?.existing_product) {
        const ep = err.data.existing_product as { id?: number; name?: string };
        if (typeof ep.id === "number" && typeof ep.name === "string") {
          setConflictProduct({ id: ep.id, name: ep.name });
        }
      }
      setError(err instanceof Error ? err.message : t("productForm.saveFailed"));
    }
  };

  return (
    <form onSubmit={handleSubmit} className="mx-auto max-w-2xl space-y-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-6">
      <h2 className="text-lg font-semibold text-slate-900 dark:text-white">{isEdit ? t("productForm.editTitle") : t("productForm.newTitle")}</h2>
      {error && (
        <div role="alert" className="rounded-lg bg-rose-50 dark:bg-rose-500/15 px-3 py-2 text-sm text-rose-800 dark:text-rose-200">
          <span>{error}</span>
          {conflictProduct && (
            <>
              {" "}
              <Link to={`/products/${conflictProduct.id}`} className="font-semibold underline hover:text-slate-900 dark:hover:text-white">
                {t("productForm.viewExisting", { name: conflictProduct.name })}
              </Link>
            </>
          )}
        </div>
      )}

      <div className="space-y-1.5">
        <label className="block text-xs text-slate-600 dark:text-slate-400">
          {t("productForm.nameLabel")}
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("productForm.namePlaceholder")}
            className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
          />
        </label>
        <p className="text-xs text-slate-500">
          <Trans
            i18nKey="productForm.nameHint"
            components={{ example: <span className="text-slate-600 dark:text-slate-400" /> }}
          />
        </p>
        {similarProducts.length > 0 && (
          <div
            data-testid="product-form-similar-products"
            className="space-y-1 rounded-lg border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-3 py-2"
          >
            <div className="text-xs font-medium text-amber-900 dark:text-amber-200">{t("productForm.similarHeading")}</div>
            <ul className="space-y-1">
              {similarProducts.map((p) => {
                const isExact = p.name.trim().toLowerCase() === name.trim().toLowerCase();
                return (
                  <li key={p.id} className="flex items-center justify-between gap-2 text-xs">
                    <Link to={`/products/${p.id}`} className="font-medium text-slate-900 dark:text-slate-100 hover:text-indigo-800 dark:hover:text-indigo-300 hover:underline">
                      {p.name}
                    </Link>
                    <span className="flex items-center gap-2">
                      {isExact && (
                        <span className="rounded bg-rose-100 dark:bg-rose-500/20 px-1.5 py-0.5 text-[11px] font-semibold text-rose-800 dark:text-rose-200">
                          {t("productForm.exactMatch")}
                        </span>
                      )}
                      <span className="text-slate-600 dark:text-slate-400">{p.category_name}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="block text-xs text-slate-600 dark:text-slate-400">
          <div className="mb-1">{t("productForm.category")}</div>
          <HierarchySelect
            items={catData?.categories || []}
            value={categoryId || null}
            onChange={(v) => handleCategoryChange(v || 0)}
            placeholder={t("productForm.selectCategory")}
            ariaLabel={t("productForm.category")}
            onCreate={handleCreateCategory}
            createEntityLabel={t("productForm.createCategoryLabel")}
          />
        </div>
        <div className="block text-xs text-slate-600 dark:text-slate-400">
          <div className="mb-1">{t("productForm.defaultLocation")}</div>
          <HierarchySelect
            items={locData?.locations || []}
            value={locationId || null}
            onChange={(v) => {
              locationManuallyEditedRef.current = true;
              setLocationId(v || 0);
            }}
            placeholder={t("productForm.selectLocation")}
            ariaLabel={t("productForm.defaultLocation")}
            onCreate={handleCreateLocation}
            createEntityLabel={t("productForm.createLocationLabel")}
            showFreezerOption
          />
        </div>
      </div>

      {(() => {
        const lifecycleSummaryParts: string[] = [];
        if (openDays) lifecycleSummaryParts.push(t("productForm.lifecycleOpen", { days: openDays }));
        if (freezeDays) lifecycleSummaryParts.push(t("productForm.lifecycleFreeze", { days: freezeDays }));
        if (thawDays) lifecycleSummaryParts.push(t("productForm.lifecycleThaw", { days: thawDays }));
        const lifecycleSummary =
          lifecycleSummaryParts.length > 0
            ? lifecycleSummaryParts.join(" · ")
            : t("productForm.lifecycleNone");
        return (
          <div
            data-testid="due-date-tracking-card"
            className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 p-4"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{t("productForm.dueDateTracking")}</h3>
                {!trackDueDates && (
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {t("productForm.dueDateDisabledHint")}
                  </p>
                )}
              </div>
              <label className="flex shrink-0 cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={trackDueDates}
                  onChange={(e) => setTrackDueDates(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                {t("productForm.trackDueDates")}
              </label>
            </div>

            {trackDueDates && (
              <>
                <div className="space-y-2">
                  <div className="text-xs text-slate-600 dark:text-slate-400">{t("productForm.defaultOnPurchase")}</div>
                  <div
                    role="radiogroup"
                    aria-label={t("productForm.defaultOnPurchase")}
                    className="grid grid-cols-3 gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-1"
                  >
                    {(
                      [
                        { value: "rolling", label: t("productForm.dueModeRolling") },
                        { value: "fixed", label: t("productForm.dueModeFixed") },
                        { value: "manual", label: t("productForm.dueModeManual") },
                      ] as const
                    ).map((opt) => {
                      const active = dueMode === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => setDueMode(opt.value)}
                          className={`rounded-md px-2 py-1.5 text-xs font-medium leading-tight break-words transition ${
                            active
                              ? "bg-indigo-600 text-white shadow-sm"
                              : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                  {dueMode === "fixed" && (
                    <label className="block max-w-[180px] text-xs text-slate-600 dark:text-slate-400">
                      {t("productForm.dueDays")}
                      <OptionalNumberInput
                        value={dueDays}
                        onChange={setDueDays}
                        placeholder={t("productForm.dueDaysPlaceholder")}
                        className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                      />
                    </label>
                  )}
                </div>

                <div className="border-t border-slate-200 dark:border-slate-800 pt-2.5">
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
                      <label className="block text-xs text-slate-600 dark:text-slate-400">
                        {t("productForm.onOpenDays")}
                        <OptionalNumberInput
                          value={openDays}
                          onChange={setOpenDays}
                          className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                        />
                      </label>
                      <label className="block text-xs text-slate-600 dark:text-slate-400">
                        {t("productForm.onFreezeDays")}
                        <OptionalNumberInput
                          value={freezeDays}
                          onChange={setFreezeDays}
                          className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                        />
                      </label>
                      <label className="block text-xs text-slate-600 dark:text-slate-400">
                        {t("productForm.onThawDays")}
                        <OptionalNumberInput
                          value={thawDays}
                          onChange={setThawDays}
                          className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                        />
                      </label>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        );
      })()}

      {(() => {
        const minNum = minVal ? Number(minVal) : 0;
        const canSetLeadDays = trackPartialStock && Number.isFinite(minNum) && minNum >= 1;
        return (
          <div
            data-testid="stock-replenishment-card"
            className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 p-4"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  {t("productForm.stockAndReplenishment")}
                </h3>
                {trackPartialStock && (
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {t("productForm.trackPartialStockDescription")}
                  </p>
                )}
              </div>
              <label className="flex shrink-0 cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={trackPartialStock}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setTrackPartialStock(checked);
                    if (!checked) {
                      setReplenishLeadDays("");
                    }
                  }}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                {t("productForm.trackPartialStock")}
              </label>
            </div>

            <div className={`grid grid-cols-1 gap-4 ${trackPartialStock ? "sm:grid-cols-2" : ""}`}>
              <label className={`block text-xs text-slate-600 dark:text-slate-400 ${trackPartialStock ? "" : "sm:max-w-xs"}`}>
                {t("productForm.minStockShortLabel")}
                <OptionalNumberInput
                  value={minVal}
                  onChange={setMinVal}
                  className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                />
                <span className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400">
                  {t("productForm.minStockHint")}
                </span>
              </label>
              {trackPartialStock && (
                <label className="block text-xs text-slate-600 dark:text-slate-400">
                  {t("productForm.replenishLeadDays")}
                  <OptionalNumberInput
                    value={canSetLeadDays ? replenishLeadDays : ""}
                    onChange={setReplenishLeadDays}
                    disabled={!canSetLeadDays}
                    placeholder={t("productForm.replenishLeadDaysPlaceholder")}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                  <span className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400">
                    {canSetLeadDays
                      ? t("productForm.replenishLeadDaysHint")
                      : t("productForm.replenishLeadDaysRequiresMin")}
                  </span>
                </label>
              )}
            </div>
          </div>
        );
      })()}

      {printersEnabled && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="block text-xs text-slate-600 dark:text-slate-400">
            {t("productForm.labelPrintMode")}
            <select value={printMode} onChange={(e) => { printModeManuallyEditedRef.current = true; setPrintMode(e.target.value as LabelPrintMode); }} className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white">
              <option value="per_item">{t("productForm.labelModes.per_item")}</option>
              <option value="single">{t("productForm.labelModes.single")}</option>
              <option value="none">{t("productForm.labelModes.none")}</option>
            </select>
          </label>
        </div>
      )}

      <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
        <input type="checkbox" checked={useItemNames} onChange={(e) => setUseItemNames(e.target.checked)} />
        <span>
          {t("productForm.useItemNames")}{" "}
          <span className="text-xs text-slate-500">{t("productForm.useItemNamesHint")}</span>
        </span>
      </label>

      <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
        <input
          type="checkbox"
          checked={useItemMeasurements}
          onChange={(e) => {
            const checked = e.target.checked;
            setUseItemMeasurements(checked);
            if (checked) {
              setMeasurement((prev) => ({ ...prev, value: "" }));
            }
          }}
        />
        <span>
          {t("productForm.useItemMeasurements")}{" "}
          <span className="text-xs text-slate-500">{t("productForm.useItemMeasurementsHint")}</span>
        </span>
      </label>

      <MeasurementFields
        value={measurement}
        onChange={setMeasurement}
        ariaPrefix={t("productForm.measurementAriaPrefix")}
        allowUnitOnly={useItemMeasurements}
      />

      {productFields.length > 0 && (
        <div
          data-testid="product-form-custom-fields"
          className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800"
        >
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
            {productFields.some((f) => f.required)
              ? t("productForm.customFieldsHeading")
              : t("productForm.customFieldsOptionalHeading")}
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
            sensitiveSet={existing?.product?.sensitive_fields_set}
            sensitiveRevealed={cfSensitiveRevealed}
            revealingSensitive={cfRevealing}
            onRevealSensitive={isEdit ? () => void handleRevealSensitive() : undefined}
            ariaPrefix={t("productForm.customFieldAriaPrefix")}
          />
        </div>
      )}

      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => navigate(-1)} className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800">{t("common.cancel")}</button>
        <button type="submit" className="rounded-lg bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500">{t("common.save")}</button>
      </div>
    </form>
  );
};
