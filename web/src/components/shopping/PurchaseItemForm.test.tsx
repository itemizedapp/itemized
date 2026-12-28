import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PurchaseItemForm } from "./PurchaseItemForm";
import { EMPTY_MEASUREMENT } from "../MeasurementFields";
import type { PriceEntryMode } from "../../utils/currency";

function baseProps(overrides: Partial<React.ComponentProps<typeof PurchaseItemForm>> = {}) {
  return {
    heading: "Confirm & Add: Milk, Whole",
    destination: "cart" as const,
    creatingNew: false,
    onSubmit: (e: React.FormEvent) => e.preventDefault(),
    printersEnabled: true,
    categories: [{ id: 1, name: "Dairy", parent_id: null, hierarchy_name: "Dairy" }],
    locations: [
      { id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" },
      { id: 2, name: "Freezer", parent_id: null, is_freezer: true, hierarchy_name: "Freezer" },
    ],
    newProdName: "",
    onNewProdNameChange: vi.fn(),
    newProdCatId: 0,
    onNewProdCatIdChange: vi.fn(),
    newProdLocId: 0,
    onNewProdLocIdChange: vi.fn(),
    newProdDueDays: "",
    onNewProdDueDaysChange: vi.fn(),
    newProdUseAvg: true,
    onNewProdUseAvgChange: vi.fn(),
    newProdMeasurement: EMPTY_MEASUREMENT,
    onNewProdMeasurementChange: vi.fn(),
    quantity: 1,
    onQuantityChange: vi.fn(),
    purchasedOn: "2026-12-01",
    onPurchasedOnChange: vi.fn(),
    dueOn: "2026-12-08",
    onDueOnChange: vi.fn(),
    labelPrintMode: "per_item" as const,
    onLabelPrintModeChange: vi.fn(),
    goingToFreezer: false,
    onGoingToFreezerChange: vi.fn(),
    purchaseLocId: 1,
    onPurchaseLocIdChange: vi.fn(),
    notes: "",
    onNotesChange: vi.fn(),
    variantId: null,
    showVariantSection: false,
    onToggleVariantSection: vi.fn(),
    variantName: "",
    onVariantNameChange: vi.fn(),
    primaryBarcode: "",
    onPrimaryBarcodeChange: vi.fn(),
    primaryBarcodeQty: 1,
    onPrimaryBarcodeQtyChange: vi.fn(),
    secondBarcode: "",
    onSecondBarcodeChange: vi.fn(),
    secondBarcodeQty: 1,
    onSecondBarcodeQtyChange: vi.fn(),
    variantMeasurement: EMPTY_MEASUREMENT,
    onVariantMeasurementChange: vi.fn(),
    submitLabel: "Add to Cart (1)",
    ...overrides,
  };
}

describe("PurchaseItemForm", () => {
  it("renders Going to freezer in cart mode and Location picker in immediate mode", () => {
    const onGoingToFreezerChange = vi.fn();
    const { rerender } = render(
      <PurchaseItemForm {...baseProps({ destination: "cart", onGoingToFreezerChange })} />
    );
    expect(screen.getByText("Going to freezer")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Purchase location" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("checkbox"));
    expect(onGoingToFreezerChange).toHaveBeenCalledWith(true);

    rerender(<PurchaseItemForm {...baseProps({ destination: "immediate" })} />);
    expect(screen.queryByText("Going to freezer")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Purchase location" })).toBeInTheDocument();
  });

  it("hides Label Mode when printers are disabled", () => {
    render(<PurchaseItemForm {...baseProps({ printersEnabled: false })} />);
    expect(screen.queryByLabelText("Label Mode")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Quantity")).toBeInTheDocument();
    expect(screen.getByLabelText("Purchased Date")).toBeInTheDocument();
    expect(screen.getByLabelText("Due Date")).toBeInTheDocument();
  });

  it("renders optional Store and Item Price inputs when handlers are supplied", () => {
    const qc = new QueryClient();
    const onStoreIdChange = vi.fn();
    const onItemPriceInputChange = vi.fn();
    render(
      <QueryClientProvider client={qc}>
        <PurchaseItemForm
          {...baseProps({
            stores: [{ id: 3, name: "Costco", categories: [], created_at: "", updated_at: "" }],
            storeId: 3,
            onStoreIdChange,
            itemPriceInput: "6.99",
            onItemPriceInputChange,
            currencyCode: "USD",
          })}
        />
      </QueryClientProvider>
    );
    expect(screen.getByLabelText("Store")).toHaveValue("3");
    expect(screen.getByLabelText("Item price")).toHaveValue("6.99");
  });

  it("supports arithmetic evaluation on blur and Each/Total toggle with per-item preview", () => {
    const qc = new QueryClient();
    const Wrapper: React.FC = () => {
      const [price, setPrice] = React.useState("9.99 / 3");
      const [priceMode, setPriceMode] = React.useState<PriceEntryMode>("each");
      return (
        <QueryClientProvider client={qc}>
          <PurchaseItemForm
            {...baseProps({
              quantity: 3,
              stores: [],
              storeId: null,
              onStoreIdChange: vi.fn(),
              itemPriceInput: price,
              onItemPriceInputChange: setPrice,
              priceMode,
              onPriceModeChange: setPriceMode,
              currencyCode: "USD",
            })}
          />
        </QueryClientProvider>
      );
    };

    render(<Wrapper />);
    const eachBtn = screen.getByRole("radio", { name: "Each" });
    const totalBtn = screen.getByRole("radio", { name: "Total" });
    expect(eachBtn).toHaveAttribute("aria-checked", "true");
    expect(totalBtn).toHaveAttribute("aria-checked", "false");

    const itemPriceInput = screen.getByLabelText("Item price");
    fireEvent.blur(itemPriceInput);
    expect(itemPriceInput).toHaveValue("3.33");
    expect(screen.queryByTestId("derived-unit-price")).not.toBeInTheDocument();

    fireEvent.click(totalBtn);
    expect(totalBtn).toHaveAttribute("aria-checked", "true");
    const totalInput = screen.getByLabelText("Total price");
    fireEvent.change(totalInput, { target: { value: "9.99" } });
    expect(screen.getByTestId("derived-unit-price")).toHaveTextContent("= $3.33 each (÷ 3)");
  });

  it("shows opt-in default-location checkbox in immediate mode only for existing products at a non-default location", () => {
    const onSetAsDefaultLocationChange = vi.fn();
    const { rerender } = render(
      <PurchaseItemForm
        {...baseProps({
          destination: "immediate",
          creatingNew: false,
          purchaseLocId: 1,
          defaultLocationId: 1,
          productName: "Milk, Whole",
          setAsDefaultLocation: false,
          onSetAsDefaultLocationChange,
        })}
      />
    );

    // Matching default location hides checkbox
    expect(screen.queryByRole("checkbox", { name: /default location/i })).not.toBeInTheDocument();

    // Non-default location reveals unchecked checkbox with product name
    rerender(
      <PurchaseItemForm
        {...baseProps({
          destination: "immediate",
          creatingNew: false,
          purchaseLocId: 2,
          defaultLocationId: 1,
          productName: "Milk, Whole",
          setAsDefaultLocation: false,
          onSetAsDefaultLocationChange,
        })}
      />
    );
    const checkbox = screen.getByRole("checkbox", {
      name: /Also set as default location for Milk, Whole/i,
    });
    expect(checkbox).not.toBeChecked();
    fireEvent.click(checkbox);
    expect(onSetAsDefaultLocationChange).toHaveBeenCalledWith(true);

    // Hidden when creating a new product
    rerender(
      <PurchaseItemForm
        {...baseProps({
          destination: "immediate",
          creatingNew: true,
          purchaseLocId: 2,
          defaultLocationId: 1,
          productName: "Milk, Whole",
          setAsDefaultLocation: false,
          onSetAsDefaultLocationChange,
        })}
      />
    );
    expect(screen.queryByRole("checkbox", { name: /default location/i })).not.toBeInTheDocument();
  });

  it("renders only item-scoped custom fields and keeps them optional", () => {
    const onItemCustomFieldChange = vi.fn();
    render(
      <PurchaseItemForm
        {...baseProps({
          destination: "immediate",
          itemCustomFields: [
            {
              id: 1,
              category_id: 1,
              key: "calories",
              name: "Calories",
              scope: "product",
              field_type: "number",
              required: false,
              sensitive: false,
              sort_order: 0,
              inherited: false,
            },
            {
              id: 2,
              category_id: 1,
              key: "pin",
              name: "PIN",
              scope: "item",
              field_type: "text",
              required: false,
              sensitive: true,
              sort_order: 1,
              inherited: false,
            },
          ],
          itemCustomFieldValues: { pin: "" },
          onItemCustomFieldChange,
        })}
      />
    );

    expect(screen.queryByLabelText("Item custom field Calories")).not.toBeInTheDocument();
    const pinInput = screen.getByLabelText("Item custom field PIN") as HTMLInputElement;
    expect(pinInput.required).toBe(false);
    fireEvent.change(pinInput, { target: { value: "0042" } });
    expect(onItemCustomFieldChange).toHaveBeenCalledWith("pin", "0042");
  });

  it("exposes product-scoped custom fields in New Product and new Variant sections with inherited placeholders", () => {
    const onNewProdCustomFieldChange = vi.fn();
    const onVariantCustomFieldChange = vi.fn();
    const productFields = [
      {
        id: 1,
        category_id: 1,
        key: "calories",
        name: "Calories",
        scope: "product" as const,
        field_type: "number" as const,
        required: false,
        sensitive: false,
        sort_order: 0,
        inherited: false,
      },
    ];
    const itemFields = [
      {
        id: 2,
        category_id: 1,
        key: "pin",
        name: "PIN",
        scope: "item" as const,
        field_type: "text" as const,
        required: false,
        sensitive: true,
        sort_order: 1,
        inherited: false,
      },
    ];

    const { rerender } = render(
      <PurchaseItemForm
        {...baseProps({
          creatingNew: true,
          showVariantSection: true,
          variantId: null,
          productCustomFields: productFields,
          itemCustomFields: itemFields,
          newProdCustomFieldValues: { calories: "" },
          onNewProdCustomFieldChange,
          variantCustomFieldValues: { calories: "" },
          onVariantCustomFieldChange,
          inheritedProductCustomFields: { calories: 180 },
        })}
      />
    );

    const newProdInput = screen.getByLabelText("Product custom field Calories") as HTMLInputElement;
    expect(newProdInput).toBeInTheDocument();
    fireEvent.change(newProdInput, { target: { value: "200" } });
    expect(onNewProdCustomFieldChange).toHaveBeenCalledWith("calories", "200");

    const variantInput = screen.getByLabelText("Variant custom field Calories") as HTMLInputElement;
    expect(variantInput.placeholder).toBe("Inherit (180)");
    fireEvent.change(variantInput, { target: { value: "240" } });
    expect(onVariantCustomFieldChange).toHaveBeenCalledWith("calories", "240");

    // Existing product with existing variant selected hides both product-scoped sections.
    rerender(
      <PurchaseItemForm
        {...baseProps({
          creatingNew: false,
          showVariantSection: true,
          variantId: 42,
          productCustomFields: productFields,
          itemCustomFields: itemFields,
          newProdCustomFieldValues: {},
          onNewProdCustomFieldChange,
          variantCustomFieldValues: {},
          onVariantCustomFieldChange,
          onItemCustomFieldChange: vi.fn(),
        })}
      />
    );
    expect(screen.queryByTestId("purchase-new-product-custom-fields")).not.toBeInTheDocument();
    expect(screen.queryByTestId("purchase-variant-custom-fields")).not.toBeInTheDocument();
    expect(screen.getByTestId("purchase-item-custom-fields")).toBeInTheDocument();
  });

  it("enforces required flags on item fields and on new variants when product lacks a value", () => {
    const productFields = [
      {
        id: 1,
        category_id: 1,
        key: "organic",
        name: "Organic",
        scope: "product" as const,
        field_type: "boolean" as const,
        required: true,
        sensitive: false,
        sort_order: 0,
        inherited: false,
      },
    ];
    const itemFields = [
      {
        id: 2,
        category_id: 1,
        key: "serial",
        name: "Serial Number",
        scope: "item" as const,
        field_type: "text" as const,
        required: true,
        sensitive: false,
        sort_order: 1,
        inherited: false,
      },
    ];

    const { rerender } = render(
      <PurchaseItemForm
        {...baseProps({
          creatingNew: false,
          showVariantSection: true,
          variantId: null,
          variantName: "New Pack",
          productCustomFields: productFields,
          itemCustomFields: itemFields,
          variantCustomFieldValues: { organic: "" },
          onVariantCustomFieldChange: vi.fn(),
          itemCustomFieldValues: { serial: "" },
          onItemCustomFieldChange: vi.fn(),
          inheritedProductCustomFields: {},
        })}
      />
    );

    const varSelect = screen.getByLabelText("Variant custom field Organic") as HTMLSelectElement;
    expect(varSelect.required).toBe(true);
    expect(screen.getByRole("option", { name: "Select Yes or No" })).toHaveValue("");
    const serialInput = screen.getByLabelText("Item custom field Serial Number") as HTMLInputElement;
    expect(serialInput.required).toBe(true);

    // When parent product already has a value, variant field is not required.
    rerender(
      <PurchaseItemForm
        {...baseProps({
          creatingNew: false,
          showVariantSection: true,
          variantId: null,
          variantName: "New Pack",
          productCustomFields: productFields,
          itemCustomFields: itemFields,
          variantCustomFieldValues: { organic: "" },
          onVariantCustomFieldChange: vi.fn(),
          itemCustomFieldValues: { serial: "SN-1" },
          onItemCustomFieldChange: vi.fn(),
          inheritedProductCustomFields: { organic: false },
        })}
      />
    );
    const inheritedSelect = screen.getByLabelText("Variant custom field Organic") as HTMLSelectElement;
    expect(inheritedSelect.required).toBe(false);
    expect(screen.getByRole("option", { name: "Inherit (No)" })).toHaveValue("");
  });

  it("supports formId and hideSubmit for pinned modal footers", () => {
    render(
      <PurchaseItemForm
        {...baseProps({
          formId: "external-purchase-form",
          hideSubmit: true,
        })}
      />
    );
    expect(document.getElementById("external-purchase-form")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add to Cart (1)" })).not.toBeInTheDocument();
  });

  it("hides inline due-mode controls and item Due Date when Track due dates is turned OFF", () => {
    const onTrackChange = vi.fn();
    render(
      <PurchaseItemForm
        {...baseProps({
          creatingNew: true,
          onNewProdTrackDueDatesChange: onTrackChange,
        })}
      />
    );
    expect(screen.getByRole("radiogroup", { name: "Default due date mode" })).toBeInTheDocument();
    expect(screen.getByLabelText("Due Date")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("checkbox", { name: "Track due dates" }));
    expect(onTrackChange).toHaveBeenCalledWith(false);
    expect(screen.queryByRole("radiogroup", { name: "Default due date mode" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Due Date")).not.toBeInTheDocument();
  });

  it("hides Due Date and uses placement-only freezer helper copy when disableDueDate is true", () => {
    render(
      <PurchaseItemForm
        {...baseProps({
          creatingNew: false,
          destination: "cart",
          disableDueDate: true,
          goingToFreezer: true,
          defaultDueDaysOnFreeze: 90,
        })}
      />
    );
    expect(screen.queryByLabelText("Due Date")).not.toBeInTheDocument();
    expect(screen.getByText("Marks this item for freezer storage at checkout.")).toBeInTheDocument();
    expect(screen.queryByText(/freeze due days/i)).not.toBeInTheDocument();
  });

  it("allows setting Min stock independently and gates Lead days on Track partial stock + Min stock >= 1", () => {
    const onMinStock = vi.fn();
    const onTrack = vi.fn();
    const onLead = vi.fn();
    render(
      <PurchaseItemForm
        {...baseProps({
          creatingNew: true,
          onNewProdMinStockChange: onMinStock,
          onNewProdTrackPartialStockChange: onTrack,
          onNewProdReplenishLeadDaysChange: onLead,
        })}
      />
    );

    const row = screen.getByTestId("purchase-new-product-stock-settings");
    const trackCheckbox = within(row).getByRole("checkbox", { name: "Track partial stock" });
    const minInput = within(row).getByLabelText("Minimum stock threshold");
    expect(Boolean(trackCheckbox.compareDocumentPosition(minInput) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    expect(minInput).not.toBeDisabled();
    expect(within(row).queryByLabelText("Replenish lead days")).not.toBeInTheDocument();

    fireEvent.click(trackCheckbox);
    expect(onTrack).toHaveBeenCalledWith(true);
    const leadInput = within(row).getByLabelText("Replenish lead days");
    expect(Boolean(minInput.compareDocumentPosition(leadInput) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    expect(leadInput).toBeDisabled();

    fireEvent.change(minInput, { target: { value: "2" } });
    expect(onMinStock).toHaveBeenCalledWith("2");
    expect(leadInput).not.toBeDisabled();

    fireEvent.change(leadInput, { target: { value: "5" } });
    expect(onLead).toHaveBeenCalledWith("5");
  });
});
