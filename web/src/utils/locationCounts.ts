import { ProductLocationCount } from "../api";

export type LocationSummary =
  | {
      kind: "empty";
      fallback: string;
      visible: [];
      hiddenCount: 0;
      tooltip: "";
    }
  | {
      kind: "single";
      label: string;
      visible: ProductLocationCount[];
      hiddenCount: 0;
      tooltip: "";
    }
  | {
      kind: "multiple";
      visible: ProductLocationCount[];
      hiddenCount: number;
      tooltip: string;
    };

export function summarizeLocationCounts(
  locationCounts: ProductLocationCount[] | undefined,
  fallbackLocationName?: string
): LocationSummary {
  const counts = locationCounts ?? [];
  if (counts.length === 0) {
    return {
      kind: "empty",
      fallback: fallbackLocationName || "",
      visible: [],
      hiddenCount: 0,
      tooltip: "",
    };
  }
  if (counts.length === 1) {
    return {
      kind: "single",
      label: counts[0].location_name,
      visible: counts,
      hiddenCount: 0,
      tooltip: "",
    };
  }
  return {
    kind: "multiple",
    visible: counts.slice(0, 2),
    hiddenCount: Math.max(0, counts.length - 2),
    tooltip: counts.map((entry) => `${entry.location_name} (${entry.count})`).join(", "),
  };
}

export function formatInlineLocationSummary(
  summary: LocationSummary,
  formatMore: (count: number) => string
): string {
  if (summary.kind === "empty") {
    return summary.fallback;
  }
  if (summary.kind === "single") {
    return summary.label;
  }
  const head = summary.visible.map((entry) => `${entry.location_name} (${entry.count})`).join(", ");
  return summary.hiddenCount > 0 ? `${head}, ${formatMore(summary.hiddenCount)}` : head;
}
