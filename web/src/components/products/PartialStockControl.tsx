import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Item } from "../../api";

const PRESETS = [75, 50, 25] as const;

interface PartialStockControlProps {
  item: Item;
  variant?: "card" | "compact";
  disabled?: boolean;
  onUpdatePercent: (item: Item, percent: number) => void;
}

function fillHex(pct: number, activeColor: boolean): string {
  if (!activeColor) return "#64748b";
  if (pct <= 20) return "#f43f5e";
  if (pct <= 45) return "#f59e0b";
  return "#10b981";
}

export const PartialStockControl: React.FC<PartialStockControlProps> = ({
  item,
  variant = "card",
  disabled = false,
  onUpdatePercent,
}) => {
  const { t } = useTranslation();
  const isOpened = Boolean(item.opened_on_date);
  const forecast = isOpened ? item.depletion_forecast ?? null : null;
  const displayPct = isOpened
    ? forecast?.estimated_remaining_percent ?? item.remaining_percent ?? 100
    : item.remaining_percent ?? 100;
  const sliderBaseline = Math.max(1, Math.min(100, displayPct));

  const [draft, setDraft] = useState<number>(sliderBaseline);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (!dragging) {
      setDraft(sliderBaseline);
    }
  }, [sliderBaseline, dragging]);

  const commitDraft = () => {
    setDragging(false);
    const clamped = Math.max(1, Math.min(100, Math.round(draft)));
    if (!isOpened || clamped !== sliderBaseline || item.remaining_percent !== clamped) {
      onUpdatePercent(item, clamped);
    }
  };

  const days = forecast?.days_until_depletion ?? null;
  const depletionLabel = !isOpened
    ? t("partialStock.unopenedHint")
    : forecast?.estimated_depletion_date && days !== null
      ? days <= 0
        ? t("partialStock.emptyToday")
        : t("partialStock.emptyInDays", { count: days })
      : t("partialStock.noForecast");

  const activeColor = isOpened || dragging;
  const trackColor = fillHex(draft, activeColor);
  const trackBackground = `linear-gradient(to right, ${trackColor} 0%, ${trackColor} ${draft}%, rgba(148,163,184,0.3) ${draft}%, rgba(148,163,184,0.3) 100%)`;

  const isCompact = variant === "compact";

  return (
    <div
      data-testid={`partial-stock-${item.id}`}
      data-variant={variant}
      className={
        isCompact
          ? "min-w-[216px] max-w-[260px] space-y-1.5 text-xs"
          : "mt-2 space-y-2 rounded-lg border border-slate-200/80 bg-slate-50/70 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-900/60"
      }
      onClick={(e) => e.stopPropagation()}
    >
      <div
        className={
          isCompact
            ? "flex items-center justify-between gap-2 whitespace-nowrap"
            : "flex items-center justify-between gap-2"
        }
      >
        <span className="font-medium tabular-nums text-slate-700 dark:text-slate-200">
          {dragging
            ? t("partialStock.estimatedLeft", { percent: draft })
            : isOpened
              ? t("partialStock.estimatedLeft", { percent: displayPct })
              : t("partialStock.unopened")}
        </span>
        <span
          className={
            days !== null && days <= 7
              ? "font-medium text-amber-700 dark:text-amber-300"
              : "text-slate-500 dark:text-slate-400"
          }
        >
          {depletionLabel}
        </span>
      </div>

      <div className={isCompact ? "flex items-center gap-1.5" : "flex flex-wrap items-center gap-2"}>
        <input
          type="range"
          min={1}
          max={100}
          step={1}
          value={draft}
          disabled={disabled}
          aria-label={t("partialStock.sliderAria", { id: item.id })}
          style={{ background: trackBackground, accentColor: trackColor }}
          onChange={(e) => {
            setDragging(true);
            setDraft(Number(e.target.value));
          }}
          onPointerUp={commitDraft}
          onKeyUp={(e) => {
            if (
              e.key === "ArrowLeft" ||
              e.key === "ArrowRight" ||
              e.key === "ArrowUp" ||
              e.key === "ArrowDown" ||
              e.key === "Home" ||
              e.key === "End"
            ) {
              commitDraft();
            }
          }}
          onBlur={() => {
            if (dragging) commitDraft();
          }}
          className={
            isCompact
              ? "h-1.5 min-w-[84px] flex-1 cursor-pointer appearance-none rounded-full disabled:opacity-50"
              : "h-2 min-w-[100px] flex-1 cursor-pointer appearance-none rounded-full disabled:opacity-50"
          }
        />
        <div className={isCompact ? "flex shrink-0 items-center gap-1" : "flex items-center gap-1"}>
          {PRESETS.map((pct) => (
            <button
              key={pct}
              type="button"
              disabled={disabled}
              aria-label={t("partialStock.setPercentAria", { percent: pct, id: item.id })}
              onClick={() => onUpdatePercent(item, pct)}
              className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] font-medium text-slate-700 transition hover:border-indigo-400 hover:text-indigo-700 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:border-indigo-500 dark:hover:text-indigo-300"
            >
              {pct}%
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
