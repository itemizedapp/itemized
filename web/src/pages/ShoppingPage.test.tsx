import React from "react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { Layout } from "../components/Layout";
import { ShoppingPage } from "./ShoppingPage";
import { ShoppingSessionDetail, StoreLayout } from "../api";

const mockCategories = [
  { id: 1, name: "Dairy", parent_id: null, hierarchy_name: "Dairy", created_at: "", updated_at: "" },
  { id: 2, name: "Cheese", parent_id: 1, hierarchy_name: "Dairy > Cheese", created_at: "", updated_at: "" },
  { id: 3, name: "Bakery", parent_id: null, hierarchy_name: "Bakery", created_at: "", updated_at: "" },
];

const mockLocations = [
  { id: 10, name: "Fridge", parent_id: null, hierarchy_name: "Fridge", is_freezer: false, created_at: "", updated_at: "" },
  { id: 11, name: "Chest Freezer", parent_id: null, hierarchy_name: "Chest Freezer", is_freezer: true, created_at: "", updated_at: "" },
];

function renderShopping(initialPath: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route path="/shopping" element={<ShoppingPage />} />
          <Route path="/shopping/:id" element={<ShoppingPage />} />
          <Route path="/" element={<div>Inventory Home</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("ShoppingPage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("lists store layouts, creates a layout with ordering/exclusions, and joins active trip", async () => {
    const layouts: StoreLayout[] = [
      {
        id: 1,
        name: "Costco",
        categories: [{ category_id: 3, sort_order: 1, excluded: false }],
        active_session: {
          id: 42,
          store_layout_id: 1,
          store_layout_name: "Costco",
          phase: "shopping",
          cart_count: 2,
          untransferred_count: 0,
          created_at: "",
          updated_at: "",
        },
        created_at: "",
        updated_at: "",
      },
    ];

    const session42: ShoppingSessionDetail = {
      id: 42,
      store_layout_id: 1,
      store_layout_name: "Costco",
      phase: "shopping",
      committed_at: null,
      completed_at: null,
      created_at: "",
      updated_at: "",
      groups: [],
      dismissed_items: [],
      cart_items: [],
      transfer_items: [],
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method || "GET";
      if (url === "/api/auth/status") {
        return jsonResponse({ initialized: true, printers_enabled: true, user: { id: 1, email: "a@b.c", role: "member" } });
      }
      if (url === "/api/categories") return jsonResponse({ categories: mockCategories });
      if (url === "/api/locations") return jsonResponse({ locations: mockLocations });
      if (url === "/api/store-layouts" && method === "GET") return jsonResponse({ store_layouts: layouts });
      if (url === "/api/store-layouts" && method === "POST") {
        const body = JSON.parse(String(init?.body));
        const created: StoreLayout = {
          id: 2,
          name: body.name,
          categories: body.categories,
          created_at: "",
          updated_at: "",
        };
        layouts.push(created);
        return jsonResponse({ store_layout: created }, 201);
      }
      if (url === "/api/shopping/sessions" && method === "POST") {
        return jsonResponse({ session: session42, joined: true });
      }
      if (url === "/api/shopping/sessions/42") {
        return jsonResponse({ session: session42 });
      }
      return jsonResponse({});
    });
    vi.stubGlobal("fetch", fetchMock);

    renderShopping("/shopping");

    expect(await screen.findByText("Costco")).toBeInTheDocument();
    expect(screen.getByText(/Active trip \(2 in cart\)/)).toBeInTheDocument();

    // Open New Store Layout modal, exclude Dairy, and save.
    fireEvent.click(screen.getByRole("button", { name: /New Store Layout/i }));
    fireEvent.change(screen.getByLabelText(/Store Name/i), { target: { value: "Trader Joe's" } });
    fireEvent.click(screen.getByRole("button", { name: "Exclude Dairy" }));
    expect(screen.getByText("Hidden by parent category")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Create Layout/i }));

    expect(await screen.findByText("Trader Joe's")).toBeInTheDocument();

    // Join active trip on Costco
    fireEvent.click(screen.getByRole("button", { name: /Join Active Trip/i }));
    expect(await screen.findByText("Shopping List")).toBeInTheDocument();
  });

  it("supports shopping list progress, dismiss/restore, tap-to-buy with freezer toggle, commit, and transfer", async () => {
    let currentSession: ShoppingSessionDetail = {
      id: 7,
      store_layout_id: 1,
      store_layout_name: "Grocery",
      phase: "shopping",
      committed_at: null,
      completed_at: null,
      created_at: "",
      updated_at: "",
      groups: [
        {
          category_id: 3,
          category_name: "Bakery",
          unordered: false,
          items: [
            {
              product_id: 100,
              name: "Sourdough Bread",
              category_id: 3,
              category_name: "Bakery",
              default_location_id: 10,
              default_location_name: "Fridge",
              default_location_is_freezer: false,
              in_stock_count: 1,
              minimum_value: 3,
              manually_added_to_shopping_list: true,
              needed_quantity: 2,
              in_cart_quantity: 0,
              captured: false,
              default_due_days: 7,
              calculated_due_days: null,
              default_due_days_on_freeze: 180,
              label_print_mode: "per_item",
            },
          ],
        },
      ],
      dismissed_items: [],
      cart_items: [],
      transfer_items: [],
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method || "GET";
      if (url === "/api/auth/status") {
        return jsonResponse({ initialized: true, printers_enabled: false, user: { id: 1, email: "a@b.c", role: "member" } });
      }
      if (url === "/api/categories") return jsonResponse({ categories: mockCategories });
      if (url === "/api/locations") return jsonResponse({ locations: mockLocations });
      if (url === "/api/products/100") {
        return jsonResponse({
          product: { id: 100, name: "Sourdough Bread", default_due_days_on_freeze: 180 },
          variants: [],
        });
      }
      if (url === "/api/shopping/sessions/7" && method === "GET") {
        return jsonResponse({ session: currentSession });
      }
      if (url === "/api/shopping/sessions/7/dismiss" && method === "POST") {
        currentSession = {
          ...currentSession,
          groups: [],
          dismissed_items: [{ product_id: 100, name: "Sourdough Bread", category_id: 3, category_name: "Bakery" }],
        };
        return jsonResponse({ session: currentSession });
      }
      if (url === "/api/shopping/sessions/7/dismiss/100" && method === "DELETE") {
        currentSession = {
          ...currentSession,
          dismissed_items: [],
          groups: [
            {
              category_id: 3,
              category_name: "Bakery",
              unordered: false,
              items: [
                {
                  product_id: 100,
                  name: "Sourdough Bread",
                  category_id: 3,
                  category_name: "Bakery",
                  default_location_id: 10,
                  default_location_name: "Fridge",
                  default_location_is_freezer: false,
                  in_stock_count: 1,
                  minimum_value: 3,
                  manually_added_to_shopping_list: true,
                  needed_quantity: 2,
                  in_cart_quantity: 0,
                  captured: false,
                  default_due_days: 7,
                  calculated_due_days: null,
                  default_due_days_on_freeze: 180,
                  label_print_mode: "per_item",
                },
              ],
            },
          ],
        };
        return jsonResponse({ session: currentSession });
      }
      if (url === "/api/shopping/sessions/7/cart" && method === "POST") {
        const body = JSON.parse(String(init?.body));
        currentSession = {
          ...currentSession,
          cart_items: [
            {
              id: 501,
              session_id: 7,
              product_id: 100,
              product_name: "Sourdough Bread",
              category_name: "Bakery",
              variant_id: null,
              default_location_id: 10,
              default_location_name: "Fridge",
              default_location_is_freezer: false,
              quantity: body.quantity,
              purchased_on_date: body.purchased_on_date,
              due_on_date: body.due_on_date,
              effective_due_on_date: "2027-05-28",
              going_to_freezer: body.going_to_freezer,
              notes: body.notes,
              label_print_mode: body.label_print_mode,
              added_by_user_id: 1,
              created_at: "",
              updated_at: "",
            },
          ],
        };
        return jsonResponse({ cart_item_id: 501, session: currentSession }, 201);
      }
      if (url === "/api/shopping/sessions/7/commit" && method === "POST") {
        currentSession = {
          ...currentSession,
          phase: "transferring",
          transfer_items: [
            {
              item_id: 901,
              product_id: 100,
              product_name: "Sourdough Bread",
              variant_id: null,
              location_id: 10,
              location_name: "Fridge",
              default_location_id: 10,
              default_location_name: "Fridge",
              default_location_is_freezer: false,
              due_on_date: "2027-05-28",
              going_to_freezer: true,
              notes: null,
            },
          ],
        };
        return jsonResponse({ session: currentSession, committed_items: [] });
      }
      if (url === "/api/shopping/sessions/7/transfer" && method === "POST") {
        currentSession = {
          ...currentSession,
          phase: "completed",
          transfer_items: [],
        };
        return jsonResponse({ session: currentSession, transferred: 1, remaining: 0, completed: true });
      }
      return jsonResponse({});
    });
    vi.stubGlobal("fetch", fetchMock);

    renderShopping("/shopping/7");

    // Verify Finish Shopping button omits "& Print" when printers_enabled is false.
    expect(await screen.findByText("Sourdough Bread")).toBeInTheDocument();
    expect(screen.getByText("0 / 2 in cart")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Finish Shopping" })).toBeInTheDocument();

    // Dismiss and restore
    fireEvent.click(screen.getByRole("button", { name: "Dismiss Sourdough Bread" }));
    expect(await screen.findByText(/Dismissed for this trip \(1\)/)).toBeInTheDocument();
    fireEvent.click(screen.getByText(/Dismissed for this trip \(1\)/));
    fireEvent.click(await screen.findByRole("button", { name: /Restore/i }));

    // Tap to add with Going to freezer toggled ON
    fireEvent.click(await screen.findByRole("button", { name: "Add" }));
    // Verify Due Date input is pre-populated with product's default due date (+7 days from today)
    const dueInput = (await screen.findByLabelText("Due Date")) as HTMLInputElement;
    const expected7 = new Date(Date.now() + 7 * 86400 * 1000).toISOString().slice(0, 10);
    expect(dueInput.value).toBe(expected7);

    const freezerCheckbox = await screen.findByRole("checkbox", { name: /Going to freezer/i });
    fireEvent.click(freezerCheckbox);
    expect(screen.getByText(/Freeze due date \(180d\)/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Add to Cart/i }));

    // Check Cart tab shows item
    fireEvent.click(await screen.findByRole("button", { name: /Cart \(2\)/ }));
    expect(await screen.findByText("Due 2027-05-28")).toBeInTheDocument();

    // Commit -> transitions to Transfer Mode
    fireEvent.click(screen.getByRole("button", { name: "Finish Shopping" }));
    expect(await screen.findByText("Transfer Mode")).toBeInTheDocument();
    expect(screen.getByText(/Items to put away \(1\)/)).toBeInTheDocument();

    // Confirm default -> transfers & auto-exits to Inventory Home
    fireEvent.click(screen.getByRole("button", { name: "Confirm Default" }));
    await waitFor(() => {
      expect(screen.getByText("Inventory Home")).toBeInTheDocument();
    });
  });

  it("supports Scan / Add Item drawer with product search and pre-populated default due date", async () => {
    const session: ShoppingSessionDetail = {
      id: 9,
      store_layout_id: 1,
      store_layout_name: "Publix",
      phase: "shopping",
      committed_at: null,
      completed_at: null,
      created_at: "",
      updated_at: "",
      groups: [],
      dismissed_items: [],
      cart_items: [],
      transfer_items: [],
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/auth/status") {
        return jsonResponse({ initialized: true, printers_enabled: true, user: { id: 1, email: "a@b.c", role: "member" } });
      }
      if (url === "/api/categories") return jsonResponse({ categories: mockCategories });
      if (url === "/api/locations") return jsonResponse({ locations: mockLocations });
      if (url === "/api/shopping/sessions/9") return jsonResponse({ session });
      if (url.startsWith("/api/products?status=all&q=Bananas")) {
        return jsonResponse({
          products: [
            {
              id: 202,
              name: "Bananas",
              category_id: 3,
              category_name: "Bakery",
              default_location_id: 10,
              default_location_name: "Fridge",
              default_due_days: 5,
              calculated_due_days: null,
              default_due_days_on_freeze: null,
              label_print_mode: "none",
            },
          ],
        });
      }
      if (url === "/api/products/202") {
        return jsonResponse({
          product: { id: 202, name: "Bananas", default_due_days: 5, default_due_days_on_freeze: null },
          variants: [],
        });
      }
      if (url === "/api/shopping/sessions/9/cart") {
        return jsonResponse({ cart_item_id: 701, session }, 201);
      }
      return jsonResponse({});
    });
    vi.stubGlobal("fetch", fetchMock);

    renderShopping("/shopping/9");

    fireEvent.click(await screen.findByRole("button", { name: /Scan \/ Add Item/i }));
    const scanInput = await screen.findByPlaceholderText("Scan barcode or type to search...");
    expect(screen.queryByLabelText("Search catalog products")).not.toBeInTheDocument();
    expect(screen.queryByText(/Live synced/i)).not.toBeInTheDocument();

    fireEvent.change(scanInput, { target: { value: "Bananas" } });
    fireEvent.click(await screen.findByRole("button", { name: /Bananas\s*Bakery/i }));

    // Persistent top scanner remains visible alongside the inline Confirm & Add form
    expect(screen.getByPlaceholderText("Scan barcode or type to search...")).toBeInTheDocument();
    expect(screen.getByText("Confirm & Add: Bananas")).toBeInTheDocument();

    const dueInput = (await screen.findByLabelText("Due Date")) as HTMLInputElement;
    const expected5 = new Date(Date.now() + 5 * 86400 * 1000).toISOString().slice(0, 10);
    await waitFor(() => {
      expect(dueInput.value).toBe(expected5);
    });

    // Submitting in Scan / Add mode stages to cart, shows confirmation banner, and keeps scanner open
    fireEvent.click(screen.getByRole("button", { name: "Add to Cart (1)" }));
    expect(await screen.findByText("Added 1 × Bananas to cart")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Scan barcode or type to search...")).toBeInTheDocument();
    expect(screen.queryByText("Confirm & Add: Bananas")).not.toBeInTheDocument();
  });

  it("runs OpenFoodFacts UPC lookup and LLM classification auto-match with Create new product instead override", async () => {
    const session: ShoppingSessionDetail = {
      id: 14,
      store_layout_id: 1,
      store_layout_name: "Publix",
      phase: "shopping",
      committed_at: null,
      completed_at: null,
      created_at: "",
      updated_at: "",
      groups: [],
      dismissed_items: [],
      cart_items: [],
      transfer_items: [],
    };

    const matchedProduct = {
      id: 301,
      name: "Salt, Pink Himalayan",
      category_id: 3,
      category_name: "Bakery",
      default_location_id: 10,
      default_location_name: "Fridge",
      default_due_days: 365,
      calculated_due_days: null,
      default_due_days_on_freeze: null,
      label_print_mode: "per_item" as const,
    };

    const cartPayloads: Array<Record<string, unknown>> = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method || "GET";
      if (url === "/api/auth/status") {
        return jsonResponse({ initialized: true, printers_enabled: true, user: { id: 1, email: "a@b.c", role: "member" } });
      }
      if (url === "/api/categories") return jsonResponse({ categories: mockCategories });
      if (url === "/api/locations") return jsonResponse({ locations: mockLocations });
      if (url === "/api/shopping/sessions/14" && method === "GET") return jsonResponse({ session });
      if (url === "/api/scan/resolve" && method === "POST") {
        const body = JSON.parse(String(init?.body));
        return jsonResponse({ kind: "unknown", barcode: body.input });
      }
      if (url === "/api/upc/lookup" && method === "POST") {
        return jsonResponse({
          found: true,
          result: { title: "Himalayan pink salt", description: "Fine grain", measurement: "16 oz" },
        });
      }
      if (url === "/api/upc/classify" && method === "POST") {
        return jsonResponse({
          enabled: true,
          classification: {
            product_name: "Salt, Pink Himalayan",
            matched_product_id: 301,
            category_id: 3,
            product_value: 16,
            product_unit_type: "weight",
            product_unit: "oz",
          },
          matched_product: matchedProduct,
        });
      }
      if (url === "/api/products/301") {
        return jsonResponse({ product: matchedProduct, variants: [] });
      }
      if (url === "/api/shopping/sessions/14/cart" && method === "POST") {
        cartPayloads.push(JSON.parse(String(init?.body)));
        return jsonResponse({ cart_item_id: 801, session }, 201);
      }
      return jsonResponse({});
    });
    vi.stubGlobal("fetch", fetchMock);

    renderShopping("/shopping/14");

    fireEvent.click(await screen.findByRole("button", { name: /Scan \/ Add Item/i }));
    const scanInput = await screen.findByPlaceholderText("Scan barcode or type to search...");
    fireEvent.change(scanInput, { target: { value: "492610212100" } });
    fireEvent.click(screen.getByRole("button", { name: "Go" }));

    // Shows OpenFoodFacts hint and emerald LLM matched-product banner
    expect(await screen.findByText("OpenFoodFacts: Himalayan pink salt (16 oz)")).toBeInTheDocument();
    expect(await screen.findByTestId("llm-matched-product-banner")).toHaveTextContent(
      "Matched existing product: Salt, Pink Himalayan"
    );
    expect(screen.getByText("Confirm & Add: Salt, Pink Himalayan")).toBeInTheDocument();
    expect(screen.getByLabelText("Primary barcode")).toHaveValue("492610212100");
    expect(screen.getByLabelText("Variant name")).toHaveValue("Himalayan pink salt");

    // Clicking "Create new product instead" switches to create form preserving classified name & category
    fireEvent.click(screen.getByRole("button", { name: "Create new product instead" }));
    expect(await screen.findByText("Create Product & Add to Cart")).toBeInTheDocument();
    expect(screen.getByLabelText("Product name")).toHaveValue("Salt, Pink Himalayan");
    expect(screen.getByLabelText("Primary barcode")).toHaveValue("492610212100");

    // Re-scan a fresh unknown barcode -> submit directly on LLM-matched existing product with pack/second barcode/measurement
    fireEvent.change(scanInput, { target: { value: "492610212101" } });
    fireEvent.click(screen.getByRole("button", { name: "Go" }));
    expect(await screen.findByText("Confirm & Add: Salt, Pink Himalayan")).toBeInTheDocument();

    // Capture second barcode via scan-into-field button
    fireEvent.click(screen.getByRole("button", { name: "Scan second barcode" }));
    expect(screen.getByText(/Ready to scan into second barcode/i)).toBeInTheDocument();
    fireEvent.change(scanInput, { target: { value: "009988776655" } });
    fireEvent.click(screen.getByRole("button", { name: "Go" }));
    expect(screen.getByLabelText("Second barcode")).toHaveValue("009988776655");

    fireEvent.change(screen.getByLabelText("Primary pack quantity"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Add to Cart (1)" }));

    expect(await screen.findByText("Added 1 × Salt, Pink Himalayan to cart")).toBeInTheDocument();
    expect(cartPayloads).toHaveLength(1);
    expect(cartPayloads[0]).toMatchObject({
      product_id: 301,
      variant_name: "Himalayan pink salt",
      barcode: "492610212101",
      barcode_quantity: 2,
      second_barcode: "009988776655",
      second_barcode_quantity: 1,
      variant_weight_value: 16,
      variant_weight_unit: "oz",
      quantity: 1,
      going_to_freezer: false,
      label_print_mode: "per_item",
    });
  });

  it("supports inline existing-product attachment and new-product creation with inline location/freezer sync and measurements", async () => {
    const session: ShoppingSessionDetail = {
      id: 15,
      store_layout_id: 1,
      store_layout_name: "Costco",
      phase: "shopping",
      committed_at: null,
      completed_at: null,
      created_at: "",
      updated_at: "",
      groups: [],
      dismissed_items: [],
      cart_items: [],
      transfer_items: [],
    };

    const cartPayloads: Array<Record<string, unknown>> = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method || "GET";
      if (url === "/api/auth/status") {
        return jsonResponse({ initialized: true, printers_enabled: true, user: { id: 1, email: "a@b.c", role: "member" } });
      }
      if (url === "/api/categories") return jsonResponse({ categories: mockCategories });
      if (url === "/api/locations") return jsonResponse({ locations: mockLocations });
      if (url === "/api/shopping/sessions/15" && method === "GET") return jsonResponse({ session });
      if (url === "/api/scan/resolve" && method === "POST") {
        return jsonResponse({ kind: "unknown", barcode: "012345678905" });
      }
      if (url === "/api/upc/lookup" && method === "POST") {
        return jsonResponse({ found: false });
      }
      if (url.startsWith("/api/products?status=all&q=")) {
        return jsonResponse({ products: [] });
      }
      if (url === "/api/shopping/sessions/15/cart" && method === "POST") {
        cartPayloads.push(JSON.parse(String(init?.body)));
        return jsonResponse({ cart_item_id: 901, session }, 201);
      }
      return jsonResponse({});
    });
    vi.stubGlobal("fetch", fetchMock);

    renderShopping("/shopping/15");

    fireEvent.click(await screen.findByRole("button", { name: /Scan \/ Add Item/i }));
    const scanInput = await screen.findByPlaceholderText("Scan barcode or type to search...");
    fireEvent.change(scanInput, { target: { value: "012345678905" } });
    fireEvent.click(screen.getByRole("button", { name: "Go" }));

    expect(
      await screen.findByText("Barcode not found in OpenFoodFacts. Pick an existing product or create a new one.")
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Search existing products")).toBeInTheDocument();

    // Fill new product name, category, freezer default location, and verify going_to_freezer syncs
    fireEvent.change(screen.getByLabelText("Product name"), { target: { value: "Peas, Frozen" } });

    fireEvent.click(screen.getByRole("button", { name: "New product category" }));
    fireEvent.click(await screen.findByRole("button", { name: "Bakery" }));

    fireEvent.click(screen.getByRole("button", { name: "Default location" }));
    fireEvent.click(await screen.findByRole("button", { name: "Chest Freezer" }));

    const freezerCheckbox = screen.getByRole("checkbox", { name: /Going to freezer/i });
    await waitFor(() => {
      expect(freezerCheckbox).toBeChecked();
    });

    fireEvent.click(screen.getByRole("button", { name: "Add to Cart (1)" }));
    expect(await screen.findByText("Added 1 × Peas, Frozen to cart")).toBeInTheDocument();
    expect(cartPayloads).toHaveLength(1);
    expect(cartPayloads[0]).toMatchObject({
      new_product: {
        name: "Peas, Frozen",
        category_id: 3,
        default_location_id: 11,
        use_average_for_due_date: true,
        label_print_mode: "per_item",
      },
      barcode: "012345678905",
      going_to_freezer: true,
      quantity: 1,
    });
  });

  it("takes over the mobile bottom nav bar during an active shopping session", async () => {
    const session: ShoppingSessionDetail = {
      id: 11,
      store_layout_id: 1,
      store_layout_name: "Publix",
      phase: "shopping",
      committed_at: null,
      completed_at: null,
      created_at: "",
      updated_at: "",
      groups: [],
      dismissed_items: [],
      cart_items: [],
      transfer_items: [],
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/auth/status") {
          return jsonResponse({ initialized: true, printers_enabled: true, user: { id: 1, email: "a@b.c", role: "member" } });
        }
        if (url === "/api/categories") return jsonResponse({ categories: mockCategories });
        if (url === "/api/locations") return jsonResponse({ locations: mockLocations });
        if (url === "/api/products?status=in_stock") return jsonResponse({ status_counts: {} });
        if (url === "/api/shopping/sessions/active") return jsonResponse({ sessions: [] });
        if (url === "/api/shopping/sessions/11") return jsonResponse({ session });
        return jsonResponse({});
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/shopping/11"]}>
          <Routes>
            <Route
              path="/shopping/:id"
              element={
                <Layout
                  user={{ id: 1, email: "a@b.c", role: "member", created_at: "", updated_at: "" }}
                  onLogout={() => {}}
                  title="Shopping Mode"
                >
                  <ShoppingPage />
                </Layout>
              }
            />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const mobileNav = screen.getByRole("navigation", { name: "Mobile navigation" });
    expect(await within(mobileNav).findByRole("button", { name: /Scan \/ Add Item/i })).toBeInTheDocument();
    expect(within(mobileNav).getByRole("button", { name: /Finish & Print/i })).toBeInTheDocument();
    expect(within(mobileNav).queryByText("Inventory")).not.toBeInTheDocument();
  });

  it("auto-starts live camera on mobile and keeps it hidden on desktop for Scan / Add Item", async () => {
    const session: ShoppingSessionDetail = {
      id: 12,
      store_layout_id: 1,
      store_layout_name: "Publix",
      phase: "shopping",
      committed_at: null,
      completed_at: null,
      created_at: "",
      updated_at: "",
      groups: [],
      dismissed_items: [],
      cart_items: [],
      transfer_items: [],
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/auth/status") {
          return jsonResponse({ initialized: true, printers_enabled: true, user: { id: 1, email: "a@b.c", role: "member" } });
        }
        if (url === "/api/categories") return jsonResponse({ categories: mockCategories });
        if (url === "/api/locations") return jsonResponse({ locations: mockLocations });
        if (url === "/api/products?status=in_stock") return jsonResponse({ status_counts: {} });
        if (url === "/api/shopping/sessions/active") return jsonResponse({ sessions: [] });
        if (url === "/api/shopping/sessions/12") return jsonResponse({ session });
        return jsonResponse({});
      })
    );

    // Mobile viewport -> camera auto-starts
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(max-width: 767px)",
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));

    const mobileQc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { unmount } = render(
      <QueryClientProvider client={mobileQc}>
        <MemoryRouter initialEntries={["/shopping/12"]}>
          <Routes>
            <Route
              path="/shopping/:id"
              element={
                <Layout
                  user={{ id: 1, email: "a@b.c", role: "member", created_at: "", updated_at: "" }}
                  onLogout={() => {}}
                  title="Shopping Mode"
                >
                  <ShoppingPage />
                </Layout>
              }
            />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const mobileNav = screen.getByRole("navigation", { name: "Mobile navigation" });
    fireEvent.click(await within(mobileNav).findByRole("button", { name: /Scan \/ Add Item/i }));
    expect(await screen.findByRole("button", { name: "Stop camera" })).toBeInTheDocument();
    unmount();

    // Desktop viewport -> camera stays hidden by default
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));

    renderShopping("/shopping/12");
    fireEvent.click(await screen.findByRole("button", { name: /Scan \/ Add Item/i }));
    expect(await screen.findByRole("button", { name: "Start camera" })).toBeInTheDocument();
  });

  it("auto-starts live camera on mobile and keeps it hidden on desktop for Transfer Mode Scan Location", async () => {
    const session: ShoppingSessionDetail = {
      id: 13,
      store_layout_id: 1,
      store_layout_name: "Publix",
      phase: "transferring",
      committed_at: "2026-11-29T00:00:00Z",
      completed_at: null,
      created_at: "",
      updated_at: "",
      groups: [],
      dismissed_items: [],
      cart_items: [],
      transfer_items: [
        {
          item_id: 501,
          product_id: 201,
          product_name: "Whole Milk",
          variant_id: null,
          variant_name: "",
          default_location_id: 10,
          default_location_name: "Fridge",
          default_location_is_freezer: false,
          location_id: 10,
          going_to_freezer: false,
          due_on_date: "2026-12-06",
          notes: null,
        },
      ],
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/auth/status") {
          return jsonResponse({ initialized: true, printers_enabled: true, user: { id: 1, email: "a@b.c", role: "member" } });
        }
        if (url === "/api/categories") return jsonResponse({ categories: mockCategories });
        if (url === "/api/locations") return jsonResponse({ locations: mockLocations });
        if (url === "/api/products?status=in_stock") return jsonResponse({ status_counts: {} });
        if (url === "/api/shopping/sessions/active") return jsonResponse({ sessions: [] });
        if (url === "/api/shopping/sessions/13") return jsonResponse({ session });
        return jsonResponse({});
      })
    );

    // Mobile coarse-pointer device -> camera auto-starts when clicking Scan Location in mobile dock
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(pointer: coarse)",
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));

    const mobileQc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { unmount } = render(
      <QueryClientProvider client={mobileQc}>
        <MemoryRouter initialEntries={["/shopping/13"]}>
          <Routes>
            <Route
              path="/shopping/:id"
              element={
                <Layout
                  user={{ id: 1, email: "a@b.c", role: "member", created_at: "", updated_at: "" }}
                  onLogout={() => {}}
                  title="Shopping Mode"
                >
                  <ShoppingPage />
                </Layout>
              }
            />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const milkCheckbox = await screen.findByRole("checkbox", { name: /Whole Milk/i });
    fireEvent.click(milkCheckbox);
    const mobileNav = screen.getByRole("navigation", { name: "Mobile navigation" });
    fireEvent.click(await within(mobileNav).findByRole("button", { name: /Scan Location/i }));
    expect(await screen.findByRole("button", { name: "Stop camera" })).toBeInTheDocument();
    const dialog = screen.getByRole("dialog", { name: "Scan Location QR Code" });
    expect(dialog).not.toHaveClass("p-4");
    const heading = within(dialog).getByRole("heading", { name: "Scan Location QR Code" });
    expect(heading).toHaveClass("text-base");
    expect(
      within(dialog).getByText("Scan a location QR code to move selected items.")
    ).toBeInTheDocument();
    expect(dialog.firstElementChild).toHaveClass("max-w-2xl", "rounded-t-2xl");
    unmount();

    // Desktop viewport -> camera stays hidden by default
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));

    renderShopping("/shopping/13");
    const desktopCheckbox = await screen.findByRole("checkbox", { name: /Whole Milk/i });
    fireEvent.click(desktopCheckbox);
    fireEvent.click(screen.getByRole("button", { name: /Scan Location/i }));
    expect(await screen.findByRole("button", { name: "Start camera" })).toBeInTheDocument();
  });

  it("reprints selected or all untransferred labels in Transfer Mode, shows warnings, and hides when printers disabled", async () => {
    const bulkRequests: Array<{ action: string; item_ids: number[] }> = [];
    let printersEnabled = true;

    const session: ShoppingSessionDetail = {
      id: 14,
      store_layout_id: 1,
      store_layout_name: "Trader Joe's",
      phase: "transferring",
      committed_at: "2026-11-29T12:00:00Z",
      completed_at: null,
      created_at: "",
      updated_at: "",
      groups: [],
      dismissed_items: [],
      cart_items: [],
      transfer_items: [
        {
          item_id: 101,
          product_id: 10,
          product_name: "Whole Milk",
          variant_id: null,
          variant_name: "1 gal",
          location_id: 10,
          default_location_id: 10,
          default_location_name: "Fridge",
          default_location_is_freezer: false,
          due_on_date: "2026-12-06",
          going_to_freezer: false,
          notes: null,
        },
        {
          item_id: 102,
          product_id: 11,
          product_name: "Sour Jelly Beans",
          variant_id: null,
          variant_name: "Trader Joe's",
          location_id: 10,
          default_location_id: 10,
          default_location_name: "Fridge",
          default_location_is_freezer: false,
          due_on_date: "2027-10-31",
          going_to_freezer: false,
          notes: null,
        },
      ],
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method || "GET";
        if (url === "/api/auth/status") {
          return jsonResponse({
            initialized: true,
            printers_enabled: printersEnabled,
            user: { id: 1, email: "a@b.c", role: "member" },
          });
        }
        if (url === "/api/categories") return jsonResponse({ categories: mockCategories });
        if (url === "/api/locations") return jsonResponse({ locations: mockLocations });
        if (url === "/api/shopping/sessions/14") return jsonResponse({ session });
        if (url === "/api/items/bulk" && method === "POST") {
          const body = JSON.parse(String(init?.body || "{}"));
          bulkRequests.push(body);
          return jsonResponse({
            processed: body.item_ids.length,
            print_warnings: body.item_ids.length === 1 ? ["Zebra ZSB: printer busy"] : [],
            pdf_urls: [],
          });
        }
        return jsonResponse({});
      })
    );

    const { unmount } = renderShopping("/shopping/14");

    // 1. With none selected, Reprint Labels prints all untransferred items.
    const reprintBtn = await screen.findByRole("button", { name: "Reprint Labels" });
    fireEvent.click(reprintBtn);
    await waitFor(() => expect(bulkRequests).toHaveLength(1));
    expect(bulkRequests[0]).toEqual({ action: "print_label", item_ids: [101, 102] });

    // 2. With 1 item selected, Reprint Labels (1) prints only that item and surfaces warnings.
    fireEvent.click(screen.getByRole("checkbox", { name: /Sour Jelly Beans/i }));
    fireEvent.click(screen.getByRole("button", { name: "Reprint Labels (1)" }));
    await waitFor(() => expect(bulkRequests).toHaveLength(2));
    expect(bulkRequests[1]).toEqual({ action: "print_label", item_ids: [102] });
    expect(await screen.findByText("Zebra ZSB: printer busy")).toBeInTheDocument();
    unmount();

    // 3. When printers are disabled, Reprint Labels is hidden.
    printersEnabled = false;
    renderShopping("/shopping/14");
    await screen.findByText(/Items to put away/i);
    expect(screen.queryByRole("button", { name: /Reprint Labels/i })).not.toBeInTheDocument();
  });
});
