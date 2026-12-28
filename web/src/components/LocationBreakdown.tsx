import React from "react";
import { LocationSummary } from "../utils/locationCounts";

export function splitLocationHierarchy(name: string): { parent: string | null; leaf: string } {
  const sep = " > ";
  const idx = name.lastIndexOf(sep);
  if (idx === -1) {
    return { parent: null, leaf: name };
  }
  return {
    parent: name.slice(0, idx),
    leaf: name.slice(idx + sep.length),
  };
}

export const HierarchyPath: React.FC<{ name: string }> = ({ name }) => {
  const { parent, leaf } = splitLocationHierarchy(name);
  if (parent === null) {
    return <span className="text-slate-700 dark:text-slate-300">{leaf}</span>;
  }
  return (
    <span>
      <span className="text-slate-400 dark:text-slate-500">{parent} &gt; </span>
      <span className="text-slate-700 dark:text-slate-300">{leaf}</span>
    </span>
  );
};

export const LocationPath = HierarchyPath;

interface LocationBreakdownListProps {
  summary: Extract<LocationSummary, { kind: "multiple" }>;
  moreLabel: string;
  layout?: "stacked" | "inline";
  compact?: boolean;
  className?: string;
}

export const LocationBreakdownList: React.FC<LocationBreakdownListProps> = ({
  summary,
  moreLabel,
  layout = "stacked",
  compact = false,
  className,
}) => {
  if (layout === "inline") {
    return (
      <div
        title={summary.tooltip}
        className={
          className
            ? `flex flex-wrap items-center gap-x-3 gap-y-1 ${className}`
            : "flex flex-wrap items-center gap-x-3 gap-y-1"
        }
      >
        {summary.visible.map((entry) => (
          <span key={entry.location_id} className="inline-flex min-w-0 items-center gap-1.5 leading-snug">
            <span className="inline-flex min-w-[1.125rem] shrink-0 items-center justify-center rounded bg-slate-100 px-1 py-px text-[11px] font-semibold leading-tight tabular-nums text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              {entry.count}
            </span>
            <span className="truncate">
              <LocationPath name={entry.location_name} />
            </span>
          </span>
        ))}
        {summary.hiddenCount > 0 && (
          <span className="text-xs text-slate-500 dark:text-slate-400">{moreLabel}</span>
        )}
      </div>
    );
  }

  const wrapperBase = compact ? "space-y-1 text-xs" : "space-y-1.5";
  const pillMargin = compact ? "mt-px" : "mt-0.5";

  return (
    <div
      title={summary.tooltip}
      className={className ? `${wrapperBase} ${className}` : wrapperBase}
    >
      {summary.visible.map((entry) => (
        <div key={entry.location_id} className="flex items-start gap-1.5 leading-snug">
          <span
            className={`${pillMargin} inline-flex min-w-[1.25rem] shrink-0 items-center justify-center rounded bg-slate-100 px-1 py-px text-[11px] font-semibold leading-tight tabular-nums text-slate-700 dark:bg-slate-800 dark:text-slate-200`}
          >
            {entry.count}
          </span>
          <span className="min-w-0 break-words">
            <LocationPath name={entry.location_name} />
          </span>
        </div>
      ))}
      {summary.hiddenCount > 0 && (
        <div className="text-xs text-slate-500 dark:text-slate-400">{moreLabel}</div>
      )}
    </div>
  );
};
