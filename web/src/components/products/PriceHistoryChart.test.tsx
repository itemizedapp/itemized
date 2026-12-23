import { describe, expect, it } from "vitest";
import { formatCompactMeasurement } from "./PriceHistoryChart";

describe("formatCompactMeasurement", () => {
  it("formats measurement values using the active locale decimal separator without grouping", () => {
    expect(formatCompactMeasurement(null, "kg", "de")).toBeNull();
    expect(formatCompactMeasurement(1.44, null, "de")).toBeNull();
    expect(formatCompactMeasurement(1.44, "kg", "en")).toBe("1.44 kg");
    expect(formatCompactMeasurement(1.44, "kg", "de")).toBe("1,44 kg");
    expect(formatCompactMeasurement(1.44, "kg", "fr")).toBe("1,44 kg");
    expect(formatCompactMeasurement(1.44, "kg", "es")).toBe("1,44 kg");
    expect(formatCompactMeasurement(1.44, "kg", "nl")).toBe("1,44 kg");
    expect(formatCompactMeasurement(1500, "g", "de")).toBe("1500 g");
    expect(formatCompactMeasurement(1.446, "kg", "de")).toBe("1,45 kg");
  });
});
