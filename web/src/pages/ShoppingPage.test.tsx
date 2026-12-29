import React, { useState } from "react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { Layout, MobileDockContext, ScannerControlContext } from "../components/Layout";
import { ShoppingPage } from "./ShoppingPage";
import { SCANNER_CAMERA_DEFAULT_STORAGE_KEY } from "../utils/scannerPreferences";
import { StoreLayoutsPage } from "./StoreLayoutsPage";
import { ShoppingState, StoreLayout } from "../api";
import { resetLastInventoryUrl, setLastInventoryUrl } from "../scrollRestore";

const mockCategories = [
  { id: 1, name: "Dairy", parent_id: null, hierarchy_name: "Dairy", created_at: "", updated_at: "" },
  { id: 3, name: "Bakery", parent_id: null, hierarchy_name: "Bakery", created_at: "", updated_at: "" },
];

const mockLocations = [
  { id: 10, name: "Fridge", parent_id: null, hierarchy_name: "Fridge", is_freezer: false, created_at: "", updated_at: "" },
  { id: 11, name: "Chest Freezer", parent_id: null, hierarchy_name: "Chest Freezer", is_freezer: true, created_at: "", updated_at: "" },
];

const mockLayouts: StoreLayout[] = [
  {
    id: 1,
    name: "Costco",
    categories: [{ category_id: 3, sort_order: 1, excluded: false }],
    created_at: "",
    updated_at: "",
  },
];

function makeShoppingState(overrides: Partial<ShoppingState> = {}): ShoppingState {
  return {
    store_layout: null,
    groups: [
      {
        category_id: 1,
        category_name: "Dairy",
        unordered: false,
        items: [
          {
            product_id: 5,
            name: "Whole Milk",
            category_id: 1,
            category_name: "Dairy",
            default_location_id: 10,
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
            default_due_days: 7,
            calculated_due_days: null,
            default_due_days_on_freeze: null,
            label_print_mode: "per_item",
          },
        ],
      },
    ],
    dismissed_items: [
      { product_id: 99, name: "Coffee Beans", category_id: 3, category_name: "Bakery" },
    ],
    cart_items: [],
    put_away_items: [],
    counts: { to_buy: 1, in_cart: 0, needs_details: 0, put_away: 0 },
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function renderShopping(
  initialPath: string,
  openScannerSpy = vi.fn()
) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Harness: React.FC = () => {
    const [dock, setDock] = useState<React.ReactNode | null>(null);
    return (
      <ScannerControlContext.Provider value={{ openScanner: openScannerSpy }}>
        <MobileDockContext.Provider value={{ setMobileDock: setDock }}>
          <ShoppingPage />
          {dock && <div data-testid="mobile-dock-host">{dock}</div>}
        </MobileDockContext.Provider>
      </ScannerControlContext.Provider>
    );
  };

  return {
    openScannerSpy,
    ...render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[initialPath]}>
          <Routes>
            <Route path="/shopping" element={<Harness />} />
            <Route path="/shopping/stores" element={<h2>Stores</h2>} />
            <Route path="/" element={<div>Inventory Home</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    ),
  };
}

describe("ShoppingPage unified workspace", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    window.localStorage.clear();
    class FakeEventSource {
      addEventListener() {}
      close() {}
    }
    vi.stubGlobal("EventSource", FakeEventSource);
  });

  it("switches store layout views, adds items inline, performs 1-tap Quick +N, and hides/restores items", async () => {
    let state = makeShoppingState();
    const openScannerSpy = vi.fn();
    let lastQuickAddPayload: Record<string, unknown> | null = null;
    let dismissedProductId: number | null = null;
    let restoredProductId: number | null = null;
    let addedProductId: number | null = null;

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/auth/status") {
        return jsonResponse({ printers_enabled: true });
      }
      if (url === "/api/store-layouts") {
        return jsonResponse({ store_layouts: mockLayouts });
      }
      if (url === "/api/categories") {
        return jsonResponse({ categories: mockCategories });
      }
      if (url === "/api/locations") {
        return jsonResponse({ locations: mockLocations });
      }
      if (url === "/api/shopping" || url === "/api/shopping?store_layout_id=1") {
        return jsonResponse({ shopping: state });
      }
      if (url.startsWith("/api/products?status=all&q=Egg")) {
        return jsonResponse({
          products: [{ id: 12, name: "Eggs", category_id: 1, default_location_id: 10 }],
        });
      }
      if (url === "/api/shopping-list" && init?.method === "POST") {
        const body = JSON.parse(String(init.body));
        addedProductId = body.product_id;
        return jsonResponse({ item: { id: 12 }, created: false });
      }
      if (url === "/api/shopping/cart" && init?.method === "POST") {
        lastQuickAddPayload = JSON.parse(String(init.body));
        state = makeShoppingState({
          groups: [],
          dismissed_items: [],
          cart_items: [
            {
              id: 41,
              product_id: 5,
              product_name: "Whole Milk",
              category_name: "Dairy",
              variant_id: null,
              variant_name: "Default",
              default_location_id: 10,
              default_location_name: "Fridge",
              default_location_is_freezer: false,
              default_due_days: 7,
              calculated_due_days: null,
              default_due_days_on_freeze: null,
              quantity: 2,
              purchased_on_date: "2026-12-02",
              due_on_date: null,
              effective_due_on_date: "2026-12-09",
              going_to_freezer: false,
              notes: null,
              label_print_mode: "per_item",
              details_confirmed: false,
              added_by_user_id: null,
              created_at: "",
              updated_at: "",
            },
          ],
          counts: { to_buy: 0, in_cart: 1, needs_details: 1, put_away: 0 },
        });
        return jsonResponse({ cart_item_id: 41, shopping: state });
      }
      if (url === "/api/shopping/dismiss" && init?.method === "POST") {
        dismissedProductId = JSON.parse(String(init.body)).product_id;
        state = makeShoppingState({
          groups: [],
          dismissed_items: [
            ...state.dismissed_items,
            { product_id: 5, name: "Whole Milk", category_id: 1, category_name: "Dairy" },
          ],
          counts: { to_buy: 0, in_cart: 0, needs_details: 0, put_away: 0 },
        });
        return jsonResponse({ shopping: state });
      }
      if (url === "/api/shopping/dismiss/99" && init?.method === "DELETE") {
        restoredProductId = 99;
        state = makeShoppingState({
          dismissed_items: [],
        });
        return jsonResponse({ shopping: state });
      }
      return jsonResponse({});
    });
    vi.stubGlobal("fetch", fetchMock);

    renderShopping("/shopping", openScannerSpy);

    expect(await screen.findByText("Whole Milk")).toBeInTheDocument();

    // Context-aware mobile dock for List tab
    const dock = screen.getByTestId("mobile-dock-host");
    expect(within(dock).queryByTestId("mobile-dock-in-cart-badge")).not.toBeInTheDocument();
    expect(within(dock).getByRole("button", { name: "In Cart" })).toBeInTheDocument();
    fireEvent.click(within(dock).getByRole("button", { name: "Scan" }));
    expect(openScannerSpy).toHaveBeenCalledWith("purchase", { purchaseDestination: "cart" });

    // Switch store -> refetches ?store_layout_id=1 and saves localStorage
    fireEvent.change(screen.getByLabelText("Store"), { target: { value: "1" } });
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith("/api/shopping?store_layout_id=1", expect.anything())
    );
    expect(window.localStorage.getItem("itemized.shoppingStoreLayoutId")).toBe("1");

    // Inline + Add to List -> verify cohesive toolbar size & search existing product
    const addToListBtn = screen.getByRole("button", { name: "Add to List" });
    expect(addToListBtn.className).toContain("min-h-[38px]");
    expect(addToListBtn.className).toContain("rounded-xl");
    expect(addToListBtn.className).toContain("bg-indigo-600");
    fireEvent.click(addToListBtn);
    fireEvent.change(screen.getByLabelText("Add to list product name"), { target: { value: "Egg" } });
    const eggBtn = await screen.findByRole("button", { name: /Eggs/i });
    fireEvent.click(eggBtn);
    await waitFor(() => expect(addedProductId).toBe(12));

    // Hide for now & restore dismissed item
    fireEvent.click(screen.getByRole("button", { name: /Hide Whole Milk for now/i }));
    await waitFor(() => expect(dismissedProductId).toBe(5));

    fireEvent.click(screen.getByRole("button", { name: /Hidden for now/i }));
    fireEvent.click(screen.getAllByRole("button", { name: /Restore/i })[0]);
    await waitFor(() => expect(restoredProductId).toBe(99));

    // Wait for Whole Milk to return after restore, then fulfill with Quick +2
    expect(await screen.findByText("Whole Milk")).toBeInTheDocument();
    expect(screen.getByText("Dairy")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Details" })).not.toBeInTheDocument();
    const quickBtn = screen.getByRole("button", { name: "Quick +2" });
    const addToCartBtn = screen.getByRole("button", { name: "Add to Cart" });
    expect(quickBtn.className).toContain("border-slate-300");
    expect(addToCartBtn.className).toContain("bg-indigo-600");
    expect(quickBtn.compareDocumentPosition(addToCartBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    fireEvent.click(quickBtn);
    await waitFor(() =>
      expect(lastQuickAddPayload).toEqual({
        product_id: 5,
        quantity: 2,
        details_confirmed: false,
        store_id: 1,
      })
    );
    await waitFor(() =>
      expect(screen.queryByText("Whole Milk")).not.toBeInTheDocument()
    );
    expect(screen.queryByText("Dairy")).not.toBeInTheDocument();
    const emptyAllInCart = await screen.findByTestId("list-empty-state");
    expect(emptyAllInCart).toHaveTextContent("Everything on your shopping list is in your cart.");
    expect(within(emptyAllInCart).getAllByRole("button").map((b) => b.textContent?.trim())).toEqual([
      "Scan Item to Cart",
      "View In Cart",
      "Add to List",
    ]);
  });

  it("handles Needs details soft Finish & Print confirmation (Review queue vs Use defaults), Confirm defaults, and Clear Cart", async () => {
    let state = makeShoppingState({
      cart_items: [
        {
          id: 41,
          product_id: 5,
          product_name: "Whole Milk",
          category_name: "Dairy",
          variant_id: null,
          variant_name: "Default",
          default_location_id: 10,
          default_location_name: "Fridge",
          default_location_is_freezer: false,
          default_due_days: 7,
          calculated_due_days: null,
          default_due_days_on_freeze: null,
          quantity: 2,
          purchased_on_date: "2026-12-02",
          due_on_date: null,
          effective_due_on_date: "2026-12-09",
          going_to_freezer: false,
          notes: null,
          label_print_mode: "per_item",
          details_confirmed: false,
          added_by_user_id: null,
          created_at: "",
          updated_at: "",
        },
      ],
      counts: { to_buy: 1, in_cart: 1, needs_details: 1, put_away: 0 },
    });

    let commitCalled = 0;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/auth/status") return jsonResponse({ printers_enabled: true });
      if (url === "/api/store-layouts") return jsonResponse({ store_layouts: mockLayouts });
      if (url === "/api/categories") return jsonResponse({ categories: mockCategories });
      if (url === "/api/locations") return jsonResponse({ locations: mockLocations });
      if (url === "/api/shopping") return jsonResponse({ shopping: state });
      if (url === "/api/products/5/variants") return jsonResponse({ variants: [] });
      if (url === "/api/shopping/cart/commit" && init?.method === "POST") {
        commitCalled += 1;
        state = makeShoppingState({
          groups: [
            {
              ...state.groups[0],
              items: [
                {
                  ...state.groups[0].items[0],
                  in_cart_quantity: 2,
                  captured: true,
                },
              ],
            },
          ],
          cart_items: [],
          put_away_items: [
            {
              item_id: 500,
              product_id: 5,
              product_name: "Whole Milk",
              variant_id: 1,
              variant_name: "Default",
              location_id: 10,
              location_name: "Fridge",
              default_location_id: 10,
              default_location_name: "Fridge",
              default_location_is_freezer: false,
              due_on_date: "2026-12-09",
              going_to_freezer: false,
              notes: null,
            },
          ],
          counts: { to_buy: 0, in_cart: 0, needs_details: 0, put_away: 1 },
        });
        return jsonResponse({
          shopping: state,
          committed_items: [{ id: 500 }],
          created_count: 1,
          pdf_urls: [],
        });
      }
      return jsonResponse({});
    });
    vi.stubGlobal("fetch", fetchMock);

    renderShopping("/shopping?tab=cart");

    expect(await screen.findByTestId("needs-details-section")).toBeInTheDocument();
    expect(screen.getByText("Needs Details (1)")).toBeInTheDocument();
    expect(screen.queryByTestId("tab-cart-split-badge")).not.toBeInTheDocument();
    expect(screen.getByTestId("tab-needs-details-badge")).toHaveTextContent("1");
    expect(screen.queryByTestId("tab-in-cart-badge")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Confirm defaults" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Review All" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Scan to enrich/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Review" })).not.toBeInTheDocument();
    const addDetailsBtn = screen.getByRole("button", { name: "Add Details" });
    expect(addDetailsBtn.className).toContain("bg-indigo-600");

    // Clicking Finish & Print opens soft confirmation prompt instead of silently committing
    const dock = screen.getByTestId("mobile-dock-host");
    fireEvent.click(within(dock).getByRole("button", { name: "Finish & Print" }));

    expect(await screen.findByText(/1 item still needs details/i)).toBeInTheDocument();
    const finishSheet = screen.getByRole("dialog", { name: "Review items before finishing" }).firstElementChild!;
    expect(finishSheet.className).toContain("pb-[calc(1.25rem+env(safe-area-inset-bottom))]");
    expect(finishSheet.className).toContain("sm:pb-5");
    expect(commitCalled).toBe(0);

    // Choose Use defaults & Print anyway -> commits and transitions to Put Away tab
    fireEvent.click(screen.getByRole("button", { name: /Use defaults & Print anyway/i }));
    await waitFor(() => expect(commitCalled).toBe(1));
    await waitFor(() => expect(within(screen.getByTestId("mobile-dock-host")).getByRole("button", { name: "Set Location" })).toBeInTheDocument());
  });

  it("supports Put Away transfer, Confirm Default, Reprint Labels, and Done", async () => {
    let state = makeShoppingState({
      put_away_items: [
        {
          item_id: 500,
          product_id: 5,
          product_name: "Whole Milk",
          variant_id: 1,
          variant_name: "Default",
          location_id: 10,
          location_name: "Fridge",
          default_location_id: 10,
          default_location_name: "Fridge",
          default_location_is_freezer: false,
          due_on_date: "2026-12-09",
          going_to_freezer: false,
          notes: null,
        },
      ],
      counts: { to_buy: 0, in_cart: 0, needs_details: 0, put_away: 1 },
    });

    let reprintPayload: Record<string, unknown> | null = null;
    let transferPayload: Record<string, unknown> | null = null;
    let doneCalled = false;

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/auth/status") return jsonResponse({ printers_enabled: true });
      if (url === "/api/store-layouts") return jsonResponse({ store_layouts: mockLayouts });
      if (url === "/api/categories") return jsonResponse({ categories: mockCategories });
      if (url === "/api/locations") return jsonResponse({ locations: mockLocations });
      if (url === "/api/shopping") return jsonResponse({ shopping: state });
      if (url === "/api/items/bulk" && init?.method === "POST") {
        reprintPayload = JSON.parse(String(init.body));
        return jsonResponse({ ok: true, pdf_urls: [] });
      }
      if (url === "/api/shopping/put-away/transfer" && init?.method === "POST") {
        transferPayload = JSON.parse(String(init.body));
        state = makeShoppingState({
          put_away_items: [],
          counts: { to_buy: 0, in_cart: 0, needs_details: 0, put_away: 0 },
        });
        return jsonResponse({ shopping: state, transferred: 1, remaining: 0 });
      }
      if (url === "/api/shopping/put-away/done" && init?.method === "POST") {
        doneCalled = true;
        return jsonResponse({ shopping: state });
      }
      return jsonResponse({});
    });
    vi.stubGlobal("fetch", fetchMock);

    renderShopping("/shopping?tab=put-away");

    expect(await screen.findByText("Whole Milk")).toBeInTheDocument();

    // Put Away items start unchecked by default; Set Location requires selection, while Done accepts defaults
    const selectMilk = screen.getByRole("checkbox", { name: "Select Whole Milk" });
    expect(selectMilk).not.toBeChecked();
    expect(screen.queryByRole("button", { name: /Confirm Default/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Confirm Selected/i })).not.toBeInTheDocument();
    const dock = screen.getByTestId("mobile-dock-host");
    expect(within(dock).getByRole("button", { name: "Set Location" })).toBeDisabled();

    // Desktop Put Away action container hides Set Location & Done on mobile so only bottom dock shows them
    const setLocationBtns = screen.getAllByRole("button", { name: "Set Location" });
    expect(setLocationBtns.length).toBe(2);
    expect(setLocationBtns[0].parentElement?.className).toContain("hidden");
    expect(setLocationBtns[0].parentElement?.className).toContain("nav:flex");

    const reprintBtn = screen.getByRole("button", { name: "Reprint Labels" });
    expect(reprintBtn.className).toContain("min-h-[38px]");
    expect(reprintBtn.className).toContain("rounded-xl");
    expect(reprintBtn.className).toContain("px-3");
    fireEvent.click(reprintBtn);
    await waitFor(() =>
      expect(reprintPayload).toEqual({ action: "print_label", item_ids: [500] })
    );

    // Floating status toast matches app toast pattern
    const toast = await screen.findByTestId("shopping-status-toast");
    expect(toast).toHaveAttribute("role", "status");
    expect(toast).toHaveTextContent("Reprinted labels for 1 item(s).");
    fireEvent.click(within(toast).getByRole("button", { name: "Dismiss status toast" }));
    expect(screen.queryByTestId("shopping-status-toast")).not.toBeInTheDocument();

    // Selecting item enables Set Location -> open Set Location modal -> pick hierarchy location & Move
    fireEvent.click(selectMilk);
    expect(selectMilk).toBeChecked();
    fireEvent.click(within(dock).getByRole("button", { name: "Set Location" }));

    const locDialog = await screen.findByRole("dialog", { name: "Set Location" });
    expect(locDialog.firstElementChild!.className).toContain("pb-[env(safe-area-inset-bottom)]");
    expect(locDialog.firstElementChild!.className).toContain("sm:pb-0");
    fireEvent.click(within(locDialog).getByRole("button", { name: "Put away location" }));
    fireEvent.click(await screen.findByText("Chest Freezer"));
    fireEvent.click(within(locDialog).getByRole("button", { name: "Move 1 Item" }));
    await waitFor(() =>
      expect(transferPayload).toEqual({ item_ids: [500], location_id: 11 })
    );
  });

  it("avoids double-counting Needs Details in the split badge, clears cart, and transfers via Set Location QR", async () => {
    let state = makeShoppingState({
      cart_items: [
        {
          id: 71,
          product_id: 5,
          product_name: "Whole Milk",
          category_name: "Dairy",
          variant_id: null,
          variant_name: "Default",
          default_location_id: 10,
          default_location_name: "Fridge",
          default_location_is_freezer: false,
          default_due_days: 7,
          calculated_due_days: null,
          default_due_days_on_freeze: null,
          quantity: 2,
          purchased_on_date: "2026-12-02",
          due_on_date: null,
          effective_due_on_date: "2026-12-09",
          going_to_freezer: false,
          notes: null,
          label_print_mode: "per_item",
          details_confirmed: false,
          added_by_user_id: null,
          created_at: "",
          updated_at: "",
        },
        {
          id: 72,
          product_id: 6,
          product_name: "Eggs",
          category_name: "Dairy",
          variant_id: null,
          variant_name: "Large",
          default_location_id: 10,
          default_location_name: "Fridge",
          default_location_is_freezer: false,
          default_due_days: 21,
          calculated_due_days: null,
          default_due_days_on_freeze: null,
          quantity: 1,
          purchased_on_date: "2026-12-02",
          due_on_date: "2026-12-23",
          effective_due_on_date: "2026-12-23",
          going_to_freezer: false,
          notes: null,
          label_print_mode: "per_item",
          details_confirmed: true,
          added_by_user_id: null,
          created_at: "",
          updated_at: "",
        },
        {
          id: 73,
          product_id: 7,
          product_name: "Sourdough",
          category_name: "Bakery",
          variant_id: null,
          variant_name: "Default",
          default_location_id: 10,
          default_location_name: "Pantry",
          default_location_is_freezer: false,
          default_due_days: 5,
          calculated_due_days: null,
          default_due_days_on_freeze: null,
          quantity: 1,
          purchased_on_date: "2026-12-02",
          due_on_date: "2026-12-07",
          effective_due_on_date: "2026-12-07",
          going_to_freezer: false,
          notes: null,
          label_print_mode: "per_item",
          details_confirmed: true,
          added_by_user_id: null,
          created_at: "",
          updated_at: "",
        },
      ],
      put_away_items: [
        {
          item_id: 601,
          product_id: 5,
          product_name: "Whole Milk",
          variant_id: 1,
          variant_name: "Default",
          location_id: 10,
          location_name: "Fridge",
          default_location_id: 10,
          default_location_name: "Fridge",
          default_location_is_freezer: false,
          due_on_date: "2026-12-09",
          going_to_freezer: false,
          notes: null,
        },
      ],
      counts: { to_buy: 0, in_cart: 3, needs_details: 1, put_away: 1 },
    });

    let clearedCart = false;
    let resolvePayload: Record<string, unknown> | null = null;
    let qrTransferLoc: number | null = null;
    let doneCalled = false;

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/auth/status") return jsonResponse({ printers_enabled: true });
      if (url === "/api/store-layouts") return jsonResponse({ store_layouts: mockLayouts });
      if (url === "/api/categories") return jsonResponse({ categories: mockCategories });
      if (url === "/api/locations") return jsonResponse({ locations: mockLocations });
      if (url === "/api/shopping") return jsonResponse({ shopping: state });
      if (url === "/api/products/5/variants") return jsonResponse({ variants: [] });
      if (url === "/api/shopping/cart" && init?.method === "DELETE") {
        clearedCart = true;
        state = makeShoppingState({
          groups: [
            {
              ...state.groups[0],
              items: [
                {
                  ...state.groups[0].items[0],
                  in_cart_quantity: 2,
                  captured: true,
                },
              ],
            },
          ],
          cart_items: [],
          put_away_items: state.put_away_items,
          counts: { to_buy: 0, in_cart: 0, needs_details: 0, put_away: 1 },
        });
        return jsonResponse({ shopping: state });
      }
      if (url === "/api/scan/resolve") {
        resolvePayload = JSON.parse(String(init?.body ?? "{}"));
        if (!resolvePayload || typeof resolvePayload.input !== "string" || !resolvePayload.input.trim()) {
          return jsonResponse({ error: "input is required" }, 422);
        }
        return jsonResponse({
          kind: "location",
          location: { id: 11, name: "Chest Freezer", hierarchy_name: "Chest Freezer", is_freezer: true },
          items: [],
        });
      }
      if (url === "/api/shopping/put-away/transfer" && init?.method === "POST") {
        qrTransferLoc = JSON.parse(String(init.body)).location_id;
        state = makeShoppingState({
          put_away_items: [],
          counts: { to_buy: 0, in_cart: 0, needs_details: 0, put_away: 0 },
        });
        return jsonResponse({ shopping: state, transferred: 1, remaining: 0 });
      }
      if (url === "/api/shopping/put-away/done" && init?.method === "POST") {
        doneCalled = true;
        state = makeShoppingState({ put_away_items: [], counts: { to_buy: 0, in_cart: 0, needs_details: 0, put_away: 0 } });
        return jsonResponse({ shopping: state });
      }
      return jsonResponse({});
    });
    vi.stubGlobal("fetch", fetchMock);

    renderShopping("/shopping?tab=cart");

    // Split In Cart badge shows needs_details=1 (left) and ready=2 (right), not double-counting 3
    await screen.findByText("Needs Details (1)");
    expect(screen.getByText("Ready (2)")).toBeInTheDocument();
    const splitBadge = screen.getByTestId("tab-cart-split-badge");
    const needsBadge = within(splitBadge).getByTestId("tab-needs-details-badge");
    const cartBadge = within(splitBadge).getByTestId("tab-in-cart-badge");
    expect(needsBadge).toHaveTextContent("1");
    expect(needsBadge.textContent).not.toContain("!");
    expect(cartBadge).toHaveTextContent("2");
    expect(needsBadge.compareDocumentPosition(cartBadge) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const clearCartBtn = screen.getByRole("button", { name: "Clear Cart" });
    expect(clearCartBtn.className).toContain("min-h-[38px]");
    expect(clearCartBtn.className).toContain("rounded-xl");
    expect(clearCartBtn.className).toContain("px-3");
    fireEvent.click(clearCartBtn);
    await waitFor(() => expect(clearedCart).toBe(true));

    // Switch to Put Away tab -> check item -> Set Location QR -> transfers to Chest Freezer (11), then Done
    fireEvent.click(screen.getByRole("tab", { name: /Put Away/i }));
    const selectPutAway = await screen.findByRole("checkbox", { name: "Select Whole Milk" });
    expect(selectPutAway).not.toBeChecked();
    fireEvent.click(selectPutAway);

    const dock = screen.getByTestId("mobile-dock-host");
    fireEvent.click(within(dock).getByRole("button", { name: "Set Location" }));

    const locDialog = await screen.findByRole("dialog", { name: "Set Location" });
    const qrInput = within(locDialog).getByLabelText("Barcode or search input");
    fireEvent.change(qrInput, { target: { value: "https://itemized.local/go/l/11" } });
    fireEvent.submit(qrInput.closest("form")!);

    await waitFor(() => expect(qrTransferLoc).toBe(11));
    expect(resolvePayload).toEqual({ input: "https://itemized.local/go/l/11" });

    fireEvent.click(within(dock).getByRole("button", { name: "Done" }));
    await waitFor(() => expect(doneCalled).toBe(true));
  });

  it("renders cleanly inside Layout without blocking tab or sidebar navigation and keeps cohesive left-to-right mobile dock styling", async () => {
    const state = makeShoppingState({
      cart_items: [
        {
          id: 81,
          product_id: 5,
          product_name: "Whole Milk",
          category_name: "Dairy",
          variant_id: null,
          variant_name: "Default",
          default_location_id: 10,
          default_location_name: "Fridge",
          default_location_is_freezer: false,
          default_due_days: 7,
          calculated_due_days: null,
          default_due_days_on_freeze: null,
          quantity: 1,
          purchased_on_date: "2026-12-02",
          due_on_date: null,
          effective_due_on_date: "2026-12-09",
          going_to_freezer: false,
          notes: null,
          label_print_mode: "per_item",
          details_confirmed: true,
          added_by_user_id: null,
          created_at: "",
          updated_at: "",
        },
      ],
      counts: { to_buy: 1, in_cart: 1, needs_details: 0, put_away: 0 },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/auth/status") return jsonResponse({ printers_enabled: true });
        if (url === "/api/store-layouts") return jsonResponse({ store_layouts: mockLayouts });
        if (url === "/api/categories") return jsonResponse({ categories: mockCategories });
        if (url === "/api/locations") return jsonResponse({ locations: mockLocations });
        if (url === "/api/shopping") return jsonResponse({ shopping: state });
        return jsonResponse({ status_counts: {} });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/shopping"]}>
          <Routes>
            <Route
              path="/shopping"
              element={
                <Layout
                  user={{ id: 1, email: "a@b.com", role: "member", created_at: "", updated_at: "" }}
                  onLogout={() => {}}
                  title="Shopping"
                >
                  <ShoppingPage />
                </Layout>
              }
            />
            <Route
              path="/shopping/stores"
              element={
                <Layout
                  user={{ id: 1, email: "a@b.com", role: "member", created_at: "", updated_at: "" }}
                  onLogout={() => {}}
                  title="Stores"
                >
                  <StoreLayoutsPage />
                </Layout>
              }
            />
            <Route
              path="/"
              element={
                <Layout
                  user={{ id: 1, email: "a@b.com", role: "member", created_at: "", updated_at: "" }}
                  onLogout={() => {}}
                  title="Inventory"
                >
                  <div data-testid="inventory-home">Inventory Home</div>
                </Layout>
              }
            />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(await screen.findByText("Whole Milk")).toBeInTheDocument();

    // Header cleanup assertions & unified List toolbar (Store select | gear -> /shopping/stores | solid indigo + Add to List)
    expect(screen.queryByRole("button", { name: /Manage Stores/i })).not.toBeInTheDocument();
    expect(screen.queryByTestId("shopping-live-indicator")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Help for Shopping" })).not.toBeInTheDocument();

    const workspaceTabs = screen.getByRole("tablist", { name: "Shopping workspace sections" });
    expect(within(workspaceTabs).getByRole("tab", { name: /List/i }).className).toContain("h-9");
    const storeBar = screen.getByTestId("shopping-store-bar");
    expect(workspaceTabs.compareDocumentPosition(storeBar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const manageStoresLink = within(storeBar).getByRole("link", { name: "Manage Stores" });
    expect(manageStoresLink).toHaveAttribute("href", "/shopping/stores");
    const addToListToolbarBtn = within(storeBar).getByRole("button", { name: "Add to List" });
    expect(addToListToolbarBtn.className).toContain("bg-indigo-600");
    expect(screen.queryByRole("button", { name: /Scan to Cart/i })).not.toBeInTheDocument();

    // Switch to In Cart tab and verify Store layout bar is hidden and 50/50 grid-cols-2 mobile dock renders
    setLastInventoryUrl("/?status=overdue");
    fireEvent.click(screen.getByRole("tab", { name: /In Cart/i }));
    const mobileDock = await screen.findByTestId("shopping-mobile-dock");
    expect(mobileDock.className).toContain("grid");
    expect(mobileDock.className).toContain("grid-cols-2");
    expect(screen.queryByTestId("shopping-store-bar")).not.toBeInTheDocument();
    expect(within(mobileDock).queryByRole("link", { name: "Inventory" })).not.toBeInTheDocument();

    const dockButtons = within(mobileDock).getAllByRole("button");
    expect(dockButtons).toHaveLength(2);
    expect(dockButtons[0]).toHaveTextContent("Scan");
    expect(dockButtons[0].className).toContain("bg-indigo-600");
    expect(dockButtons[1]).toHaveTextContent("Finish & Print");
    expect(dockButtons[1].className).toContain("bg-emerald-600");

    // Verify Put Away tab also hides Store layout bar and keeps top-header Inventory return link
    fireEvent.click(screen.getByRole("tab", { name: /Put Away/i }));
    expect(await screen.findByText(/All purchased items have been put away/i)).toBeInTheDocument();
    expect(screen.queryByTestId("shopping-store-bar")).not.toBeInTheDocument();
    const headerNav = screen.getByRole("navigation", { name: "Workspace navigation" });
    expect(within(headerNav).getByRole("link", { name: "Inventory" })).toHaveAttribute(
      "href",
      "/?status=overdue"
    );
    resetLastInventoryUrl();

    // Verify sidebar / drawer navigation away to Inventory works without reload
    fireEvent.click(screen.getByRole("link", { name: /In Stock/i }));
    expect(await screen.findByTestId("inventory-home")).toBeInTheDocument();
  });

  it("uses dashed transparent empty states with Scan Item to Cart leftmost across List, In Cart, and Put Away", async () => {
    const state = makeShoppingState({
      groups: [],
      dismissed_items: [],
      cart_items: [],
      put_away_items: [],
      counts: { to_buy: 0, in_cart: 0, needs_details: 0, put_away: 0 },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/auth/status") return jsonResponse({ printers_enabled: true });
        if (url === "/api/store-layouts") return jsonResponse({ store_layouts: mockLayouts });
        if (url === "/api/categories") return jsonResponse({ categories: mockCategories });
        if (url === "/api/locations") return jsonResponse({ locations: mockLocations });
        if (url === "/api/shopping") return jsonResponse({ shopping: state });
        return jsonResponse({});
      })
    );

    const { openScannerSpy } = renderShopping("/shopping");

    // List empty state
    const listEmpty = await screen.findByTestId("list-empty-state");
    expect(listEmpty.className).toContain("border-dashed");
    expect(listEmpty.className).not.toContain("bg-white");
    const listEmptyButtons = within(listEmpty).getAllByRole("button");
    expect(listEmptyButtons.map((b) => b.textContent?.trim())).toEqual([
      "Scan Item to Cart",
      "Add to List",
    ]);
    fireEvent.click(listEmptyButtons[0]);
    expect(openScannerSpy).toHaveBeenCalledWith("purchase", {
      purchaseDestination: "cart",
    });

    // In Cart empty state
    fireEvent.click(screen.getByRole("tab", { name: /In Cart/i }));
    const cartEmpty = await screen.findByTestId("cart-empty-state");
    expect(cartEmpty.className).toContain("border-dashed");
    expect(cartEmpty.className).not.toContain("bg-white");
    const cartEmptyButtons = within(cartEmpty).getAllByRole("button");
    expect(cartEmptyButtons.map((b) => b.textContent?.trim())).toEqual([
      "Scan Item to Cart",
      "Browse List",
    ]);
    fireEvent.click(cartEmptyButtons[0]);
    expect(openScannerSpy).toHaveBeenCalledTimes(2);

    // Put Away empty state
    fireEvent.click(screen.getByRole("tab", { name: /Put Away/i }));
    const putAwayEmpty = await screen.findByTestId("put-away-empty-state");
    expect(putAwayEmpty.className).toContain("border-dashed");
    expect(putAwayEmpty.className).not.toContain("bg-white");
  });

  it("shows a cart-aware empty state on List when all items are in cart and switches to In Cart", async () => {
    const state = makeShoppingState({
      groups: [],
      cart_items: [
        {
          id: 88,
          product_id: 5,
          product_name: "Whole Milk",
          category_name: "Dairy",
          variant_id: null,
          variant_name: "Default",
          default_location_id: 10,
          default_location_name: "Fridge",
          default_location_is_freezer: false,
          default_due_days: 7,
          calculated_due_days: null,
          default_due_days_on_freeze: null,
          quantity: 2,
          purchased_on_date: "2026-12-02",
          due_on_date: null,
          effective_due_on_date: "2026-12-09",
          going_to_freezer: false,
          notes: null,
          label_print_mode: "per_item",
          details_confirmed: true,
          added_by_user_id: null,
          created_at: "",
          updated_at: "",
        },
      ],
      counts: { to_buy: 0, in_cart: 1, needs_details: 0, put_away: 0 },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/auth/status") return jsonResponse({ printers_enabled: true });
        if (url === "/api/store-layouts") return jsonResponse({ store_layouts: mockLayouts });
        if (url === "/api/categories") return jsonResponse({ categories: mockCategories });
        if (url === "/api/locations") return jsonResponse({ locations: mockLocations });
        if (url === "/api/shopping") return jsonResponse({ shopping: state });
        return jsonResponse({});
      })
    );

    renderShopping("/shopping");

    const listEmpty = await screen.findByTestId("list-empty-state");
    expect(listEmpty.className).toContain("border-dashed");
    expect(listEmpty.className).not.toContain("bg-white");
    expect(listEmpty).toHaveTextContent("Everything on your shopping list is in your cart.");
    const buttons = within(listEmpty).getAllByRole("button");
    expect(buttons.map((b) => b.textContent?.trim())).toEqual([
      "Scan Item to Cart",
      "View In Cart",
      "Add to List",
    ]);

    fireEvent.click(buttons[1]);
    expect(await screen.findByTestId("confirmed-cart-section")).toBeInTheDocument();
    expect(screen.getByText("Whole Milk")).toBeInTheDocument();
  });

  it("returns a fulfilled item to List when decremented or removed from In Cart", async () => {
    const milkListItem = {
      ...makeShoppingState().groups[0].items[0],
      product_id: 5,
      name: "Whole Milk",
      needed_quantity: 2,
      in_cart_quantity: 0,
      captured: false,
    };
    let state = makeShoppingState({
      groups: [],
      cart_items: [
        {
          id: 99,
          product_id: 5,
          product_name: "Whole Milk",
          category_name: "Dairy",
          variant_id: null,
          variant_name: "Default",
          default_location_id: 10,
          default_location_name: "Fridge",
          default_location_is_freezer: false,
          default_due_days: 7,
          calculated_due_days: null,
          default_due_days_on_freeze: null,
          quantity: 2,
          purchased_on_date: "2026-12-02",
          due_on_date: null,
          effective_due_on_date: "2026-12-09",
          going_to_freezer: false,
          notes: null,
          label_print_mode: "per_item",
          details_confirmed: true,
          added_by_user_id: null,
          created_at: "",
          updated_at: "",
        },
      ],
      counts: { to_buy: 0, in_cart: 1, needs_details: 0, put_away: 0 },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/status") return jsonResponse({ printers_enabled: true });
        if (url === "/api/store-layouts") return jsonResponse({ store_layouts: mockLayouts });
        if (url === "/api/categories") return jsonResponse({ categories: mockCategories });
        if (url === "/api/locations") return jsonResponse({ locations: mockLocations });
        if (url === "/api/shopping") return jsonResponse({ shopping: state });
        if (url === "/api/shopping/cart/99" && init?.method === "PATCH") {
          state = makeShoppingState({
            groups: [
              {
                category_id: 1,
                category_name: "Dairy",
                unordered: false,
                items: [{ ...milkListItem, in_cart_quantity: 1, captured: false }],
              },
            ],
            cart_items: [{ ...state.cart_items[0], quantity: 1 }],
            counts: { to_buy: 1, in_cart: 1, needs_details: 0, put_away: 0 },
          });
          return jsonResponse({ shopping: state });
        }
        if (url === "/api/shopping/cart/99" && init?.method === "DELETE") {
          state = makeShoppingState({
            groups: [
              {
                category_id: 1,
                category_name: "Dairy",
                unordered: false,
                items: [{ ...milkListItem, in_cart_quantity: 0, captured: false }],
              },
            ],
            cart_items: [],
            counts: { to_buy: 1, in_cart: 0, needs_details: 0, put_away: 0 },
          });
          return jsonResponse({ shopping: state });
        }
        return jsonResponse({});
      })
    );

    renderShopping("/shopping?tab=cart");

    expect(await screen.findByText("Whole Milk")).toBeInTheDocument();
    // Decrement from 2 -> 1 in In Cart: returns to List with 1 in cart and Quick +1
    fireEvent.click(screen.getByRole("button", { name: "Decrease Whole Milk quantity" }));
    fireEvent.click(screen.getByRole("tab", { name: /List/i }));
    expect(await screen.findByText("Whole Milk")).toBeInTheDocument();
    expect(screen.getByText("1 in cart")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Quick +1" })).toBeInTheDocument();

    // Remove completely from In Cart: returns to List with Quick +2 and no in-cart pill
    fireEvent.click(screen.getByRole("tab", { name: /In Cart/i }));
    fireEvent.click(await screen.findByRole("button", { name: "Remove Whole Milk from cart" }));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Remove Whole Milk from cart" })).not.toBeInTheDocument()
    );
    fireEvent.click(screen.getByRole("tab", { name: /List/i }));
    expect(await screen.findByText("Whole Milk")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(/in cart/)).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Quick +2" })).toBeInTheDocument();
  });

  it("groups duplicate products on Put Away with collapsible children and group checkbox selection", async () => {
    let state = makeShoppingState({
      put_away_items: [
        {
          item_id: 701,
          product_id: 12,
          product_name: "Sparkling Water",
          variant_id: 1,
          variant_name: "Default",
          location_id: 10,
          location_name: "Fridge",
          default_location_id: 10,
          default_location_name: "Fridge",
          default_location_is_freezer: false,
          due_on_date: "2027-06-01",
          going_to_freezer: false,
          notes: null,
        },
        {
          item_id: 702,
          product_id: 12,
          product_name: "Sparkling Water",
          variant_id: 2,
          variant_name: "12-Pack",
          location_id: 10,
          location_name: "Fridge",
          default_location_id: 10,
          default_location_name: "Fridge",
          default_location_is_freezer: false,
          due_on_date: "2027-06-01",
          going_to_freezer: false,
          notes: null,
        },
        {
          item_id: 703,
          product_id: 13,
          product_name: "Coffee",
          variant_id: 1,
          variant_name: "Default",
          location_id: 10,
          location_name: "Fridge",
          default_location_id: 10,
          default_location_name: "Fridge",
          default_location_is_freezer: false,
          due_on_date: "2027-03-03",
          going_to_freezer: false,
          notes: null,
        },
      ],
      counts: { to_buy: 0, in_cart: 0, needs_details: 0, put_away: 3 },
    });

    let transferPayload: unknown = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/status") return jsonResponse({ printers_enabled: true });
        if (url === "/api/store-layouts") return jsonResponse({ store_layouts: mockLayouts });
        if (url === "/api/categories") return jsonResponse({ categories: mockCategories });
        if (url === "/api/locations") return jsonResponse({ locations: mockLocations });
        if (url === "/api/shopping") return jsonResponse({ shopping: state });
        if (url === "/api/shopping/put-away/transfer" && init?.method === "POST") {
          transferPayload = JSON.parse(String(init.body));
          state = makeShoppingState({
            put_away_items: state.put_away_items.slice(1),
            counts: { to_buy: 0, in_cart: 0, needs_details: 0, put_away: 2 },
          });
          return jsonResponse({ shopping: state, transferred: 1, remaining: 2 });
        }
        return jsonResponse({});
      })
    );

    renderShopping("/shopping?tab=put-away");

    // Singleton renders directly; duplicate product renders inside collapsible group collapsed by default
    expect(await screen.findByRole("checkbox", { name: "Select Coffee" })).toBeInTheDocument();
    const waterGroup = screen.getByTestId("put-away-group-12");
    expect(within(waterGroup).getByText("2 items")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "Select Sparkling Water #1" })).not.toBeInTheDocument();

    const groupCheckbox = within(waterGroup).getByRole("checkbox", {
      name: "Select all Sparkling Water",
    }) as HTMLInputElement;
    expect(groupCheckbox.checked).toBe(false);
    expect(groupCheckbox.indeterminate).toBe(false);

    // Group checkbox checks and unchecks all child items underneath it
    const dock = screen.getByTestId("mobile-dock-host");
    const setLocDockBtn = within(dock).getByRole("button", { name: "Set Location" });
    expect(setLocDockBtn).toBeDisabled();

    fireEvent.click(groupCheckbox);
    expect(groupCheckbox.checked).toBe(true);
    expect(setLocDockBtn).not.toBeDisabled();

    fireEvent.click(groupCheckbox);
    expect(groupCheckbox.checked).toBe(false);
    expect(setLocDockBtn).toBeDisabled();

    // Expand group to reveal children, select only #1 -> group checkbox becomes indeterminate
    const toggleBtn = within(waterGroup).getByRole("button", {
      name: "Expand Sparkling Water (2)",
    });
    fireEvent.click(toggleBtn);
    const childOne = screen.getByRole("checkbox", { name: "Select Sparkling Water #1" });
    const childTwo = screen.getByRole("checkbox", { name: "Select Sparkling Water #2" });
    expect(childOne).not.toBeChecked();
    expect(childTwo).not.toBeChecked();

    fireEvent.click(childOne);
    expect(childOne).toBeChecked();
    expect(childTwo).not.toBeChecked();
    expect(groupCheckbox.checked).toBe(false);
    expect(groupCheckbox.indeterminate).toBe(true);

    // Move only child #1 via Set Location
    fireEvent.click(setLocDockBtn);
    const locDialog = await screen.findByRole("dialog", { name: "Set Location" });
    expect(locDialog.firstElementChild!.className).toContain("pb-[env(safe-area-inset-bottom)]");
    expect(locDialog.firstElementChild!.className).toContain("sm:pb-0");
    fireEvent.click(within(locDialog).getByRole("button", { name: "Put away location" }));
    fireEvent.click(await screen.findByText("Chest Freezer"));
    fireEvent.click(within(locDialog).getByRole("button", { name: "Move 1 Item" }));
    await waitFor(() =>
      expect(transferPayload).toEqual({ item_ids: [701], location_id: 11 })
    );

    // After moving one of the two children, only 1 item remains so it promotes cleanly to a single card
    expect(await screen.findByRole("checkbox", { name: "Select Sparkling Water" })).toBeInTheDocument();
  });

  it("displays cart entry count (not unit sum) in the List mobile bottom dock matching the top In Cart header", async () => {
    const singleMultiUnitState = makeShoppingState({
      groups: [
        {
          category_id: 1,
          category_name: "Dairy",
          unordered: false,
          items: [
            {
              product_id: 5,
              name: "Supplement, Iron",
              category_id: 1,
              category_name: "Dairy",
              default_location_id: 10,
              default_location_name: "Fridge",
              default_location_is_freezer: false,
              in_stock_count: 0,
              minimum_value: 3,
              manually_added_to_shopping_list: false,
              reason: "low_stock",
              needed_quantity: 3,
              min_needed_quantity: 3,
              in_cart_quantity: 2,
              captured: false,
              default_due_days: 7,
              calculated_due_days: null,
              default_due_days_on_freeze: null,
              label_print_mode: "per_item",
            },
            {
              product_id: 6,
              name: "Beef, Ground",
              category_id: 1,
              category_name: "Dairy",
              default_location_id: 10,
              default_location_name: "Fridge",
              default_location_is_freezer: false,
              in_stock_count: 3,
              minimum_value: 4,
              manually_added_to_shopping_list: false,
              reason: "low_stock",
              needed_quantity: 1,
              min_needed_quantity: 1,
              in_cart_quantity: 0,
              captured: false,
              default_due_days: 7,
              calculated_due_days: null,
              default_due_days_on_freeze: null,
              label_print_mode: "per_item",
            },
            {
              product_id: 7,
              name: "Beans, Black",
              category_id: 1,
              category_name: "Dairy",
              default_location_id: 10,
              default_location_name: "Fridge",
              default_location_is_freezer: false,
              in_stock_count: 4,
              minimum_value: 5,
              manually_added_to_shopping_list: false,
              reason: "low_stock",
              needed_quantity: 1,
              min_needed_quantity: 1,
              in_cart_quantity: 0,
              captured: false,
              default_due_days: 7,
              calculated_due_days: null,
              default_due_days_on_freeze: null,
              label_print_mode: "per_item",
            },
          ],
        },
      ],
      cart_items: [
        {
          id: 91,
          product_id: 5,
          product_name: "Supplement, Iron",
          category_name: "Dairy",
          variant_id: null,
          variant_name: "Default",
          default_location_id: 10,
          default_location_name: "Fridge",
          default_location_is_freezer: false,
          default_due_days: 7,
          calculated_due_days: null,
          default_due_days_on_freeze: null,
          quantity: 2,
          purchased_on_date: "2026-12-02",
          due_on_date: "2026-12-09",
          effective_due_on_date: "2026-12-09",
          going_to_freezer: false,
          notes: null,
          label_print_mode: "per_item",
          details_confirmed: true,
          added_by_user_id: null,
          created_at: "",
          updated_at: "",
        },
      ],
      counts: { to_buy: 2, in_cart: 1, needs_details: 0, put_away: 0 },
    });

    const mixedMultiUnitState = makeShoppingState({
      cart_items: [
        {
          id: 92,
          product_id: 5,
          product_name: "Whole Milk",
          category_name: "Dairy",
          variant_id: null,
          variant_name: "Default",
          default_location_id: 10,
          default_location_name: "Fridge",
          default_location_is_freezer: false,
          default_due_days: 7,
          calculated_due_days: null,
          default_due_days_on_freeze: null,
          quantity: 2,
          purchased_on_date: "2026-12-02",
          due_on_date: null,
          effective_due_on_date: "2026-12-09",
          going_to_freezer: false,
          notes: null,
          label_print_mode: "per_item",
          details_confirmed: false,
          added_by_user_id: null,
          created_at: "",
          updated_at: "",
        },
        {
          id: 93,
          product_id: 6,
          product_name: "Eggs",
          category_name: "Dairy",
          variant_id: null,
          variant_name: "Large",
          default_location_id: 10,
          default_location_name: "Fridge",
          default_location_is_freezer: false,
          default_due_days: 21,
          calculated_due_days: null,
          default_due_days_on_freeze: null,
          quantity: 3,
          purchased_on_date: "2026-12-02",
          due_on_date: "2026-12-23",
          effective_due_on_date: "2026-12-23",
          going_to_freezer: false,
          notes: null,
          label_print_mode: "per_item",
          details_confirmed: true,
          added_by_user_id: null,
          created_at: "",
          updated_at: "",
        },
        {
          id: 94,
          product_id: 7,
          product_name: "Sourdough",
          category_name: "Bakery",
          variant_id: null,
          variant_name: "Default",
          default_location_id: 10,
          default_location_name: "Pantry",
          default_location_is_freezer: false,
          default_due_days: 5,
          calculated_due_days: null,
          default_due_days_on_freeze: null,
          quantity: 1,
          purchased_on_date: "2026-12-02",
          due_on_date: "2026-12-07",
          effective_due_on_date: "2026-12-07",
          going_to_freezer: false,
          notes: null,
          label_print_mode: "per_item",
          details_confirmed: true,
          added_by_user_id: null,
          created_at: "",
          updated_at: "",
        },
      ],
      counts: { to_buy: 1, in_cart: 3, needs_details: 1, put_away: 0 },
    });

    let activeState = singleMultiUnitState;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/auth/status") return jsonResponse({ printers_enabled: true });
        if (url === "/api/store-layouts") return jsonResponse({ store_layouts: mockLayouts });
        if (url === "/api/categories") return jsonResponse({ categories: mockCategories });
        if (url === "/api/locations") return jsonResponse({ locations: mockLocations });
        if (url === "/api/shopping") return jsonResponse({ shopping: activeState });
        return jsonResponse({ status_counts: {} });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/shopping"]}>
          <Layout
            user={{ id: 1, email: "a@b.com", role: "member", created_at: "", updated_at: "" }}
            onLogout={() => {}}
            title="Shopping"
          >
            <ShoppingPage />
          </Layout>
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(await screen.findByText("Supplement, Iron")).toBeInTheDocument();
    expect(screen.getByText("2 in cart")).toBeInTheDocument();
    expect(screen.getByTestId("tab-in-cart-badge")).toHaveTextContent("1");
    expect(screen.getByTestId("active-shopping-badge")).toHaveTextContent("3");

    const dock = screen.getByTestId("shopping-mobile-dock");
    const inCartDockBtn = within(dock).getByRole("button", { name: /In Cart/i });
    expect(within(inCartDockBtn).getByText("In Cart")).toBeInTheDocument();
    expect(within(inCartDockBtn).queryByText(/In Cart \(/)).not.toBeInTheDocument();
    expect(within(inCartDockBtn).getByTestId("mobile-dock-in-cart-badge")).toHaveTextContent("1");
    expect(inCartDockBtn.className).toContain("bg-emerald-600");

    // Mixed Needs Details (qty=2) + 2 Ready entries (qty=3, qty=1): bottom dock shows 3 entries on icon badge, not 6 units
    activeState = mixedMultiUnitState;
    await qc.invalidateQueries({ queryKey: ["shopping"] });

    await waitFor(() =>
      expect(
        within(within(screen.getByTestId("shopping-mobile-dock")).getByRole("button", { name: /In Cart/i })).getByTestId(
          "mobile-dock-in-cart-badge"
        )
      ).toHaveTextContent("3")
    );
    const splitBadge = screen.getByTestId("tab-cart-split-badge");
    expect(within(splitBadge).getByTestId("tab-needs-details-badge")).toHaveTextContent("1");
    expect(within(splitBadge).getByTestId("tab-in-cart-badge")).toHaveTextContent("2");
  });

  it("renders a Need stepper on every List card and aligns Hide uniformly without a Remove button", async () => {
    const manualItem = {
      ...makeShoppingState().groups[0].items[0],
      product_id: 21,
      name: "Olive Oil",
      in_stock_count: 1,
      minimum_value: null,
      manually_added_to_shopping_list: true,
      reason: "manual" as const,
      needed_quantity: 1,
      min_needed_quantity: 0,
      in_cart_quantity: 0,
      captured: false,
    };
    const manualPartialItem = {
      ...manualItem,
      product_id: 22,
      name: "Balsamic Vinegar",
      needed_quantity: 2,
      in_cart_quantity: 1,
      captured: false,
    };
    const capturedHiddenItem = {
      ...manualItem,
      product_id: 25,
      name: "Canned Corn",
      needed_quantity: 1,
      in_cart_quantity: 1,
      captured: true,
    };
    const lowStockOnlyItem = {
      ...makeShoppingState().groups[0].items[0],
      product_id: 23,
      name: "Whole Milk",
      in_stock_count: 0,
      minimum_value: 2,
      manually_added_to_shopping_list: false,
      reason: "low_stock" as const,
      needed_quantity: 2,
      min_needed_quantity: 2,
    };
    const manualAndLowStockItem = {
      ...makeShoppingState().groups[0].items[0],
      product_id: 24,
      name: "Butter",
      in_stock_count: 1,
      minimum_value: 2,
      manually_added_to_shopping_list: true,
      reason: "manual" as const,
      needed_quantity: 1,
      min_needed_quantity: 1,
    };

    let state = makeShoppingState({
      groups: [
        {
          category_id: 1,
          category_name: "Dairy",
          unordered: false,
          items: [manualItem, manualPartialItem, capturedHiddenItem, lowStockOnlyItem, manualAndLowStockItem],
        },
      ],
      dismissed_items: [],
      cart_items: [
        {
          id: 95,
          product_id: 22,
          product_name: "Balsamic Vinegar",
          category_name: "Dairy",
          variant_id: null,
          variant_name: "Default",
          default_location_id: 10,
          default_location_name: "Fridge",
          default_location_is_freezer: false,
          default_due_days: 7,
          calculated_due_days: null,
          default_due_days_on_freeze: null,
          quantity: 2,
          purchased_on_date: "2026-12-02",
          due_on_date: null,
          effective_due_on_date: "2026-12-09",
          going_to_freezer: false,
          notes: null,
          label_print_mode: "per_item",
          details_confirmed: true,
          added_by_user_id: null,
          created_at: "",
          updated_at: "",
        },
      ],
      counts: { to_buy: 3, in_cart: 1, needs_details: 0, put_away: 0 },
    });

    const patchCalls: { url: string; body: Record<string, unknown> }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/status") return jsonResponse({ printers_enabled: true });
        if (url === "/api/store-layouts") return jsonResponse({ store_layouts: mockLayouts });
        if (url === "/api/categories") return jsonResponse({ categories: mockCategories });
        if (url === "/api/locations") return jsonResponse({ locations: mockLocations });
        if (url === "/api/shopping") return jsonResponse({ shopping: state });
        if (url === "/api/shopping/list/21" && init?.method === "PATCH") {
          patchCalls.push({ url, body: JSON.parse(String(init.body)) });
          state = {
            ...state,
            groups: [
              {
                ...state.groups[0],
                items: state.groups[0].items.filter((i) => i.product_id !== 21),
              },
            ],
            counts: { ...state.counts, to_buy: 2 },
          };
          return jsonResponse({ shopping: state, removed: true });
        }
        if (url === "/api/shopping/list/22" && init?.method === "PATCH") {
          patchCalls.push({ url, body: JSON.parse(String(init.body)) });
          state = {
            ...state,
            groups: [
              {
                ...state.groups[0],
                items: state.groups[0].items.map((i) =>
                  i.product_id === 22
                    ? { ...i, needed_quantity: 3, captured: false }
                    : i
                ),
              },
            ],
          };
          return jsonResponse({ shopping: state, removed: false });
        }
        return jsonResponse({});
      })
    );

    renderShopping("/shopping");

    expect(await screen.findByText("Olive Oil")).toBeInTheDocument();

    // Every List card has only the icon-only Hide action in its header.
    expect(
      screen.queryByRole("button", { name: /Remove .* from list/ })
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Hide Olive Oil for now" })).toHaveAttribute(
      "title",
      "Hide for now"
    );
    expect(screen.getByRole("button", { name: "Hide Balsamic Vinegar for now" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Hide Whole Milk for now" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Hide Butter for now" })).toBeInTheDocument();

    // Captured items returned by stale/mocked state are defensively hidden from List.
    expect(screen.queryByText("Canned Corn")).not.toBeInTheDocument();

    // The stepper is visible on the partially-staged card.
    const partialMinus = screen.getByRole("button", {
      name: "Decrease needed quantity for Balsamic Vinegar",
    });
    expect(partialMinus.parentElement).toHaveTextContent("2");

    // Left-side metadata shows the reason badge + in-cart progress; the stepper sits in the right action cluster.
    const partialCard = screen.getByText("Balsamic Vinegar").closest(".rounded-2xl") as HTMLElement;
    expect(within(partialCard).getByText("Manually added")).toBeInTheDocument();
    expect(within(partialCard).getByText("1 in cart")).toBeInTheDocument();
    const partialIncrease = within(partialCard).getByRole("button", {
      name: "Increase needed quantity for Balsamic Vinegar",
    });
    const needCluster = partialIncrease.parentElement?.parentElement as HTMLElement;
    const bottomBar = needCluster.parentElement as HTMLElement;
    const leftMeta = bottomBar.firstElementChild as HTMLElement;
    const actionCluster = bottomBar.lastElementChild as HTMLElement;
    expect(needCluster).toHaveTextContent("Need");
    expect(within(actionCluster).getByRole("button", { name: "Quick +1" })).toBeInTheDocument();
    expect(
      within(actionCluster).getByRole("button", { name: "Add to Cart" })
    ).toBeInTheDocument();
    expect(leftMeta).toHaveTextContent("Manually added");
    expect(
      within(leftMeta).queryByRole("button", { name: /needed quantity/ })
    ).not.toBeInTheDocument();

    // Responsive bottom bar: badges + stepper share the upper mobile row, actions wrap below.
    expect(bottomBar.className).toContain("sm:flex-nowrap");
    expect(needCluster.className).toContain("shrink-0");
    expect(actionCluster.className).toContain("w-full");
    expect(actionCluster.className).toContain("justify-end");
    expect(actionCluster.className).toContain("sm:w-auto");

    // Low-stock cards explain their floor with an amber Min need badge and stock tooltip.
    const wholeMilkCard = screen.getByText("Whole Milk").closest(".rounded-2xl") as HTMLElement;
    expect(within(wholeMilkCard).getByText("Min need 2")).toHaveAttribute(
      "title",
      "Minimum stock: 2 (0 in stock)"
    );
    const butterCard = screen.getByText("Butter").closest(".rounded-2xl") as HTMLElement;
    expect(within(butterCard).getByText("Min need 1")).toHaveAttribute(
      "title",
      "Minimum stock: 2 (1 in stock)"
    );
    expect(within(screen.getByText("Olive Oil").closest(".rounded-2xl") as HTMLElement).getByText("Manually added")).toBeInTheDocument();

    // Low-stock items floor the stepper at their shortage.
    expect(
      screen.getByRole("button", { name: "Decrease needed quantity for Whole Milk" })
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Decrease needed quantity for Butter" })
    ).toBeDisabled();

    // Removing a manual-only item steps 1 -> 0 and deletes staged cart entries.
    fireEvent.click(
      screen.getByRole("button", { name: "Decrease needed quantity for Olive Oil" })
    );
    await waitFor(() =>
      expect(patchCalls).toContainEqual({
        url: "/api/shopping/list/21",
        body: { needed_quantity: 0 },
      })
    );
    expect(await screen.findByText("Removed Olive Oil from shopping list.")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("Olive Oil")).not.toBeInTheDocument());

    // Bumping a partially-staged card raises Quick +N accordingly.
    fireEvent.click(
      screen.getByRole("button", { name: "Increase needed quantity for Balsamic Vinegar" })
    );
    await waitFor(() =>
      expect(patchCalls).toContainEqual({
        url: "/api/shopping/list/22",
        body: { needed_quantity: 3 },
      })
    );
    const balsamicCard = screen.getByText("Balsamic Vinegar").closest(".rounded-2xl");
    expect(balsamicCard).not.toBeNull();
    expect(
      within(balsamicCard as HTMLElement).getByRole("button", { name: "Quick +2" })
    ).toBeInTheDocument();
  });

  it("refreshes and surfaces a notice when a decrement is rejected below the low-stock floor", async () => {
    const lowItem = {
      ...makeShoppingState().groups[0].items[0],
      product_id: 31,
      name: "Oat Milk",
      in_stock_count: 1,
      minimum_value: 2,
      manually_added_to_shopping_list: false,
      reason: "low_stock" as const,
      needed_quantity: 2,
      min_needed_quantity: 1,
    };

    const state = makeShoppingState({
      groups: [{ category_id: 1, category_name: "Dairy", unordered: false, items: [lowItem] }],
      dismissed_items: [],
      counts: { to_buy: 1, in_cart: 0, needs_details: 0, put_away: 0 },
    });

    let shoppingFetches = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/status") return jsonResponse({ printers_enabled: true });
        if (url === "/api/store-layouts") return jsonResponse({ store_layouts: mockLayouts });
        if (url === "/api/categories") return jsonResponse({ categories: mockCategories });
        if (url === "/api/locations") return jsonResponse({ locations: mockLocations });
        if (url === "/api/shopping") {
          shoppingFetches += 1;
          return jsonResponse({ shopping: state });
        }
        if (url === "/api/shopping/list/31" && init?.method === "PATCH") {
          return jsonResponse({ error: "needed_quantity must be at least the low-stock replenishment quantity" }, 422);
        }
        return jsonResponse({});
      })
    );

    renderShopping("/shopping");

    const minus = await screen.findByRole("button", {
      name: "Decrease needed quantity for Oat Milk",
    });
    expect(minus).not.toBeDisabled();
    const fetchesBefore = shoppingFetches;
    fireEvent.click(minus);

    expect(
      await screen.findByText(
        "Oat Milk requires at least its minimum-stock replenishment quantity."
      )
    ).toBeInTheDocument();
    await waitFor(() => expect(shoppingFetches).toBeGreaterThan(fetchesBefore));
  });

  it("handles partial cart Quick +N, upfront Add to Cart modal, and single Add Details on Needs Details", async () => {
    const partialItem = {
      ...makeShoppingState().groups[0].items[0],
      product_id: 42,
      name: "Greek Yogurt",
      needed_quantity: 3,
      in_cart_quantity: 1,
      captured: false,
    };
    const state = makeShoppingState({
      groups: [{ category_id: 1, category_name: "Dairy", unordered: false, items: [partialItem] }],
      cart_items: [
        {
          id: 71,
          product_id: 42,
          product_name: "Greek Yogurt",
          category_name: "Dairy",
          variant_id: null,
          variant_name: "Default",
          default_location_id: 10,
          default_location_name: "Fridge",
          default_location_is_freezer: false,
          default_due_days: 14,
          calculated_due_days: null,
          default_due_days_on_freeze: null,
          quantity: 1,
          purchased_on_date: "2026-12-02",
          due_on_date: null,
          effective_due_on_date: "2026-12-16",
          going_to_freezer: false,
          notes: null,
          label_print_mode: "per_item",
          details_confirmed: false,
          added_by_user_id: null,
          created_at: "",
          updated_at: "",
        },
      ],
      dismissed_items: [],
      counts: { to_buy: 1, in_cart: 1, needs_details: 1, put_away: 0 },
    });

    const putCalls: string[] = [];
    const postBodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/status") return jsonResponse({ printers_enabled: true });
        if (url === "/api/store-layouts") return jsonResponse({ store_layouts: mockLayouts });
        if (url === "/api/categories") return jsonResponse({ categories: mockCategories });
        if (url === "/api/locations") return jsonResponse({ locations: mockLocations });
        if (url === "/api/shopping") return jsonResponse({ shopping: state });
        if (url === "/api/products/42/variants") return jsonResponse({ variants: [] });
        if (url.startsWith("/api/shopping-list/") && init?.method === "PUT") {
          putCalls.push(url);
          return jsonResponse({});
        }
        if (url === "/api/shopping/cart" && init?.method === "POST") {
          postBodies.push(JSON.parse(String(init.body)));
          return jsonResponse({ cart_item_id: 72, shopping: state }, 201);
        }
        return jsonResponse({});
      })
    );

    renderShopping("/shopping");

    // Partial cart shows remaining Quick +2 and primary Add to Cart
    const quickBtn = await screen.findByRole("button", { name: "Quick +2" });
    fireEvent.click(quickBtn);
    await waitFor(() =>
      expect(postBodies).toContainEqual({
        product_id: 42,
        quantity: 2,
        details_confirmed: false,
      })
    );
    expect(putCalls).toHaveLength(0);

    // Clicking primary Add to Cart opens upfront modal pre-filled with remaining 2
    fireEvent.click(screen.getByRole("button", { name: "Add to Cart" }));
    expect(await screen.findByRole("heading", { name: "Add Greek Yogurt to Cart" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add to Cart (2)" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close review modal" }));

    // Switch to In Cart -> Needs Details renders a single Add Details button that opens Review modal
    fireEvent.click(screen.getByRole("tab", { name: /In Cart/i }));
    const addDetailsBtn = await screen.findByRole("button", { name: "Add Details" });
    expect(screen.queryByRole("button", { name: /Scan to enrich/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Review" })).not.toBeInTheDocument();
    fireEvent.click(addDetailsBtn);
    expect(await screen.findByRole("heading", { name: "Review Greek Yogurt" })).toBeInTheDocument();
  });

  it("renders a single-row container-query List toolbar with Store select, gear link to /shopping/stores, and indigo Add to List button", async () => {
    const state = makeShoppingState();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/auth/status") return jsonResponse({ printers_enabled: true });
        if (url === "/api/store-layouts") return jsonResponse({ store_layouts: mockLayouts });
        if (url === "/api/categories") return jsonResponse({ categories: mockCategories });
        if (url === "/api/locations") return jsonResponse({ locations: mockLocations });
        if (url === "/api/shopping" || url === "/api/shopping?store_layout_id=1") {
          return jsonResponse({ shopping: state });
        }
        return jsonResponse({});
      })
    );

    renderShopping("/shopping");

    const storeSelect = await screen.findByLabelText("Store");
    await screen.findByRole("option", { name: "Costco" });
    fireEvent.change(storeSelect, { target: { value: "1" } });

    const toolbar = screen.getByTestId("shopping-list-toolbar");
    expect(toolbar.className).toContain("@container");
    const barRow = screen.getByTestId("shopping-store-bar");
    expect(barRow.className).toContain("flex-nowrap");

    expect(storeSelect.className).toContain("min-h-[38px]");
    expect(storeSelect.className).toContain("min-w-0");
    expect(storeSelect.className).toContain("flex-1");
    expect(storeSelect.className).toContain("rounded-xl");

    const manageLink = within(barRow).getByRole("link", { name: "Manage Stores" });
    expect(manageLink).toHaveAttribute("href", "/shopping/stores");
    expect(manageLink.className).toContain("min-h-[38px]");
    expect(manageLink.className).toContain("min-w-[38px]");
    expect(manageLink.className).toContain("rounded-xl");
    expect(within(manageLink).getByText("Manage Stores").className).toContain("hidden");
    expect(within(manageLink).getByText("Manage Stores").className).toContain("@[540px]:inline");
    expect(manageLink.querySelector("svg")?.getAttribute("class")).toContain("lucide-settings");

    const addBtn = within(barRow).getByRole("button", { name: "Add to List" });
    expect(addBtn.className).toContain("min-h-[38px]");
    expect(addBtn.className).toContain("rounded-xl");
    expect(addBtn.className).toContain("bg-indigo-600");
    expect(within(addBtn).getByText("Add to List").className).toContain("hidden");
    expect(within(addBtn).getByText("Add to List").className).toContain("@[540px]:inline");

    // Clicking the gear button navigates to /shopping/stores management route
    fireEvent.click(manageLink);
    expect(await screen.findByRole("heading", { name: "Stores" })).toBeInTheDocument();
  });

  it("displays store and formatted item price badges on In Cart items", async () => {
    const shoppingState = makeShoppingState({
      cart_items: [
        {
          id: 101,
          product_id: 5,
          product_name: "Whole Milk",
          category_name: "Dairy",
          variant_id: null,
          store_id: 1,
          store_name: "Costco",
          item_price_cents: 479,
          default_location_id: 1,
          default_location_name: "Fridge",
          default_location_is_freezer: false,
          default_due_days: 7,
          calculated_due_days: null,
          default_due_days_on_freeze: null,
          quantity: 1,
          purchased_on_date: "2026-12-04",
          due_on_date: "2026-12-11",
          effective_due_on_date: "2026-12-11",
          going_to_freezer: false,
          notes: null,
          label_print_mode: "per_item",
          details_confirmed: true,
          added_by_user_id: 1,
          created_at: "",
          updated_at: "",
        },
      ],
      counts: { to_buy: 0, in_cart: 1, needs_details: 0, put_away: 0 },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/auth/status") return jsonResponse({ printers_enabled: true, currency_code: "USD" });
        if (url === "/api/store-layouts") return jsonResponse({ store_layouts: [] });
        if (url === "/api/categories") return jsonResponse({ categories: [] });
        if (url === "/api/locations") return jsonResponse({ locations: [] });
        if (url.startsWith("/api/shopping")) return jsonResponse({ shopping: shoppingState });
        return jsonResponse({});
      })
    );

    renderShopping("/shopping?tab=cart");

    expect(await screen.findByText("Whole Milk")).toBeInTheDocument();
    expect(screen.getByText("Costco")).toBeInTheDocument();
    expect(screen.getByText("$4.79")).toBeInTheDocument();
  });

  it("shows Match Receipt in the In Cart toolbar on desktop and mobile without changing the bottom dock", async () => {
    const shoppingState = makeShoppingState({
      cart_items: [
        {
          id: 101,
          product_id: 5,
          product_name: "Whole Milk",
          category_name: "Dairy",
          variant_id: null,
          store_id: 1,
          store_name: "Costco",
          item_price_cents: 479,
          default_location_id: 1,
          default_location_name: "Fridge",
          default_location_is_freezer: false,
          default_due_days: 7,
          calculated_due_days: null,
          default_due_days_on_freeze: null,
          quantity: 1,
          purchased_on_date: "2026-12-04",
          due_on_date: "2026-12-11",
          effective_due_on_date: "2026-12-11",
          going_to_freezer: false,
          notes: null,
          label_print_mode: "per_item",
          details_confirmed: true,
          added_by_user_id: 1,
          created_at: "",
          updated_at: "",
        },
      ],
      counts: { to_buy: 0, in_cart: 1, needs_details: 0, put_away: 0 },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/auth/status") {
          return jsonResponse({ printers_enabled: true, currency_code: "USD", receipt_scan_enabled: true });
        }
        if (url === "/api/store-layouts") return jsonResponse({ store_layouts: mockLayouts });
        if (url === "/api/categories") return jsonResponse({ categories: mockCategories });
        if (url === "/api/locations") return jsonResponse({ locations: mockLocations });
        if (url.startsWith("/api/shopping")) return jsonResponse({ shopping: shoppingState });
        return jsonResponse({});
      })
    );

    renderShopping("/shopping?tab=cart");

    const matchReceipt = await screen.findByRole("button", { name: "Match Receipt" });
    expect(matchReceipt).toBeInTheDocument();
    expect(within(matchReceipt).getByText("Beta")).toBeInTheDocument();
    expect(matchReceipt.querySelector("svg")?.getAttribute("class")).toContain("lucide-receipt-text");

    const dock = screen.getByTestId("shopping-mobile-dock");
    expect(within(dock).getAllByRole("button")).toHaveLength(2);
    expect(within(dock).queryByText("Match Receipt")).not.toBeInTheDocument();
    expect(within(dock).getByText("Finish & Print")).toBeInTheDocument();

    fireEvent.click(matchReceipt);
    const dialog = await screen.findByRole("dialog", { name: "Match Receipt" });
    expect(within(dialog).getByRole("heading", { name: "Match Receipt" })).toBeInTheDocument();
    expect(within(dialog).getByLabelText("Receipt photos")).toBeInTheDocument();
  });

  it("hides Match Receipt when receipt matching is disabled or the cart is empty", async () => {
    const cartState = makeShoppingState({
      cart_items: [
        {
          id: 101,
          product_id: 5,
          product_name: "Whole Milk",
          category_name: "Dairy",
          variant_id: null,
          store_id: null,
          store_name: "",
          item_price_cents: null,
          default_location_id: 1,
          default_location_name: "Fridge",
          default_location_is_freezer: false,
          default_due_days: 7,
          calculated_due_days: null,
          default_due_days_on_freeze: null,
          quantity: 1,
          purchased_on_date: "2026-12-04",
          due_on_date: "2026-12-11",
          effective_due_on_date: "2026-12-11",
          going_to_freezer: false,
          notes: null,
          label_print_mode: "per_item",
          details_confirmed: true,
          added_by_user_id: 1,
          created_at: "",
          updated_at: "",
        },
      ],
      counts: { to_buy: 0, in_cart: 1, needs_details: 0, put_away: 0 },
    });

    let status = { printers_enabled: true, receipt_scan_enabled: false };
    let shopping = cartState;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/auth/status") return jsonResponse(status);
        if (url === "/api/store-layouts") return jsonResponse({ store_layouts: [] });
        if (url === "/api/categories") return jsonResponse({ categories: [] });
        if (url === "/api/locations") return jsonResponse({ locations: [] });
        if (url.startsWith("/api/shopping")) return jsonResponse({ shopping });
        return jsonResponse({});
      })
    );

    const first = renderShopping("/shopping?tab=cart");
    expect(await screen.findByText("Whole Milk")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Match Receipt" })).not.toBeInTheDocument();
    first.unmount();

    // Enabled but empty cart still hides the action.
    status = { printers_enabled: true, receipt_scan_enabled: true };
    shopping = makeShoppingState({ counts: { to_buy: 0, in_cart: 0, needs_details: 0, put_away: 0 } });
    renderShopping("/shopping?tab=cart");
    expect(await screen.findByTestId("cart-empty-state")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Match Receipt" })).not.toBeInTheDocument();
  });

  it("renders historical price hints on List cards and in the Add to Cart modal", async () => {
    const baseItem = makeShoppingState().groups[0].items[0];
    const shopping = makeShoppingState({
      groups: [
        {
          ...makeShoppingState().groups[0],
          items: [
            {
              ...baseItem,
              price_hint: {
                last_price_cents: 599,
                last_store_id: 1,
                last_store_name: "Whole Foods",
                last_purchased_on_date: "2026-12-01",
                from_selected_store: true,
                lowest_price_cents: 429,
                lowest_store_id: 2,
                lowest_store_name: "Aldi",
                lowest_purchased_on_date: "2026-11-01",
                cheaper_store: {
                  store_id: 3,
                  store_name: "Costco",
                  price_cents: 499,
                  purchased_on_date: "2026-11-15",
                  unit_price_cents: 20,
                  unit_price_unit: "oz",
                  compared_by: "unit_price",
                  savings_percent: 16.7,
                },
              },
            },
          ],
        },
      ],
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/auth/status") return jsonResponse({ printers_enabled: true });
        if (url === "/api/store-layouts") return jsonResponse({ store_layouts: mockLayouts });
        if (url === "/api/categories") return jsonResponse({ categories: mockCategories });
        if (url === "/api/locations") return jsonResponse({ locations: mockLocations });
        if (url.startsWith("/api/shopping")) return jsonResponse({ shopping });
        if (url === "/api/products/5/variants") return jsonResponse({ variants: [] });
        return jsonResponse({});
      })
    );

    renderShopping("/shopping");
    const listHint = await screen.findByTestId("price-hint-5");
    expect(listHint).toHaveTextContent("~$5.99");
    expect(listHint).not.toHaveTextContent("Whole Foods");
    expect(screen.getByTestId("cheaper-store-5")).toHaveTextContent("Cheaper at Costco");

    fireEvent.click(screen.getByRole("button", { name: "Add to Cart" }));
    const dialog = await screen.findByRole("dialog", { name: "Add Whole Milk to Cart" });
    const modalHint = await within(dialog).findByTestId("price-history-hint");
    expect(modalHint).toHaveTextContent("Last: $5.99 (Whole Foods)");
    expect(modalHint).toHaveTextContent("Lowest: $4.29 (Aldi)");
  });

  it("switches Done to Default Location when items are checked, clears selected/all items cleanly, preserves Reprint Labels order, and surfaces warnings/PDFs", async () => {
    const itemA = {
      item_id: 501,
      product_id: 5,
      product_name: "Zucchini",
      variant_id: null,
      variant_name: "Default",
      location_id: 10,
      location_name: "Pantry",
      default_location_id: 10,
      default_location_name: "Pantry",
      default_location_is_freezer: false,
      due_on_date: "2026-12-20",
      going_to_freezer: false,
      notes: null,
    };
    const itemB = {
      item_id: 502,
      product_id: 6,
      product_name: "Apples",
      variant_id: null,
      variant_name: "Default",
      location_id: 10,
      location_name: "Fridge",
      default_location_id: 10,
      default_location_name: "Fridge",
      default_location_is_freezer: false,
      due_on_date: "2026-12-18",
      going_to_freezer: false,
      notes: null,
    };
    const itemC = {
      item_id: 503,
      product_id: 7,
      product_name: "Mango",
      variant_id: null,
      variant_name: "Default",
      location_id: 11,
      location_name: "Chest Freezer",
      default_location_id: 11,
      default_location_name: "Chest Freezer",
      default_location_is_freezer: true,
      due_on_date: "2027-06-01",
      going_to_freezer: true,
      notes: null,
    };

    let state = makeShoppingState({
      put_away_items: [itemA, itemB, itemC],
      counts: { to_buy: 0, in_cart: 0, needs_details: 0, put_away: 3 },
    });

    const donePayloads: Array<Record<string, unknown> | null> = [];
    const reprintPayloads: Array<Record<string, unknown>> = [];
    const openedPDFs: string[] = [];
    if (typeof URL.createObjectURL !== "function") {
      vi.stubGlobal("URL", {
        ...URL,
        createObjectURL: vi.fn(() => "blob:mock-pdf"),
        revokeObjectURL: vi.fn(),
      });
    } else {
      vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:mock-pdf");
    }

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/auth/status") return jsonResponse({ printers_enabled: true });
      if (url === "/api/store-layouts") return jsonResponse({ store_layouts: mockLayouts });
      if (url === "/api/categories") return jsonResponse({ categories: mockCategories });
      if (url === "/api/locations") return jsonResponse({ locations: mockLocations });
      if (url.startsWith("/api/shopping") && (!init?.method || init.method === "GET")) {
        return jsonResponse({ shopping: state });
      }
      if (url === "/api/items/bulk" && init?.method === "POST") {
        reprintPayloads.push(JSON.parse(String(init.body)));
        return jsonResponse({ ok: true, pdf_urls: [] });
      }
      if (url.startsWith("/api/labels/")) {
        openedPDFs.push(url);
        return new Response(new Blob(["%PDF-1.4"]), { status: 200 });
      }
      if (url === "/api/shopping/put-away/done" && init?.method === "POST") {
        const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
        donePayloads.push(body);
        if (body && Array.isArray(body.item_ids)) {
          const removeSet = new Set(body.item_ids as number[]);
          const nextItems = state.put_away_items.filter((i) => !removeSet.has(i.item_id));
          state = makeShoppingState({
            put_away_items: nextItems,
            counts: { to_buy: 0, in_cart: 0, needs_details: 0, put_away: nextItems.length },
          });
          return jsonResponse({
            shopping: state,
            placed: (body.item_ids as number[]).length,
            remaining: nextItems.length,
            print_warnings: removeSet.has(501) ? ["Zebra offline"] : [],
            pdf_urls: removeSet.has(501) ? ["/api/labels/item/501/pdf?printer_id=2"] : [],
          });
        }
        state = makeShoppingState({
          put_away_items: [],
          counts: { to_buy: 0, in_cart: 0, needs_details: 0, put_away: 0 },
        });
        return jsonResponse({
          shopping: state,
          placed: 1,
          remaining: 0,
          print_warnings: ["Done warning"],
          pdf_urls: ["/api/labels/item/503/pdf?printer_id=2"],
        });
      }
      return jsonResponse({});
    });
    vi.stubGlobal("fetch", fetchMock);

    // 1. Partial and full Default Location selection
    const first = renderShopping("/shopping?tab=put-away");
    expect(await screen.findByText("Zucchini")).toBeInTheDocument();

    const dock = screen.getByTestId("mobile-dock-host");
    // Unchecked -> both desktop and mobile dock show Done
    expect(screen.getAllByRole("button", { name: "Done" })).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Default Location" })).not.toBeInTheDocument();

    // Check Mango (503) then Zucchini (501) in reverse order -> Reprint Labels preserves display order [501, 503]
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Mango" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Zucchini" }));
    expect(screen.getAllByRole("button", { name: "Default Location" })).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Done" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Reprint Labels" }));
    await waitFor(() =>
      expect(reprintPayloads).toEqual([{ action: "print_label", item_ids: [501, 503] }])
    );

    // Uncheck Mango so only Zucchini (501) is checked, then click desktop Default Location
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Mango" }));
    const defaultButtons = screen.getAllByRole("button", { name: "Default Location" });
    fireEvent.click(defaultButtons[0]);

    await waitFor(() => expect(donePayloads[0]).toEqual({ item_ids: [501] }));
    await waitFor(() => expect(openedPDFs).toContain("/api/labels/item/501/pdf?printer_id=2"));
    expect(await screen.findByText("Zebra offline")).toBeInTheDocument();
    expect(await screen.findByTestId("shopping-status-toast")).toHaveTextContent(
      "Placed 1 item(s) in default location."
    );
    // Still on Put Away tab with remaining items, button reverts to Done
    expect(screen.getByRole("tab", { name: /Put Away/i })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByText("Zucchini")).not.toBeInTheDocument();
    expect(screen.getByText("Apples")).toBeInTheDocument();
    expect(screen.getByText("Mango")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Done" })).toHaveLength(2);

    // Check all remaining items (Apples & Mango) and click mobile dock Default Location -> stays on Put Away empty state
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Apples" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Mango" }));
    fireEvent.click(within(dock).getByRole("button", { name: "Default Location" }));

    await waitFor(() => expect(donePayloads[1]).toEqual({ item_ids: [502, 503] }));
    expect(await screen.findByTestId("put-away-empty-state")).toHaveTextContent(
      "All purchased items have been put away."
    );
    expect(screen.getByRole("tab", { name: /Put Away/i })).toHaveAttribute("aria-selected", "true");
    first.unmount();

    // 2. Zero-selection Done sends empty body, surfaces warnings/PDFs, and returns to List
    state = makeShoppingState({
      put_away_items: [itemC],
      counts: { to_buy: 1, in_cart: 0, needs_details: 0, put_away: 1 },
    });
    renderShopping("/shopping?tab=put-away");
    expect(await screen.findByText("Mango")).toBeInTheDocument();
    const dock2 = screen.getByTestId("mobile-dock-host");
    fireEvent.click(within(dock2).getByRole("button", { name: "Done" }));

    await waitFor(() => expect(donePayloads[2]).toBeNull());
    await waitFor(() => expect(openedPDFs).toContain("/api/labels/item/503/pdf?printer_id=2"));
    expect(await screen.findByText("Done warning")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole("tab", { name: /List/i })).toHaveAttribute("aria-selected", "true")
    );
  });

  it("shows opt-in default-location toggle in Put Away Set Location only for non-default locations across single and multi-product selections", async () => {
    const invalidateSpy = vi.spyOn(QueryClient.prototype, "invalidateQueries");
    const transferPayloads: Record<string, unknown>[] = [];
    let state = makeShoppingState({
      put_away_items: [
        {
          item_id: 601,
          product_id: 5,
          product_name: "Whole Milk",
          variant_id: null,
          variant_name: "Default",
          location_id: 10,
          location_name: "Fridge",
          default_location_id: 10,
          default_location_name: "Fridge",
          default_location_is_freezer: false,
          due_on_date: "2026-12-09",
          going_to_freezer: false,
          notes: null,
        },
        {
          item_id: 602,
          product_id: 6,
          product_name: "Sourdough Bread",
          variant_id: null,
          variant_name: "Default",
          location_id: 10,
          location_name: "Fridge",
          default_location_id: 10,
          default_location_name: "Fridge",
          default_location_is_freezer: false,
          due_on_date: "2026-12-10",
          going_to_freezer: false,
          notes: null,
        },
      ],
      counts: { to_buy: 0, in_cart: 0, needs_details: 0, put_away: 2 },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/status") return jsonResponse({ printers_enabled: false });
        if (url === "/api/store-layouts") return jsonResponse({ store_layouts: mockLayouts });
        if (url === "/api/categories") return jsonResponse({ categories: mockCategories });
        if (url === "/api/locations") return jsonResponse({ locations: mockLocations });
        if (url === "/api/shopping") return jsonResponse({ shopping: state });
        if (url === "/api/shopping/put-away/transfer" && init?.method === "POST") {
          const body = JSON.parse(String(init.body));
          transferPayloads.push(body);
          const removedIds = new Set<number>(body.item_ids as number[]);
          const nextPutAway = state.put_away_items.filter((i) => !removedIds.has(i.item_id));
          state = makeShoppingState({
            put_away_items: nextPutAway,
            counts: { to_buy: 0, in_cart: 0, needs_details: 0, put_away: nextPutAway.length },
          });
          return jsonResponse({
            shopping: state,
            transferred: removedIds.size,
            default_location_updated: body.set_as_default_location ? 1 : 0,
            remaining: nextPutAway.length,
          });
        }
        return jsonResponse({});
      })
    );

    const first = renderShopping("/shopping?tab=put-away");
    expect(await screen.findByText("Whole Milk")).toBeInTheDocument();

    // 1. Single-product selection: matching default hides toggle; non-default shows unchecked product-specific toggle.
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Whole Milk" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Set Location" })[0]);

    const dialog = await screen.findByRole("dialog", { name: "Set Location" });
    expect(within(dialog).queryByRole("checkbox")).not.toBeInTheDocument();

    // Pick matching default Fridge (10) -> toggle remains hidden
    fireEvent.click(within(dialog).getByRole("button", { name: "Put away location" }));
    fireEvent.click(await screen.findByText("Fridge"));
    expect(within(dialog).queryByRole("checkbox")).not.toBeInTheDocument();

    // Pick non-default Chest Freezer (11) -> toggle appears unchecked with product name
    fireEvent.click(within(dialog).getByRole("button", { name: "Put away location" }));
    fireEvent.click(await screen.findByText("Chest Freezer"));
    const toggle = within(dialog).getByRole("checkbox", {
      name: /Also set as default location for Whole Milk/i,
    });
    expect(toggle).not.toBeChecked();

    // Checking then switching back to Fridge resets and hides toggle
    fireEvent.click(toggle);
    expect(toggle).toBeChecked();
    fireEvent.click(within(dialog).getByRole("button", { name: "Put away location" }));
    fireEvent.click(await screen.findByText("Fridge"));
    expect(within(dialog).queryByRole("checkbox")).not.toBeInTheDocument();

    // Re-selecting Chest Freezer shows toggle unchecked again; check and submit
    fireEvent.click(within(dialog).getByRole("button", { name: "Put away location" }));
    fireEvent.click(await screen.findByText("Chest Freezer"));
    const toggleAgain = within(dialog).getByRole("checkbox", {
      name: /Also set as default location for Whole Milk/i,
    });
    expect(toggleAgain).not.toBeChecked();
    fireEvent.click(toggleAgain);
    fireEvent.click(within(dialog).getByRole("button", { name: "Move 1 Item" }));

    await waitFor(() =>
      expect(transferPayloads[0]).toEqual({
        item_ids: [601],
        location_id: 11,
        set_as_default_location: true,
      })
    );
    expect(await screen.findByTestId("shopping-status-toast")).toHaveTextContent(
      "Placed 1 item(s) and updated default location."
    );
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["products"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["product"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["shopping"] });
    first.unmount();

    // 2. Multi-product selection: restore two products and test generic "Set as default location" toggle (off).
    state = makeShoppingState({
      put_away_items: [
        {
          item_id: 701,
          product_id: 5,
          product_name: "Whole Milk",
          variant_id: null,
          variant_name: "Default",
          location_id: 10,
          location_name: "Fridge",
          default_location_id: 10,
          default_location_name: "Fridge",
          default_location_is_freezer: false,
          due_on_date: "2026-12-09",
          going_to_freezer: false,
          notes: null,
        },
        {
          item_id: 702,
          product_id: 6,
          product_name: "Sourdough Bread",
          variant_id: null,
          variant_name: "Default",
          location_id: 10,
          location_name: "Fridge",
          default_location_id: 10,
          default_location_name: "Fridge",
          default_location_is_freezer: false,
          due_on_date: "2026-12-10",
          going_to_freezer: false,
          notes: null,
        },
      ],
      counts: { to_buy: 0, in_cart: 0, needs_details: 0, put_away: 2 },
    });
    renderShopping("/shopping?tab=put-away");

    expect(await screen.findByText("Whole Milk")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Whole Milk" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Sourdough Bread" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Set Location" })[0]);

    const multiDialog = await screen.findByRole("dialog", { name: "Set Location" });
    fireEvent.click(within(multiDialog).getByRole("button", { name: "Put away location" }));
    fireEvent.click(await screen.findByText("Chest Freezer"));

    const multiToggle = within(multiDialog).getByRole("checkbox", {
      name: /^Set as default location/i,
    });
    expect(multiToggle).not.toBeChecked();
    expect(multiToggle.closest("label")?.textContent).not.toContain("Whole Milk");

    // Submit without checking -> omits set_as_default_location
    fireEvent.click(within(multiDialog).getByRole("button", { name: "Move 2 Items" }));
    await waitFor(() =>
      expect(transferPayloads[1]).toEqual({
        item_ids: [701, 702],
        location_id: 11,
      })
    );
  });

  it("honors device-local Scanner Camera Off on mobile and On on desktop in Put Away Set Location", async () => {
    const stubMatchMedia = (isMobile: boolean) => {
      vi.stubGlobal(
        "matchMedia",
        vi.fn((query: string) => ({
          matches: isMobile && (query.includes("max-width: 767px") || query.includes("pointer: coarse")),
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        }))
      );
    };

    const putAwayState = makeShoppingState({
      groups: [],
      cart_items: [],
      put_away_items: [
        {
          item_id: 801,
          product_id: 1,
          product_name: "Whole Milk",
          variant_id: null,
          variant_name: "Default",
          location_id: 10,
          location_name: "Fridge",
          default_location_id: 10,
          default_location_name: "Fridge",
          default_location_is_freezer: false,
          due_on_date: "2026-12-10",
          going_to_freezer: false,
          notes: null,
        },
      ],
      counts: { to_buy: 0, in_cart: 0, needs_details: 0, put_away: 1 },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.startsWith("/api/shopping")) {
          return new Response(JSON.stringify({ shopping: putAwayState }), { status: 200 });
        }
        return new Response(JSON.stringify({ locations: [], categories: [], store_layouts: [] }), { status: 200 });
      })
    );

    // Off on mobile: camera hidden, scanner input focused, manual toggle usable
    window.localStorage.setItem(SCANNER_CAMERA_DEFAULT_STORAGE_KEY, "off");
    stubMatchMedia(true);
    const { unmount } = renderShopping("/shopping?tab=put-away");
    expect(await screen.findByText("Whole Milk")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Whole Milk" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Set Location" })[0]);
    const mobileDialog = await screen.findByRole("dialog", { name: "Set Location" });
    expect(within(mobileDialog).getByRole("button", { name: "Start camera" })).toBeInTheDocument();
    expect(within(mobileDialog).getByLabelText("Barcode or search input")).toHaveFocus();
    fireEvent.click(within(mobileDialog).getByRole("button", { name: "Start camera" }));
    expect(within(mobileDialog).getByRole("button", { name: "Stop camera" })).toBeInTheDocument();

    // On on desktop: camera starts enabled by default
    unmount();
    window.localStorage.setItem(SCANNER_CAMERA_DEFAULT_STORAGE_KEY, "on");
    stubMatchMedia(false);
    renderShopping("/shopping?tab=put-away");
    expect(await screen.findByText("Whole Milk")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Whole Milk" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Set Location" })[0]);
    const desktopDialog = await screen.findByRole("dialog", { name: "Set Location" });
    expect(within(desktopDialog).getByRole("button", { name: "Stop camera" })).toBeInTheDocument();
  });

  it("pre-fills quick-add default location from category and respects manual override", async () => {
    const categories = [
      {
        id: 1,
        name: "Produce",
        parent_id: null,
        hierarchy_name: "Produce",
        default_location_id: 11,
        default_location_name: "Refrigerator",
        effective_default_location_id: 11,
        effective_default_location_name: "Refrigerator",
        default_location_inherited: false,
      },
      {
        id: 2,
        name: "Pantry",
        parent_id: null,
        hierarchy_name: "Pantry",
        default_location_id: 10,
        default_location_name: "Kitchen Pantry",
        effective_default_location_id: 10,
        effective_default_location_name: "Kitchen Pantry",
        default_location_inherited: false,
      },
    ];
    const locations = [
      { id: 10, name: "Kitchen Pantry", parent_id: null, is_freezer: false, hierarchy_name: "Kitchen Pantry" },
      { id: 11, name: "Refrigerator", parent_id: null, is_freezer: false, hierarchy_name: "Refrigerator" },
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.startsWith("/api/shopping")) {
          return new Response(
            JSON.stringify({
              shopping: makeShoppingState({
                groups: [],
                cart_items: [],
                put_away_items: [],
                counts: { to_buy: 0, in_cart: 0, needs_details: 0, put_away: 0 },
              }),
            }),
            { status: 200 }
          );
        }
        if (url === "/api/categories") {
          return new Response(JSON.stringify({ categories }), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations }), { status: 200 });
        }
        return new Response(JSON.stringify({ products: [], store_layouts: [] }), { status: 200 });
      })
    );

    renderShopping("/shopping");
    fireEvent.click((await screen.findAllByRole("button", { name: "Add to List" }))[0]);
    fireEvent.change(screen.getByLabelText("Add to list product name"), {
      target: { value: "Strawberries" },
    });

    const createBtn = await screen.findByRole("button", { name: "Create & Add to List" });
    expect(createBtn).toBeDisabled();

    // Selecting Produce auto-fills Refrigerator and enables submit.
    fireEvent.click(screen.getByRole("button", { name: "New product category" }));
    fireEvent.click(within(screen.getByTestId("hierarchy-portal-menu")).getByRole("button", { name: "Produce" }));
    expect(screen.getByRole("button", { name: "New product location" })).toHaveTextContent("Refrigerator");
    expect(createBtn).not.toBeDisabled();

    // Manually override location to Kitchen Pantry -> switching category keeps override.
    fireEvent.click(screen.getByRole("button", { name: "New product location" }));
    fireEvent.click(within(screen.getByTestId("hierarchy-portal-menu")).getByRole("button", { name: "Kitchen Pantry" }));
    fireEvent.click(screen.getByRole("button", { name: "New product category" }));
    fireEvent.click(within(screen.getByTestId("hierarchy-portal-menu")).getByRole("button", { name: "Produce" }));
    expect(screen.getByRole("button", { name: "New product location" })).toHaveTextContent("Kitchen Pantry");
  });

  it("renders depletion replenishment badge on List cards for depleting items", async () => {
    const state = makeShoppingState({
      groups: [
        {
          category_id: 1,
          category_name: "Staples",
          unordered: false,
          items: [
            {
              product_id: 42,
              name: "Flour",
              category_id: 1,
              category_name: "Staples",
              default_location_id: 10,
              default_location_name: "Pantry",
              default_location_is_freezer: false,
              in_stock_count: 1,
              minimum_value: 1,
              manually_added_to_shopping_list: false,
              reason: "depleting",
              needed_quantity: 1,
              min_needed_quantity: 1,
              in_cart_quantity: 0,
              captured: false,
              default_due_days: null,
              calculated_due_days: null,
              default_due_days_on_freeze: null,
              label_print_mode: "none",
              depletion_forecast: {
                estimated_remaining_percent: 20,
                estimated_depletion_date: "2026-12-31",
                days_until_depletion: 5,
              },
            },
          ],
        },
      ],
      counts: { to_buy: 1, in_cart: 0, needs_details: 0, put_away: 0 },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/auth/status") return jsonResponse({ printers_enabled: false });
        if (url === "/api/store-layouts") return jsonResponse({ store_layouts: [] });
        if (url === "/api/categories") return jsonResponse({ categories: [] });
        if (url === "/api/locations") return jsonResponse({ locations: [] });
        if (url.startsWith("/api/shopping")) return jsonResponse({ shopping: state });
        return jsonResponse({});
      })
    );

    renderShopping("/shopping");
    const badge = await screen.findByTestId("shopping-depletion-badge-42");
    expect(badge).toHaveTextContent("Est. empty in 5d · ~20% left");
  });

  it("dims parent prefixes across List, Hidden, In Cart, and Put Away", async () => {
    const state = makeShoppingState({
      groups: [
        {
          category_id: 1,
          category_name: "Food > Dairy",
          unordered: false,
          items: [
            {
              product_id: 5,
              name: "Whole Milk",
              category_id: 1,
              category_name: "Food > Dairy",
              default_location_id: 10,
              default_location_name: "Kitchen > Fridge",
              default_location_is_freezer: false,
              in_stock_count: 0,
              minimum_value: 1,
              manually_added_to_shopping_list: false,
              reason: "low_stock",
              needed_quantity: 1,
              min_needed_quantity: 1,
              in_cart_quantity: 0,
              captured: false,
              default_due_days: 7,
              calculated_due_days: null,
              default_due_days_on_freeze: null,
              label_print_mode: "per_item",
            },
          ],
        },
      ],
      dismissed_items: [
        { product_id: 99, name: "Coffee Beans", category_id: 3, category_name: "Food > Pantry" },
      ],
      cart_items: [
        {
          id: 50,
          product_id: 5,
          product_name: "Whole Milk",
          category_name: "Food > Dairy",
          variant_id: null,
          variant_name: "",
          default_location_id: 10,
          default_location_name: "Kitchen > Fridge",
          default_location_is_freezer: false,
          default_due_days: 7,
          calculated_due_days: null,
          default_due_days_on_freeze: null,
          quantity: 1,
          purchased_on_date: null,
          due_on_date: null,
          effective_due_on_date: "2027-01-10",
          going_to_freezer: false,
          notes: null,
          label_print_mode: "per_item",
          details_confirmed: false,
          added_by_user_id: null,
          created_at: "",
          updated_at: "",
        },
      ],
      put_away_items: [
        {
          item_id: 101,
          product_id: 10,
          product_name: "Butter",
          variant_id: null,
          variant_name: "Default",
          location_id: 12,
          location_name: "Kitchen > Fridge > Door",
          default_location_id: 10,
          default_location_name: "Kitchen > Fridge",
          default_location_is_freezer: false,
          due_on_date: "2027-02-01",
          going_to_freezer: false,
          notes: null,
        },
        {
          item_id: 102,
          product_id: 20,
          product_name: "Yogurt",
          variant_id: null,
          variant_name: "Default",
          location_id: 13,
          location_name: "Kitchen > Fridge > Shelf",
          default_location_id: 10,
          default_location_name: "Kitchen > Fridge",
          default_location_is_freezer: false,
          due_on_date: "2027-02-02",
          going_to_freezer: false,
          notes: null,
        },
        {
          item_id: 103,
          product_id: 20,
          product_name: "Yogurt",
          variant_id: null,
          variant_name: "Default",
          location_id: 13,
          location_name: "Kitchen > Fridge > Shelf",
          default_location_id: 10,
          default_location_name: "Kitchen > Fridge",
          default_location_is_freezer: false,
          due_on_date: "2027-02-03",
          going_to_freezer: false,
          notes: null,
        },
      ],
      counts: { to_buy: 1, in_cart: 1, needs_details: 1, put_away: 3 },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/auth/status") return jsonResponse({ printers_enabled: false });
        if (url === "/api/store-layouts") return jsonResponse({ store_layouts: [] });
        if (url === "/api/categories") return jsonResponse({ categories: mockCategories });
        if (url === "/api/locations") return jsonResponse({ locations: mockLocations });
        if (url.startsWith("/api/shopping")) return jsonResponse({ shopping: state });
        return jsonResponse({});
      })
    );

    const { container } = renderShopping("/shopping");
    await screen.findByText("Whole Milk");
    // List tab category header + item default location
    expect(Array.from(container.querySelectorAll("h3 span.opacity-60")).map((e) => e.textContent)).toEqual([
      "Food > ",
    ]);
    expect(Array.from(container.querySelectorAll("span.opacity-60")).map((e) => e.textContent)).toContain(
      "Kitchen > "
    );

    // Hidden items section
    const hiddenBtn = screen.getByRole("button", { name: /Hidden/i });
    fireEvent.click(hiddenBtn);
    await screen.findByText("Coffee Beans");
    expect(Array.from(container.querySelectorAll("li span.opacity-60")).map((e) => e.textContent)).toEqual([
      "Food > ",
    ]);

    // In Cart tab (Needs details card displays default_location_name)
    fireEvent.click(screen.getByRole("tab", { name: /In Cart/i }));
    await screen.findByText("Whole Milk");
    expect(Array.from(container.querySelectorAll("span.opacity-60")).map((e) => e.textContent)).toContain(
      "Kitchen > "
    );

    // Put Away tab: single item, collapsed uniform group, and expanded group rows
    fireEvent.click(screen.getByRole("tab", { name: /Put Away/i }));
    await screen.findByText("Butter");
    expect(Array.from(container.querySelectorAll("span.opacity-60")).map((e) => e.textContent)).toEqual([
      "Kitchen > Fridge > ",
      "Kitchen > Fridge > ",
    ]);
    const group = screen.getByTestId("put-away-group-20");
    fireEvent.click(within(group).getByRole("button", { name: /Yogurt/i }));
    expect(Array.from(group.querySelectorAll("span.opacity-60")).map((e) => e.textContent)).toEqual([
      "Kitchen > Fridge > ",
      "Kitchen > Fridge > ",
      "Kitchen > Fridge > ",
    ]);
  });
});
