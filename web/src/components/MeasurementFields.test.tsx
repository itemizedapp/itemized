import React, { useState } from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { applyLanguage } from "../i18n";
import {
  EMPTY_MEASUREMENT,
  MeasurementDraft,
  MeasurementFields,
  formatMeasurement,
  measurementFromEntity,
  measurementFromLLM,
  measurementToPayload,
  measurementToVariantWorkflowPayload,
  productDefaultUnitDraft,
} from "./MeasurementFields";

const noMeasurement = {
  volume_value: null,
  volume_unit: null,
  weight_value: null,
  weight_unit: null,
  length_value: null,
  length_unit: null,
  count_value: null,
  count_unit: null,
};

describe("MeasurementFields count helpers", () => {
  it("reads count measurements from entities and prefers other dimensions first", () => {
    expect(measurementFromEntity({ ...noMeasurement, count_value: 12, count_unit: "ct" })).toEqual({
      type: "count",
      value: "12",
      unit: "ct",
    });
    expect(
      measurementFromEntity({ ...noMeasurement, count_value: 12, count_unit: "ct", weight_value: 16, weight_unit: "oz" })
    ).toEqual({ type: "weight", value: "16", unit: "oz" });
  });

  it("prefills valid LLM count measurements and rejects invalid units or types", () => {
    expect(measurementFromLLM(18, "count", "ct")).toEqual({ type: "count", value: "18", unit: "ct" });
    expect(measurementFromLLM(12, "count", "dozen")).toEqual({ ...EMPTY_MEASUREMENT });
    expect(measurementFromLLM(12, "bogus", "ct")).toEqual({ ...EMPTY_MEASUREMENT });
    expect(measurementFromLLM(null, "count", "ct")).toEqual({ ...EMPTY_MEASUREMENT });
  });

  it("serializes count measurements into product and variant workflow payloads", () => {
    const draft: MeasurementDraft = { type: "count", value: "12", unit: "ct" };
    expect(measurementToPayload(draft)).toEqual({
      volume_value: null,
      volume_unit: null,
      weight_value: null,
      weight_unit: null,
      length_value: null,
      length_unit: null,
      count_value: 12,
      count_unit: "ct",
    });
    expect(measurementToVariantWorkflowPayload(draft)).toEqual({
      variant_volume_value: null,
      variant_volume_unit: null,
      variant_weight_value: null,
      variant_weight_unit: null,
      variant_length_value: null,
      variant_length_unit: null,
      variant_count_value: 12,
      variant_count_unit: "ct",
    });
  });

  it("formats count measurements from entities and drafts", () => {
    expect(formatMeasurement({ ...noMeasurement, count_value: 12, count_unit: "ct" })).toBe("12 ct");
    expect(formatMeasurement({ type: "count", value: " 18 ", unit: "ct" })).toBe("18 ct");
    expect(formatMeasurement({ ...noMeasurement })).toBeNull();
  });

  it("formats decimals using active locale separator without grouping and parses comma drafts", () => {
    expect(formatMeasurement({ ...noMeasurement, volume_value: 1.5, volume_unit: "l" }, "en")).toBe("1.5 l");
    expect(formatMeasurement({ ...noMeasurement, volume_value: 1.5, volume_unit: "l" }, "de")).toBe("1,5 l");
    expect(formatMeasurement({ ...noMeasurement, volume_value: 1.5, volume_unit: "l" }, "fr")).toBe("1,5 l");
    expect(formatMeasurement({ ...noMeasurement, volume_value: 1.5, volume_unit: "l" }, "es")).toBe("1,5 l");
    expect(formatMeasurement({ ...noMeasurement, volume_value: 1.5, volume_unit: "l" }, "nl")).toBe("1,5 l");
    expect(formatMeasurement({ ...noMeasurement, weight_value: 1500, weight_unit: "g" }, "de")).toBe("1500 g");
    expect(formatMeasurement({ type: "volume", value: "1,5", unit: "l" }, "de")).toBe("1,5 l");

    expect(measurementToPayload({ type: "volume", value: "1,5", unit: "l" })).toEqual({
      volume_value: 1.5,
      volume_unit: "l",
      weight_value: null,
      weight_unit: null,
      length_value: null,
      length_unit: null,
      count_value: null,
      count_unit: null,
    });
  });

  it("extracts unit-only default drafts across all dimensions and clears numeric values", () => {
    expect(productDefaultUnitDraft(null)).toEqual({ ...EMPTY_MEASUREMENT });
    expect(productDefaultUnitDraft(undefined)).toEqual({ ...EMPTY_MEASUREMENT });
    expect(productDefaultUnitDraft({ ...noMeasurement })).toEqual({ ...EMPTY_MEASUREMENT });
    expect(productDefaultUnitDraft({ ...noMeasurement, volume_unit: "ml" })).toEqual({
      type: "volume",
      value: "",
      unit: "ml",
    });
    expect(productDefaultUnitDraft({ ...noMeasurement, weight_value: 500, weight_unit: "g" })).toEqual({
      type: "weight",
      value: "",
      unit: "g",
    });
    expect(productDefaultUnitDraft({ ...noMeasurement, weight_unit: "kg" })).toEqual({
      type: "weight",
      value: "",
      unit: "kg",
    });
    expect(productDefaultUnitDraft({ ...noMeasurement, length_value: 10, length_unit: "m" })).toEqual({
      type: "length",
      value: "",
      unit: "m",
    });
    expect(productDefaultUnitDraft({ ...noMeasurement, count_unit: "ct" })).toEqual({
      type: "count",
      value: "",
      unit: "ct",
    });
  });
});

describe("MeasurementFields count editor", () => {
  function Harness({ initial = EMPTY_MEASUREMENT }: { initial?: MeasurementDraft }) {
    const [value, setValue] = useState<MeasurementDraft>(initial);
    return (
      <div>
        <MeasurementFields value={value} onChange={setValue} ariaPrefix="Product measurement" />
        <span data-testid="canonical-value">{value.value}</span>
      </div>
    );
  }

  it("selects Count, auto-selects ct, and renders the summary badge", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: /Measurement \(Optional\)/i }));

    fireEvent.change(screen.getByLabelText("Product measurement type"), { target: { value: "count" } });
    expect(screen.getByLabelText("Product measurement unit")).toHaveValue("ct");

    fireEvent.change(screen.getByLabelText("Product measurement value"), { target: { value: "12" } });
    expect(screen.getByText("12 ct")).toBeInTheDocument();
  });

  it("displays and accepts comma decimals under German locale while storing canonical value", async () => {
    await applyLanguage("de");
    render(<Harness initial={{ type: "volume", value: "1.5", unit: "l" }} />);
    expect(screen.getByText("1,5 l")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /1,5 l/i }));
    const valueInput = screen.getByDisplayValue("1,5");
    fireEvent.change(valueInput, { target: { value: "2,25" } });
    expect(screen.getByTestId("canonical-value")).toHaveTextContent("2.25");
    fireEvent.blur(valueInput);
    expect(valueInput).toHaveValue("2,25");
    expect(screen.getByText("2,25 l")).toBeInTheDocument();
  });
});
