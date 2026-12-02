import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ProductsPage } from "./ProductsPage";
import { ProductDetailPage } from "./ProductDetailPage";
import { openPDFForPrint } from "../api";
import { Layout, ScannerControlContext } from "../components/Layout";
import { clearSavedScrollPositions } from "../scrollRestore";

vi.mock("../api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api")>();
  return { ...actual, openPDFForPrint: vi.fn(async () => {}) };
});

const MOCK_PRODUCTS = [
  {
    id: 1,
    name: "Test",
    category_id: 1,
    category_name: "Category",
    default_location_id: 1,
    default_location_name: "Pantry",
    default_due_days: null,
    default_due_days_on_open: null,
    default_due_days_on_freeze: null,
    default_due_days_on_thaw: null,
    use_average_for_due_date: false,
    label_print_mode: "per_item",
    minimum_value: null,
    manually_added_to_shopping_list: false,
    volume_value: null,
    volume_unit: null,
    weight_value: null,
    weight_unit: null,
    length_value: null,
    length_unit: null,
    in_stock_count: 1,
    next_due_on_date: null,
    next_location_name: "Blah > Blah 2",
    on_shopping_list: false,
    low_stock: false,
    low_stock_amount: null,
    due_soon: false,
    overdue: false,
  },
];

const SHOPPING_LIST_ITEMS = [
  {
    ...MOCK_PRODUCTS[0],
    id: 1,
    name: "Test Bagel",
    category_id: 2,
    category_name: "Bakery",
    default_location_id: 10,
    default_location_name: "Pantry",
    next_location_name: "Pantry",
    in_stock_count: 2,
    on_shopping_list: true,
    low_stock: false,
    low_stock_amount: null,
    reason: "manual",
    needed_quantity: 1,
    pending_quantity: 0,
    pending_purchased_on_date: null,
    checked: false,
  },
  {
    ...MOCK_PRODUCTS[0],
    id: 2,
    name: "Eggs",
    category_id: 1,
    category_name: "Dairy",
    default_location_id: 11,
    default_location_name: "Fridge",
    next_location_name: "Fridge",
    in_stock_count: 1,
    minimum_value: 3,
    on_shopping_list: true,
    low_stock: true,
    low_stock_amount: 2,
    reason: "low_stock",
    needed_quantity: 2,
    pending_quantity: 0,
    pending_purchased_on_date: null,
    checked: false,
  },
  {
    ...MOCK_PRODUCTS[0],
    id: 3,
    name: "Milk",
    category_id: 1,
    category_name: "Dairy",
    default_location_id: 11,
    default_location_name: "Fridge",
    next_location_name: "Fridge",
    in_stock_count: 2,
    on_shopping_list: true,
    low_stock: false,
    low_stock_amount: null,
    reason: "manual",
    needed_quantity: 0,
    pending_quantity: 2,
    pending_purchased_on_date: "2026-11-29",
    checked: true,
  },
  {
    ...MOCK_PRODUCTS[0],
    id: 4,
    name: "Bagels",
    category_id: 2,
    category_name: "Bakery",
    default_location_id: 10,
    default_location_name: "Pantry",
    next_location_name: "Pantry",
    in_stock_count: 0,
    on_shopping_list: true,
    low_stock: false,
    low_stock_amount: null,
    reason: "pending",
    needed_quantity: 0,
    pending_quantity: 1,
    pending_purchased_on_date: "2026-11-28",
    checked: true,
  },
  {
    ...MOCK_PRODUCTS[0],
    id: 5,
    name: "Butter",
    category_id: 1,
    category_name: "Dairy",
    default_location_id: 11,
    default_location_name: "Fridge",
    next_location_name: "Fridge",
    in_stock_count: 1,
    minimum_value: 3,
    on_shopping_list: true,
    low_stock: true,
    low_stock_amount: 2,
    reason: "low_stock",
    needed_quantity: 2,
    pending_quantity: 1,
    pending_purchased_on_date: "2026-11-27",
    checked: true,
  },
];

const RICH_MOCK_PRODUCTS = [
  {
    ...MOCK_PRODUCTS[0],
    id: 1,
    name: "Milk",
    category_name: "Dairy",
    next_location_name: "Fridge",
    in_stock_count: 2,
    next_due_on_date: "2026-11-20",
    overdue: true,
    due_soon: false,
    on_shopping_list: true,
    low_stock_amount: 3,
  },
  {
    ...MOCK_PRODUCTS[0],
    id: 2,
    name: "Yogurt",
    category_name: "Dairy",
    next_location_name: "Fridge > Top Shelf",
    in_stock_count: 4,
    next_due_on_date: "2026-11-27",
    overdue: false,
    due_soon: true,
    on_shopping_list: false,
    low_stock_amount: null,
  },
  {
    ...MOCK_PRODUCTS[0],
    id: 3,
    name: "Rice",
    category_name: "Pantry Staples",
    next_location_name: "",
    in_stock_count: 0,
    next_due_on_date: "2027-01-15",
    overdue: false,
    due_soon: false,
    on_shopping_list: true,
    low_stock_amount: null,
  },
];

function renderProductsPage(initialEntry = "/?status=in_stock") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/" element={<ProductsPage />} />
          <Route path="/products/:id" element={<div data-testid="product-detail-route">Product Detail</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

const SHOPPING_LIST_CATEGORIES = [
  { id: 1, name: "Dairy", parent_id: null, hierarchy_name: "Dairy" },
  { id: 2, name: "Bakery", parent_id: null, hierarchy_name: "Bakery" },
  { id: 3, name: "Bread", parent_id: 2, hierarchy_name: "Bakery > Bread" },
];

const SHOPPING_LIST_LOCATIONS = [
  { id: 10, name: "Pantry", parent_id: null, hierarchy_name: "Pantry", is_freezer: false },
  { id: 11, name: "Fridge", parent_id: null, hierarchy_name: "Fridge", is_freezer: false },
  { id: 12, name: "Freezer", parent_id: null, hierarchy_name: "Freezer", is_freezer: true },
];

interface ShoppingListFetchOptions {
  items?: typeof SHOPPING_LIST_ITEMS;
  printersEnabled?: boolean;
  putAwayStatus?: number;
  putAwayResponse?: Record<string, unknown>;
  deleteStillOnList?: boolean;
}

function createShoppingListFetch(options: ShoppingListFetchOptions = {}) {
  let items = (options.items ?? SHOPPING_LIST_ITEMS).map((item) => ({ ...item }));
  const calls: Array<{ url: string; method: string; body: unknown }> = [];

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method || "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, method, body });

    if (url === "/api/auth/status") {
      return json({
        initialized: true,
        llm_enabled: false,
        printers_enabled: options.printersEnabled ?? false,
        user: { id: 1, email: "a@b.c", role: "member", quick_actions_enabled: true },
      });
    }
    if (url === "/api/categories") return json({ categories: SHOPPING_LIST_CATEGORIES });
    if (url === "/api/locations") return json({ locations: SHOPPING_LIST_LOCATIONS });
    if (url === "/api/shopping/sessions/active") return json({ sessions: [] });
    if (url === "/api/shopping-list" && method === "GET") return json({ items });

    const putAwayMatch = url.match(/^\/api\/shopping-list\/(\d+)\/put-away$/);
    if (putAwayMatch && method === "POST") {
      if (options.putAwayStatus && options.putAwayStatus !== 200) {
        return json({ error: "no pending quantity to put away" }, options.putAwayStatus);
      }
      const id = Number(putAwayMatch[1]);
      const response =
        options.putAwayResponse ?? {
          items: [{ id: 900 }],
          remaining_pending_quantity: 0,
          print_warnings: [],
          pdf_urls: [],
        };
      const remaining = Number(response.remaining_pending_quantity ?? 0);
      if (remaining === 0) {
        items = items.filter((item) => item.id !== id);
      } else {
        items = items.map((item) =>
          item.id === id ? { ...item, pending_quantity: remaining } : item
        );
      }
      return json(response);
    }

    const itemMatch = url.match(/^\/api\/shopping-list\/(\d+)$/);
    if (itemMatch) {
      const id = Number(itemMatch[1]);
      const existing = items.find((item) => item.id === id);
      if (!existing) return json({ error: "not found" }, 404);
      if (method === "DELETE") {
        if (options.deleteStillOnList) {
          return json({ ok: true, still_on_list: true, reason: "low_stock" });
        }
        items = items.filter((item) => item.id !== id);
        return json({ ok: true, still_on_list: false, reason: null });
      }
      if (method === "PUT") {
        if (body?.checked === false) {
          if (existing.reason === "pending") {
            items = items.filter((item) => item.id !== id);
            return json({
              item: { ...existing, checked: false, pending_quantity: 0, on_shopping_list: false },
            });
          }
          const updated = {
            ...existing,
            checked: false,
            pending_quantity: 0,
            needed_quantity: existing.low_stock
              ? Math.max(1, existing.low_stock_amount ?? 1)
              : 1,
            on_shopping_list: true,
          };
          items = items.map((item) => (item.id === id ? updated : item));
          return json({ item: updated });
        }
        const pendingQuantity = Number(body?.quantity ?? Math.max(1, existing.needed_quantity));
        const updated = {
          ...existing,
          checked: true,
          pending_quantity: pendingQuantity,
          pending_purchased_on_date: existing.pending_purchased_on_date || "2026-11-30",
          needed_quantity: Math.max(0, existing.needed_quantity - pendingQuantity),
        };
        items = items.map((item) => (item.id === id ? updated : item));
        return json({ item: updated });
      }
    }

    return json({});
  });

  return { fetchMock, calls, getItems: () => items };
}

describe("ProductsPage responsive index toolbar", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("renders a single-row container-query toolbar with compact sort dropdown button and icon-only + link", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ products: MOCK_PRODUCTS }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    renderProductsPage("/?status=in_stock");

    await waitFor(() => expect(screen.getByTestId("products-table")).toBeInTheDocument());

    const toolbar = screen.getByTestId("products-toolbar");
    expect(toolbar).toHaveClass("@container");

    const row = screen.getByTestId("products-toolbar-row");
    expect(row).toHaveClass("flex-nowrap");

    // Both toolbar sort controls are wrapped in a mobile-only container hidden on desktop (md:hidden)
    const mobileSortWrapper = screen.getByTestId("products-mobile-sort");
    expect(mobileSortWrapper).toHaveClass("contents", "md:hidden");

    // Full sort select is hidden below @[540px] and shown at @[540px]: (only on mobile)
    const fullSelect = screen.getByRole("combobox", { name: "Sort products" }) as HTMLSelectElement;
    expect(mobileSortWrapper).toContainElement(fullSelect);
    expect(fullSelect).toHaveClass("hidden", "@[540px]:block");
    expect(fullSelect.value).toBe("name");
    expect(Array.from(fullSelect.options).map((o) => o.value)).toEqual([
      "name",
      "category",
      "location",
      "stock",
      "due_date",
      "shopping_list",
    ]);
    expect(Array.from(fullSelect.options).map((o) => o.text)).toEqual([
      "Sort: Name",
      "Sort: Category",
      "Sort: Location",
      "Sort: Stock Count",
      "Sort: Soonest Due",
      "Sort: Shopping List",
    ]);

    // Compact sort button is shown below @[540px] and opens an accessible listbox in table column order
    const sortButton = screen.getByRole("button", { name: "Sort products" });
    expect(mobileSortWrapper).toContainElement(sortButton);
    expect(sortButton.parentElement).toHaveClass("@[540px]:hidden");
    expect(sortButton).toHaveAttribute("aria-expanded", "false");

    // New Product link collapses its text label below @[540px]
    const newLink = screen.getByRole("link", { name: "New Product" });
    expect(newLink).toHaveAttribute("href", "/products/new");
    const newLabel = screen.getByText("New Product");
    expect(newLabel).toHaveClass("hidden", "@[540px]:inline");

    // Open compact sort dropdown, verify option order and active selection, and switch to Soonest Due
    fireEvent.click(sortButton);
    expect(sortButton).toHaveAttribute("aria-expanded", "true");
    const listbox = screen.getByRole("listbox", { name: "Sort options" });
    expect(listbox).toBeInTheDocument();
    expect(within(listbox).getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Name",
      "Category",
      "Location",
      "Stock Count",
      "Soonest Due",
      "Shopping List",
    ]);
    expect(screen.getByRole("option", { name: "Name" })).toHaveAttribute("aria-selected", "true");

    fireEvent.click(screen.getByRole("option", { name: "Soonest Due" }));
    expect(screen.queryByRole("listbox", { name: "Sort options" })).not.toBeInTheDocument();
    expect(fullSelect.value).toBe("due_date");

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/products?status=in_stock&sort=due_date",
        expect.anything()
      )
    );

    // Pressing Escape closes the sort menu without changing sort
    fireEvent.click(sortButton);
    expect(screen.getByRole("listbox", { name: "Sort options" })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("listbox", { name: "Sort options" })).not.toBeInTheDocument();
    expect(fullSelect.value).toBe("due_date");

    // Clicking outside closes the sort menu
    fireEvent.click(sortButton);
    expect(screen.getByRole("listbox", { name: "Sort options" })).toBeInTheDocument();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("listbox", { name: "Sort options" })).not.toBeInTheDocument();
  });

  it("renders Clear Filters without adding space-y layout shift on the toolbar container", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ products: MOCK_PRODUCTS }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    renderProductsPage("/?status=in_stock&category_id=1");

    await waitFor(() => expect(screen.getByTestId("products-table")).toBeInTheDocument());

    const toolbar = screen.getByTestId("products-toolbar");
    expect(toolbar).toHaveClass("@container");
    expect(toolbar).not.toHaveClass("space-y-2");

    const row = screen.getByTestId("products-toolbar-row");
    const clearButtons = screen.getAllByRole("button", { name: /Clear Filters/i });
    expect(clearButtons).toHaveLength(2);

    const [inlineClear, wrappedClear] = clearButtons;
    expect(row).toContainElement(inlineClear);
    expect(inlineClear).toHaveClass("hidden", "@[640px]:flex");

    expect(row).not.toContainElement(wrappedClear);
    expect(wrappedClear.parentElement).toHaveClass("mt-2", "flex", "@[640px]:hidden");
  });
});

describe("ProductsPage desktop table view, sorting, and bulk deletion", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("renders a desktop table (hidden md:block) with columns and badges and a mobile card list (md:hidden) with top-right selection checkboxes", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ products: RICH_MOCK_PRODUCTS }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    renderProductsPage("/?status=all");

    const tableContainer = await screen.findByTestId("products-table");
    const cardContainer = screen.getByTestId("products-card-list");

    expect(tableContainer).toHaveClass("hidden", "md:block");
    expect(cardContainer).toHaveClass("md:hidden");
    expect(within(cardContainer).getAllByRole("checkbox")).toHaveLength(3);
    const milkCardCheckbox = within(cardContainer).getByRole("checkbox", { name: "Select Milk" });
    expect(milkCardCheckbox).not.toBeChecked();
    expect(within(cardContainer).getByText("2 in stock")).toBeInTheDocument();

    // Tapping a mobile card checkbox selects without navigating
    fireEvent.click(milkCardCheckbox);
    expect(milkCardCheckbox).toBeChecked();
    expect(screen.queryByTestId("product-detail-route")).not.toBeInTheDocument();

    const table = within(tableContainer).getByRole("table");
    const rows = within(table).getAllByRole("row");
    // 1 header row + 3 product rows
    expect(rows).toHaveLength(4);

    // Row 1: Milk (Overdue + Need 3)
    const milkRow = rows[1];
    expect(within(milkRow).getByRole("checkbox", { name: "Select Milk" })).toBeChecked();
    expect(within(milkRow).getByRole("link", { name: "Milk" })).toHaveAttribute("href", "/products/1");
    expect(within(milkRow).getByText("Dairy")).toBeInTheDocument();
    expect(within(milkRow).getByText("Fridge")).toBeInTheDocument();
    expect(within(milkRow).getByText("2")).toBeInTheDocument();
    expect(within(milkRow).getByText("Overdue (2026-11-20)")).toBeInTheDocument();
    expect(within(milkRow).getByText("Need 3")).toBeInTheDocument();

    // Row 2: Yogurt (Due Soon, not on shopping list)
    const yogurtRow = rows[2];
    expect(within(yogurtRow).getByText("Due 2026-11-27")).toBeInTheDocument();
    expect(within(yogurtRow).getByText("—")).toBeInTheDocument();

    // Row 3: Rice (No location -> —, plain due date, Shopping List)
    const riceRow = rows[3];
    expect(within(riceRow).getByText("—")).toBeInTheDocument();
    expect(within(riceRow).getByText("2027-01-15")).toBeInTheDocument();
    expect(within(riceRow).getByText("Shopping List")).toBeInTheDocument();

    // Tapping non-interactive area of mobile card navigates to /products/:id
    fireEvent.click(within(cardContainer).getAllByText(/Dairy/)[0]);
    expect(await screen.findByTestId("product-detail-route")).toBeInTheDocument();
  });

  it("navigates to product detail when clicking a table row, but not when clicking a checkbox", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ products: RICH_MOCK_PRODUCTS }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    renderProductsPage("/?status=in_stock");

    const tableContainer = await screen.findByTestId("products-table");
    const checkbox = within(tableContainer).getByRole("checkbox", { name: "Select Milk" });

    // Clicking the checkbox toggles selection without navigating
    fireEvent.click(checkbox);
    expect(checkbox).toBeChecked();
    expect(screen.queryByTestId("product-detail-route")).not.toBeInTheDocument();

    // Clicking a non-interactive cell in the row navigates to /products/:id
    fireEvent.click(within(tableContainer).getByText("Fridge"));
    expect(await screen.findByTestId("product-detail-route")).toBeInTheDocument();
  });

  it("updates sort order and aria-sort when clicking any desktop table column header", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ products: RICH_MOCK_PRODUCTS }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    renderProductsPage("/?status=in_stock");

    const tableContainer = await screen.findByTestId("products-table");
    const fullSelect = screen.getByRole("combobox", { name: "Sort products" }) as HTMLSelectElement;

    const columnCases: Array<{ header: string; sortKey: string; ariaSort: "ascending" | "descending" }> = [
      { header: "Category", sortKey: "category", ariaSort: "ascending" },
      { header: "Location", sortKey: "location", ariaSort: "ascending" },
      { header: "Stock", sortKey: "stock", ariaSort: "descending" },
      { header: "Next Due", sortKey: "due_date", ariaSort: "ascending" },
      { header: "Shopping List", sortKey: "shopping_list", ariaSort: "descending" },
      { header: "Product", sortKey: "name", ariaSort: "ascending" },
    ];

    expect(within(tableContainer).getByRole("button", { name: "Product" }).closest("th")).toHaveAttribute(
      "aria-sort",
      "ascending"
    );
    expect(within(tableContainer).getByRole("button", { name: "Category" }).closest("th")).not.toHaveAttribute(
      "aria-sort"
    );

    for (const { header, sortKey, ariaSort } of columnCases) {
      const currentTable = await screen.findByTestId("products-table");
      fireEvent.click(within(currentTable).getByRole("button", { name: header }));
      expect(fullSelect.value).toBe(sortKey);
      await waitFor(() =>
        expect(fetchMock).toHaveBeenCalledWith(`/api/products?status=in_stock&sort=${sortKey}`, expect.anything())
      );
      const updatedTable = await screen.findByTestId("products-table");
      expect(within(updatedTable).getByRole("button", { name: header }).closest("th")).toHaveAttribute(
        "aria-sort",
        ariaSort
      );
      for (const other of columnCases) {
        if (other.header !== header) {
          expect(within(updatedTable).getByRole("button", { name: other.header }).closest("th")).not.toHaveAttribute(
            "aria-sort"
          );
        }
      }
    }
  });

  it("applies light- and dark-mode hover contrast classes to all desktop table column headers", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ products: RICH_MOCK_PRODUCTS }), { status: 200 }))
    );

    renderProductsPage("/?status=in_stock");

    const tableContainer = await screen.findByTestId("products-table");
    const headers = ["Product", "Category", "Location", "Stock", "Next Due", "Shopping List"];

    for (const header of headers) {
      const button = within(tableContainer).getByRole("button", { name: header });
      const classes = button.className.split(/\s+/);
      expect(classes).toContain("hover:text-slate-900");
      expect(classes).toContain("dark:hover:text-white");
      expect(classes).not.toContain("hover:text-white");
    }
  });

  it("supports desktop bulk selection, confirmation cancellation, bulk deletion, and filter selection reset", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === "DELETE") {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url.startsWith("/api/products")) {
        return new Response(JSON.stringify({ products: RICH_MOCK_PRODUCTS }), { status: 200 });
      }
      return new Response("{}", { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const confirmSpy = vi.spyOn(window, "confirm");

    renderProductsPage("/?status=in_stock");

    const tableContainer = await screen.findByTestId("products-table");
    expect(screen.queryByTestId("products-bulk-bar")).not.toBeInTheDocument();

    // Select all via header checkbox
    const selectAll = within(tableContainer).getByRole("checkbox", { name: "Select all products" });
    fireEvent.click(selectAll);

    const bulkBar = screen.getByTestId("products-bulk-bar");
    expect(bulkBar).toHaveClass("sticky", "bottom-4", "z-20", "hidden", "lg:flex");
    expect(within(bulkBar).getByText("3 selected:")).toBeInTheDocument();

    // Canceling confirmation makes no DELETE requests
    confirmSpy.mockReturnValueOnce(false);
    fireEvent.click(within(bulkBar).getByRole("button", { name: "More" }));
    fireEvent.click(within(bulkBar).getByRole("menuitem", { name: "Delete Product" }));
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "DELETE")).toHaveLength(0);

    // Uncheck one product, then confirm deletion of remaining 2
    fireEvent.click(within(tableContainer).getByRole("checkbox", { name: "Select Rice" }));
    expect(within(bulkBar).getByText("2 selected:")).toBeInTheDocument();

    confirmSpy.mockReturnValueOnce(true);
    fireEvent.click(within(bulkBar).getByRole("button", { name: "More" }));
    fireEvent.click(within(bulkBar).getByRole("menuitem", { name: "Delete Product" }));

    await waitFor(() => {
      const deleteUrls = fetchMock.mock.calls
        .filter(([, init]) => init?.method === "DELETE")
        .map(([url]) => String(url))
        .sort();
      expect(deleteUrls).toEqual(["/api/products/1", "/api/products/2"]);
    });

    await waitFor(() => expect(screen.queryByTestId("products-bulk-bar")).not.toBeInTheDocument());

    // Select a product again, then change the filter input -> selection clears
    fireEvent.click(within(tableContainer).getByRole("checkbox", { name: "Select Milk" }));
    expect(screen.getByTestId("products-bulk-bar")).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText("Filter products..."), { target: { value: "Yogurt" } });
    await waitFor(() => expect(screen.queryByTestId("products-bulk-bar")).not.toBeInTheDocument());
  });

  it("shows Merge bulk action only when 2+ products are selected and merges via destination modal", async () => {
    let failNextMerge = false;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/products/merge" && init?.method === "POST") {
        if (failNextMerge) {
          failNextMerge = false;
          return new Response(JSON.stringify({ error: "source product not found" }), { status: 404 });
        }
        return new Response(JSON.stringify({ product: RICH_MOCK_PRODUCTS[1], merged_count: 1 }), { status: 200 });
      }
      if (url.startsWith("/api/products")) {
        return new Response(JSON.stringify({ products: RICH_MOCK_PRODUCTS }), { status: 200 });
      }
      return new Response("{}", { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderProductsPage("/?status=in_stock");

    const tableContainer = await screen.findByTestId("products-table");

    // Selecting 1 product shows Delete Product in More, NOT Merge
    fireEvent.click(within(tableContainer).getByRole("checkbox", { name: "Select Milk" }));
    const bulkBar = screen.getByTestId("products-bulk-bar");
    fireEvent.click(within(bulkBar).getByRole("button", { name: "More" }));
    expect(within(bulkBar).getByRole("menuitem", { name: "Delete Product" })).toBeInTheDocument();
    expect(within(bulkBar).queryByRole("menuitem", { name: "Merge" })).not.toBeInTheDocument();
    fireEvent.click(within(bulkBar).getByRole("button", { name: "More" }));

    // Selecting a 2nd product reveals Merge in More
    fireEvent.click(within(tableContainer).getByRole("checkbox", { name: "Select Yogurt" }));
    fireEvent.click(within(bulkBar).getByRole("button", { name: "More" }));
    const mergeBtn = within(bulkBar).getByRole("menuitem", { name: "Merge" });
    expect(mergeBtn).toBeInTheDocument();

    // Opening modal lists selected products and dismisses on backdrop click
    fireEvent.click(mergeBtn);
    const dialog = screen.getByRole("dialog", { name: "Merge Products" });
    expect(within(dialog).getByRole("radio", { name: /Milk/ })).toBeChecked();
    expect(within(dialog).getByRole("radio", { name: /Yogurt/ })).not.toBeChecked();
    expect(within(dialog).queryByRole("radio", { name: /Rice/ })).not.toBeInTheDocument();

    fireEvent.mouseDown(dialog);
    fireEvent.click(dialog);
    expect(screen.queryByRole("dialog", { name: "Merge Products" })).not.toBeInTheDocument();

    // Reopen and dismiss via Escape
    fireEvent.click(within(bulkBar).getByRole("button", { name: "More" }));
    fireEvent.click(within(bulkBar).getByRole("menuitem", { name: "Merge" }));
    expect(screen.getByRole("dialog", { name: "Merge Products" })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Merge Products" })).not.toBeInTheDocument();

    // Reopen, choose Yogurt as destination, test API error keeps modal & selection open
    fireEvent.click(within(bulkBar).getByRole("button", { name: "More" }));
    fireEvent.click(within(bulkBar).getByRole("menuitem", { name: "Merge" }));
    const openDialog = screen.getByRole("dialog", { name: "Merge Products" });
    fireEvent.click(within(openDialog).getByRole("radio", { name: /Yogurt/ }));

    failNextMerge = true;
    fireEvent.click(within(openDialog).getByRole("button", { name: "Confirm Merge" }));
    await waitFor(() => expect(within(openDialog).getByRole("alert")).toHaveTextContent("source product not found"));
    expect(screen.getByTestId("products-bulk-bar")).toBeInTheDocument();

    // Retry succeeds: posts target_product_id=2, source_product_ids=[1], closes modal, clears selection, refreshes
    const listCallsBefore = fetchMock.mock.calls.filter(([u]) => String(u).startsWith("/api/products?")).length;
    fireEvent.click(within(openDialog).getByRole("button", { name: "Confirm Merge" }));

    await waitFor(() => {
      const mergeCalls = fetchMock.mock.calls.filter(([u, init]) => String(u) === "/api/products/merge" && init?.method === "POST");
      expect(mergeCalls).toHaveLength(2);
      expect(JSON.parse(String(mergeCalls[1][1]?.body))).toEqual({
        target_product_id: 2,
        source_product_ids: [1],
      });
    });

    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Merge Products" })).not.toBeInTheDocument());
    await waitFor(() => expect(screen.queryByTestId("products-bulk-bar")).not.toBeInTheDocument());
    await waitFor(() => {
      const listCallsAfter = fetchMock.mock.calls.filter(([u]) => String(u).startsWith("/api/products?")).length;
      expect(listCallsAfter).toBeGreaterThan(listCallsBefore);
    });
  });

  it("supports bulk Reclassify when LLM is enabled with editable review, exclusions, live merge preview, and apply", async () => {
    const sampleProducts = [
      {
        id: 1,
        name: "Meat, Chicken, Breast",
        category_id: 1,
        category_name: "Meat & Seafood",
        default_location_id: 1,
        default_location_name: "Fridge",
        in_stock_count: 1,
        next_due_on_date: null,
        next_location_name: "Fridge",
        on_shopping_list: false,
        low_stock: false,
        low_stock_amount: null,
        due_soon: false,
        overdue: false,
      },
      {
        id: 2,
        name: "Chicken, Breast",
        category_id: 1,
        category_name: "Meat & Seafood",
        default_location_id: 1,
        default_location_name: "Fridge",
        in_stock_count: 3,
        next_due_on_date: null,
        next_location_name: "Fridge",
        on_shopping_list: false,
        low_stock: false,
        low_stock_amount: null,
        due_soon: false,
        overdue: false,
      },
      {
        id: 3,
        name: "Apple, Gala",
        category_id: 2,
        category_name: "Produce",
        default_location_id: 1,
        default_location_name: "Fridge",
        in_stock_count: 2,
        next_due_on_date: null,
        next_location_name: "Fridge",
        on_shopping_list: false,
        low_stock: false,
        low_stock_amount: null,
        due_soon: false,
        overdue: false,
      },
      {
        id: 4,
        name: "Rice, Basmati",
        category_id: 3,
        category_name: "Pantry",
        default_location_id: 2,
        default_location_name: "Pantry",
        in_stock_count: 1,
        next_due_on_date: null,
        next_location_name: "Pantry",
        on_shopping_list: false,
        low_stock: false,
        low_stock_amount: null,
        due_soon: false,
        overdue: false,
      },
    ];

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/auth/status") {
        return new Response(
          JSON.stringify({ initialized: true, oidc_enabled: false, oidc_force: false, llm_enabled: true, user: { id: 1, email: "a@b.c", role: "admin" } }),
          { status: 200 }
        );
      }
      if (url.startsWith("/api/products?")) {
        return new Response(JSON.stringify({ products: sampleProducts }), { status: 200 });
      }
      if (url === "/api/products/reclassify/suggest" && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            suggestions: [
              { product_id: 1, current_name: "Meat, Chicken, Breast", suggested_name: "Chicken, Breast" },
              { product_id: 3, current_name: "Apple, Gala", suggested_name: "Apples, Gala" },
              { product_id: 4, current_name: "Rice, Basmati", suggested_name: "Rice, Basmati" },
            ],
          }),
          { status: 200 }
        );
      }
      if (url === "/api/products/reclassify/apply" && init?.method === "POST") {
        return new Response(JSON.stringify({ renamed: 1, merged: 1 }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/"]}>
          <Routes>
            <Route path="/" element={<ProductsPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const tableContainer = await screen.findByTestId("products-table");
    fireEvent.click(within(tableContainer).getByRole("checkbox", { name: "Select Meat, Chicken, Breast" }));
    fireEvent.click(within(tableContainer).getByRole("checkbox", { name: "Select Apple, Gala" }));
    fireEvent.click(within(tableContainer).getByRole("checkbox", { name: "Select Rice, Basmati" }));

    const bulkBar = screen.getByTestId("products-bulk-bar");
    fireEvent.click(within(bulkBar).getByRole("button", { name: "More" }));
    const reclassifyBtn = await within(bulkBar).findByRole("menuitem", { name: "Reclassify" });
    fireEvent.click(reclassifyBtn);

    const dialog = screen.getByRole("dialog", { name: "Reclassify Products" });
    await waitFor(() =>
      expect(within(dialog).getByLabelText("New name for Meat, Chicken, Breast")).toHaveValue("Chicken, Breast")
    );

    // Unchanged row ("Rice, Basmati") defaults to unchecked
    expect(within(dialog).getByRole("checkbox", { name: "Include Rice, Basmati" })).not.toBeChecked();
    expect(within(dialog).getByRole("checkbox", { name: "Include Meat, Chicken, Breast" })).toBeChecked();
    expect(within(dialog).getByRole("checkbox", { name: "Include Apple, Gala" })).toBeChecked();

    // Live preview shows merge into unselected existing "Chicken, Breast" and rename for "Apple, Gala"
    expect(within(dialog).getByText("Merge into existing: Chicken, Breast")).toBeInTheDocument();
    expect(within(dialog).getByText("Rename")).toBeInTheDocument();

    // Tweak "Apple, Gala" name
    fireEvent.change(within(dialog).getByLabelText("New name for Apple, Gala"), {
      target: { value: "Apples, Gala, Organic" },
    });

    // Apply sends only included rows with tweaked names
    fireEvent.click(within(dialog).getByRole("button", { name: "Apply Changes" }));
    await waitFor(() => {
      const applyCalls = fetchMock.mock.calls.filter(
        ([u, init]) => String(u) === "/api/products/reclassify/apply" && init?.method === "POST"
      );
      expect(applyCalls).toHaveLength(1);
      expect(JSON.parse(String(applyCalls[0][1]?.body))).toEqual({
        items: [
          { product_id: 1, new_name: "Chicken, Breast" },
          { product_id: 3, new_name: "Apples, Gala, Organic" },
        ],
      });
    });

    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Reclassify Products" })).not.toBeInTheDocument());
    await waitFor(() => expect(screen.queryByTestId("products-bulk-bar")).not.toBeInTheDocument());
  });

  it("renders the Get Started onboarding card on a truly empty catalog, loads starter setup, triggers Scan / Action, and shows conditional HTTPS warning", async () => {
    let categories: Array<{ id: number; name: string; parent_id: number | null; hierarchy_name: string }> = [];
    let locations: Array<{ id: number; name: string; parent_id: number | null; is_freezer: boolean; hierarchy_name: string }> = [];
    const starterPayloads: unknown[] = [];
    const openScanner = vi.fn();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({ initialized: true, oidc_enabled: false, oidc_force: false, llm_enabled: false, user: { id: 1, email: "a@b.c", role: "admin" } }),
            { status: 200 }
          );
        }
        if (url.startsWith("/api/products?")) {
          return new Response(
            JSON.stringify({ products: [], status_counts: { in_stock: 0, shopping_list: 0, due_soon: 0, overdue: 0, all: 0 } }),
            { status: 200 }
          );
        }
        if (url === "/api/categories") {
          return new Response(JSON.stringify({ categories }), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations }), { status: 200 });
        }
        if (url === "/api/onboarding/starter-taxonomy" && init?.method === "POST") {
          starterPayloads.push(JSON.parse(String(init.body)));
          categories = [{ id: 1, name: "Groceries", parent_id: null, hierarchy_name: "Groceries" }];
          locations = [{ id: 1, name: "Kitchen", parent_id: null, is_freezer: false, hierarchy_name: "Kitchen" }];
          return new Response(
            JSON.stringify({ categories_created: 1, locations_created: 1, categories, locations }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    const originalSecureContext = Object.getOwnPropertyDescriptor(window, "isSecureContext");
    Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { unmount } = render(
      <QueryClientProvider client={qc}>
        <ScannerControlContext.Provider value={{ openScanner }}>
          <MemoryRouter initialEntries={["/"]}>
            <ProductsPage />
          </MemoryRouter>
        </ScannerControlContext.Provider>
      </QueryClientProvider>
    );

    const card = await screen.findByTestId("onboarding-card");
    expect(card).toHaveTextContent("Welcome to itemized");
    expect(screen.queryByTestId("onboarding-https-warning")).not.toBeInTheDocument();

    // Load Starter Setup button calls starter-taxonomy and switches step 1 to completed
    fireEvent.click(screen.getByRole("button", { name: /Load Starter Setup/i }));
    await waitFor(() => expect(starterPayloads).toEqual([{ categories: true, locations: true }]));
    await waitFor(() => expect(screen.getByLabelText("Completed")).toBeInTheDocument());

    // Scan / Action button opens scanner in purchase mode
    fireEvent.click(within(card).getByRole("button", { name: /Scan \/ Action/i }));
    expect(openScanner).toHaveBeenCalledWith("purchase");
    unmount();

    // Insecure non-localhost context shows HTTPS warning
    Object.defineProperty(window, "isSecureContext", { value: false, configurable: true });
    const originalLocation = window.location;
    Object.defineProperty(window, "location", {
      value: { ...originalLocation, hostname: "192.168.1.50" },
      configurable: true,
    });

    const qc2 = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc2}>
        <ScannerControlContext.Provider value={{ openScanner }}>
          <MemoryRouter initialEntries={["/"]}>
            <ProductsPage />
          </MemoryRouter>
        </ScannerControlContext.Provider>
      </QueryClientProvider>
    );

    expect(await screen.findByTestId("onboarding-https-warning")).toBeInTheDocument();

    Object.defineProperty(window, "location", { value: originalLocation, configurable: true });
    if (originalSecureContext) {
      Object.defineProperty(window, "isSecureContext", originalSecureContext);
    }
  });

  it("invalidates product, list, search, and location caches on bulk delete", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({ initialized: true, oidc_enabled: false, oidc_force: false, llm_enabled: false, user: { id: 1, email: "a@b.c", role: "admin" } }),
            { status: 200 }
          );
        }
        if (url === "/api/products/1" && init?.method === "DELETE") {
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (url.startsWith("/api/products?")) {
          return new Response(JSON.stringify({ products: RICH_MOCK_PRODUCTS }), { status: 200 });
        }
        return new Response(JSON.stringify({ categories: [], locations: [] }), { status: 200 });
      })
    );
    vi.spyOn(window, "confirm").mockReturnValue(true);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 15_000 } } });
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");

    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/?status=in_stock"]}>
          <Routes>
            <Route path="/" element={<ProductsPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const table = await screen.findByTestId("products-table");
    fireEvent.click(within(table).getByLabelText("Select Milk"));
    const bulkBar = screen.getByTestId("products-bulk-bar");
    fireEvent.click(within(bulkBar).getByRole("button", { name: "More" }));
    fireEvent.click(within(bulkBar).getByRole("menuitem", { name: "Delete Product" }));

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["products"] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["product"] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["quick-search"] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["location"] });
    });
  });

  it("supports quick -1 consume with Undo toast on in-stock products and hides buttons when quick_actions_enabled is false", async () => {
    let quickActionsEnabled = true;
    const consumeCalls: string[] = [];
    const undoCalls: Array<{ url: string; body: unknown }> = [];

    const products = [
      {
        id: 1,
        name: "Milk, Whole",
        category_id: 1,
        category_name: "Dairy",
        default_location_id: 1,
        default_location_name: "Fridge",
        in_stock_count: 2,
        next_due_on_date: "2026-12-05",
        next_location_name: "Fridge",
        on_shopping_list: false,
        low_stock: false,
        low_stock_amount: null,
        due_soon: false,
        overdue: false,
      },
      {
        id: 2,
        name: "Eggs, Large",
        category_id: 1,
        category_name: "Dairy",
        default_location_id: 1,
        default_location_name: "Fridge",
        in_stock_count: 0,
        next_due_on_date: null,
        next_location_name: "",
        on_shopping_list: true,
        low_stock: true,
        low_stock_amount: 1,
        due_soon: false,
        overdue: false,
      },
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({
              initialized: true,
              oidc_enabled: false,
              oidc_force: false,
              llm_enabled: false,
              user: { id: 1, email: "a@b.c", role: "member", quick_actions_enabled: quickActionsEnabled },
            }),
            { status: 200 }
          );
        }
        if (url.startsWith("/api/products?")) {
          return new Response(
            JSON.stringify({ products, status_counts: { in_stock: 1, shopping_list: 1, due_soon: 0, overdue: 0, all: 2 } }),
            { status: 200 }
          );
        }
        if (url === "/api/products/1/consume-next" && init?.method === "POST") {
          consumeCalls.push(url);
          return new Response(
            JSON.stringify({
              item: { id: 55, product_id: 1, product_name: "Milk, Whole", location_name: "Fridge", consumed_on_date: "2026-11-28" },
              previous: { id: 55, product_id: 1, product_name: "Milk, Whole", location_name: "Fridge", consumed_on_date: null },
            }),
            { status: 200 }
          );
        }
        if (url === "/api/items/55" && init?.method === "PATCH") {
          undoCalls.push({ url, body: JSON.parse(String(init.body)) });
          return new Response(JSON.stringify({ item: { id: 55, consumed_on_date: null } }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { unmount } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/?status=all"]}>
          <Routes>
            <Route path="/" element={<ProductsPage />} />
            <Route path="/products/:id" element={<div>Product Detail</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    // Quick consume buttons shown for in-stock Milk (card + table), not for out-of-stock Eggs
    const milkConsumeBtns = await screen.findAllByRole("button", { name: "Quick consume Milk, Whole" });
    expect(milkConsumeBtns.length).toBe(2);
    expect(milkConsumeBtns[0]).toHaveTextContent("Consume");
    expect(screen.queryByRole("button", { name: "Quick consume Eggs, Large" })).not.toBeInTheDocument();

    // Clicking -1 consumes without navigating to Product Detail and shows Undo toast
    fireEvent.click(milkConsumeBtns[0]);
    const toast = await screen.findByTestId("quick-consume-toast");
    expect(toast).toHaveTextContent("Consumed 1 Milk, Whole from Fridge");
    expect(consumeCalls).toEqual(["/api/products/1/consume-next"]);
    expect(screen.queryByText("Product Detail")).not.toBeInTheDocument();

    // Clicking Undo restores the item and dismisses the toast
    fireEvent.click(within(toast).getByRole("button", { name: /Undo/i }));
    await waitFor(() => expect(undoCalls).toEqual([{ url: "/api/items/55", body: { consumed_on_date: null } }]));
    await waitFor(() => expect(screen.queryByTestId("quick-consume-toast")).not.toBeInTheDocument());
    unmount();

    // When quick_actions_enabled is false, -1 buttons are hidden
    quickActionsEnabled = false;
    const qc2 = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc2}>
        <MemoryRouter initialEntries={["/?status=all"]}>
          <Routes>
            <Route path="/" element={<ProductsPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    await screen.findByTestId("products-table");
    expect(screen.queryByRole("button", { name: "Quick consume Milk, Whole" })).not.toBeInTheDocument();
  });

  it("preserves originating shopping list, filter, sort order, and scroll position when returning from ProductDetailPage", async () => {
    clearSavedScrollPositions();
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);
      return 0;
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/shopping-list") {
          return new Response(JSON.stringify({ items: SHOPPING_LIST_ITEMS }), { status: 200 });
        }
        if (url.startsWith("/api/products?")) {
          return new Response(JSON.stringify({ products: MOCK_PRODUCTS, status_counts: { all: 1 } }), { status: 200 });
        }
        if (url === "/api/products/1") {
          return new Response(JSON.stringify({ product: MOCK_PRODUCTS[0], variants: [], items: [] }), { status: 200 });
        }
        if (url === "/api/auth/status") {
          return new Response(JSON.stringify({ initialized: true, user: { id: 1, email: "a@b.com", role: "admin" } }), { status: 200 });
        }
        if (url === "/api/categories") {
          return new Response(JSON.stringify({ categories: [] }), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations: [] }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    const LocationReadout = () => {
      const loc = useLocation();
      return <div data-testid="current-location">{loc.pathname + loc.search}</div>;
    };

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/?status=shopping_list&category_id=2"]}>
          <LocationReadout />
          <main id="main-content">
            <Routes>
              <Route path="/" element={<ProductsPage />} />
              <Route path="/products/:id" element={<ProductDetailPage />} />
            </Routes>
          </main>
        </MemoryRouter>
      </QueryClientProvider>
    );

    await screen.findByTestId("products-card-list");

    // Apply text filter and sort order (synced into URL)
    fireEvent.change(screen.getByPlaceholderText("Filter products..."), { target: { value: "bagel" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Sort products" }), { target: { value: "due_date" } });

    const expectedUrl = "/?status=shopping_list&category_id=2&q=bagel&sort=due_date";
    expect(screen.getByTestId("current-location").textContent).toBe(expectedUrl);

    // Simulate scrolling down #main-content before clicking the product card
    const mainEl = document.getElementById("main-content")!;
    mainEl.scrollTop = 420;

    const cardList = await screen.findByTestId("products-card-list");
    fireEvent.click(within(cardList).getByRole("link", { name: /Test/i }));

    await waitFor(() => expect(screen.getByTestId("current-location").textContent).toBe("/products/1"));

    // Reset scrollTop as if user scrolled on detail page
    mainEl.scrollTop = 0;

    const backLink = await screen.findByRole("link", { name: "Back to inventory" });
    fireEvent.click(backLink);

    await waitFor(() => expect(screen.getByTestId("current-location").textContent).toBe(expectedUrl));
    expect((screen.getByPlaceholderText("Filter products...") as HTMLInputElement).value).toBe("bagel");
    expect((screen.getByRole("combobox", { name: "Sort products" }) as HTMLSelectElement).value).toBe("due_date");
    await waitFor(() => expect(mainEl.scrollTop).toBe(420));
  });

  it("shows Start Shopping on Shopping List view and switches to Resume Shopping when an active session exists", async () => {
    let activeSessions: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/shopping/sessions/active") {
          return new Response(JSON.stringify({ sessions: activeSessions }), { status: 200 });
        }
        if (url === "/api/shopping-list") {
          return new Response(JSON.stringify({ items: SHOPPING_LIST_ITEMS }), { status: 200 });
        }
        return new Response(JSON.stringify({ products: RICH_MOCK_PRODUCTS }), { status: 200 });
      })
    );

    const { unmount } = renderProductsPage("/?status=shopping_list");
    const startLink = await screen.findByRole("link", { name: /Start Shopping/i });
    expect(startLink).toHaveAttribute("href", "/shopping");
    unmount();

    activeSessions = [
      { id: 99, store_layout_id: 1, store_layout_name: "Costco", phase: "shopping", cart_count: 1, untransferred_count: 0, created_at: "", updated_at: "" },
    ];
    renderProductsPage("/?status=shopping_list");
    const resumeLink = await screen.findByRole("link", { name: /Resume Shopping/i });
    expect(resumeLink).toHaveAttribute("href", "/shopping/99");
  });

  it("loads the shopping list from the dedicated API and splits active and pending items", async () => {
    const { fetchMock, calls } = createShoppingListFetch();
    vi.stubGlobal("fetch", fetchMock);

    renderProductsPage("/?status=shopping_list");

    const table = await screen.findByTestId("products-table");
    expect(within(table).getByText("Test Bagel")).toBeInTheDocument();
    expect(within(table).getByText("Eggs")).toBeInTheDocument();
    expect(within(table).queryByText("Milk")).not.toBeInTheDocument();

    const eggsRow = within(table).getByText("Eggs").closest("tr");
    expect(eggsRow).not.toBeNull();
    expect(within(eggsRow!).getByText("Low stock")).toBeInTheDocument();
    expect(within(eggsRow!).queryByRole("button", { name: /Remove/i })).not.toBeInTheDocument();
    expect(within(eggsRow!).getByRole("button", { name: "Mark Eggs as bought" })).toBeInTheDocument();

    const bagelRow = within(table).getByText("Test Bagel").closest("tr");
    expect(within(bagelRow!).queryByRole("button", { name: /Remove/i })).not.toBeInTheDocument();
    expect(within(bagelRow!).getByRole("button", { name: "Mark Test Bagel as bought" })).toBeInTheDocument();

    const pending = screen.getByTestId("shopping-pending-section");
    expect(within(pending).getByText("Milk")).toBeInTheDocument();
    expect(within(pending).getByText("Bagels")).toBeInTheDocument();
    expect(within(pending).getByText("Butter")).toBeInTheDocument();
    expect(within(pending).getByText("Still need 2")).toBeInTheDocument();
    expect(within(pending).queryByText("Still need 0")).not.toBeInTheDocument();

    expect(within(table).getByLabelText("Select all products")).toBeInTheDocument();
    expect(calls.some((call) => call.url === "/api/shopping-list")).toBe(true);
    expect(
      calls.some((call) => call.url.startsWith("/api/products?status=shopping_list"))
    ).toBe(false);
    expect(calls.some((call) => call.url === "/api/store-layouts")).toBe(false);
  });

  it("selects shopping list items via checkboxes without mutating and marks bought via inline quick action", async () => {
    const { fetchMock, calls } = createShoppingListFetch();
    vi.stubGlobal("fetch", fetchMock);

    renderProductsPage("/?status=shopping_list");

    const table = await screen.findByTestId("products-table");
    const bagelRow = within(table).getByText("Test Bagel").closest("tr");
    const checkbox = within(bagelRow!).getByRole("checkbox", { name: "Select Test Bagel" });

    // Checking the box selects without calling PUT /api/shopping-list/1
    fireEvent.click(checkbox);
    expect(checkbox).toBeChecked();
    expect(screen.getByTestId("products-bulk-bar")).toBeInTheDocument();
    expect(calls.some((call) => call.url === "/api/shopping-list/1" && call.method === "PUT")).toBe(false);

    // Inline Mark Bought moves item to Ready to put away without duplicating it
    fireEvent.click(within(bagelRow!).getByRole("button", { name: "Mark Test Bagel as bought" }));

    await waitFor(() => {
      expect(
        calls.some(
          (call) =>
            call.url === "/api/shopping-list/1" &&
            call.method === "PUT" &&
            (call.body as { checked?: boolean }).checked === true
        )
      ).toBe(true);
    });
    await waitFor(() =>
      expect(screen.getByTestId("shopping-pending-section")).toHaveTextContent("Test Bagel")
    );
    expect(within(table).queryByText("Test Bagel")).not.toBeInTheDocument();
    expect(screen.getAllByText("Test Bagel")).toHaveLength(1);
    expect(screen.queryByText("Still need 0")).not.toBeInTheDocument();
  });

  it("undoes a manual check-off and removes a pending-only item with a notice", async () => {
    const { fetchMock, calls } = createShoppingListFetch();
    vi.stubGlobal("fetch", fetchMock);

    renderProductsPage("/?status=shopping_list");

    await screen.findByTestId("shopping-pending-section");
    const milkRow = screen.getByTestId("shopping-pending-3");
    fireEvent.click(within(milkRow).getByRole("button", { name: /Undo/i }));

    await waitFor(() => {
      expect(
        calls.some(
          (call) =>
            call.url === "/api/shopping-list/3" &&
            call.method === "PUT" &&
            (call.body as { checked?: boolean }).checked === false
        )
      ).toBe(true);
    });
    await waitFor(() =>
      expect(within(screen.getByTestId("products-table")).getByText("Milk")).toBeInTheDocument()
    );

    const bagelsRow = screen.getByTestId("shopping-pending-4");
    fireEvent.click(within(bagelsRow).getByRole("button", { name: /Undo/i }));

    await waitFor(() =>
      expect(
        screen.getByText("Removed from the list because it is no longer needed.")
      ).toBeInTheDocument()
    );
    expect(screen.queryByTestId("shopping-pending-4")).not.toBeInTheDocument();
  });

  it("saves a corrected pending quantity once instead of per keystroke", async () => {
    const { fetchMock, calls } = createShoppingListFetch();
    vi.stubGlobal("fetch", fetchMock);

    renderProductsPage("/?status=shopping_list");

    const milkRow = await screen.findByTestId("shopping-pending-3");
    const input = within(milkRow).getByLabelText("Pending quantity for Milk");
    fireEvent.change(input, { target: { value: "3" } });
    fireEvent.click(within(milkRow).getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(
        calls.filter(
          (call) =>
            call.url === "/api/shopping-list/3" &&
            call.method === "PUT" &&
            (call.body as { quantity?: number; checked?: boolean }).checked === true &&
            (call.body as { quantity?: number }).quantity === 3
        )
      ).toHaveLength(1);
    });
    await waitFor(() => {
      expect(screen.getByTestId("shopping-pending-3")).toHaveTextContent("Pending 3");
      expect(
        (within(screen.getByTestId("shopping-pending-3")).getByLabelText(
          "Pending quantity for Milk"
        ) as HTMLInputElement).value
      ).toBe("3");
    });
  });

  it("removes manual items via the bulk bar, omits Remove for low-stock-only selections, and reports still-on-list", async () => {
    const { fetchMock, calls } = createShoppingListFetch({ deleteStillOnList: true });
    vi.stubGlobal("fetch", fetchMock);

    renderProductsPage("/?status=shopping_list");

    const table = await screen.findByTestId("products-table");

    // Selecting only low-stock Eggs does not offer Remove from List
    fireEvent.click(within(table).getByRole("checkbox", { name: "Select Eggs" }));
    const bulkBar = screen.getByTestId("products-bulk-bar");
    expect(within(bulkBar).queryByRole("button", { name: "Remove from List" })).not.toBeInTheDocument();

    // Unselect Eggs and select manual Test Bagel -> Remove from List appears and works
    fireEvent.click(within(table).getByRole("checkbox", { name: "Select Eggs" }));
    fireEvent.click(within(table).getByRole("checkbox", { name: "Select Test Bagel" }));
    fireEvent.click(within(screen.getByTestId("products-bulk-bar")).getByRole("button", { name: "Remove from List" }));

    await waitFor(() => {
      expect(
        calls.some(
          (call) => call.url === "/api/shopping-list/1" && call.method === "DELETE"
        )
      ).toBe(true);
    });
    await waitFor(() =>
      expect(
        screen.getByText("Still on the list because stock is below its minimum.")
      ).toBeInTheDocument()
    );
  });

  it("puts an item away with the page-level warning and PDF handling when printers are disabled", async () => {
    const pdfSpy = vi.mocked(openPDFForPrint);
    pdfSpy.mockClear();
    const { fetchMock, calls } = createShoppingListFetch({
      printersEnabled: false,
      putAwayResponse: {
        items: [{ id: 900 }],
        remaining_pending_quantity: 1,
        print_warnings: ["Printer offline"],
        pdf_urls: ["/api/labels/pdf/1"],
      },
    });
    vi.stubGlobal("fetch", fetchMock);

    renderProductsPage("/?status=shopping_list");

    const milkRow = await screen.findByTestId("shopping-pending-3");
    fireEvent.click(within(milkRow).getByRole("button", { name: /Put away/i }));

    const dialog = await screen.findByRole("dialog", { name: "Put away Milk" });
    expect(within(dialog).queryByText("Label Mode")).not.toBeInTheDocument();

    fireEvent.change(within(dialog).getByDisplayValue("2"), { target: { value: "1" } });
    fireEvent.change(
      within(dialog).getByPlaceholderText("e.g., Opened, split into containers"),
      { target: { value: "freezer bag" } }
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Put away" }));

    await waitFor(() => {
      const call = calls.find(
        (candidate) =>
          candidate.url === "/api/shopping-list/3/put-away" && candidate.method === "POST"
      );
      expect(call).toBeDefined();
      expect(call!.body).toEqual(
        expect.objectContaining({
          quantity: 1,
          location_id: 11,
          purchased_on_date: "2026-11-29",
          notes: "freezer bag",
          label_print_mode: "per_item",
        })
      );
    });
    expect(pdfSpy).toHaveBeenCalledWith("/api/labels/pdf/1");
    await waitFor(() => expect(screen.getByText("Printer offline")).toBeInTheDocument());
    expect(screen.getByText("Put away 1 item; 1 still pending.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    const pendingMilk = await screen.findByTestId("shopping-pending-3");
    expect(
      (
        within(pendingMilk).getByLabelText(
          "Pending quantity for Milk"
        ) as HTMLInputElement
      ).value
    ).toBe("1");
  });

  it("refreshes and shows a non-blocking notice on a put-away 409", async () => {
    const { fetchMock, calls } = createShoppingListFetch({ putAwayStatus: 409 });
    vi.stubGlobal("fetch", fetchMock);

    renderProductsPage("/?status=shopping_list");

    const milkRow = await screen.findByTestId("shopping-pending-3");
    fireEvent.click(within(milkRow).getByRole("button", { name: /Put away/i }));
    const dialog = await screen.findByRole("dialog", { name: "Put away Milk" });
    const before = calls.filter(
      (call) => call.url === "/api/shopping-list" && call.method === "GET"
    ).length;

    fireEvent.click(within(dialog).getByRole("button", { name: "Put away" }));

    await waitFor(() =>
      expect(
        screen.getByText(
          "This item was already put away on another device. The list has been refreshed."
        )
      ).toBeInTheDocument()
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => {
      const after = calls.filter(
        (call) => call.url === "/api/shopping-list" && call.method === "GET"
      ).length;
      expect(after).toBeGreaterThan(before);
    });
  });

  it("renders the three distinct shopping-list empty states", async () => {
    const empty = createShoppingListFetch({ items: [] });
    vi.stubGlobal("fetch", empty.fetchMock);
    const emptyRender = renderProductsPage("/?status=shopping_list");
    expect(await screen.findByText("Shopping list is empty.")).toBeInTheDocument();
    expect(screen.queryByTestId("onboarding-card")).not.toBeInTheDocument();
    emptyRender.unmount();

    const filtered = createShoppingListFetch();
    vi.stubGlobal("fetch", filtered.fetchMock);
    const first = renderProductsPage("/?status=shopping_list&q=does-not-exist");
    expect(await screen.findByText("No items match your filters.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() => expect(screen.getByTestId("products-table")).toBeInTheDocument());
    first.unmount();

    const allChecked = createShoppingListFetch({
      items: SHOPPING_LIST_ITEMS.filter((item) => item.checked),
    });
    vi.stubGlobal("fetch", allChecked.fetchMock);
    renderProductsPage("/?status=shopping_list");
    expect(await screen.findByText("Nothing left to buy")).toBeInTheDocument();
    expect(screen.getByTestId("shopping-pending-section")).toBeInTheDocument();
  });

  it("hides inline Mark Bought on Shopping List when quick_actions_enabled is false", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({
              initialized: true,
              oidc_enabled: false,
              oidc_force: false,
              llm_enabled: false,
              user: { id: 1, email: "a@b.c", role: "member", quick_actions_enabled: false },
            }),
            { status: 200 }
          );
        }
        if (url === "/api/shopping-list") {
          return new Response(JSON.stringify({ items: SHOPPING_LIST_ITEMS }), { status: 200 });
        }
        return new Response(JSON.stringify({ categories: [], locations: [], sessions: [] }), { status: 200 });
      })
    );

    renderProductsPage("/?status=shopping_list");
    await screen.findByTestId("products-table");
    expect(screen.queryByRole("button", { name: /Mark .* as bought/i })).not.toBeInTheDocument();
  });

  it("supports bulk Mark Bought on inventory lists with a View toast and on Shopping List", async () => {
    const putCalls: Array<{ url: string; body: unknown }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({
              initialized: true,
              oidc_enabled: false,
              oidc_force: false,
              llm_enabled: false,
              user: { id: 1, email: "a@b.c", role: "member", quick_actions_enabled: true },
            }),
            { status: 200 }
          );
        }
        if (url.startsWith("/api/products?")) {
          return new Response(JSON.stringify({ products: RICH_MOCK_PRODUCTS }), { status: 200 });
        }
        if (url.startsWith("/api/shopping-list/") && init?.method === "PUT") {
          putCalls.push({ url, body: JSON.parse(String(init.body)) });
          return new Response(JSON.stringify({ item: { ...SHOPPING_LIST_ITEMS[0], checked: true } }), { status: 200 });
        }
        return new Response(JSON.stringify({ categories: [], locations: [], items: [], sessions: [] }), { status: 200 });
      })
    );

    renderProductsPage("/?status=in_stock");

    const table = await screen.findByTestId("products-table");
    fireEvent.click(within(table).getByRole("checkbox", { name: "Select Milk" }));
    fireEvent.click(within(table).getByRole("checkbox", { name: "Select Yogurt" }));

    const bulkBar = screen.getByTestId("products-bulk-bar");
    fireEvent.click(within(bulkBar).getByRole("button", { name: "Mark Bought" }));

    await waitFor(() => {
      expect(putCalls).toEqual([
        { url: "/api/shopping-list/1", body: { checked: true } },
        { url: "/api/shopping-list/2", body: { checked: true } },
      ]);
    });

    const toast = await screen.findByTestId("bulk-status-toast");
    expect(toast).toHaveTextContent("Marked 2 items bought — ready to put away");
    expect(within(toast).getByRole("link", { name: "View" })).toHaveAttribute(
      "href",
      "/?status=shopping_list"
    );
    await waitFor(() => expect(screen.queryByTestId("products-bulk-bar")).not.toBeInTheDocument());
  });

  it("supports bulk Consume with multi-item Undo toast and retains failed IDs on partial error", async () => {
    const undoCalls: Array<{ url: string; body: unknown }> = [];
    let failSecond = true;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({
              initialized: true,
              oidc_enabled: false,
              oidc_force: false,
              llm_enabled: false,
              user: { id: 1, email: "a@b.c", role: "member", quick_actions_enabled: true },
            }),
            { status: 200 }
          );
        }
        if (url.startsWith("/api/products?")) {
          return new Response(JSON.stringify({ products: RICH_MOCK_PRODUCTS }), { status: 200 });
        }
        if (url === "/api/products/1/consume-next" && init?.method === "POST") {
          return new Response(
            JSON.stringify({ item: { id: 101, product_id: 1, product_name: "Milk", location_name: "Fridge" } }),
            { status: 200 }
          );
        }
        if (url === "/api/products/2/consume-next" && init?.method === "POST") {
          if (failSecond) {
            return new Response(JSON.stringify({ error: "consume failed" }), { status: 500 });
          }
          return new Response(
            JSON.stringify({ item: { id: 102, product_id: 2, product_name: "Yogurt", location_name: "Fridge" } }),
            { status: 200 }
          );
        }
        if (url.startsWith("/api/items/") && init?.method === "PATCH") {
          undoCalls.push({ url, body: JSON.parse(String(init.body)) });
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response(JSON.stringify({ categories: [], locations: [] }), { status: 200 });
      })
    );

    renderProductsPage("/?status=in_stock");
    const table = await screen.findByTestId("products-table");

    // Partial failure keeps only failed product ID selected and surfaces alert
    fireEvent.click(within(table).getByRole("checkbox", { name: "Select Milk" }));
    fireEvent.click(within(table).getByRole("checkbox", { name: "Select Yogurt" }));
    fireEvent.click(within(screen.getByTestId("products-bulk-bar")).getByRole("button", { name: "Consume" }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("Failed to consume 1 of 2 product(s).");
    });
    expect(within(table).getByRole("checkbox", { name: "Select Milk" })).not.toBeChecked();
    expect(within(table).getByRole("checkbox", { name: "Select Yogurt" })).toBeChecked();

    // Retry with both succeeding and verify batch Undo restores both items
    failSecond = false;
    fireEvent.click(within(table).getByRole("checkbox", { name: "Select Milk" }));
    fireEvent.click(within(screen.getByTestId("products-bulk-bar")).getByRole("button", { name: "Consume" }));

    const toast = await screen.findByTestId("quick-consume-toast");
    expect(toast).toHaveTextContent("Consumed 2 items");
    fireEvent.click(within(toast).getByRole("button", { name: /Undo/i }));

    await waitFor(() => {
      expect(undoCalls).toEqual([
        { url: "/api/items/101", body: { consumed_on_date: null } },
        { url: "/api/items/102", body: { consumed_on_date: null } },
      ]);
    });
  });

  it("supports bulk Add to Shopping List and mixed manual + low-stock Remove from List notice", async () => {
    const addCalls: Array<{ body: unknown }> = [];
    const deleteCalls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({
              initialized: true,
              oidc_enabled: false,
              oidc_force: false,
              llm_enabled: false,
              user: { id: 1, email: "a@b.c", role: "member", quick_actions_enabled: true },
            }),
            { status: 200 }
          );
        }
        if (url.startsWith("/api/products?")) {
          return new Response(JSON.stringify({ products: RICH_MOCK_PRODUCTS }), { status: 200 });
        }
        if (url === "/api/shopping-list" && init?.method === "POST") {
          addCalls.push({ body: JSON.parse(String(init.body)) });
          return new Response(JSON.stringify({ item: SHOPPING_LIST_ITEMS[0], created: false }), { status: 200 });
        }
        if (url === "/api/shopping-list" && (!init?.method || init.method === "GET")) {
          return new Response(JSON.stringify({ items: SHOPPING_LIST_ITEMS }), { status: 200 });
        }
        if (url.startsWith("/api/shopping-list/") && init?.method === "DELETE") {
          deleteCalls.push(url);
          return new Response(JSON.stringify({ ok: true, still_on_list: false, reason: null }), { status: 200 });
        }
        return new Response(JSON.stringify({ categories: [], locations: [], sessions: [] }), { status: 200 });
      })
    );

    // 1. Add to Shopping List from inventory view
    const invRender = renderProductsPage("/?status=in_stock");
    const invTable = await screen.findByTestId("products-table");
    fireEvent.click(within(invTable).getByRole("checkbox", { name: "Select Yogurt" }));
    const bulkBar = screen.getByTestId("products-bulk-bar");
    fireEvent.click(within(bulkBar).getByRole("button", { name: "More" }));
    fireEvent.click(within(bulkBar).getByRole("menuitem", { name: "Add to Shopping List" }));

    await waitFor(() => {
      expect(addCalls).toEqual([{ body: { product_id: 2 } }]);
    });
    expect(await screen.findByTestId("bulk-status-toast")).toHaveTextContent("Added 1 item to Shopping List");
    invRender.unmount();

    // 2. Mixed manual + low-stock Remove from List on Shopping List
    renderProductsPage("/?status=shopping_list");
    const shopTable = await screen.findByTestId("products-table");
    fireEvent.click(within(shopTable).getByRole("checkbox", { name: "Select all products" }));
    fireEvent.click(within(screen.getByTestId("products-bulk-bar")).getByRole("button", { name: "Remove from List" }));

    await waitFor(() => {
      expect(deleteCalls).toEqual(["/api/shopping-list/1"]);
    });
    expect(
      await screen.findByText("Removed 1 manual item; 1 low-stock item stayed on the list.")
    ).toBeInTheDocument();
  });

  it("takes over the mobile bottom dock during selection, promotes Mark Bought when 0 in stock, and restores dock on clear", async () => {
    const outOfStockProducts = [
      { ...RICH_MOCK_PRODUCTS[0], id: 10, name: "Oat Milk", in_stock_count: 0 },
      { ...RICH_MOCK_PRODUCTS[1], id: 11, name: "Butter", in_stock_count: 2 },
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({
              initialized: true,
              oidc_enabled: false,
              oidc_force: false,
              llm_enabled: false,
              user: { id: 1, email: "a@b.c", role: "member", quick_actions_enabled: true },
            }),
            { status: 200 }
          );
        }
        if (url.startsWith("/api/products?")) {
          return new Response(
            JSON.stringify({ products: outOfStockProducts, status_counts: { all: 2 } }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ categories: [], locations: [], sessions: [] }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/?status=all"]}>
          <Layout
            user={{ id: 1, email: "a@b.c", role: "member", created_at: "", updated_at: "" }}
            onLogout={() => {}}
            title="Inventory"
          >
            <Routes>
              <Route path="/" element={<ProductsPage />} />
            </Routes>
          </Layout>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const cardList = await screen.findByTestId("products-card-list");
    const mobileNav = screen.getByRole("navigation", { name: "Mobile navigation" });
    expect(within(mobileNav).getByRole("link", { name: /Inventory/i })).toBeInTheDocument();

    // Selecting out-of-stock Oat Milk takes over dock and promotes Mark Bought
    fireEvent.click(within(cardList).getByRole("checkbox", { name: "Select Oat Milk" }));
    const dock = screen.getByTestId("products-mobile-bulk-dock");
    expect(within(dock).getByText("1 selected")).toBeInTheDocument();
    expect(within(dock).getByRole("button", { name: "Mark Bought" })).toBeInTheDocument();
    expect(within(mobileNav).queryByRole("link", { name: /Inventory/i })).not.toBeInTheDocument();

    // Open More sheet, select all (2 items) -> dock switches primary CTA to Consume
    fireEvent.click(within(dock).getByRole("button", { name: "More bulk actions" }));
    const sheet = screen.getByTestId("bulk-mobile-sheet");
    fireEvent.click(within(sheet).getByRole("button", { name: "Select all (2)" }));
    expect(within(screen.getByTestId("products-mobile-bulk-dock")).getByText("2 selected")).toBeInTheDocument();
    expect(within(screen.getByTestId("products-mobile-bulk-dock")).getByRole("button", { name: "Consume" })).toBeInTheDocument();

    // Escape closes the sheet without clearing selection
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("bulk-mobile-sheet")).not.toBeInTheDocument();
    expect(screen.getByTestId("products-mobile-bulk-dock")).toBeInTheDocument();

    // Clear selection restores the default mobile navigation dock
    fireEvent.click(within(screen.getByTestId("products-mobile-bulk-dock")).getByRole("button", { name: "Clear selection" }));
    expect(screen.queryByTestId("products-mobile-bulk-dock")).not.toBeInTheDocument();
    expect(within(mobileNav).getByRole("link", { name: /Inventory/i })).toBeInTheDocument();
  });
});
