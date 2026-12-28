import React, { useState } from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { CategoryCustomField } from "../api";
import { applyLanguage } from "../i18n";
import {
  CustomFieldDraftMap,
  CustomFieldInputs,
  formatCustomFieldValue,
  formatFileSizeLimit,
  serializeCustomFieldsDraft,
} from "./CustomFieldsInputs";

const numberField: CategoryCustomField = {
  id: 1,
  category_id: 1,
  key: "temp_c",
  name: "Temp C",
  scope: "product",
  field_type: "number",
  required: false,
  sensitive: false,
  sort_order: 0,
  inherited: false,
};

describe("CustomFieldsInputs numeric localization", () => {
  it("parses comma and dot decimals defensively in serializeCustomFieldsDraft", () => {
    expect(serializeCustomFieldsDraft([numberField], { temp_c: "1,5" })).toEqual({
      payload: { temp_c: 1.5 },
      error: null,
    });
    expect(serializeCustomFieldsDraft([numberField], { temp_c: "1.5" })).toEqual({
      payload: { temp_c: 1.5 },
      error: null,
    });
    expect(serializeCustomFieldsDraft([numberField], { temp_c: "-2,75" })).toEqual({
      payload: { temp_c: -2.75 },
      error: null,
    });
    expect(serializeCustomFieldsDraft([numberField], { temp_c: "1,234.56" }).error).toBeTruthy();
    expect(serializeCustomFieldsDraft([numberField], { temp_c: "abc" }).error).toBeTruthy();
  });

  it("formats numeric values using the active locale decimal separator", async () => {
    expect(formatCustomFieldValue(numberField, 1.5)).toBe("1.5");
    await applyLanguage("de");
    expect(formatCustomFieldValue(numberField, 1.5)).toBe("1,5");
  });

  it("renders OptionalNumberInput for numeric fields and emits canonical values under German locale", async () => {
    await applyLanguage("de");

    function Harness() {
      const [draft, setDraft] = useState<CustomFieldDraftMap>({ temp_c: "1.5" });
      return (
        <div>
          <CustomFieldInputs
            fields={[numberField]}
            draft={draft}
            onChange={(key, value) => setDraft((prev) => ({ ...prev, [key]: value }))}
          />
          <span data-testid="canonical">{draft.temp_c}</span>
        </div>
      );
    }

    render(<Harness />);
    const input = screen.getByLabelText("Temp C");
    expect(input).toHaveAttribute("type", "text");
    expect(input).toHaveValue("1,5");

    fireEvent.change(input, { target: { value: "2,75" } });
    expect(screen.getByTestId("canonical")).toHaveTextContent("2.75");
    fireEvent.blur(input);
    expect(input).toHaveValue("2,75");

    fireEvent.change(input, { target: { value: "3/2" } });
    expect(screen.getByTestId("canonical")).toHaveTextContent("1.5");
    fireEvent.blur(input);
    expect(input).toHaveValue("1,5");
  });

  it("formats file size limits using the active locale decimal separator", async () => {
    expect(formatFileSizeLimit(1_500_000)).toBe("1.5 MB");
    expect(formatFileSizeLimit(2_500)).toBe("2.5 KB");
    expect(formatFileSizeLimit(2_000_000)).toBe("2 MB");
    await applyLanguage("de");
    expect(formatFileSizeLimit(1_500_000)).toBe("1,5 MB");
    expect(formatFileSizeLimit(2_500)).toBe("2,5 KB");
  });
});
