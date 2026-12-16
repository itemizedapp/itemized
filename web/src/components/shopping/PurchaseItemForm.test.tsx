import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PurchaseItemForm } from "./PurchaseItemForm";
import { EMPTY_MEASUREMENT } from "../MeasurementFields";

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
      const [priceMode, setPriceMode] = React.useState<"each" | "total">("each");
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
});
