import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CartReviewModal, CartReviewTarget } from "./CartReviewModal";
import { ShoppingCartItem, ShoppingState } from "../../api";

const EMPTY_SHOPPING: ShoppingState = {
  store_layout: null,
  groups: [],
  dismissed_items: [],
  cart_items: [],
  put_away_items: [],
  counts: { to_buy: 0, in_cart: 0, needs_details: 0, put_away: 0 },
};

function makeCartItem(overrides: Partial<ShoppingCartItem> = {}): ShoppingCartItem {
  return {
    id: 101,
    product_id: 5,
    product_name: "Chicken Breast",
    category_name: "Meat",
    variant_id: null,
    variant_name: "Default",
    default_location_id: 1,
    default_location_name: "Fridge",
    default_location_is_freezer: false,
    default_due_days: 5,
    calculated_due_days: null,
    default_due_days_on_freeze: 180,
    quantity: 2,
    purchased_on_date: "2026-12-02",
    due_on_date: null,
    effective_due_on_date: "2026-12-07",
    going_to_freezer: false,
    notes: null,
    label_print_mode: "per_item",
    details_confirmed: false,
    added_by_user_id: null,
    created_at: "2026-12-02T12:00:00Z",
    updated_at: "2026-12-02T12:00:00Z",
    ...overrides,
  };
}

function renderModal(
  target: CartReviewTarget,
  opts?: {
    onClose?: () => void;
    onShoppingUpdated?: (s: ShoppingState) => void;
    onFinishAndPrint?: () => Promise<void> | void;
  }
) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <CartReviewModal
        target={target}
        categories={[{ id: 1, name: "Meat", parent_id: null, hierarchy_name: "Meat" }]}
        locations={[{ id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" }]}
        onClose={opts?.onClose ?? vi.fn()}
        onShoppingUpdated={opts?.onShoppingUpdated ?? vi.fn()}
        onFinishAndPrint={opts?.onFinishAndPrint}
      />
    </QueryClientProvider>
  );
}

describe("CartReviewModal", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("scans barcode to enrich cart item, updates freeze date, and submits PATCH with details_confirmed=true", async () => {
    let resolveBody: Record<string, unknown> | null = null;
    let patchBody: Record<string, unknown> | null = null;
    const onClose = vi.fn();
    const onShoppingUpdated = vi.fn();

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/products/5") {
        return new Response(
          JSON.stringify({
            product: { id: 5, name: "Chicken Breast", category_id: 1, custom_fields: {} },
            variants: [
              {
                id: 12,
                product_id: 5,
                name: "Family Pack",
                volume_value: null,
                volume_unit: null,
                weight_value: 2,
                weight_unit: "lb",
                length_value: null,
                length_unit: null,
                count_value: null,
                count_unit: null,
                barcodes: [],
              },
            ],
            items: [],
            category_custom_fields: [],
          }),
          { status: 200 }
        );
      }
      if (url === "/api/scan/resolve") {
        resolveBody = JSON.parse(String(init?.body ?? "{}"));
        if (!resolveBody || typeof resolveBody.input !== "string" || !resolveBody.input.trim()) {
          return new Response(JSON.stringify({ error: "input is required" }), { status: 422 });
        }
        return new Response(
          JSON.stringify({
            kind: "barcode",
            barcode: { id: 8, barcode: "099887766554", variant_id: 12, default_quantity: 1 },
            variant_id: 12,
            variant_name: "Family Pack",
            product: { id: 5, name: "Chicken Breast" },
            items: [],
          }),
          { status: 200 }
        );
      }
      if (url === "/api/shopping/cart/101" && init?.method === "PATCH") {
        patchBody = JSON.parse(String(init.body));
        return new Response(JSON.stringify({ shopping: EMPTY_SHOPPING }), { status: 200 });
      }
      return new Response("{}", { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderModal(
      { kind: "single", cartItem: makeCartItem() },
      { onClose, onShoppingUpdated }
    );

    expect(screen.getByText("Needs details")).toBeInTheDocument();
    expect(screen.getByLabelText("Due Date")).toHaveValue("2026-12-07");

    // Toggle going to freezer -> recomputes due date using default_due_days_on_freeze (180d)
    fireEvent.click(screen.getByLabelText(/Going to freezer/i));
    await waitFor(() => expect(screen.getByLabelText("Due Date")).toHaveValue("2027-05-31"));

    // Scan barcode via integrated BarcodeScanner
    const scanInput = screen.getByLabelText("Barcode or search input");
    fireEvent.change(scanInput, { target: { value: "099887766554" } });
    fireEvent.submit(scanInput.closest("form")!);

    await waitFor(() => expect(screen.getByText(/Matched variant: Family Pack/i)).toBeInTheDocument());
    expect(resolveBody).toEqual({ input: "099887766554" });

    fireEvent.click(screen.getByRole("button", { name: "Save Details" }));

    await waitFor(() => expect(patchBody).not.toBeNull());
    expect(patchBody).toMatchObject({
      variant_id: 12,
      variant_name: "Family Pack",
      barcode: "099887766554",
      quantity: 2,
      going_to_freezer: true,
      due_on_date: "2027-05-31",
      details_confirmed: true,
    });
    expect(onShoppingUpdated).toHaveBeenCalledWith(EMPTY_SHOPPING);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("steps through queue mode with Skip and Save & Finish & Print on the last item", async () => {
    const patchedIds: number[] = [];
    const onFinishAndPrint = vi.fn(async () => {});
    const onClose = vi.fn();

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/products/")) {
        return new Response(JSON.stringify({ variants: [], items: [], category_custom_fields: [] }), { status: 200 });
      }
      if (url.startsWith("/api/shopping/cart/") && init?.method === "PATCH") {
        const id = Number(url.split("/").pop());
        patchedIds.push(id);
        return new Response(JSON.stringify({ shopping: EMPTY_SHOPPING }), { status: 200 });
      }
      return new Response("{}", { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderModal(
      {
        kind: "queue",
        cartItems: [
          makeCartItem({ id: 201, product_id: 5, product_name: "Milk" }),
          makeCartItem({ id: 202, product_id: 6, product_name: "Eggs" }),
        ],
      },
      { onFinishAndPrint, onClose }
    );

    expect(screen.getByRole("heading", { name: "Review 1 of 2" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save & Next" })).toBeInTheDocument();

    // Skip item 1 without PATCH
    fireEvent.click(screen.getByRole("button", { name: /Skip/i }));

    expect(patchedIds).toEqual([]);
    expect(screen.getByRole("heading", { name: "Review 2 of 2" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Save & Finish & Print" }));

    await waitFor(() => expect(patchedIds).toEqual([202]));
    expect(onFinishAndPrint).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("supports custom Add to Cart from List row with details_confirmed=true", async () => {
    let postBody: Record<string, unknown> | null = null;
    const onClose = vi.fn();
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/products/")) {
        return new Response(JSON.stringify({ variants: [], items: [], category_custom_fields: [] }), { status: 200 });
      }
      if (url === "/api/shopping/cart" && init?.method === "POST") {
        postBody = JSON.parse(String(init.body));
        return new Response(JSON.stringify({ cart_item_id: 55, shopping: EMPTY_SHOPPING }), {
          status: 201,
        });
      }
      return new Response("{}", { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderModal(
      {
        kind: "add_from_list",
        item: {
          product_id: 9,
          name: "Greek Yogurt",
          category_id: 2,
          category_name: "Dairy",
          default_location_id: 1,
          default_location_name: "Fridge",
          default_location_is_freezer: false,
          in_stock_count: 0,
          minimum_value: 1,
          manually_added_to_shopping_list: false,
          reason: "low_stock",
          needed_quantity: 2,
          min_needed_quantity: 1,
          in_cart_quantity: 0,
          captured: false,
          default_due_days: 14,
          calculated_due_days: null,
          default_due_days_on_freeze: null,
          label_print_mode: "per_item",
        },
      },
      { onClose }
    );

    fireEvent.click(screen.getByRole("button", { name: "Add to Cart (2)" }));

    await waitFor(() => expect(postBody).not.toBeNull());
    expect(postBody).toMatchObject({
      product_id: 9,
      quantity: 2,
      details_confirmed: true,
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("pre-fills remaining quantity when partially in cart and defaults to 1 when captured", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.startsWith("/api/products/")) {
          return new Response(JSON.stringify({ variants: [], items: [], category_custom_fields: [] }), { status: 200 });
        }
        return new Response("{}", { status: 200 });
      })
    );

    const baseItem = {
      product_id: 9,
      name: "Greek Yogurt",
      category_id: 2,
      category_name: "Dairy",
      default_location_id: 1,
      default_location_name: "Fridge",
      default_location_is_freezer: false,
      in_stock_count: 0,
      minimum_value: 1,
      manually_added_to_shopping_list: false,
      reason: "low_stock" as const,
      min_needed_quantity: 1,
      default_due_days: 14,
      calculated_due_days: null,
      default_due_days_on_freeze: null,
      label_print_mode: "per_item" as const,
    };

    const { unmount } = renderModal({
      kind: "add_from_list",
      item: { ...baseItem, needed_quantity: 3, in_cart_quantity: 1, captured: false },
    });
    expect(screen.getByRole("button", { name: "Add to Cart (2)" })).toBeInTheDocument();
    unmount();

    renderModal({
      kind: "add_from_list",
      item: { ...baseItem, needed_quantity: 2, in_cart_quantity: 2, captured: true },
    });
    expect(screen.getByRole("button", { name: "Add to Cart (1)" })).toBeInTheDocument();
  });

  it("allows quick-creating a store and saving store_id and item_price_cents on cart item", async () => {
    let patchBody: Record<string, unknown> | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/status") {
          return new Response(JSON.stringify({ printers_enabled: false, currency_code: "USD" }), { status: 200 });
        }
        if (url === "/api/store-layouts" && (!init?.method || init.method === "GET")) {
          return new Response(JSON.stringify({ store_layouts: [] }), { status: 200 });
        }
        if (url === "/api/store-layouts" && init?.method === "POST") {
          return new Response(
            JSON.stringify({
              store_layout: { id: 12, name: "Aldi", categories: [], created_at: "", updated_at: "" },
            }),
            { status: 201 }
          );
        }
        if (url.startsWith("/api/products/")) {
          return new Response(JSON.stringify({ variants: [], items: [], category_custom_fields: [] }), { status: 200 });
        }
        if (url === "/api/shopping/cart/55" && init?.method === "PATCH") {
          patchBody = JSON.parse(String(init.body)) as Record<string, unknown>;
          return new Response(JSON.stringify({ shopping: { groups: [], cart_items: [], put_away_items: [], dismissed_items: [], counts: { to_buy: 0, in_cart: 1, needs_details: 0, put_away: 0 } } }), { status: 200 });
        }
        return new Response("{}", { status: 200 });
      })
    );

    const onClose = vi.fn();
    renderModal(
      {
        kind: "single",
        cartItem: {
          id: 55,
          product_id: 9,
          product_name: "Greek Yogurt",
          category_name: "Dairy",
          variant_id: null,
          default_location_id: 1,
          default_location_name: "Fridge",
          default_location_is_freezer: false,
          default_due_days: 14,
          calculated_due_days: null,
          default_due_days_on_freeze: null,
          quantity: 1,
          purchased_on_date: "2026-12-04",
          due_on_date: "2026-12-18",
          effective_due_on_date: "2026-12-18",
          going_to_freezer: false,
          notes: null,
          label_print_mode: "per_item",
          details_confirmed: false,
          added_by_user_id: 1,
          created_at: "",
          updated_at: "",
        },
      },
      { onClose }
    );

    fireEvent.click(screen.getByRole("button", { name: "Quick create store" }));
    fireEvent.change(screen.getByLabelText("New store name"), { target: { value: "Aldi" } });
    fireEvent.click(screen.getByRole("button", { name: "Save new store" }));
    await waitFor(() => expect(screen.getByLabelText("Store")).toHaveValue("12"));

    fireEvent.change(screen.getByLabelText("Item price"), { target: { value: "3.49" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Details" }));

    await waitFor(() => expect(patchBody).not.toBeNull());
    expect(patchBody).toMatchObject({
      store_id: 12,
      item_price_cents: 349,
      details_confirmed: true,
    });
  });

  it("divides Total price by quantity and evaluates price arithmetic before saving", async () => {
    let patchBody: Record<string, unknown> | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/status") {
          return new Response(JSON.stringify({ printers_enabled: false, currency_code: "USD" }), { status: 200 });
        }
        if (url === "/api/store-layouts") {
          return new Response(JSON.stringify({ store_layouts: [] }), { status: 200 });
        }
        if (url.startsWith("/api/products/")) {
          return new Response(JSON.stringify({ variants: [], items: [], category_custom_fields: [] }), { status: 200 });
        }
        if (url === "/api/shopping/cart/56" && init?.method === "PATCH") {
          patchBody = JSON.parse(String(init.body)) as Record<string, unknown>;
          return new Response(JSON.stringify({ shopping: { groups: [], cart_items: [], put_away_items: [], dismissed_items: [], counts: { to_buy: 0, in_cart: 1, needs_details: 0, put_away: 0 } } }), { status: 200 });
        }
        return new Response("{}", { status: 200 });
      })
    );

    renderModal(
      {
        kind: "single",
        cartItem: {
          id: 56,
          product_id: 9,
          product_name: "Greek Yogurt",
          category_name: "Dairy",
          variant_id: null,
          default_location_id: 1,
          default_location_name: "Fridge",
          default_location_is_freezer: false,
          default_due_days: 14,
          calculated_due_days: null,
          default_due_days_on_freeze: null,
          quantity: 3,
          purchased_on_date: "2026-12-04",
          due_on_date: "2026-12-18",
          effective_due_on_date: "2026-12-18",
          going_to_freezer: false,
          notes: null,
          label_print_mode: "per_item",
          details_confirmed: false,
          added_by_user_id: 1,
          created_at: "",
          updated_at: "",
        },
      },
      { onClose: vi.fn() }
    );

    fireEvent.click(screen.getByRole("radio", { name: "Total" }));
    fireEvent.change(screen.getByLabelText("Total price"), { target: { value: "9.99" } });
    expect(screen.getByTestId("derived-unit-price")).toHaveTextContent("= $3.33 each (÷ 3)");

    fireEvent.click(screen.getByRole("button", { name: "Save Details" }));
    await waitFor(() => expect(patchBody).not.toBeNull());
    expect(patchBody).toMatchObject({
      quantity: 3,
      item_price_cents: 333,
    });
  });

  it("exposes product-scoped custom fields with inherited placeholder when attaching a new variant", async () => {
    let patchBody: Record<string, unknown> | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({ initialized: true, oidc_enabled: false, oidc_force: false, printers_enabled: false, currency_code: "USD" }),
            { status: 200 }
          );
        }
        if (url === "/api/products/1") {
          return new Response(
            JSON.stringify({
              product: { id: 1, name: "Filter", category_id: 1, custom_fields: { merv_rating: 11 } },
              variants: [],
              items: [],
              category_custom_fields: [
                {
                  id: 1,
                  category_id: 1,
                  key: "merv_rating",
                  name: "MERV Rating",
                  scope: "product",
                  field_type: "number",
                  required: false,
                  sensitive: false,
                  sort_order: 0,
                  inherited: false,
                },
              ],
            }),
            { status: 200 }
          );
        }
        if (url === "/api/shopping/cart/50" && init?.method === "PATCH") {
          patchBody = JSON.parse(String(init.body));
          return new Response(JSON.stringify({ shopping: EMPTY_SHOPPING }), { status: 200 });
        }
        return new Response(JSON.stringify({ store_layouts: [] }), { status: 200 });
      })
    );

    renderModal(
      {
        kind: "single",
        cartItem: {
          id: 50,
          product_id: 1,
          product_name: "Filter",
          category_name: "Filters",
          variant_id: null,
          default_location_id: 1,
          default_location_name: "Basement",
          default_location_is_freezer: false,
          default_due_days: 90,
          calculated_due_days: null,
          default_due_days_on_freeze: null,
          quantity: 1,
          purchased_on_date: "2026-12-04",
          due_on_date: "2027-03-04",
          effective_due_on_date: "2027-03-04",
          going_to_freezer: false,
          notes: null,
          label_print_mode: "per_item",
          details_confirmed: false,
          added_by_user_id: 1,
          created_at: "",
          updated_at: "",
        },
      },
      { onClose: vi.fn() }
    );

    fireEvent.click(screen.getByRole("button", { name: /Variant & Barcode Details/i }));
    const mervInput = (await screen.findByLabelText("Variant custom field MERV Rating")) as HTMLInputElement;
    expect(mervInput.placeholder).toBe("Inherit (11)");
    fireEvent.change(mervInput, { target: { value: "13" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Details" }));

    await waitFor(() => expect(patchBody).not.toBeNull());
    expect(patchBody).toMatchObject({
      variant_custom_fields: { merv_rating: 13 },
    });
  });

  it("loads existing variants from product detail, resets variantId on unknown barcode scan, and requires missing product custom fields in add_from_list mode", async () => {
    let postBody: Record<string, unknown> | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({ initialized: true, oidc_enabled: false, oidc_force: false, printers_enabled: false, currency_code: "USD" }),
            { status: 200 }
          );
        }
        if (url === "/api/products/12") {
          return new Response(
            JSON.stringify({
              product: { id: 12, name: "Water, Sparkling", category_id: 4, custom_fields: {} },
              variants: [
                {
                  id: 21,
                  product_id: 12,
                  name: "Lime 12-Pack",
                  volume_value: 12,
                  volume_unit: "fl_oz",
                  weight_value: null,
                  weight_unit: null,
                  length_value: null,
                  length_unit: null,
                  count_value: null,
                  count_unit: null,
                  barcodes: [],
                },
              ],
              items: [],
              category_custom_fields: [
                {
                  id: 3,
                  category_id: 4,
                  key: "organic",
                  name: "Organic",
                  scope: "product",
                  field_type: "boolean",
                  required: true,
                  sensitive: false,
                  sort_order: 0,
                  inherited: false,
                },
              ],
            }),
            { status: 200 }
          );
        }
        if (url === "/api/scan/resolve") {
          return new Response(JSON.stringify({ kind: "unknown" }), { status: 200 });
        }
        if (url === "/api/upc/lookup") {
          return new Response(JSON.stringify({ found: false }), { status: 200 });
        }
        if (url === "/api/shopping/cart" && init?.method === "POST") {
          postBody = JSON.parse(String(init.body));
          return new Response(JSON.stringify({ cart_item_id: 77, shopping: EMPTY_SHOPPING }), {
            status: 201,
          });
        }
        return new Response(JSON.stringify({ store_layouts: [] }), { status: 200 });
      })
    );

    renderModal(
      {
        kind: "add_from_list",
        item: {
          product_id: 12,
          name: "Water, Sparkling",
          category_id: 4,
          category_name: "Beverages",
          default_location_id: 1,
          default_location_name: "Pantry",
          default_location_is_freezer: false,
          in_stock_count: 2,
          minimum_value: 4,
          manually_added_to_shopping_list: false,
          reason: "low_stock",
          needed_quantity: 2,
          min_needed_quantity: 2,
          in_cart_quantity: 0,
          captured: false,
          default_due_days: 180,
          calculated_due_days: null,
          default_due_days_on_freeze: null,
          label_print_mode: "per_item",
        },
      },
      { onClose: vi.fn() }
    );

    // Wait for productDetail to load, expand variant section, and verify Existing Variant dropdown renders.
    fireEvent.click(screen.getByRole("button", { name: /Variant & Barcode Details/i }));
    const existingSelect = (await screen.findByLabelText("Existing variant")) as HTMLSelectElement;
    expect(existingSelect).toBeInTheDocument();

    // Pick an existing variant first, then scan an unknown barcode — variantId must reset to null.
    fireEvent.change(existingSelect, { target: { value: "21" } });
    expect(existingSelect.value).toBe("21");

    const scanInput = screen.getByPlaceholderText(/Scan package barcode/i);
    fireEvent.change(scanInput, { target: { value: "070960000112" } });
    fireEvent.submit(screen.getByTestId("scanner-bar"));

    await waitFor(() => expect(existingSelect.value).toBe(""));
    const organicSelect = (await screen.findByLabelText("Variant custom field Organic")) as HTMLSelectElement;
    expect(organicSelect.required).toBe(true);
    expect(screen.getByRole("option", { name: "Select Yes or No" })).toHaveValue("");

    // Submitting without answering the required field is blocked.
    fireEvent.submit(organicSelect.closest("form")!);
    expect(await screen.findByText("Organic is required.")).toBeInTheDocument();
    expect(postBody).toBeNull();

    // Selecting a value submits variant_custom_fields to POST /api/shopping/cart.
    fireEvent.change(organicSelect, { target: { value: "false" } });
    fireEvent.click(screen.getByRole("button", { name: "Add to Cart (2)" }));

    await waitFor(() => expect(postBody).not.toBeNull());
    expect(postBody).toMatchObject({
      product_id: 12,
      variant_id: null,
      barcode: "070960000112",
      variant_custom_fields: { organic: false },
    });
  });

  it("pins footer actions outside the scrollable form body in single-item and queue modes", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ shopping: EMPTY_SHOPPING, store_layouts: [] }), { status: 200 }))
    );

    const { unmount } = renderModal({ kind: "single", cartItem: makeCartItem() });
    const singleSheet = screen.getByRole("dialog").firstElementChild!;
    expect(singleSheet.className).toContain("pb-[env(safe-area-inset-bottom)]");
    expect(singleSheet.className).toContain("sm:pb-0");
    const singleFooter = screen.getByTestId("cart-review-modal-footer");
    const singleForm = document.getElementById("cart-review-modal-form")!;
    expect(singleForm).not.toContainElement(singleFooter);
    expect(within(singleFooter).getByRole("button", { name: "Save Details" })).toHaveAttribute(
      "form",
      "cart-review-modal-form"
    );

    unmount();
    renderModal({
      kind: "queue",
      cartItems: [makeCartItem({ id: 101 }), makeCartItem({ id: 102, product_name: "Steak" })],
    });
    const queueFooter = screen.getByTestId("cart-review-modal-footer");
    const queueForm = document.getElementById("cart-review-modal-form")!;
    expect(queueForm).not.toContainElement(queueFooter);
    expect(within(queueFooter).getByRole("button", { name: "Skip" })).toBeInTheDocument();
    expect(within(queueFooter).getByRole("button", { name: "Save & Next" })).toHaveAttribute(
      "form",
      "cart-review-modal-form"
    );
  });

  it("hides Due Date and sends null due_on_date when disable_due_date is true", async () => {
    let patchBody: Record<string, unknown> | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/shopping/cart/101" && init?.method === "PATCH") {
          patchBody = JSON.parse(String(init.body));
          return new Response(JSON.stringify({ shopping: EMPTY_SHOPPING }), { status: 200 });
        }
        return new Response(JSON.stringify({ store_layouts: [] }), { status: 200 });
      })
    );

    renderModal({
      kind: "single",
      cartItem: makeCartItem({
        disable_due_date: true,
        default_due_days_on_freeze: 180,
        going_to_freezer: true,
      }),
    });

    expect(screen.queryByLabelText("Due Date")).not.toBeInTheDocument();
    expect(screen.getByText("Marks this item for freezer storage at checkout.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Save Details" }));
    await waitFor(() => expect(patchBody).not.toBeNull());
    expect(patchBody).toMatchObject({ due_on_date: null });
  });

  describe("variant measurement pre-fill", () => {
    const oliveProduct = {
      id: 42,
      name: "Olive Oil",
      category_id: 1,
      category_name: "Pantry",
      default_location_id: 1,
      default_location_name: "Pantry",
      default_due_days: 180,
      calculated_due_days: null,
      default_due_days_on_open: null,
      default_due_days_on_freeze: null,
      default_due_days_on_thaw: null,
      use_average_for_due_date: false,
      disable_due_date: false,
      use_item_measurements: true,
      label_print_mode: "none" as const,
      minimum_value: null,
      manually_added_to_shopping_list: false,
      volume_value: null,
      volume_unit: "ml",
      weight_value: null,
      weight_unit: null,
      length_value: null,
      length_unit: null,
      count_value: null,
      count_unit: null,
      in_stock_count: 0,
      next_due_on_date: null,
      on_shopping_list: false,
      low_stock: false,
      due_soon: false,
      overdue: false,
    };

    const oliveVariants = [
      {
        id: 301,
        product_id: 42,
        name: "Bottle 750ml",
        volume_value: 750,
        volume_unit: "ml",
        weight_value: null,
        weight_unit: null,
        length_value: null,
        length_unit: null,
        count_value: null,
        count_unit: null,
        barcodes: [],
      },
      {
        id: 302,
        product_id: 42,
        name: "Unmeasured Refill",
        volume_value: null,
        volume_unit: null,
        weight_value: null,
        weight_unit: null,
        length_value: null,
        length_unit: null,
        count_value: null,
        count_unit: null,
        barcodes: [],
      },
    ];

    it("pre-fills Item Measurement on variant scan/select and supports Unit price mode submission", async () => {
      let patchBody: Record<string, unknown> | null = null;
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string, init?: RequestInit) => {
          if (url === "/api/products/42") {
            return new Response(JSON.stringify({ product: oliveProduct, variants: oliveVariants }), { status: 200 });
          }
          if (url === "/api/scan/resolve") {
            return new Response(
              JSON.stringify({
                kind: "barcode",
                variant_id: 301,
                variant_name: "Bottle 750ml",
                variant: oliveVariants[0],
                barcode: { id: 1, variant_id: 301, barcode: "076543210987", default_quantity: 1 },
                product: oliveProduct,
                items: [],
              }),
              { status: 200 }
            );
          }
          if (url === "/api/shopping/cart/101" && init?.method === "PATCH") {
            patchBody = JSON.parse(String(init.body));
            return new Response(JSON.stringify({ shopping: EMPTY_SHOPPING }), { status: 200 });
          }
          return new Response(JSON.stringify({ store_layouts: [] }), { status: 200 });
        })
      );

      renderModal({
        kind: "single",
        cartItem: makeCartItem({
          product_id: 42,
          product_name: "Olive Oil",
          use_item_measurements: true,
          product_volume_value: null,
          product_volume_unit: "ml",
          item_price_cents: null,
        }),
      });

      const scanInput = screen.getByPlaceholderText(/Scan package barcode/i);
      fireEvent.change(scanInput, { target: { value: "076543210987" } });
      fireEvent.submit(screen.getByTestId("scanner-bar"));

      const measVal = screen.getByLabelText("Item measurement value") as HTMLInputElement;
      const measUnit = screen.getByLabelText("Item measurement unit") as HTMLSelectElement;
      await waitFor(() => {
        expect(measVal.value).toBe("750");
        expect(measUnit.value).toBe("ml");
      });

      fireEvent.change(screen.getByLabelText("Unit price"), { target: { value: "0.02" } });
      fireEvent.click(screen.getByRole("button", { name: "Save Details" }));
      await waitFor(() => expect(patchBody).not.toBeNull());
      expect(patchBody).toMatchObject({
        variant_id: 301,
        volume_value: 750,
        volume_unit: "ml",
        item_price_cents: 1500,
      });
    });

    it("preserves an already-staged cart item measurement when opening Add Details for a measured variant", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) => {
          if (url === "/api/products/42") {
            return new Response(JSON.stringify({ product: oliveProduct, variants: oliveVariants }), { status: 200 });
          }
          return new Response(JSON.stringify({ store_layouts: [] }), { status: 200 });
        })
      );

      renderModal({
        kind: "single",
        cartItem: makeCartItem({
          product_id: 42,
          product_name: "Olive Oil",
          variant_id: 301,
          variant_name: "Bottle 750ml",
          use_item_measurements: true,
          product_volume_unit: "ml",
          volume_value: 700,
          volume_unit: "ml",
        }),
      });

      const measVal = screen.getByLabelText("Item measurement value") as HTMLInputElement;
      expect(measVal.value).toBe("700");

      // Even after productDetail & variants finish loading, staged 700 ml must remain untouched.
      await screen.findByLabelText("Existing variant");
      expect(measVal.value).toBe("700");
    });

    it("pre-fills Item Measurement from loaded variant when cart item has measured variant_id and no staged measurement, and reverts on unmeasured/clear", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) => {
          if (url === "/api/products/42") {
            return new Response(JSON.stringify({ product: oliveProduct, variants: oliveVariants }), { status: 200 });
          }
          return new Response(JSON.stringify({ store_layouts: [] }), { status: 200 });
        })
      );

      renderModal({
        kind: "single",
        cartItem: makeCartItem({
          product_id: 42,
          product_name: "Olive Oil",
          variant_id: 301,
          variant_name: "Bottle 750ml",
          use_item_measurements: true,
          product_volume_unit: "ml",
          volume_value: null,
          volume_unit: null,
          item_price_cents: null,
        }),
      });

      const measVal = screen.getByLabelText("Item measurement value") as HTMLInputElement;
      const measUnit = screen.getByLabelText("Item measurement unit") as HTMLSelectElement;
      await waitFor(() => {
        expect(measVal.value).toBe("750");
        expect(measUnit.value).toBe("ml");
      });

      // Switch to unmeasured variant -> reverts to product default unit (ml, empty value).
      const variantSelect = screen.getByLabelText("Existing variant");
      fireEvent.change(variantSelect, { target: { value: "302" } });
      expect(measVal.value).toBe("");
      expect(measUnit.value).toBe("ml");

      // Select measured variant again, edit manually, then switch -> preserves manual edit.
      fireEvent.change(variantSelect, { target: { value: "301" } });
      expect(measVal.value).toBe("750");
      fireEvent.change(measVal, { target: { value: "725" } });
      fireEvent.change(variantSelect, { target: { value: "" } });
      expect(measVal.value).toBe("725");
      expect(measUnit.value).toBe("ml");
    });

    it("leaves fixed-measurement products unaffected when selecting or scanning a measured variant", async () => {
      const fixedProduct = { ...oliveProduct, use_item_measurements: false, volume_value: 500, volume_unit: "ml" };
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) => {
          if (url === "/api/products/42") {
            return new Response(JSON.stringify({ product: fixedProduct, variants: oliveVariants }), { status: 200 });
          }
          if (url === "/api/scan/resolve") {
            return new Response(
              JSON.stringify({
                kind: "barcode",
                variant_id: 301,
                variant_name: "Bottle 750ml",
                variant: oliveVariants[0],
                barcode: { id: 1, variant_id: 301, barcode: "076543210987", default_quantity: 1 },
                product: fixedProduct,
                items: [],
              }),
              { status: 200 }
            );
          }
          return new Response(JSON.stringify({ store_layouts: [] }), { status: 200 });
        })
      );

      renderModal({
        kind: "single",
        cartItem: makeCartItem({
          product_id: 42,
          product_name: "Olive Oil",
          use_item_measurements: false,
          volume_value: null,
          volume_unit: null,
        }),
      });

      const scanInput = screen.getByPlaceholderText(/Scan package barcode/i);
      fireEvent.change(scanInput, { target: { value: "076543210987" } });
      fireEvent.submit(screen.getByTestId("scanner-bar"));

      await waitFor(() => expect(screen.getByLabelText("Existing variant")).toHaveValue("301"));
      expect(screen.queryByLabelText("Item measurement type")).not.toBeInTheDocument();
      expect(screen.queryByRole("radio", { name: "Unit" })).not.toBeInTheDocument();
    });

    it("pre-fills inline Variant Measurement with default unit without falsely triggering variant creation or required custom fields", async () => {
      let patchBody: Record<string, unknown> | null = null;
      const bulkProduct = {
        ...oliveProduct,
        id: 77,
        name: "Bulk Rice",
        category_id: 1,
        use_item_measurements: true,
        volume_value: null,
        volume_unit: null,
        weight_value: null,
        weight_unit: "kg",
        length_value: null,
        length_unit: null,
        count_value: null,
        count_unit: null,
        custom_fields: {},
        sensitive_fields_set: [],
      };
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string, init?: RequestInit) => {
          if (url === "/api/products/77") {
            return new Response(
              JSON.stringify({
                product: bulkProduct,
                variants: [
                  {
                    id: 701,
                    product_id: 77,
                    name: "Bag 2kg",
                    volume_value: null,
                    volume_unit: null,
                    weight_value: 2,
                    weight_unit: "kg",
                    length_value: null,
                    length_unit: null,
                    count_value: null,
                    count_unit: null,
                    barcodes: [],
                  },
                ],
                category_custom_fields: [
                  {
                    id: 90,
                    category_id: 1,
                    key: "origin",
                    name: "Origin",
                    scope: "product",
                    field_type: "text",
                    required: true,
                    sensitive: false,
                    sort_order: 0,
                    inherited: false,
                  },
                ],
              }),
              { status: 200 }
            );
          }
          if (url === "/api/shopping/cart/201" && init?.method === "PATCH") {
            patchBody = JSON.parse(String(init.body)) as Record<string, unknown>;
            return new Response(JSON.stringify({ shopping: EMPTY_SHOPPING }), { status: 200 });
          }
          return new Response(JSON.stringify({ store_layouts: [] }), { status: 200 });
        })
      );

      renderModal({
        kind: "single",
        cartItem: makeCartItem({
          id: 201,
          product_id: 77,
          product_name: "Bulk Rice",
          use_item_measurements: true,
          product_weight_unit: "kg",
          variant_id: null,
        }),
      });

      // Open inline Variant & Barcode Details -> Variant Measurement
      fireEvent.click(screen.getByRole("button", { name: /Variant & Barcode Details/i }));
      fireEvent.click(screen.getByRole("button", { name: /Variant Measurement/i }));
      expect(screen.getByLabelText("Variant measurement type")).toHaveValue("weight");
      expect(screen.getByLabelText("Variant measurement value")).toHaveValue("");
      expect(screen.getByLabelText("Variant measurement unit")).toHaveValue("kg");

      // Selecting a measured variant then clearing reverts inline Variant Measurement to default unit
      const variantSelect = await screen.findByLabelText("Existing variant");
      fireEvent.change(variantSelect, { target: { value: "701" } });
      fireEvent.change(variantSelect, { target: { value: "" } });
      fireEvent.click(screen.getByRole("button", { name: /Variant Measurement/i }));
      expect(screen.getByLabelText("Variant measurement type")).toHaveValue("weight");
      expect(screen.getByLabelText("Variant measurement value")).toHaveValue("");
      expect(screen.getByLabelText("Variant measurement unit")).toHaveValue("kg");

      // Save without variant name, barcode, or positive variant measurement must NOT trigger required variant custom fields
      fireEvent.click(screen.getByRole("button", { name: "Save Details" }));
      await waitFor(() => expect(patchBody).not.toBeNull());
      expect(patchBody).not.toHaveProperty("variant_custom_fields");
    });

    it("pre-fills default unit and Unit price mode when advancing in a multi-item review queue after a measured item", async () => {
      const measuredItem = makeCartItem({
        id: 301,
        product_id: 50,
        product_name: "Milk",
        use_item_measurements: true,
        volume_value: 500,
        volume_unit: "ml",
        item_price_cents: 500,
        product_volume_unit: "ml",
      });
      const unmeasuredVariableItem = makeCartItem({
        id: 302,
        product_id: 51,
        product_name: "Bulk Oats",
        use_item_measurements: true,
        volume_value: null,
        volume_unit: null,
        weight_value: null,
        weight_unit: null,
        item_price_cents: null,
        product_weight_unit: "kg",
      });

      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) => {
          if (url === "/api/products/50") {
            return new Response(
              JSON.stringify({
                product: { ...oliveProduct, id: 50, name: "Milk", use_item_measurements: true, volume_value: null, volume_unit: "ml" },
                variants: [],
              }),
              { status: 200 }
            );
          }
          if (url === "/api/products/51") {
            return new Response(
              JSON.stringify({
                product: { ...oliveProduct, id: 51, name: "Bulk Oats", use_item_measurements: true, volume_value: null, volume_unit: null, weight_value: null, weight_unit: "kg" },
                variants: [],
              }),
              { status: 200 }
            );
          }
          return new Response(JSON.stringify({ store_layouts: [] }), { status: 200 });
        })
      );

      renderModal({
        kind: "queue",
        cartItems: [measuredItem, unmeasuredVariableItem],
      });

      // Item 1 starts with staged 500 ml and Each mode (since it has a saved price)
      expect(screen.getByLabelText("Item measurement type")).toHaveValue("volume");
      expect(screen.getByLabelText("Item measurement value")).toHaveValue("500");
      expect(screen.getByLabelText("Item measurement unit")).toHaveValue("ml");
      expect(screen.getByRole("radio", { name: "Each" })).toHaveAttribute("aria-checked", "true");

      // Advance to Item 2 via Skip
      fireEvent.click(screen.getByRole("button", { name: /Skip/i }));

      await waitFor(() => expect(screen.getByLabelText("Item measurement type")).toHaveValue("weight"));
      expect(screen.getByLabelText("Item measurement value")).toHaveValue("");
      expect(screen.getByLabelText("Item measurement unit")).toHaveValue("kg");
      expect(screen.getByRole("radio", { name: "Unit" })).toHaveAttribute("aria-checked", "true");
    });
  });
});
