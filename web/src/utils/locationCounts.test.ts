import { describe, expect, it } from "vitest";
import { formatInlineLocationSummary, summarizeLocationCounts } from "./locationCounts";

const formatMore = (count: number) => `+${count} more`;

describe("summarizeLocationCounts", () => {
  it("returns empty summary with optional fallback when locationCounts is undefined or empty", () => {
    expect(summarizeLocationCounts(undefined)).toEqual({
      kind: "empty",
      fallback: "",
      visible: [],
      hiddenCount: 0,
      tooltip: "",
    });
    const withFallback = summarizeLocationCounts([], "Pantry");
    expect(withFallback).toEqual({
      kind: "empty",
      fallback: "Pantry",
      visible: [],
      hiddenCount: 0,
      tooltip: "",
    });
    expect(formatInlineLocationSummary(withFallback, formatMore)).toBe("Pantry");
  });

  it("returns single summary without count suffix or tooltip for one location", () => {
    const summary = summarizeLocationCounts([
      { location_id: 1, location_name: "HWR", count: 8 },
    ]);
    expect(summary.kind).toBe("single");
    if (summary.kind === "single") {
      expect(summary.label).toBe("HWR");
      expect(summary.tooltip).toBe("");
    }
    expect(formatInlineLocationSummary(summary, formatMore)).toBe("HWR");
  });

  it("returns multiple summary with both entries and full tooltip for two locations", () => {
    const summary = summarizeLocationCounts([
      { location_id: 1, location_name: "HWR", count: 7 },
      { location_id: 2, location_name: "Guest Room", count: 1 },
    ]);
    expect(summary.kind).toBe("multiple");
    expect(summary.hiddenCount).toBe(0);
    expect(summary.tooltip).toBe("HWR (7), Guest Room (1)");
    expect(formatInlineLocationSummary(summary, formatMore)).toBe("HWR (7), Guest Room (1)");
  });

  it("caps visible entries at two and computes hiddenCount and full tooltip for 3+ locations", () => {
    const summary = summarizeLocationCounts([
      { location_id: 1, location_name: "HWR", count: 5 },
      { location_id: 2, location_name: "Guest Room", count: 2 },
      { location_id: 3, location_name: "Garage", count: 1 },
      { location_id: 4, location_name: "Cellar", count: 1 },
    ]);
    expect(summary.kind).toBe("multiple");
    expect(summary.visible).toHaveLength(2);
    expect(summary.hiddenCount).toBe(2);
    expect(summary.tooltip).toBe("HWR (5), Guest Room (2), Garage (1), Cellar (1)");
    expect(formatInlineLocationSummary(summary, formatMore)).toBe("HWR (5), Guest Room (2), +2 more");
  });
});
