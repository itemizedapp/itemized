import { describe, expect, it } from "vitest";
import { addDaysISO, computeDefaultDueISO, formatLocalDateISO } from "./dueDate";

describe("dueDate", () => {
  it("adds days across month boundaries", () => {
    expect(addDaysISO("2026-01-30", 2)).toBe("2026-02-01");
    expect(addDaysISO("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("uses freezer days before calculated or default days", () => {
    expect(computeDefaultDueISO("2026-11-30", true, 3, 2, 30)).toBe("2026-12-30");
  });

  it("prefers calculated days over default days outside the freezer", () => {
    expect(computeDefaultDueISO("2026-11-30", false, 3, 7, 30)).toBe("2026-12-07");
  });

  it("falls back to default days when calculated days are unavailable", () => {
    expect(computeDefaultDueISO("2026-11-30", false, 5, null, null)).toBe("2026-12-05");
  });

  it("returns an empty due date when no due days are configured", () => {
    expect(computeDefaultDueISO("2026-11-30", false, null, null, null)).toBe("");
    expect(computeDefaultDueISO("2026-11-30", true, null, null, null)).toBe("");
  });

  it("handles same-day and zero-day values", () => {
    expect(addDaysISO("2026-11-30", 0)).toBe("2026-11-30");
    expect(computeDefaultDueISO("2026-11-30", false, 0, 0, 0)).toBe("");
    expect(computeDefaultDueISO("2026-11-30", false, 0, null, 0)).toBe("");
    expect(computeDefaultDueISO("2026-11-30", true, null, null, 0)).toBe("");
  });

  it("returns an empty due date when there is no purchase date", () => {
    expect(computeDefaultDueISO("", true, 3, 7, 30)).toBe("");
  });

  it("formats RFC3339 timestamps in local calendar date while preserving date-only strings", () => {
    expect(formatLocalDateISO("")).toBe("");
    expect(formatLocalDateISO("2026-12-25")).toBe("2026-12-25");
    expect(formatLocalDateISO("not-a-date-extra")).toBe("not-a-date");

    const ts = "2026-12-26T01:30:00Z";
    const d = new Date(ts);
    const expected = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    expect(formatLocalDateISO(ts)).toBe(expected);
  });
});
