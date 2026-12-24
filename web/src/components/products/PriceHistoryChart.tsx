import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { PriceHistoryComparisonBasis, PriceHistoryEntry } from "../../api";
import i18n from "../../i18n";
import { formatMinorUnits, formatUnitLabel, formatUnitPrice } from "../../utils/currency";
import { formatDecimalNumber } from "../../utils/numberFormat";

export const STORE_SERIES_COLORS = [
  "#4f46e5", // indigo-600
  "#0d9488", // teal-600
  "#d97706", // amber-600
  "#e11d48", // rose-600
  "#0284c7", // sky-600
  "#7c3aed", // violet-600
];

const UNSET_STORE_COLOR = "#64748b"; // slate-500

export function storeSeriesKey(storeId: number | null, storeName?: string): string {
  if (storeId != null) return `store:${storeId}`;
  return storeName ? `name:${storeName}` : "store:unset";
}

export function buildStoreColorMap(entries: PriceHistoryEntry[]): Map<string, string> {
  const map = new Map<string, string>();
  let idx = 0;
  for (const entry of entries) {
    const key = storeSeriesKey(entry.store_id, entry.store_name);
    if (map.has(key)) continue;
    if (entry.store_id == null && !entry.store_name) {
      map.set(key, UNSET_STORE_COLOR);
    } else {
      map.set(key, STORE_SERIES_COLORS[idx % STORE_SERIES_COLORS.length]);
      idx++;
    }
  }
  return map;
}

export function formatCompactMeasurement(
  value?: number | null,
  unit?: string | null,
  locale?: string
): string | null {
  if (value == null || !unit) return null;
  const formattedVal = formatDecimalNumber(value, { locale, maximumFractionDigits: 2 });
  return `${formattedVal} ${formatUnitLabel(unit)}`;
}

function formatChartTickValue(
  minorUnits: number,
  mode: PriceHistoryComparisonBasis,
  comparisonUnit: string | null,
  currencyCode: string
): string {
  if (mode === "unit_price" && comparisonUnit) {
    return formatUnitPrice(minorUnits, comparisonUnit, currencyCode);
  }
  return formatMinorUnits(Math.round(minorUnits), currencyCode);
}

function formatShortDate(isoDate: string, locale?: string): string {
  const parsed = Date.parse(`${isoDate}T00:00:00Z`);
  if (!Number.isFinite(parsed)) return isoDate;
  const resolved = locale || i18n.resolvedLanguage || i18n.language || undefined;
  return new Intl.DateTimeFormat(resolved, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(parsed));
}

interface PlottedPoint {
  id: string;
  entry: PriceHistoryEntry;
  storeKey: string;
  storeLabel: string;
  color: string;
  value: number;
  x: number;
  y: number;
  timestamp: number;
}

interface PriceHistoryChartProps {
  entries: PriceHistoryEntry[];
  mode: PriceHistoryComparisonBasis;
  comparisonUnit: string | null;
  currencyCode: string;
  storeColorMap: Map<string, string>;
  subtitle?: string;
}

export const PriceHistoryChart: React.FC<PriceHistoryChartProps> = ({
  entries,
  mode,
  comparisonUnit,
  currencyCode,
  storeColorMap,
  subtitle,
}) => {
  const { t } = useTranslation();
  const [activePointId, setActivePointId] = useState<string | null>(null);
  const [pinnedPointId, setPinnedPointId] = useState<string | null>(null);
  const [containerEl, setContainerEl] = useState<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState<number>(640);

  useEffect(() => {
    if (!containerEl) return;
    const updateWidth = (w: number) => {
      if (Number.isFinite(w) && w > 0) {
        setContainerWidth(Math.max(240, Math.round(w)));
      }
    };
    updateWidth(containerEl.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((obsEntries) => {
      for (const entry of obsEntries) {
        updateWidth(entry.contentRect.width);
      }
    });
    observer.observe(containerEl);
    return () => observer.disconnect();
  }, [containerEl]);

  const isNarrow = containerWidth < 480;
  const svgWidth = containerWidth;
  const svgHeight = isNarrow ? 176 : 212;
  const padLeft = isNarrow ? 48 : 64;
  const padRight = isNarrow ? 12 : 20;
  const padTop = 14;
  const padBottom = 26;
  const plotWidth = Math.max(120, svgWidth - padLeft - padRight);
  const plotHeight = svgHeight - padTop - padBottom;

  const chartModel = useMemo(() => {
    const pricedChronological = entries
      .filter((e) => e.price_cents != null)
      .slice()
      .reverse();

    const rawPoints: Array<{
      id: string;
      entry: PriceHistoryEntry;
      storeKey: string;
      storeLabel: string;
      color: string;
      value: number;
      timestamp: number;
    }> = [];

    pricedChronological.forEach((entry, idx) => {
      let val: number | null = null;
      if (mode === "unit_price") {
        if (entry.comparable_unit_price_cents != null) {
          val = entry.comparable_unit_price_cents;
        } else if (
          entry.unit_price_cents != null &&
          comparisonUnit &&
          entry.unit_price_unit === comparisonUnit
        ) {
          val = entry.unit_price_cents;
        }
      } else if (entry.price_cents != null) {
        val = entry.price_cents;
      }

      if (val == null || !Number.isFinite(val)) {
        return;
      }

      const storeKey = storeSeriesKey(entry.store_id, entry.store_name);
      const storeLabel = entry.store_name || t("priceHistory.storeUnset");
      const color = storeColorMap.get(storeKey) ?? UNSET_STORE_COLOR;
      const ts = Date.parse(`${entry.purchased_on_date}T00:00:00Z`);

      rawPoints.push({
        id: `${entry.purchased_on_date}-${storeKey}-${entry.variant_id ?? "none"}-${idx}`,
        entry,
        storeKey,
        storeLabel,
        color,
        value: val,
        timestamp: Number.isFinite(ts) ? ts : idx,
      });
    });

    const hiddenCount = pricedChronological.length - rawPoints.length;
    if (rawPoints.length < 2) {
      return null;
    }

    const values = rawPoints.map((p) => p.value);
    const minRaw = Math.min(...values);
    const maxRaw = Math.max(...values);
    const avgVal = values.reduce((acc, v) => acc + v, 0) / values.length;

    let yMin: number;
    let yMax: number;
    if (Math.abs(maxRaw - minRaw) < 1e-9) {
      const pad = Math.max(minRaw * 0.12, 10);
      yMin = Math.max(0, minRaw - pad);
      yMax = maxRaw + pad;
    } else {
      const span = maxRaw - minRaw;
      yMin = Math.max(0, minRaw - span * 0.16);
      yMax = maxRaw + span * 0.18;
    }
    const ySpan = Math.max(yMax - yMin, 1);

    const timestamps = rawPoints.map((p) => p.timestamp);
    const minTs = Math.min(...timestamps);
    const maxTs = Math.max(...timestamps);
    const tsSpan = maxTs - minTs;

    const points: PlottedPoint[] = rawPoints.map((p, idx) => {
      const xRatio =
        tsSpan > 0
          ? (p.timestamp - minTs) / tsSpan
          : rawPoints.length > 1
            ? idx / (rawPoints.length - 1)
            : 0.5;
      const yRatio = (p.value - yMin) / ySpan;
      return {
        ...p,
        x: padLeft + xRatio * plotWidth,
        y: padTop + plotHeight - yRatio * plotHeight,
      };
    });

    const seriesMap = new Map<
      string,
      { storeKey: string; storeLabel: string; color: string; points: PlottedPoint[] }
    >();
    for (const pt of points) {
      let group = seriesMap.get(pt.storeKey);
      if (!group) {
        group = {
          storeKey: pt.storeKey,
          storeLabel: pt.storeLabel,
          color: pt.color,
          points: [],
        };
        seriesMap.set(pt.storeKey, group);
      }
      group.points.push(pt);
    }

    const yTicks = [0, 1, 2, 3].map((step) => {
      const ratio = step / 3;
      const val = yMin + ratio * ySpan;
      const y = padTop + plotHeight - ratio * plotHeight;
      return {
        val,
        y,
        label:
          mode === "unit_price" && comparisonUnit
            ? formatUnitPrice(val, comparisonUnit, currencyCode).split(" / ")[0]
            : formatMinorUnits(Math.round(val), currencyCode),
      };
    });

    const xTicks: Array<{ x: number; label: string }> = [];
    const minGapPx = isNarrow ? 58 : 76;
    for (let i = 0; i < points.length; i++) {
      const pt = points[i];
      const isFirst = i === 0;
      const isLast = i === points.length - 1;
      const prev = xTicks[xTicks.length - 1];
      if (isFirst) {
        xTicks.push({ x: pt.x, label: formatShortDate(pt.entry.purchased_on_date) });
      } else if (isLast) {
        if (prev && pt.x - prev.x < minGapPx && xTicks.length > 1) {
          xTicks.pop();
        }
        if (!prev || pt.x - prev.x >= 40) {
          xTicks.push({ x: pt.x, label: formatShortDate(pt.entry.purchased_on_date) });
        }
      } else if (
        !prev ||
        (pt.x - prev.x >= minGapPx && points[points.length - 1].x - pt.x >= minGapPx)
      ) {
        xTicks.push({ x: pt.x, label: formatShortDate(pt.entry.purchased_on_date) });
      }
    }

    const avgY = padTop + plotHeight - ((avgVal - yMin) / ySpan) * plotHeight;

    return {
      points,
      series: Array.from(seriesMap.values()),
      yTicks,
      xTicks,
      avgVal,
      avgY,
      hiddenCount,
    };
  }, [entries, mode, comparisonUnit, currencyCode, storeColorMap, padLeft, plotWidth, plotHeight, padTop, isNarrow, t]);

  if (!chartModel) {
    return null;
  }

  const displayedId = pinnedPointId ?? activePointId;
  const activePoint = chartModel.points.find((p) => p.id === displayedId) ?? null;

  const formattedAvg = formatChartTickValue(
    chartModel.avgVal,
    mode,
    comparisonUnit,
    currencyCode
  );
  const avgLabel = t("priceHistory.chart.avgLabel", { count: chartModel.points.length });
  const chartTitle =
    mode === "unit_price" && comparisonUnit
      ? t("priceHistory.chart.titleUnit", { currency: currencyCode, unit: formatUnitLabel(comparisonUnit) })
      : t("priceHistory.chart.titleItem", { currency: currencyCode });

  const activePointDetails = activePoint
    ? (() => {
        const meas = formatCompactMeasurement(
          activePoint.entry.measurement_value,
          activePoint.entry.measurement_unit
        );
        const variantLabel =
          activePoint.entry.variant_name && activePoint.entry.variant_name !== "Default"
            ? meas
              ? `${activePoint.entry.variant_name} (${meas})`
              : activePoint.entry.variant_name
            : meas ?? t("priceHistory.chart.defaultVariant");
        const itemDisplay =
          activePoint.entry.price_cents != null
            ? formatMinorUnits(activePoint.entry.price_cents, currencyCode)
            : "—";
        const unitDisplay =
          activePoint.entry.comparable_unit_price_cents != null &&
          activePoint.entry.comparable_unit_price_unit
            ? formatUnitPrice(
                activePoint.entry.comparable_unit_price_cents,
                activePoint.entry.comparable_unit_price_unit,
                currencyCode
              )
            : activePoint.entry.unit_price_cents != null && activePoint.entry.unit_price_unit
              ? formatUnitPrice(
                  activePoint.entry.unit_price_cents,
                  activePoint.entry.unit_price_unit,
                  currencyCode
                )
              : "—";
        return { variantLabel, itemDisplay, unitDisplay };
      })()
    : null;

  return (
    <div
      data-testid="price-history-chart"
      className="relative rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-950"
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-xs font-semibold text-slate-900 dark:text-white">{chartTitle}</div>
          {subtitle && (
            <div className="text-[11px] text-slate-500 dark:text-slate-400">{subtitle}</div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium text-slate-600 dark:text-slate-300">
          {chartModel.series.map((s) => (
            <span key={s.storeKey} className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-2 w-2 rounded-full"
                style={{ backgroundColor: s.color }}
              />
              {s.storeLabel}
            </span>
          ))}
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-3.5 border-t-2 border-dashed border-slate-400 dark:border-slate-500" />
            {`${avgLabel} (${formattedAvg})`}
          </span>
        </div>
      </div>

      <div ref={setContainerEl} className="relative w-full">
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          style={{ height: `${svgHeight}px` }}
          role="img"
          aria-label={t("priceHistory.chart.ariaLabel", {
            title: chartTitle,
            count: chartModel.points.length,
          })}
          className="block w-full select-none"
        >
          {/* Horizontal gridlines and Y ticks */}
          {chartModel.yTicks.map((tick, idx) => (
            <g key={idx}>
              <line
                x1={padLeft}
                y1={tick.y}
                x2={svgWidth - padRight}
                y2={tick.y}
                className={
                  idx === 0
                    ? "stroke-slate-200 dark:stroke-slate-700"
                    : "stroke-slate-100 dark:stroke-slate-800/80"
                }
                strokeWidth={1}
              />
              <text
                x={padLeft - 6}
                y={tick.y + 4}
                textAnchor="end"
                fontSize={11}
                className="fill-slate-500 dark:fill-slate-400"
              >
                {tick.label}
              </text>
            </g>
          ))}

          {/* Average reference line */}
          <line
            x1={padLeft}
            y1={chartModel.avgY}
            x2={svgWidth - padRight}
            y2={chartModel.avgY}
            className="stroke-slate-400 dark:stroke-slate-500"
            strokeWidth={1.5}
            strokeDasharray="5 4"
          />

          {/* Per-store polylines */}
          {chartModel.series.map((s) =>
            s.points.length >= 2 ? (
              <polyline
                key={s.storeKey}
                fill="none"
                stroke={s.color}
                strokeWidth={2.25}
                strokeLinecap="round"
                strokeLinejoin="round"
                points={s.points.map((p) => `${p.x},${p.y}`).join(" ")}
              />
            ) : null
          )}

          {/* Interactive data points */}
          {chartModel.points.map((pt) => {
            const isActive = activePoint?.id === pt.id;
            const unitText =
              pt.entry.unit_price_cents != null && pt.entry.unit_price_unit
                ? formatUnitPrice(pt.entry.unit_price_cents, pt.entry.unit_price_unit, currencyCode)
                : null;
            const itemText =
              pt.entry.price_cents != null
                ? formatMinorUnits(pt.entry.price_cents, currencyCode)
                : "—";
            return (
              <g
                key={pt.id}
                role="button"
                tabIndex={0}
                aria-label={
                  unitText
                    ? t("priceHistory.chart.pointAriaWithUnit", {
                        date: pt.entry.purchased_on_date,
                        store: pt.storeLabel,
                        itemPrice: itemText,
                        unitPrice: unitText,
                      })
                    : t("priceHistory.chart.pointAria", {
                        date: pt.entry.purchased_on_date,
                        store: pt.storeLabel,
                        itemPrice: itemText,
                      })
                }
                onMouseEnter={() => setActivePointId(pt.id)}
                onMouseLeave={() => setActivePointId((cur) => (cur === pt.id ? null : cur))}
                onFocus={() => setActivePointId(pt.id)}
                onBlur={() => setActivePointId((cur) => (cur === pt.id ? null : cur))}
                onClick={() =>
                  setPinnedPointId((cur) => (cur === pt.id ? null : pt.id))
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setPinnedPointId((cur) => (cur === pt.id ? null : pt.id));
                  } else if (e.key === "Escape") {
                    setPinnedPointId(null);
                    setActivePointId(null);
                  }
                }}
                className="cursor-pointer outline-none"
              >
                {isActive && (
                  <>
                    <line
                      x1={pt.x}
                      y1={padTop}
                      x2={pt.x}
                      y2={padTop + plotHeight}
                      stroke={pt.color}
                      strokeOpacity={0.35}
                      strokeWidth={1}
                      strokeDasharray="3 3"
                    />
                    <circle cx={pt.x} cy={pt.y} r={9} fill={pt.color} fillOpacity={0.18} />
                  </>
                )}
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={isActive ? 5.5 : 4.5}
                  fill={pt.color}
                  className="stroke-white dark:stroke-slate-950"
                  strokeWidth={2}
                />
                <circle cx={pt.x} cy={pt.y} r={14} fill="transparent" />
              </g>
            );
          })}

          {/* X-axis date ticks */}
          {chartModel.xTicks.map((tick, idx) => (
            <text
              key={idx}
              x={tick.x}
              y={svgHeight - 6}
              textAnchor={
                idx === 0
                  ? "start"
                  : idx === chartModel.xTicks.length - 1
                    ? "end"
                    : "middle"
              }
              fontSize={11}
              className="fill-slate-500 dark:fill-slate-400"
            >
              {tick.label}
            </text>
          ))}
        </svg>

        {/* Desktop / wider-screen floating tooltip */}
        {activePoint && activePointDetails && (() => {
          const xPct = (activePoint.x / svgWidth) * 100;
          const yPct = (activePoint.y / svgHeight) * 100;
          const alignRight = xPct > 60;
          const placeBelow = yPct < 45;
          return (
            <div
              data-testid="price-history-chart-tooltip"
              role="status"
              style={{
                left: alignRight ? undefined : `${Math.max(4, xPct)}%`,
                right: alignRight ? `${Math.max(4, 100 - xPct)}%` : undefined,
                top: placeBelow ? `${Math.min(72, yPct + 8)}%` : undefined,
                bottom: placeBelow ? undefined : `${Math.min(78, 100 - yPct + 8)}%`,
              }}
              className="pointer-events-none absolute z-10 hidden min-w-44 rounded-lg bg-slate-900 px-3 py-2 text-[11px] leading-4 text-slate-100 shadow-lg sm:block dark:border dark:border-slate-700 dark:bg-slate-900"
            >
              <div className="font-semibold text-white">
                {activePoint.entry.purchased_on_date} &bull; {activePoint.storeLabel}
              </div>
              <div className="mt-1 flex justify-between gap-3 text-slate-300">
                <span>{t("priceHistory.chart.tooltipVariant")}</span>
                <span className="font-medium text-white">{activePointDetails.variantLabel}</span>
              </div>
              <div className="flex justify-between gap-3 text-slate-300">
                <span>{t("priceHistory.chart.tooltipItemPrice")}</span>
                <span className="font-semibold text-white">{activePointDetails.itemDisplay}</span>
              </div>
              <div className="flex justify-between gap-3 text-slate-300">
                <span>{t("priceHistory.chart.tooltipUnitPrice")}</span>
                <span className="font-semibold text-white">{activePointDetails.unitDisplay}</span>
              </div>
            </div>
          );
        })()}
      </div>

      {/* Narrow mobile inline selected-point readout */}
      {activePoint && activePointDetails && (
        <div
          data-testid="price-history-chart-mobile-readout"
          role="status"
          className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-[11px] text-slate-700 sm:hidden dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
        >
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-white">
              <span
                className="inline-block h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: activePoint.color }}
              />
              <span>
                {activePoint.entry.purchased_on_date} &bull; {activePoint.storeLabel}
              </span>
            </div>
            <div className="mt-0.5 text-slate-600 dark:text-slate-400">
              {activePointDetails.variantLabel} &bull; {activePointDetails.itemDisplay}
              {activePointDetails.unitDisplay !== "—"
                ? ` (${activePointDetails.unitDisplay})`
                : ""}
            </div>
          </div>
          {pinnedPointId && (
            <button
              type="button"
              onClick={() => {
                setPinnedPointId(null);
                setActivePointId(null);
              }}
              className="rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-500 hover:bg-slate-200 dark:text-slate-400 dark:hover:bg-slate-800"
            >
              {t("common.clear")}
            </button>
          )}
        </div>
      )}

      {mode === "unit_price" && chartModel.hiddenCount > 0 && (
        <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          {t("priceHistory.chart.hiddenUnmeasured", { count: chartModel.hiddenCount })}
        </p>
      )}
    </div>
  );
};
