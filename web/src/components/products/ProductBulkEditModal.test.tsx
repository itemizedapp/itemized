import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Category, Location, Product } from "../../api";
import { ProductBulkEditModal, ProductBulkEditModalProps } from "./ProductBulkEditModal";

const CATEGORIES: Category[] = [
  { id: 1, name: "Pantry", parent_id: null, hierarchy_name: "Pantry" } as Category,
  { id: 2, name: "Dairy", parent_id: null, hierarchy_name: "Dairy" } as Category,
];

const LOCATIONS: Location[] = [
  { id: 10, name: "Shelf", parent_id: null, hierarchy_name: "Shelf", is_freezer: false } as Location,
  { id: 11, name: "Fridge", parent_id: null, hierarchy_name: "Fridge", is_freezer: false } as Location,
];

function makeProduct(overrides: Partial<Product>): Product {
  return {
    id: 1,
    name: "Oats",
    category_id: 1,
    category_name: "Pantry",
    default_location_id: 10,
    default_location_name: "Shelf",
    default_due_days: 30,
    calculated_due_days: null,
    default_due_days_on_open: 7,
    default_due_days_on_freeze: null,
    default_due_days_on_thaw: null,
    use_average_for_due_date: false,
    disable_due_date: false,
    use_item_names: false,
    use_item_measurements: false,
    label_print_mode: "per_item",
    minimum_value: 2,
    manually_added_to_shopping_list: false,
    track_partial_stock: false,
    replenish_lead_days: null,
    depletion_forecast: null,
    effective_stock_count: null,
    volume_value: null,
    volume_unit: null,
    weight_value: null,
    weight_unit: null,
    length_value: null,
    length_unit: null,
    count_value: null,
    count_unit: null,
    in_stock_count: 1,
    unopened_count: 1,
    next_due_on_date: null,
    next_location_name: "Shelf",
    on_shopping_list: false,
    low_stock: false,
    low_stock_amount: null,
    due_soon: false,
    overdue: false,
    custom_fields: {},
    ...overrides,
  };
}

function renderModal(overrides: Partial<ProductBulkEditModalProps> = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const props: ProductBulkEditModalProps = {
    products: [makeProduct({})],
    categories: CATEGORIES,
    locations: LOCATIONS,
    printersEnabled: true,
    onClose: vi.fn(),
    onSaved: vi.fn(),
    ...overrides,
  };
  const view = render(
    <QueryClientProvider client={qc}>
      <ProductBulkEditModal {...props} />
    </QueryClientProvider>
  );
  return { ...view, props };
}

describe("ProductBulkEditModal", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("prefills single product settings and hides label print mode when printers are disabled", () => {
    renderModal({
      products: [
        makeProduct({
          id: 5,
          name: "Flour",
          default_due_days: 90,
          default_due_days_on_open: 14,
          minimum_value: 3,
          track_partial_stock: true,
          replenish_lead_days: 7,
          label_print_mode: "single",
        }),
      ],
      printersEnabled: false,
    });

    expect(screen.getByRole("heading", { name: "Edit Product" })).toBeInTheDocument();
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    expect(screen.getByLabelText("Due Date Tracking policy")).toHaveValue("fixed");
    expect(screen.getByLabelText("Due Days")).toHaveValue("90");
    expect(screen.getByLabelText("On Open (days)")).toHaveValue("14");
    expect(screen.getByLabelText("Track partial stock")).toHaveValue("enabled");
    expect(screen.getByLabelText("Minimum Stock")).toHaveValue("3");
    expect(screen.getByLabelText("Replenish lead days")).toBeEnabled();
    expect(screen.getByLabelText("Replenish lead days")).toHaveValue("7");
    expect(screen.queryByLabelText("Label Print Mode")).not.toBeInTheDocument();
  });

  it("shows Varies, unchecked apply-checkboxes, auto-checks on edit, restores on uncheck, and clears checked blank nullable fields", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ processed: 2 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );
    vi.stubGlobal("fetch", fetchMock);

    const { props } = renderModal({
      products: [
        makeProduct({ id: 1, category_id: 1, default_location_id: 10, minimum_value: 2 }),
        makeProduct({ id: 2, category_id: 2, default_location_id: 10, minimum_value: 5 }),
      ],
    });

    expect(screen.getByRole("heading", { name: "Edit 2 Products" })).toBeInTheDocument();
    expect(screen.getByLabelText("Category")).toHaveTextContent("Varies");
    expect(screen.getByLabelText("Default Location")).toHaveTextContent("Shelf");
    expect(screen.getByLabelText("Minimum Stock")).toHaveAttribute("placeholder", "Varies");

    const catCheckbox = screen.getByRole("checkbox", { name: "Apply Category" });
    const locCheckbox = screen.getByRole("checkbox", { name: "Apply Default Location" });
    const minCheckbox = screen.getByRole("checkbox", { name: "Apply Minimum Stock" });
    expect(catCheckbox).not.toBeChecked();
    expect(locCheckbox).not.toBeChecked();
    expect(minCheckbox).not.toBeChecked();
    // Bulk mode omits redundant Clear buttons on nullable fields
    expect(screen.queryByRole("button", { name: "Clear Minimum Stock" })).not.toBeInTheDocument();

    // Edit Category -> auto-checks; uncheck -> restores Varies and omits from payload
    fireEvent.click(screen.getByLabelText("Category"));
    fireEvent.click(await screen.findByRole("button", { name: "Dairy" }));
    expect(catCheckbox).toBeChecked();
    expect(screen.getByLabelText("Category")).toHaveTextContent("Dairy");
    fireEvent.click(catCheckbox);
    expect(catCheckbox).not.toBeChecked();
    expect(screen.getByLabelText("Category")).toHaveTextContent("Varies");

    // Change Default Location -> auto-checks
    fireEvent.click(screen.getByLabelText("Default Location"));
    fireEvent.click(await screen.findByRole("button", { name: "Fridge" }));
    expect(locCheckbox).toBeChecked();

    // Check blank Minimum Stock -> shows Will clear and submits null
    fireEvent.click(minCheckbox);
    expect(minCheckbox).toBeChecked();
    expect(screen.getByText("Will clear")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Update 2 Products" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/products/bulk");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({
      action: "update",
      product_ids: [1, 2],
      fields: {
        default_location_id: 11,
        minimum_value: null,
      },
    });
    expect(props.onSaved).toHaveBeenCalledWith({ count: 2 });
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("validates manually checked non-nullable Varies fields on save", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    renderModal({
      products: [
        makeProduct({ id: 1, category_id: 1, disable_due_date: false, default_due_days: 10 }),
        makeProduct({ id: 2, category_id: 2, disable_due_date: true }),
      ],
    });

    fireEvent.click(screen.getByRole("checkbox", { name: "Apply Category" }));
    fireEvent.click(screen.getByRole("button", { name: "Update 2 Products" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Select a category.");
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("checkbox", { name: "Apply Category" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Apply Due Date Tracking policy" }));
    fireEvent.click(screen.getByRole("button", { name: "Update 2 Products" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Select a value for Due Date Tracking.");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("closes without API call when saving with no changes (disabled submit button)", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const { props } = renderModal();
    const saveBtn = screen.getByRole("button", { name: "Save Changes" });
    expect(saveBtn).toBeDisabled();

    fireEvent.submit(screen.getByTestId("product-bulk-edit-modal"));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("does not overwrite Default Location when Category changes and supports inline create", async () => {
    const onCreateCategory = vi.fn(async (input) => ({
      id: 99,
      name: input.name,
      parent_id: null,
      hierarchy_name: input.name,
    } as Category));

    renderModal({
      products: [makeProduct({ category_id: 1, default_location_id: 10 })],
      onCreateCategory,
    });

    fireEvent.click(screen.getByLabelText("Category"));
    const search = screen.getByLabelText("Search Category");
    fireEvent.change(search, { target: { value: "Snacks" } });
    fireEvent.click(await screen.findByRole("button", { name: /Create “Snacks”/i }));

    await waitFor(() => expect(onCreateCategory).toHaveBeenCalled());
    expect(screen.getByLabelText("Default Location")).toHaveTextContent("Shelf");
  });

  it("switches due-date policy to disabled non-destructively and hides lifecycle rules", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ processed: 1 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );
    vi.stubGlobal("fetch", fetchMock);

    renderModal({
      products: [makeProduct({ disable_due_date: false, default_due_days: 14, default_due_days_on_open: 5 })],
    });

    const card = screen.getByTestId("bulk-due-date-tracking-card");
    expect(within(card).getByLabelText("On Open (days)")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Due Date Tracking policy"), {
      target: { value: "disabled" },
    });

    expect(within(card).queryByLabelText("On Open (days)")).not.toBeInTheDocument();
    expect(within(card).queryByLabelText("Due Days")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({
      action: "update",
      product_ids: [1],
      fields: { disable_due_date: true },
    });
  });

  it("validates positive due days when switching to fixed policy", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    renderModal({
      products: [makeProduct({ use_average_for_due_date: true, default_due_days: null })],
    });

    fireEvent.change(screen.getByLabelText("Due Date Tracking policy"), {
      target: { value: "fixed" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    expect(screen.getByRole("alert")).toHaveTextContent("Enter a positive whole number of due days.");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("gates Replenish lead days on effective track_partial_stock and minimum_value >= 1", () => {
    renderModal({
      products: [
        makeProduct({ id: 1, track_partial_stock: true, minimum_value: 2 }),
        makeProduct({ id: 2, track_partial_stock: false, minimum_value: 2 }),
      ],
    });

    const leadInput = screen.getByLabelText("Replenish lead days");
    expect(leadInput).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Track partial stock"), {
      target: { value: "enabled" },
    });
    expect(leadInput).toBeEnabled();

    fireEvent.change(screen.getByLabelText("Minimum Stock"), {
      target: { value: "0" },
    });
    expect(leadInput).toBeDisabled();
  });

  it("displays API errors inline without closing modal", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: "category_id not found" }), {
        status: 422,
        headers: { "Content-Type": "application/json" },
      })
    );
    vi.stubGlobal("fetch", fetchMock);

    const { props } = renderModal();
    fireEvent.change(screen.getByLabelText("Label Print Mode"), {
      target: { value: "single" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("category_id not found")
    );
    expect(props.onClose).not.toHaveBeenCalled();
    expect(props.onSaved).not.toHaveBeenCalled();
  });
});
