import React, { useState } from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import {
  EMPTY_MEASUREMENT,
  MeasurementDraft,
  MeasurementFields,
  formatMeasurement,
  measurementFromEntity,
  measurementFromLLM,
  measurementToPayload,
  measurementToVariantWorkflowPayload,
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
});

describe("MeasurementFields count editor", () => {
  function Harness() {
    const [value, setValue] = useState<MeasurementDraft>(EMPTY_MEASUREMENT);
    return <MeasurementFields value={value} onChange={setValue} ariaPrefix="Product measurement" />;
  }

  it("selects Count, auto-selects ct, and renders the summary badge", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: /Measurement \(Optional\)/i }));

    fireEvent.change(screen.getByLabelText("Product measurement type"), { target: { value: "count" } });
    expect(screen.getByLabelText("Product measurement unit")).toHaveValue("ct");

    fireEvent.change(screen.getByLabelText("Product measurement value"), { target: { value: "12" } });
    expect(screen.getByText("12 ct")).toBeInTheDocument();
  });
});
