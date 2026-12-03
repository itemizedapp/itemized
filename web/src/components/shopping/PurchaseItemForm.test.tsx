import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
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
});
