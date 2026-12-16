import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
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
      if (url === "/api/products/5/variants") {
        return new Response(
          JSON.stringify({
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
      if (url.endsWith("/variants")) {
        return new Response(JSON.stringify({ variants: [] }), { status: 200 });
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
      if (url.endsWith("/variants")) {
        return new Response(JSON.stringify({ variants: [] }), { status: 200 });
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
        if (url.endsWith("/variants")) {
          return new Response(JSON.stringify({ variants: [] }), { status: 200 });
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
        if (url.endsWith("/variants")) {
          return new Response(JSON.stringify({ variants: [] }), { status: 200 });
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
        if (url.endsWith("/variants")) {
          return new Response(JSON.stringify({ variants: [] }), { status: 200 });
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
});
