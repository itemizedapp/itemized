import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import {
  fetchProductPriceHistory,
  PriceHistory,
  PriceHistoryComparisonBasis,
  PriceHistoryRange,
  PriceHistorySummaryItem,
  ProductPriceHistoryResponse,
} from "../../api";
import i18n from "../../i18n";
import { formatMinorUnits, formatUnitLabel, formatUnitPrice } from "../../utils/currency";
import { formatDecimalNumber } from "../../utils/numberFormat";
import {
  buildStoreColorMap,
  formatCompactMeasurement,
  PriceHistoryChart,
  storeSeriesKey,
} from "./PriceHistoryChart";

const RANGE_OPTIONS: Array<{ value: PriceHistoryRange; labelKey: "priceHistory.range3m" | "priceHistory.range1y" | "common.all" }> = [
  { value: "3m", labelKey: "priceHistory.range3m" },
  { value: "1y", labelKey: "priceHistory.range1y" },
  { value: "all", labelKey: "common.all" },
];

function formatComparisonValuePair(
  priorAvg: number,
  latest: number,
  basis: PriceHistoryComparisonBasis,
  unit: string | null,
  currencyCode: string
): string {
  if (basis === "unit_price" && unit) {
    const left = formatUnitPrice(priorAvg, unit, currencyCode).split(" / ")[0];
    const right = formatUnitPrice(latest, unit, currencyCode);
    return `${left} → ${right}`;
  }
  return `${formatMinorUnits(Math.round(priorAvg), currencyCode)} → ${formatMinorUnits(Math.round(latest), currencyCode)}`;
}

function buildFallbackHistoryResponse(
  fallback: PriceHistory
): ProductPriceHistoryResponse {
  const entries = fallback.entries ?? [];
  const priced = entries.filter((e) => e.price_cents != null);
  const last = fallback.last_purchase;
  const lowest = fallback.lowest_price;
  const hasUnitOnLast = Boolean(last?.unit_price_cents != null && last?.unit_price_unit);
  const compBasis: PriceHistoryComparisonBasis = hasUnitOnLast ? "unit_price" : "item_price";
  const compUnit = hasUnitOnLast && last?.unit_price_unit ? last.unit_price_unit : null;

  return {
    range: "all",
    has_any_entries: entries.length > 0,
    total_priced_entries: priced.length,
    comparison_basis: compBasis,
    comparison_unit: compUnit,
    unit_trend_status: priced.length < 2 ? "insufficient_history" : hasUnitOnLast ? "available" : "no_measurements",
    last_purchase: last,
    lowest_price: lowest,
    trend: null,
    deal: null,
    store_summaries: [],
    entries: entries.map((e) => ({
      ...e,
      comparable_unit_price_cents:
        e.comparable_unit_price_cents ??
        (compUnit && e.unit_price_unit === compUnit ? e.unit_price_cents : null),
      comparable_unit_price_unit:
        e.comparable_unit_price_unit ??
        (compUnit && e.unit_price_unit === compUnit ? compUnit : null),
    })),
  };
}

function renderSummaryPriceContent(
  item: PriceHistorySummaryItem,
  activeMode: PriceHistoryComparisonBasis,
  currencyCode: string,
  options: { isLowestCard?: boolean; showMissingMeasHint?: boolean }
) {
  const measText = formatCompactMeasurement(item.measurement_value, item.measurement_unit);
  const effectiveUnitCents = item.comparable_unit_price_cents ?? item.unit_price_cents;
  const effectiveUnit = item.comparable_unit_price_unit ?? item.unit_price_unit;
  const hasUnit = effectiveUnitCents != null && Boolean(effectiveUnit);
  const showUnitHero = activeMode === "unit_price" && hasUnit;

  const primaryClass = options.isLowestCard
    ? "text-lg font-bold text-emerald-900 dark:text-emerald-200"
    : "text-lg font-bold text-slate-900 dark:text-white";
  const secondaryClass = options.isLowestCard
    ? "text-xs text-emerald-800 dark:text-emerald-300"
    : "text-xs text-slate-600 dark:text-slate-400";
  const metaClass = options.isLowestCard
    ? "mt-0.5 text-xs text-emerald-800 dark:text-emerald-300"
    : "mt-0.5 text-xs text-slate-600 dark:text-slate-400";

  const registerPrice = formatMinorUnits(item.price_cents, currencyCode);
  const unitPriceText =
    hasUnit && effectiveUnitCents != null && effectiveUnit
      ? formatUnitPrice(effectiveUnitCents, effectiveUnit, currencyCode)
      : null;

  return (
    <>
      <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className={primaryClass}>
          {showUnitHero && unitPriceText ? unitPriceText : registerPrice}
        </span>
        {measText ? (
          <span className={secondaryClass}>{`(${measText})`}</span>
        ) : !hasUnit && options.showMissingMeasHint ? (
          <span className="text-xs text-slate-500 dark:text-slate-400">{i18n.t("priceHistory.noMeasurement")}</span>
        ) : null}
      </div>
      <div className={metaClass}>
        {item.store_name || i18n.t("priceHistory.storeUnset")} &bull; {item.purchased_on_date}
        {showUnitHero
          ? ` • ${registerPrice}`
          : unitPriceText
            ? ` • ${unitPriceText}`
            : ""}
      </div>
    </>
  );
}

interface PriceHistorySectionProps {
  productId: number;
  fallbackPriceHistory: PriceHistory;
  currencyCode: string;
}

export const PriceHistorySection: React.FC<PriceHistorySectionProps> = ({
  productId,
  fallbackPriceHistory,
  currencyCode,
}) => {
  const { t } = useTranslation();
  const [range, setRange] = useState<PriceHistoryRange>("all");
  const [modeOverride, setModeOverride] = useState<PriceHistoryComparisonBasis | null>(null);
  const [showAllEntries, setShowAllEntries] = useState(false);

  useEffect(() => {
    setShowAllEntries(false);
  }, [productId, range]);

  const historyQuery = useQuery({
    queryKey: ["product-price-history", String(productId), range],
    queryFn: () => fetchProductPriceHistory(productId, range),
  });

  const apiData =
    historyQuery.data && Array.isArray(historyQuery.data.entries) ? historyQuery.data : null;

  const effectiveData = useMemo(
    () => apiData ?? buildFallbackHistoryResponse(fallbackPriceHistory),
    [apiData, fallbackPriceHistory]
  );

  const pricedCount = useMemo(
    () => effectiveData.entries.filter((e) => e.price_cents != null).length,
    [effectiveData.entries]
  );

  const visibleEntries = showAllEntries
    ? effectiveData.entries
    : effectiveData.entries.slice(0, 5);

  const canShowUnitChart = effectiveData.comparison_basis === "unit_price";
  const activeMode: PriceHistoryComparisonBasis = canShowUnitChart
    ? (modeOverride ?? "unit_price")
    : "item_price";

  const showModeToggle =
    (canShowUnitChart && pricedCount >= 2) ||
    effectiveData.unit_trend_status === "partial_or_incomparable";

  const storeColorMap = useMemo(
    () => buildStoreColorMap(effectiveData.entries),
    [effectiveData.entries]
  );

  const chartSubtitle = useMemo(() => {
    if (activeMode === "item_price") {
      if (effectiveData.comparison_basis === "unit_price" && effectiveData.trend) {
        return t("priceHistory.subtitleItemAnchored");
      }
      if (effectiveData.unit_trend_status === "partial_or_incomparable") {
        return t("priceHistory.subtitleUnitUnavailable");
      }
      return undefined;
    }
    if (effectiveData.comparison_unit) {
      return t("priceHistory.subtitleNormalized", {
        unit: formatUnitLabel(effectiveData.comparison_unit),
      });
    }
    return undefined;
  }, [activeMode, effectiveData, t]);

  const rangeWindowText =
    range === "3m"
      ? t("priceHistory.window3m")
      : range === "1y"
        ? t("priceHistory.window1y")
        : t("priceHistory.windowDefault");

  return (
    <div
      data-testid="price-history-section"
      className="space-y-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-4"
    >
      {/* Header + Segmented Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-slate-900 dark:text-white">{t("priceHistory.title")}</h3>

        {effectiveData.has_any_entries && (
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="radiogroup"
              aria-label={t("priceHistory.rangeAria")}
              className="inline-flex items-center rounded-lg border border-slate-300 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-900"
            >
              {RANGE_OPTIONS.map((opt) => {
                const selected = range === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setRange(opt.value)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      selected
                        ? "bg-white text-indigo-700 shadow-xs dark:bg-slate-800 dark:text-indigo-300"
                        : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                    }`}
                  >
                    {t(opt.labelKey)}
                  </button>
                );
              })}
            </div>

            {showModeToggle && (
              <div
                role="radiogroup"
                aria-label={t("priceHistory.modeAria")}
                className="inline-flex items-center rounded-lg border border-slate-300 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-900"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={activeMode === "unit_price"}
                  disabled={!canShowUnitChart}
                  onClick={() => {
                    if (canShowUnitChart) setModeOverride("unit_price");
                  }}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    activeMode === "unit_price"
                      ? "bg-white text-indigo-700 shadow-xs dark:bg-slate-800 dark:text-indigo-300"
                      : !canShowUnitChart
                        ? "cursor-not-allowed text-slate-400 opacity-50 dark:text-slate-500"
                        : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                  }`}
                >
                  {t("priceHistory.unitPrice")}
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={activeMode === "item_price"}
                  onClick={() => setModeOverride("item_price")}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    activeMode === "item_price"
                      ? "bg-white text-indigo-700 shadow-xs dark:bg-slate-800 dark:text-indigo-300"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                  }`}
                >
                  {t("priceHistory.itemPrice")}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {!effectiveData.has_any_entries ? (
        <div className="text-xs text-slate-600 dark:text-slate-400">
          {t("priceHistory.noHistory")}
        </div>
      ) : effectiveData.entries.length === 0 && range !== "all" ? (
        <div
          data-testid="price-history-empty-range"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-2.5 text-xs text-slate-600 dark:text-slate-400"
        >
          <span>{t("priceHistory.noPurchasesInRange", { window: rangeWindowText })}</span>
          <button
            type="button"
            onClick={() => setRange("all")}
            className="font-semibold text-indigo-700 hover:text-indigo-800 dark:text-indigo-300 dark:hover:text-indigo-200"
          >
            {t("priceHistory.viewAllHistory")}
          </button>
        </div>
      ) : (
        <>
          {(effectiveData.last_purchase || effectiveData.lowest_price) && (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {effectiveData.last_purchase && (
                <div
                  data-testid="price-history-last-card"
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3"
                >
                  <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {t("priceHistory.lastPrice")}
                  </div>
                  {renderSummaryPriceContent(
                    effectiveData.last_purchase,
                    activeMode,
                    currencyCode,
                    {
                      showMissingMeasHint:
                        effectiveData.unit_trend_status === "partial_or_incomparable",
                    }
                  )}

                  {(effectiveData.trend || effectiveData.deal) && (
                    <div className="mt-2 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {effectiveData.trend && (() => {
                          const tr = effectiveData.trend;
                          const basisWord =
                            tr.basis === "unit_price"
                              ? t("priceHistory.unitPriceLower")
                              : t("priceHistory.itemPriceLower");
                          const absPct = Math.abs(tr.percent_change);
                          const pctText = Number.isInteger(absPct)
                            ? String(absPct)
                            : formatDecimalNumber(absPct, {
                                minimumFractionDigits: 1,
                                maximumFractionDigits: 1,
                              });
                          const pillClass =
                            tr.direction === "up"
                              ? "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
                              : tr.direction === "down"
                                ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300"
                                : "bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200";
                          const label =
                            tr.direction === "up"
                              ? t("priceHistory.trendUp", { basis: basisWord, percent: pctText })
                              : tr.direction === "down"
                                ? t("priceHistory.trendDown", { basis: basisWord, percent: pctText })
                                : t("priceHistory.trendSteady", { basis: basisWord });
                          return (
                            <span
                              data-testid="price-history-trend-badge"
                              className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${pillClass}`}
                            >
                              {label}
                            </span>
                          );
                        })()}

                        {effectiveData.deal && (
                          <span
                            data-testid="price-history-deal-badge"
                            className="inline-flex items-center rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300"
                          >
                            {effectiveData.deal === "lowest"
                              ? t("priceHistory.dealLowest")
                              : t("priceHistory.dealNearLowest")}
                          </span>
                        )}
                      </div>

                      {effectiveData.trend && (
                        <div
                          data-testid="price-history-trend-subtext"
                          className="text-[11px] text-slate-600 dark:text-slate-400"
                        >
                          {effectiveData.trend.prior_count > 1
                            ? `${t("priceHistory.priorAvg", { count: effectiveData.trend.prior_count })} `
                            : ""}
                          {formatComparisonValuePair(
                            effectiveData.trend.prior_avg,
                            effectiveData.trend.latest,
                            effectiveData.trend.basis,
                            effectiveData.trend.unit,
                            currencyCode
                          )}
                          {effectiveData.unit_trend_status === "partial_or_incomparable"
                            ? t("priceHistory.unitTrendUnavailable")
                            : ""}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {effectiveData.lowest_price && (
                <div
                  data-testid="price-history-lowest-card"
                  className="rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/60 dark:bg-emerald-500/10 p-3"
                >
                  <div className="text-[11px] font-medium uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                    {t("priceHistory.lowestPrice")}
                    {pricedCount >= 2 && (
                      <span>
                        {effectiveData.comparison_basis === "unit_price"
                          ? t("priceHistory.byUnit")
                          : t("priceHistory.byItem")}
                      </span>
                    )}
                  </div>
                  {renderSummaryPriceContent(
                    effectiveData.lowest_price,
                    activeMode,
                    currencyCode,
                    { isLowestCard: true }
                  )}
                </div>
              )}
            </div>
          )}

          {range !== "all" &&
            pricedCount === 1 &&
            effectiveData.total_priced_entries >= 2 && (
              <div
                data-testid="price-history-single-range-note"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-600 dark:text-slate-400"
              >
                <span>
                  {t("priceHistory.singlePurchaseInRange", { window: rangeWindowText })}
                </span>
                <button
                  type="button"
                  onClick={() => setRange("all")}
                  className="font-semibold text-indigo-700 hover:text-indigo-800 dark:text-indigo-300 dark:hover:text-indigo-200"
                >
                  {t("priceHistory.viewAll")}
                </button>
              </div>
            )}

          <PriceHistoryChart
            entries={effectiveData.entries}
            mode={activeMode}
            comparisonUnit={effectiveData.comparison_unit}
            currencyCode={currencyCode}
            storeColorMap={storeColorMap}
            subtitle={chartSubtitle}
          />

          {effectiveData.store_summaries.length > 0 && (
            <div
              data-testid="price-history-store-summaries"
              className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3"
            >
              {effectiveData.store_summaries.map((store, idx) => {
                const color =
                  storeColorMap.get(storeSeriesKey(store.store_id, store.store_name)) ??
                  "#4f46e5";
                const highlightBest = idx === 0 && effectiveData.store_summaries.length >= 2;
                const useUnitInStrip =
                  effectiveData.comparison_basis === "unit_price" &&
                  store.lowest.comparable_unit_price_cents != null &&
                  store.lowest.comparable_unit_price_unit != null;

                const latestPrimary =
                  useUnitInStrip &&
                  store.latest.comparable_unit_price_cents != null &&
                  store.latest.comparable_unit_price_unit
                    ? formatUnitPrice(
                        store.latest.comparable_unit_price_cents,
                        store.latest.comparable_unit_price_unit,
                        currencyCode
                      )
                    : formatMinorUnits(store.latest.price_cents, currencyCode);

                const latestParen =
                  useUnitInStrip && store.latest.comparable_unit_price_cents != null
                    ? formatMinorUnits(store.latest.price_cents, currencyCode)
                    : null;

                const lowestPrimary =
                  useUnitInStrip &&
                  store.lowest.comparable_unit_price_cents != null &&
                  store.lowest.comparable_unit_price_unit
                    ? formatUnitPrice(
                        store.lowest.comparable_unit_price_cents,
                        store.lowest.comparable_unit_price_unit,
                        currencyCode
                      )
                    : formatMinorUnits(store.lowest.price_cents, currencyCode);

                const lowestParen =
                  useUnitInStrip &&
                  store.lowest.price_cents !== store.latest.price_cents
                    ? formatMinorUnits(store.lowest.price_cents, currencyCode)
                    : null;

                return (
                  <div
                    key={store.store_id}
                    data-testid={`store-summary-card-${store.store_id}`}
                    className={`rounded-xl border px-3 py-2.5 ${
                      highlightBest
                        ? "border-emerald-200 bg-emerald-50/40 dark:border-emerald-500/30 dark:bg-emerald-500/10"
                        : "border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-white">
                        <span
                          className="inline-block h-2 w-2 rounded-full"
                          style={{ backgroundColor: color }}
                        />
                        {store.store_name}
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        {store.last_purchased_date}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-xs">
                      <span className="text-slate-600 dark:text-slate-400">
                        {t("priceHistory.latest")}{" "}
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {latestPrimary}
                        </span>
                        {latestParen && (
                          <span className="ml-1 text-slate-500 dark:text-slate-400">
                            ({latestParen})
                          </span>
                        )}
                      </span>
                      <span className="text-slate-600 dark:text-slate-400">
                        {t("priceHistory.lowest")}{" "}
                        <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                          {lowestPrimary}
                        </span>
                        {lowestParen && (
                          <span className="ml-1 text-slate-500 dark:text-slate-400">
                            ({lowestParen})
                          </span>
                        )}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="@container">
          {/* Mobile stacked purchase rows */}
          <div className="space-y-2 nav:@[680px]:hidden">
            {visibleEntries.map((entry, idx) => (
              <div
                key={`${entry.purchased_on_date}-${entry.store_id ?? "none"}-${entry.variant_id ?? "none"}-${entry.price_cents ?? "none"}-${idx}`}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-medium text-slate-900 dark:text-white">
                    {entry.store_name || t("priceHistory.storeUnset")}
                    {entry.quantity > 1 && (
                      <span className="ml-1.5 rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[11px] text-slate-700 dark:text-slate-300">
                        ×{entry.quantity}
                      </span>
                    )}
                  </div>
                  <div className="text-slate-600 dark:text-slate-400">
                    {entry.purchased_on_date}
                    {entry.variant_name && entry.variant_name !== "Default"
                      ? ` · ${entry.variant_name}`
                      : ""}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="font-semibold text-slate-900 dark:text-white">
                    {entry.price_cents != null
                      ? formatMinorUnits(entry.price_cents, currencyCode)
                      : "—"}
                  </div>
                  {entry.unit_price_cents != null && entry.unit_price_unit && (
                    <div className="text-[11px] text-slate-600 dark:text-slate-400">
                      {formatUnitPrice(entry.unit_price_cents, entry.unit_price_unit, currencyCode)}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Desktop table */}
          <div className="hidden overflow-x-auto nav:@[680px]:block">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 font-semibold uppercase text-slate-600 dark:text-slate-400">
                <tr>
                  <th className="py-2 pr-3 font-semibold">{t("priceHistory.colDate")}</th>
                  <th className="py-2 pr-3 font-semibold">{t("priceHistory.colStore")}</th>
                  <th className="py-2 pr-3 font-semibold">{t("priceHistory.colVariant")}</th>
                  <th className="py-2 pr-3 font-semibold">{t("priceHistory.colQty")}</th>
                  <th className="py-2 pr-3 font-semibold">{t("priceHistory.colItemPrice")}</th>
                  <th className="py-2 text-right font-semibold">{t("priceHistory.colUnitPrice")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
                {visibleEntries.map((entry, idx) => (
                  <tr
                    key={`${entry.purchased_on_date}-${entry.store_id ?? "none"}-${entry.variant_id ?? "none"}-${entry.price_cents ?? "none"}-${idx}`}
                  >
                    <td className="py-2 pr-3 text-slate-700 dark:text-slate-300">
                      {entry.purchased_on_date}
                    </td>
                    <td className="py-2 pr-3 font-medium text-slate-900 dark:text-white">
                      {entry.store_name || "—"}
                    </td>
                    <td className="py-2 pr-3 text-slate-600 dark:text-slate-400">
                      {entry.variant_name || "—"}
                    </td>
                    <td className="py-2 pr-3 text-slate-700 dark:text-slate-300">
                      {entry.quantity}
                    </td>
                    <td className="py-2 pr-3 font-semibold text-slate-900 dark:text-white">
                      {entry.price_cents != null
                        ? formatMinorUnits(entry.price_cents, currencyCode)
                        : "—"}
                    </td>
                    <td className="py-2 text-right text-slate-600 dark:text-slate-400">
                      {entry.unit_price_cents != null && entry.unit_price_unit
                        ? formatUnitPrice(
                            entry.unit_price_cents,
                            entry.unit_price_unit,
                            currencyCode
                          )
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </div>

          {effectiveData.entries.length > 5 && (
            <div className="flex justify-center">
              <button
                type="button"
                aria-expanded={showAllEntries}
                onClick={() => setShowAllEntries((prev) => !prev)}
                className="rounded-lg px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 hover:text-indigo-800 dark:text-indigo-300 dark:hover:bg-indigo-500/15 dark:hover:text-indigo-200"
              >
                {showAllEntries
                  ? t("priceHistory.showFewer")
                  : t("priceHistory.showAllPurchases", { count: effectiveData.entries.length })}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};
