import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ProductsPage } from "./ProductsPage";
import { ProductDetailPage } from "./ProductDetailPage";
import { openPDFForPrint } from "../api";
import { Layout, ScannerControlContext } from "../components/Layout";
import { clearListSelection, clearSavedScrollPositions } from "../scrollRestore";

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
    count_value: null,
    count_unit: null,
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
    clearSavedScrollPositions();
    clearListSelection();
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

    // Both toolbar sort controls are wrapped in a container-scoped block hidden when the table is shown (@[912px]:hidden)
    const mobileSortWrapper = screen.getByTestId("products-mobile-sort");
    expect(mobileSortWrapper).toHaveClass("contents", "@[912px]:hidden");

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
    clearSavedScrollPositions();
    clearListSelection();
  });

  it("renders a desktop table (hidden @[912px]:block) with columns and badges and a single-column card list (@[912px]:hidden) with top-right selection checkboxes", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ products: RICH_MOCK_PRODUCTS }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    renderProductsPage("/?status=all");

    const tableContainer = await screen.findByTestId("products-table");
    const cardContainer = screen.getByTestId("products-card-list");

    expect(tableContainer.parentElement).toHaveClass("@container");
    expect(tableContainer).toHaveClass("hidden", "@[912px]:block");
    expect(cardContainer).toHaveClass("grid-cols-1", "@[912px]:hidden");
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

    renderProductsPage("/?status=in_stock");

    const tableContainer = await screen.findByTestId("products-table");
    expect(screen.queryByTestId("products-bulk-bar")).not.toBeInTheDocument();

    // Select all via header checkbox
    const selectAll = within(tableContainer).getByRole("checkbox", { name: "Select all products" });
    fireEvent.click(selectAll);

    const bulkBar = screen.getByTestId("products-bulk-bar");
    expect(bulkBar).toHaveClass("sticky", "bottom-4", "z-20", "hidden", "nav:flex");
    expect(within(bulkBar).getByText("3 selected:")).toBeInTheDocument();

    // Canceling confirmation makes no DELETE requests
    fireEvent.click(within(bulkBar).getByRole("button", { name: "More" }));
    fireEvent.click(within(bulkBar).getByRole("menuitem", { name: "Delete Product" }));
    const cancelDialog = await screen.findByRole("dialog", { name: "Delete Products" });
    expect(cancelDialog).toHaveTextContent("Delete 3 selected products and all their items?");
    fireEvent.click(within(cancelDialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog", { name: "Delete Products" })).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "DELETE")).toHaveLength(0);

    // Uncheck one product, then confirm deletion of remaining 2
    fireEvent.click(within(tableContainer).getByRole("checkbox", { name: "Select Rice" }));
    expect(within(bulkBar).getByText("2 selected:")).toBeInTheDocument();

    fireEvent.click(within(bulkBar).getByRole("button", { name: "More" }));
    fireEvent.click(within(bulkBar).getByRole("menuitem", { name: "Delete Product" }));
    const confirmDialog = await screen.findByRole("dialog", { name: "Delete Products" });
    expect(confirmDialog).toHaveTextContent("Delete 2 selected products and all their items?");
    expect(within(confirmDialog).getByRole("button", { name: "Delete Products" })).toHaveClass("bg-rose-600");
    fireEvent.click(within(confirmDialog).getByRole("button", { name: "Delete Products" }));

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

  it("renders the Get Started onboarding card on a truly empty catalog, loads starter setup, triggers Scan, and shows conditional HTTPS warning", async () => {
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

    // Scan button opens scanner in purchase mode
    fireEvent.click(within(card).getByRole("button", { name: "Scan" }));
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

  it("shows admin 1-click timezone confirmation and optional AI step, hides AI in demo mode, and omits admin steps for members", async () => {
    const resolvedTz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    const patchPayloads: Array<Record<string, unknown>> = [];
    let timezoneConfigured = "";
    let currentTz = "UTC";
    let llmEnabled = false;
    let receiptEnabled = false;
    let demoMode = false;
    let role: "admin" | "member" = "admin";
    let settingsCalls = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({
              initialized: true,
              oidc_enabled: false,
              oidc_force: false,
              llm_enabled: llmEnabled,
              receipt_scan_enabled: receiptEnabled,
              currency_code: "USD",
              demo_mode: demoMode,
              user: { id: 1, email: "a@b.c", role },
            }),
            { status: 200 }
          );
        }
        if (url.startsWith("/api/products?")) {
          return new Response(
            JSON.stringify({ products: [], status_counts: { in_stock: 0, shopping_list: 0, due_soon: 0, overdue: 0, all: 0 } }),
            { status: 200 }
          );
        }
        if (url === "/api/categories") return new Response(JSON.stringify({ categories: [] }), { status: 200 });
        if (url === "/api/locations") return new Response(JSON.stringify({ locations: [] }), { status: 200 });
        if (url === "/api/settings" && (!init?.method || init.method === "GET")) {
          settingsCalls++;
          return new Response(
            JSON.stringify({
              timezone: currentTz,
              timezone_configured: timezoneConfigured,
              currency_code: "USD",
            }),
            { status: 200 }
          );
        }
        if (url === "/api/settings" && init?.method === "PATCH") {
          const body = JSON.parse(String(init.body));
          patchPayloads.push(body);
          timezoneConfigured = body.timezone;
          currentTz = body.timezone;
          return new Response(
            JSON.stringify({
              timezone: currentTz,
              timezone_configured: timezoneConfigured,
              currency_code: "USD",
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    const renderCard = () => {
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      return render(
        <QueryClientProvider client={qc}>
          <ScannerControlContext.Provider value={{ openScanner: vi.fn() }}>
            <MemoryRouter initialEntries={["/"]}>
              <ProductsPage />
            </MemoryRouter>
          </ScannerControlContext.Provider>
        </QueryClientProvider>
      );
    };

    // 1. Admin outside demo mode sees timezone step and unconfigured AI step
    const { unmount } = renderCard();
    const localeStep = await screen.findByTestId("onboarding-step-locale");
    expect(localeStep).toHaveTextContent("UTC · USD");
    expect(within(localeStep).getByRole("link", { name: "General Settings" })).toHaveAttribute(
      "href",
      "/settings?tab=general"
    );

    const confirmBtn = await within(localeStep).findByRole("button", {
      name: resolvedTz !== "UTC" ? `Use ${resolvedTz}` : "Confirm UTC",
    });
    fireEvent.click(confirmBtn);
    await waitFor(() => expect(patchPayloads).toEqual([{ timezone: resolvedTz }]));
    await waitFor(() => expect(within(localeStep).getByLabelText("Completed")).toBeInTheDocument());

    const aiStep = screen.getByTestId("onboarding-step-ai");
    expect(within(aiStep).getByRole("link", { name: /Set up AI/i })).toHaveAttribute("href", "/settings?tab=ai");
    unmount();

    // 2. When AI is already configured, AI step shows completed state linking to /settings?tab=ai
    llmEnabled = true;
    receiptEnabled = true;
    const r2 = renderCard();
    const aiStepDone = await screen.findByTestId("onboarding-step-ai");
    await waitFor(() => expect(within(aiStepDone).getByLabelText("Completed")).toBeInTheDocument());
    expect(within(aiStepDone).getByRole("link", { name: "AI Settings" })).toHaveAttribute("href", "/settings?tab=ai");
    r2.unmount();

    // 3. Demo mode hides the AI setup step
    demoMode = true;
    const r3 = renderCard();
    await screen.findByTestId("onboarding-step-locale");
    expect(screen.queryByTestId("onboarding-step-ai")).not.toBeInTheDocument();
    r3.unmount();

    // 4. Member user omits both admin-only steps and never calls /api/settings
    demoMode = false;
    role = "member";
    settingsCalls = 0;
    renderCard();
    await screen.findByTestId("onboarding-card");
    expect(screen.queryByTestId("onboarding-step-locale")).not.toBeInTheDocument();
    expect(screen.queryByTestId("onboarding-step-ai")).not.toBeInTheDocument();
    expect(settingsCalls).toBe(0);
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
        if (url.startsWith("/api/products?status=all")) {
          return new Response(
            JSON.stringify({
              products: [
                { ...SHOPPING_LIST_ITEMS[0], manually_added_to_shopping_list: true },
                SHOPPING_LIST_ITEMS[1],
              ],
            }),
            { status: 200 }
          );
        }
        if (url.startsWith("/api/products?")) {
          return new Response(JSON.stringify({ products: RICH_MOCK_PRODUCTS }), { status: 200 });
        }
        return new Response(JSON.stringify({ categories: [], locations: [] }), { status: 200 });
      })
    );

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
    const confirmDialog = await screen.findByRole("dialog", { name: "Delete Product" });
    fireEvent.click(within(confirmDialog).getByRole("button", { name: "Delete Product" }));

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

  it("redirects /?status=shopping_list to /shopping", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ categories: [], locations: [], products: [] }), { status: 200 }))
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/?status=shopping_list"]}>
          <Routes>
            <Route path="/" element={<ProductsPage />} />
            <Route path="/shopping" element={<div data-testid="redirected-shopping">Shopping Workspace</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(await screen.findByTestId("redirected-shopping")).toBeInTheDocument();
  });

  it("supports bulk Add to Cart on inventory lists with a View toast linking to /shopping?tab=cart", async () => {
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
        if (url.startsWith("/api/products?status=all")) {
          return new Response(
            JSON.stringify({
              products: [
                { ...SHOPPING_LIST_ITEMS[0], manually_added_to_shopping_list: true },
                SHOPPING_LIST_ITEMS[1],
              ],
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
    expect(within(bulkBar).getByRole("button", { name: "Consume" }).className).toContain("bg-amber-600");
    expect(within(bulkBar).getByRole("button", { name: "Add to List" }).className).toContain("bg-indigo-600");
    fireEvent.click(within(bulkBar).getByRole("button", { name: "More" }));
    fireEvent.click(within(bulkBar).getByRole("menuitem", { name: "Add to Cart" }));

    await waitFor(() => {
      expect(putCalls).toEqual([
        { url: "/api/shopping-list/1", body: { checked: true } },
        { url: "/api/shopping-list/2", body: { checked: true } },
      ]);
    });

    const toast = await screen.findByTestId("bulk-status-toast");
    expect(toast).toHaveTextContent("Added 2 items to Cart");
    expect(within(toast).getByRole("link", { name: "View" })).toHaveAttribute(
      "href",
      "/shopping?tab=cart"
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
        if (url.startsWith("/api/products?status=all")) {
          return new Response(
            JSON.stringify({
              products: [
                { ...SHOPPING_LIST_ITEMS[0], manually_added_to_shopping_list: true },
                SHOPPING_LIST_ITEMS[1],
              ],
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

  it("marks selected in-stock products spoiled from the bulk More menu", async () => {
    const consumeCalls: Array<{ url: string; body: unknown }> = [];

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
        if (url.endsWith("/consume-next") && init?.method === "POST") {
          consumeCalls.push({ url, body: JSON.parse(String(init.body)) });
          const productId = Number(url.split("/")[3]);
          return new Response(
            JSON.stringify({ item: { id: 200 + productId, product_id: productId, product_name: "Milk, Whole", location_name: "Fridge" } }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ categories: [], locations: [] }), { status: 200 });
      })
    );

    renderProductsPage("/?status=in_stock");
    const table = await screen.findByTestId("products-table");

    fireEvent.click(within(table).getByRole("checkbox", { name: "Select Milk" }));
    const bulkBar = screen.getByTestId("products-bulk-bar");
    fireEvent.click(bulkBar.querySelector('button[aria-haspopup="menu"]')!);
    fireEvent.click(screen.getByRole("menuitem", { name: "Mark Spoiled" }));

    const toast = await screen.findByTestId("quick-consume-toast");
    expect(toast).toHaveTextContent("Marked spoiled: Milk, Whole");
    expect(consumeCalls).toEqual([
      { url: "/api/products/1/consume-next", body: { reason: "spoiled" } },
    ]);

    // Standard row quick-consume remains a plain "used" consume with a clean Undo toast.
    fireEvent.click(within(toast).getByRole("button", { name: /Undo/i }));
    expect(screen.getAllByRole("button", { name: "Quick consume Milk" }).length).toBeGreaterThan(0);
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
        if (url.startsWith("/api/products?status=all")) {
          return new Response(
            JSON.stringify({
              products: [
                { ...SHOPPING_LIST_ITEMS[0], manually_added_to_shopping_list: true },
                SHOPPING_LIST_ITEMS[1],
              ],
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

    // 1. Add to Shopping List from inventory view (promoted directly on the bulk bar)
    const invRender = renderProductsPage("/?status=in_stock");
    const invTable = await screen.findByTestId("products-table");
    fireEvent.click(within(invTable).getByRole("checkbox", { name: "Select Yogurt" }));
    const bulkBar = screen.getByTestId("products-bulk-bar");
    const addToListBtn = within(bulkBar).getByRole("button", { name: "Add to List" });
    expect(addToListBtn.className).toContain("bg-indigo-600");
    fireEvent.click(addToListBtn);

    await waitFor(() => {
      expect(addCalls).toEqual([{ body: { product_id: 2 } }]);
    });
    expect(await screen.findByTestId("bulk-status-toast")).toHaveTextContent("Added 1 item to Shopping List");
    invRender.unmount();

    // 2. Mixed manual + low-stock Remove from List on inventory view
    renderProductsPage("/?status=all");
    const invTable2 = await screen.findByTestId("products-table");
    fireEvent.click(within(invTable2).getByRole("checkbox", { name: "Select all products" }));
    const bulkBar2 = screen.getByTestId("products-bulk-bar");
    fireEvent.click(within(bulkBar2).getByRole("button", { name: "More" }));
    fireEvent.click(within(bulkBar2).getByRole("menuitem", { name: "Remove from List" }));

    await waitFor(() => {
      expect(deleteCalls).toEqual(["/api/shopping-list/1"]);
    });
    expect(await screen.findByTestId("bulk-status-toast")).toHaveTextContent(
      "Removed 1 manual item; 1 low-stock item stayed on the list."
    );
  });

  it("takes over the mobile bottom dock with stacked two-action tiles during selection and restores dock on clear", async () => {
    const outOfStockProducts = [
      { ...RICH_MOCK_PRODUCTS[0], id: 10, name: "Oat Milk", in_stock_count: 0, manually_added_to_shopping_list: false },
      { ...RICH_MOCK_PRODUCTS[1], id: 11, name: "Butter", in_stock_count: 2, manually_added_to_shopping_list: false },
      { ...RICH_MOCK_PRODUCTS[1], id: 12, name: "Cream", in_stock_count: 1, manually_added_to_shopping_list: true },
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
            JSON.stringify({ products: outOfStockProducts, status_counts: { all: 3 } }),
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
    expect(within(mobileNav).getByRole("button", { name: "Scan" })).toBeInTheDocument();
    expect(within(mobileNav).queryByRole("link", { name: /Shopping/i })).not.toBeInTheDocument();

    // Selecting out-of-stock Oat Milk takes over dock with stacked Clear (1) | Add to List (indigo) | Add to Cart (emerald) | More
    fireEvent.click(within(cardList).getByRole("checkbox", { name: "Select Oat Milk" }));
    const dock = screen.getByTestId("products-mobile-bulk-dock");
    expect(dock.className).toContain("grid-cols-[4.5rem_1fr_1fr_4.5rem]");
    expect(within(dock).getByText("Clear (1)")).toBeInTheDocument();
    expect(within(dock).getByRole("button", { name: "Add to List" }).className).toContain("bg-indigo-600");
    expect(within(dock).getByRole("button", { name: "Add to Cart" }).className).toContain("bg-emerald-600");
    expect(within(mobileNav).queryByRole("link", { name: /Shopping/i })).not.toBeInTheDocument();

    // Open More sheet, select all (3 items) -> dock switches primary tiles to Consume (amber) + Add to List (indigo)
    fireEvent.click(within(dock).getByRole("button", { name: "More bulk actions" }));
    const sheet = screen.getByTestId("bulk-mobile-sheet");
    expect(within(sheet).getByRole("button", { name: "Delete Product" })).toBeInTheDocument();
    expect(within(sheet).queryByRole("button", { name: "Add to Cart" })).not.toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole("button", { name: "Select all (3)" }));

    const updatedDock = screen.getByTestId("products-mobile-bulk-dock");
    expect(within(updatedDock).getByText("Clear (3)")).toBeInTheDocument();
    expect(within(updatedDock).getByRole("button", { name: "Consume" }).className).toContain("bg-amber-600");
    expect(within(updatedDock).getByRole("button", { name: "Add to List" }).className).toContain("bg-indigo-600");
    expect(within(screen.getByTestId("bulk-mobile-sheet")).getByRole("button", { name: "Add to Cart" })).toBeInTheDocument();

    // Escape closes the sheet without clearing selection
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("bulk-mobile-sheet")).not.toBeInTheDocument();
    expect(screen.getByTestId("products-mobile-bulk-dock")).toBeInTheDocument();

    // Clear selection restores the default pure-action Scan dock
    fireEvent.click(within(screen.getByTestId("products-mobile-bulk-dock")).getByRole("button", { name: "Clear selection" }));
    expect(screen.queryByTestId("products-mobile-bulk-dock")).not.toBeInTheDocument();
    expect(within(mobileNav).getByRole("button", { name: "Scan" })).toBeInTheDocument();
    expect(within(mobileNav).queryByRole("link", { name: /Shopping/i })).not.toBeInTheDocument();

    // Selecting only an in-stock item already manually on the Shopping List promotes Consume (amber) + Add to Cart (emerald)
    fireEvent.click(within(cardList).getByRole("checkbox", { name: "Select Cream" }));
    const creamDock = screen.getByTestId("products-mobile-bulk-dock");
    expect(within(creamDock).getByRole("button", { name: "Consume" }).className).toContain("bg-amber-600");
    expect(within(creamDock).getByRole("button", { name: "Add to Cart" }).className).toContain("bg-emerald-600");
  });

  it("preserves checked selections across drilling into a product detail view and returning back, and uses a padded mobile checkbox target", async () => {
    let currentProducts = [...RICH_MOCK_PRODUCTS.slice(0, 2)];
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
            JSON.stringify({ products: currentProducts, status_counts: { in_stock: currentProducts.length } }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ categories: [], locations: [] }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const BackTarget = () => {
      const loc = useLocation();
      const from = (loc.state as { from?: string } | null)?.from || "/";
      return (
        <div data-testid="product-detail-route">
          <Link to={from}>Back</Link>
        </div>
      );
    };

    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/?status=in_stock"]}>
          <Routes>
            <Route path="/" element={<ProductsPage />} />
            <Route path="/products/:id" element={<BackTarget />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const cardList = await screen.findByTestId("products-card-list");
    const milkCheckbox = within(cardList).getByRole("checkbox", { name: "Select Milk" });
    const milkLabel = milkCheckbox.closest("label");
    expect(milkLabel).not.toBeNull();
    expect(milkLabel?.className).toContain("-m-2");
    expect(milkLabel?.className).toContain("p-2");

    // Clicking the padded label toggles Milk without navigating
    fireEvent.click(milkLabel!);
    expect(milkCheckbox).toBeChecked();
    expect(screen.queryByTestId("product-detail-route")).not.toBeInTheDocument();

    // Also select Yogurt
    fireEvent.click(within(cardList).getByRole("checkbox", { name: "Select Yogurt" }));
    expect(within(cardList).getByRole("checkbox", { name: "Select Yogurt" })).toBeChecked();

    // Drill into Milk via card link; simulate Milk leaving the visible list (e.g. consumed) before returning
    fireEvent.click(within(cardList).getByRole("link", { name: "Milk" }));
    expect(await screen.findByTestId("product-detail-route")).toBeInTheDocument();

    currentProducts = [RICH_MOCK_PRODUCTS[1]]; // Only Yogurt remains visible
    await qc.invalidateQueries({ queryKey: ["products"] });
    fireEvent.click(screen.getByRole("link", { name: "Back" }));

    const restoredCards = await screen.findByTestId("products-card-list");
    await waitFor(() => {
      expect(within(restoredCards).getByRole("checkbox", { name: "Select Yogurt" })).toBeChecked();
    });
    expect(within(restoredCards).queryByRole("checkbox", { name: "Select Milk" })).not.toBeInTheDocument();
  });

  it("grounds mobile inventory views with segmented status pills and named removable filter chips", async () => {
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
        if (url === "/api/categories") {
          return new Response(
            JSON.stringify({ categories: [{ id: 10, name: "Dairy", hierarchy_name: "Dairy" }] }),
            { status: 200 }
          );
        }
        if (url === "/api/locations") {
          return new Response(
            JSON.stringify({ locations: [{ id: 2, name: "Fridge", hierarchy_name: "Kitchen > Fridge" }] }),
            { status: 200 }
          );
        }
        if (url.startsWith("/api/products?")) {
          return new Response(
            JSON.stringify({
              products: [RICH_MOCK_PRODUCTS[0]],
              status_counts: { in_stock: 4, due_soon: 2, overdue: 1, all: 6 },
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/?status=in_stock&location_id=2"]}>
          <Routes>
            <Route path="/" element={<ProductsPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const statusTabs = await screen.findByTestId("products-mobile-status-tabs");
    expect(statusTabs.parentElement?.className).toContain("@container");
    expect(statusTabs.parentElement?.className).toContain("nav:hidden");
    expect(statusTabs.className).toContain("flex");
    expect(statusTabs.className).not.toContain("grid-cols-4");

    const inStockTab = within(statusTabs).getByRole("tab", { name: /In Stock/i });
    const dueSoonTab = within(statusTabs).getByRole("tab", { name: /Due Soon/i });
    const overdueTab = within(statusTabs).getByRole("tab", { name: /Overdue/i });
    const allTab = within(statusTabs).getByRole("tab", { name: /^All$/i });

    expect(inStockTab).toHaveAttribute("aria-selected", "true");
    for (const tab of [inStockTab, dueSoonTab, overdueTab, allTab]) {
      expect(tab.className).toContain("h-9");
      expect(tab.className).toContain("flex-auto");
      expect(tab.className).toContain("whitespace-nowrap");
      expect(tab.querySelector("span")?.className ?? "").not.toContain("truncate");
    }

    const dueSoonDot = await within(statusTabs).findByTestId("status-pill-dot-due_soon");
    const overdueDot = within(statusTabs).getByTestId("status-pill-dot-overdue");
    expect(dueSoonDot).toHaveAttribute("aria-hidden", "true");
    expect(dueSoonDot.className).toContain("@[420px]:hidden");
    expect(dueSoonDot.className).toContain("bg-amber-500");
    expect(overdueDot).toHaveAttribute("aria-hidden", "true");
    expect(overdueDot.className).toContain("@[420px]:hidden");
    expect(overdueDot.className).toContain("bg-rose-500");

    const dueSoonCount = within(statusTabs).getByTestId("status-pill-count-due_soon");
    const overdueCount = within(statusTabs).getByTestId("status-pill-count-overdue");
    expect(dueSoonCount).toHaveTextContent("2");
    expect(dueSoonCount.className).toContain("hidden");
    expect(dueSoonCount.className).toContain("@[420px]:inline-flex");
    expect(overdueCount).toHaveTextContent("1");
    expect(overdueCount.className).toContain("hidden");
    expect(overdueCount.className).toContain("@[420px]:inline-flex");

    expect(dueSoonTab).toHaveAttribute("title", "Due Soon: 2");
    expect(dueSoonTab).toHaveAccessibleName(/Due Soon.*2/);
    expect(overdueTab).toHaveAttribute("title", "Overdue: 1");
    expect(overdueTab).toHaveAccessibleName(/Overdue.*1/);
    expect(inStockTab).not.toHaveAttribute("title");
    expect(allTab).not.toHaveAttribute("title");
    expect(within(statusTabs).queryByTestId("status-pill-dot-in_stock")).not.toBeInTheDocument();
    expect(within(statusTabs).queryByTestId("status-pill-dot-all")).not.toBeInTheDocument();

    const filterChips = await screen.findByTestId("products-mobile-filter-chips");
    const fridgeChip = within(filterChips).getByRole("button", { name: "Remove Kitchen > Fridge filter" });
    expect(fridgeChip).toHaveTextContent("Kitchen > Fridge");

    // Switching status tab preserves active location filter and highlights Overdue
    fireEvent.click(within(statusTabs).getByRole("tab", { name: /Overdue/i }));
    await waitFor(() => {
      expect(within(statusTabs).getByRole("tab", { name: /Overdue/i })).toHaveAttribute("aria-selected", "true");
    });
    expect(screen.getByTestId("products-mobile-filter-chips")).toBeInTheDocument();

    // Dismissing the named location chip clears it while staying on Overdue
    fireEvent.click(within(screen.getByTestId("products-mobile-filter-chips")).getByRole("button", { name: "Remove Kitchen > Fridge filter" }));
    await waitFor(() => {
      expect(screen.queryByTestId("products-mobile-filter-chips")).not.toBeInTheDocument();
    });
    expect(within(statusTabs).getByRole("tab", { name: /Overdue/i })).toHaveAttribute("aria-selected", "true");
  });

  it("omits mobile status tab dots and count pills when due soon and overdue counts are zero", async () => {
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
        if (url === "/api/categories") {
          return new Response(JSON.stringify({ categories: [] }), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations: [] }), { status: 200 });
        }
        if (url.startsWith("/api/products?")) {
          return new Response(
            JSON.stringify({
              products: [RICH_MOCK_PRODUCTS[0]],
              status_counts: { in_stock: 4, due_soon: 0, overdue: 0, all: 4 },
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/?status=in_stock"]}>
          <Routes>
            <Route path="/" element={<ProductsPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const statusTabs = await screen.findByTestId("products-mobile-status-tabs");
    const dueSoonTab = within(statusTabs).getByRole("tab", { name: "Due Soon" });
    const overdueTab = within(statusTabs).getByRole("tab", { name: "Overdue" });

    expect(dueSoonTab).not.toHaveAttribute("title");
    expect(overdueTab).not.toHaveAttribute("title");
    expect(within(statusTabs).queryByTestId("status-pill-dot-due_soon")).not.toBeInTheDocument();
    expect(within(statusTabs).queryByTestId("status-pill-count-due_soon")).not.toBeInTheDocument();
    expect(within(statusTabs).queryByTestId("status-pill-dot-overdue")).not.toBeInTheDocument();
    expect(within(statusTabs).queryByTestId("status-pill-count-overdue")).not.toBeInTheDocument();
  });
});

describe("ProductsPage bulk Consume All", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function mockConsumeAllFetch(opts?: { failProductIds?: number[] }) {
    const failSet = new Set(opts?.failProductIds ?? []);
    const consumeAllCalls: string[] = [];
    const undoCalls: Array<{ url: string; body: unknown }> = [];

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
        if (url.endsWith("/consume-all") && init?.method === "POST") {
          consumeAllCalls.push(url);
          const productId = Number(url.split("/")[3]);
          if (failSet.has(productId)) {
            return new Response(JSON.stringify({ error: "server error" }), { status: 500 });
          }
          const product = RICH_MOCK_PRODUCTS.find((p) => p.id === productId);
          const count = product?.in_stock_count ?? 1;
          const items = Array.from({ length: count }, (_, idx) => ({
            id: productId * 100 + idx + 1,
            product_id: productId,
            product_name: product?.name ?? `Product ${productId}`,
            location_name: product?.next_location_name ?? "",
          }));
          return new Response(JSON.stringify({ items, consumed_count: items.length }), { status: 200 });
        }
        if (url.startsWith("/api/items/") && init?.method === "PATCH") {
          undoCalls.push({ url, body: JSON.parse(String(init.body)) });
          return new Response(JSON.stringify({ item: {} }), { status: 200 });
        }
        return new Response(JSON.stringify({ categories: [], locations: [] }), { status: 200 });
      })
    );

    return { consumeAllCalls, undoCalls };
  }

  it("prompts confirmation, supports cancel without requests, consumes all on confirm, and supports batch Undo on desktop", async () => {
    const { consumeAllCalls, undoCalls } = mockConsumeAllFetch();

    renderProductsPage("/?status=in_stock");
    const table = await screen.findByTestId("products-table");

    fireEvent.click(within(table).getByRole("checkbox", { name: "Select Milk" }));
    const bulkBar = screen.getByTestId("products-bulk-bar");

    // 1. Cancel confirmation -> zero requests, selection preserved.
    fireEvent.click(bulkBar.querySelector('button[aria-haspopup="menu"]')!);
    fireEvent.click(screen.getByRole("menuitem", { name: "Consume All" }));
    const cancelDialog = await screen.findByRole("dialog", { name: "Consume All Items" });
    expect(cancelDialog).toHaveTextContent("Consume all 2 items for 1 selected product (Milk)?");
    expect(within(cancelDialog).getByRole("button", { name: "Consume All" })).toHaveClass("bg-indigo-600");
    fireEvent.click(within(cancelDialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog", { name: "Consume All Items" })).not.toBeInTheDocument();
    expect(consumeAllCalls).toEqual([]);
    expect(screen.getByTestId("products-bulk-bar")).toHaveTextContent("1 selected:");

    // 2. Confirm -> calls consume-all, clears selection, shows batch Undo toast.
    fireEvent.click(bulkBar.querySelector('button[aria-haspopup="menu"]')!);
    fireEvent.click(screen.getByRole("menuitem", { name: "Consume All" }));
    const confirmDialog = await screen.findByRole("dialog", { name: "Consume All Items" });
    expect(confirmDialog).toHaveTextContent("Consume all 2 items for 1 selected product (Milk)?");
    fireEvent.click(within(confirmDialog).getByRole("button", { name: "Consume All" }));

    const toast = await screen.findByTestId("quick-consume-toast");
    expect(toast).toHaveTextContent("Consumed all 2 Milk");
    expect(consumeAllCalls).toEqual(["/api/products/1/consume-all"]);
    await waitFor(() => expect(screen.queryByTestId("products-bulk-bar")).not.toBeInTheDocument());
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Consume All Items" })).not.toBeInTheDocument());

    fireEvent.click(within(toast).getByRole("button", { name: /Undo/i }));
    await waitFor(() => {
      expect(undoCalls).toEqual([
        { url: "/api/items/101", body: { consumed_on_date: null } },
        { url: "/api/items/102", body: { consumed_on_date: null } },
      ]);
    });
  });

  function renderProductsPageWithLayout(initialEntry = "/?status=all") {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[initialEntry]}>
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
  }

  it("handles mixed in-stock/out-of-stock selection on mobile More sheet with plural confirmation", async () => {
    const { consumeAllCalls, undoCalls } = mockConsumeAllFetch();

    renderProductsPageWithLayout("/?status=all");
    const table = await screen.findByTestId("products-table");

    // Select Milk (2), Yogurt (4), and out-of-stock Rice (0).
    fireEvent.click(within(table).getByRole("checkbox", { name: "Select Milk" }));
    fireEvent.click(within(table).getByRole("checkbox", { name: "Select Yogurt" }));
    fireEvent.click(within(table).getByRole("checkbox", { name: "Select Rice" }));

    const dock = screen.getByTestId("products-mobile-bulk-dock");
    fireEvent.click(dock.querySelector('button[aria-label="More bulk actions"]')!);
    fireEvent.click(within(screen.getByTestId("bulk-mobile-sheet")).getByRole("button", { name: "Consume All" }));

    const confirmDialog = await screen.findByRole("dialog", { name: "Consume All Items" });
    expect(confirmDialog).toHaveTextContent("Consume all 6 items across 2 selected products?");
    fireEvent.click(within(confirmDialog).getByRole("button", { name: "Consume All" }));
    const toast = await screen.findByTestId("quick-consume-toast");
    expect(toast).toHaveTextContent("Consumed 6 items");
    expect(consumeAllCalls).toEqual([
      "/api/products/1/consume-all",
      "/api/products/2/consume-all",
    ]);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Consume All Items" })).not.toBeInTheDocument());

    fireEvent.click(within(toast).getByRole("button", { name: /Undo/i }));
    await waitFor(() => expect(undoCalls).toHaveLength(6));
  });

  it("retains failed product IDs and shows error + Undo toast on partial failure", async () => {
    const { consumeAllCalls } = mockConsumeAllFetch({ failProductIds: [2] });

    renderProductsPage("/?status=in_stock");
    const table = await screen.findByTestId("products-table");

    fireEvent.click(within(table).getByRole("checkbox", { name: "Select Milk" }));
    fireEvent.click(within(table).getByRole("checkbox", { name: "Select Yogurt" }));

    const bulkBar = screen.getByTestId("products-bulk-bar");
    fireEvent.click(bulkBar.querySelector('button[aria-haspopup="menu"]')!);
    fireEvent.click(screen.getByRole("menuitem", { name: "Consume All" }));
    const confirmDialog = await screen.findByRole("dialog", { name: "Consume All Items" });
    fireEvent.click(within(confirmDialog).getByRole("button", { name: "Consume All" }));

    expect(await screen.findByText("Failed to consume all items for 1 of 2 product(s).")).toBeInTheDocument();
    expect(consumeAllCalls).toEqual([
      "/api/products/1/consume-all",
      "/api/products/2/consume-all",
    ]);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Consume All Items" })).not.toBeInTheDocument());
    expect(screen.getByTestId("products-bulk-bar")).toHaveTextContent("1 selected:");
    expect(within(table).getByRole("checkbox", { name: "Select Yogurt" })).toBeChecked();
    expect(within(table).getByRole("checkbox", { name: "Select Milk" })).not.toBeChecked();

    const toast = await screen.findByTestId("quick-consume-toast");
    expect(toast).toHaveTextContent("Consumed 2 items");

    const errorToast = await screen.findByTestId("products-error-toast");
    expect(errorToast).toHaveAttribute("role", "alert");
    expect(errorToast.closest(".fixed")).toBeInTheDocument();
    fireEvent.click(within(errorToast).getByRole("button", { name: "Dismiss error" }));
    expect(screen.queryByTestId("products-error-toast")).not.toBeInTheDocument();
  });

  it("hides Consume All when all selected products have at most 1 unit in stock", async () => {
    const singleUnitProducts = [
      { ...RICH_MOCK_PRODUCTS[0], id: 10, name: "Eggs", in_stock_count: 1 },
      { ...RICH_MOCK_PRODUCTS[1], id: 11, name: "Butter", in_stock_count: 1 },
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
          return new Response(JSON.stringify({ products: singleUnitProducts }), { status: 200 });
        }
        return new Response(JSON.stringify({ categories: [], locations: [] }), { status: 200 });
      })
    );

    renderProductsPageWithLayout("/?status=in_stock");
    const table = await screen.findByTestId("products-table");

    // 1 product with stock 1 -> Consume All hidden.
    fireEvent.click(within(table).getByRole("checkbox", { name: "Select Eggs" }));
    const bulkBar = screen.getByTestId("products-bulk-bar");
    fireEvent.click(bulkBar.querySelector('button[aria-haspopup="menu"]')!);
    expect(screen.queryByRole("menuitem", { name: "Consume All" })).not.toBeInTheDocument();
    fireEvent.click(bulkBar.querySelector('button[aria-haspopup="menu"]')!);

    // 2 products each with stock 1 -> Consume All still hidden.
    fireEvent.click(within(table).getByRole("checkbox", { name: "Select Butter" }));
    fireEvent.click(bulkBar.querySelector('button[aria-haspopup="menu"]')!);
    expect(screen.queryByRole("menuitem", { name: "Consume All" })).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Mark Spoiled" })).toBeInTheDocument();
  });

  it("hides Consume All when only out-of-stock products are selected", async () => {
    mockConsumeAllFetch();

    renderProductsPageWithLayout("/?status=all");
    const table = await screen.findByTestId("products-table");

    fireEvent.click(within(table).getByRole("checkbox", { name: "Select Rice" }));
    const bulkBar = screen.getByTestId("products-bulk-bar");
    fireEvent.click(bulkBar.querySelector('button[aria-haspopup="menu"]')!);
    expect(screen.queryByRole("menuitem", { name: "Consume All" })).not.toBeInTheDocument();

    const dock = screen.getByTestId("products-mobile-bulk-dock");
    fireEvent.click(dock.querySelector('button[aria-label="More bulk actions"]')!);
    expect(within(screen.getByTestId("bulk-mobile-sheet")).queryByRole("button", { name: "Consume All" })).not.toBeInTheDocument();
  });

  it("keeps product rows uncluttered without inline matched variant subtitles", async () => {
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
            JSON.stringify({
              products: [
                {
                  ...RICH_MOCK_PRODUCTS[0],
                  id: 20,
                  name: "Pasta",
                  in_stock_count: 2,
                  matched_variant_names: ["Spaghetti 16 oz Box"],
                },
              ],
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ categories: [], locations: [] }), { status: 200 });
      })
    );

    renderProductsPageWithLayout("/?status=in_stock&q=spaghetti");
    const table = await screen.findByTestId("products-table");
    expect(within(table).getByText("Pasta")).toBeInTheDocument();
    expect(within(table).queryByText(/Spaghetti 16 oz Box/)).not.toBeInTheDocument();
  });

  it("supports inline quick Open with Undo restoring opened_on_date and due_on_date, PDF printing, print warnings, and in-flight disabling", async () => {
    vi.mocked(openPDFForPrint).mockClear();
    let quickActionsEnabled = true;
    let resolveOpen!: (res: Response) => void;
    const openCalls: string[] = [];
    const undoCalls: Array<{ url: string; body: unknown }> = [];

    const products = [
      {
        id: 1,
        name: "Olive Oil",
        category_id: 1,
        category_name: "Pantry",
        default_location_id: 1,
        default_location_name: "Shelf",
        default_due_days: null,
        calculated_due_days: null,
        default_due_days_on_open: null,
        default_due_days_on_freeze: null,
        default_due_days_on_thaw: null,
        use_average_for_due_date: false,
        minimum_value: null,
        manually_added_to_shopping_list: false,
        in_stock_count: 2,
        unopened_count: 1,
        next_due_on_date: "2026-12-30",
        next_location_name: "Shelf",
        on_shopping_list: false,
        low_stock: false,
        low_stock_amount: null,
        due_soon: false,
        overdue: false,
      },
      {
        id: 2,
        name: "Vinegar",
        category_id: 1,
        category_name: "Pantry",
        default_location_id: 1,
        default_location_name: "Shelf",
        default_due_days: null,
        calculated_due_days: null,
        default_due_days_on_open: 30,
        default_due_days_on_freeze: null,
        default_due_days_on_thaw: null,
        use_average_for_due_date: false,
        minimum_value: null,
        manually_added_to_shopping_list: false,
        in_stock_count: 1,
        unopened_count: 0,
        next_due_on_date: "2026-12-28",
        next_location_name: "Shelf",
        on_shopping_list: false,
        low_stock: false,
        low_stock_amount: null,
        due_soon: false,
        overdue: false,
      },
      {
        id: 3,
        name: "Salt",
        category_id: 1,
        category_name: "Pantry",
        default_location_id: 1,
        default_location_name: "Shelf",
        default_due_days: null,
        calculated_due_days: null,
        default_due_days_on_open: null,
        default_due_days_on_freeze: null,
        default_due_days_on_thaw: null,
        use_average_for_due_date: false,
        minimum_value: null,
        manually_added_to_shopping_list: false,
        in_stock_count: 0,
        unopened_count: 0,
        next_due_on_date: null,
        next_location_name: "",
        on_shopping_list: false,
        low_stock: false,
        low_stock_amount: null,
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
          return new Response(JSON.stringify({ products }), { status: 200 });
        }
        if (url === "/api/products/1/open-next" && init?.method === "POST") {
          openCalls.push(url);
          return new Promise<Response>((resolve) => {
            resolveOpen = resolve;
          });
        }
        if (url === "/api/items/71" && init?.method === "PATCH") {
          undoCalls.push({ url, body: JSON.parse(String(init.body)) });
          return new Response(JSON.stringify({ item: { id: 71, opened_on_date: null, due_on_date: "2026-12-30" } }), { status: 200 });
        }
        return new Response(JSON.stringify({ categories: [], locations: [] }), { status: 200 });
      })
    );

    const first = renderProductsPageWithLayout("/?status=all");
    // Unopened Olive Oil shows Open + Consume (card + table), even without default_due_days_on_open.
    const oilOpenBtns = await screen.findAllByRole("button", { name: "Quick open Olive Oil" });
    expect(oilOpenBtns.length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByRole("button", { name: "Quick consume Olive Oil" }).length).toBeGreaterThanOrEqual(2);
    // Open sits to the left of Consume in the same container.
    expect(oilOpenBtns[0].nextElementSibling).toHaveAttribute("aria-label", "Quick consume Olive Oil");
    // Mobile card quick-action group stays right-aligned when footer wraps.
    const cardList = screen.getByTestId("products-card-list");
    expect(within(cardList).getByRole("button", { name: "Quick open Olive Oil" }).parentElement).toHaveClass("ml-auto");
    expect(within(cardList).getByRole("button", { name: "Quick consume Vinegar" }).parentElement).toHaveClass("ml-auto");
    // Already-opened Vinegar hides Open but keeps Consume.
    expect(screen.queryByRole("button", { name: "Quick open Vinegar" })).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Quick consume Vinegar" }).length).toBeGreaterThanOrEqual(2);
    // Out-of-stock Salt shows neither Open nor Consume.
    expect(screen.queryByRole("button", { name: "Quick open Salt" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Quick consume Salt" })).not.toBeInTheDocument();

    // Clicking Open disables both Open and Consume for Olive Oil while in flight.
    fireEvent.click(oilOpenBtns[0]);
    await waitFor(() => expect(openCalls).toEqual(["/api/products/1/open-next"]));
    for (const btn of screen.getAllByRole("button", { name: "Quick open Olive Oil" })) {
      expect(btn).toBeDisabled();
    }
    for (const btn of screen.getAllByRole("button", { name: "Quick consume Olive Oil" })) {
      expect(btn).toBeDisabled();
    }

    // Resolve with pdf_urls and print_warnings.
    resolveOpen(
      new Response(
        JSON.stringify({
          item: { id: 71, product_id: 1, product_name: "Olive Oil", location_name: "Shelf", opened_on_date: "2026-12-23", due_on_date: "2026-12-30" },
          previous: { id: 71, product_id: 1, product_name: "Olive Oil", location_name: "Shelf", opened_on_date: null, due_on_date: "2026-12-30" },
          pdf_urls: ["/api/labels/item/71/pdf"],
          print_warnings: ["Printer offline"],
        }),
        { status: 200 }
      )
    );

    await waitFor(() => expect(openPDFForPrint).toHaveBeenCalledWith("/api/labels/item/71/pdf"));
    const toast = await screen.findByTestId("quick-consume-toast");
    expect(toast).toHaveTextContent("Opened 1 Olive Oil from Shelf");
    expect(screen.getByTestId("products-error-toast")).toHaveTextContent("Label print warning: Printer offline");

    // Clicking Undo restores both opened_on_date and due_on_date.
    fireEvent.click(within(toast).getByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(undoCalls).toEqual([{ url: "/api/items/71", body: { opened_on_date: null, due_on_date: "2026-12-30" } }])
    );
    await waitFor(() => expect(screen.queryByTestId("quick-consume-toast")).not.toBeInTheDocument());

    // When quick_actions_enabled is false, inline Open and Consume are hidden.
    first.unmount();
    quickActionsEnabled = false;
    renderProductsPageWithLayout("/?status=all");
    await screen.findByTestId("products-table");
    expect(screen.queryByRole("button", { name: "Quick open Olive Oil" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Quick consume Olive Oil" })).not.toBeInTheDocument();
  });

  it("supports bulk Open in More menu (including when quick actions are disabled) with partial failure and batch Undo", async () => {
    let failSecond = false;
    let quickActionsEnabled = true;
    const openCalls: string[] = [];
    const undoCalls: Array<{ url: string; body: unknown }> = [];

    const products = [
      {
        ...RICH_MOCK_PRODUCTS[0],
        id: 1,
        name: "Olive Oil",
        in_stock_count: 2,
        unopened_count: 1,
      },
      {
        ...RICH_MOCK_PRODUCTS[0],
        id: 2,
        name: "Balsamic Vinegar",
        in_stock_count: 2,
        unopened_count: 2,
      },
      {
        ...RICH_MOCK_PRODUCTS[0],
        id: 3,
        name: "Open Soy Sauce",
        in_stock_count: 1,
        unopened_count: 0,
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
          return new Response(JSON.stringify({ products }), { status: 200 });
        }
        if (url === "/api/products/1/open-next" && init?.method === "POST") {
          openCalls.push(url);
          return new Response(
            JSON.stringify({
              item: { id: 201, product_id: 1, product_name: "Olive Oil", location_name: "Shelf", opened_on_date: "2026-12-23", due_on_date: "2026-12-30" },
              previous: { id: 201, product_id: 1, product_name: "Olive Oil", location_name: "Shelf", opened_on_date: null, due_on_date: "2027-06-01" },
            }),
            { status: 200 }
          );
        }
        if (url === "/api/products/2/open-next" && init?.method === "POST") {
          openCalls.push(url);
          if (failSecond) {
            return new Response(JSON.stringify({ error: "open failed" }), { status: 500 });
          }
          return new Response(
            JSON.stringify({
              item: { id: 202, product_id: 2, product_name: "Balsamic Vinegar", location_name: "Shelf", opened_on_date: "2026-12-23", due_on_date: "2027-01-15" },
              previous: { id: 202, product_id: 2, product_name: "Balsamic Vinegar", location_name: "Shelf", opened_on_date: null, due_on_date: null },
            }),
            { status: 200 }
          );
        }
        if (url.startsWith("/api/items/") && init?.method === "PATCH") {
          undoCalls.push({ url, body: JSON.parse(String(init.body)) });
          return new Response(JSON.stringify({ item: { id: Number(url.split("/").pop()) } }), { status: 200 });
        }
        return new Response(JSON.stringify({ categories: [], locations: [] }), { status: 200 });
      })
    );

    // 1. Selecting only already-opened product hides Open in More menu.
    const view1 = renderProductsPageWithLayout("/?status=all");
    const table1 = await screen.findByTestId("products-table");
    fireEvent.click(within(table1).getByRole("checkbox", { name: "Select Open Soy Sauce" }));
    fireEvent.click(screen.getByTestId("products-bulk-bar").querySelector('button[aria-haspopup="menu"]')!);
    expect(screen.queryByRole("menuitem", { name: "Open" })).not.toBeInTheDocument();

    // Close the menu before adding unopened products, then reopen it.
    fireEvent.keyDown(document, { key: "Escape" });

    // 2. Selecting all 3 opens only the 2 unopened products and batch Undo restores both items.
    fireEvent.click(within(table1).getByRole("checkbox", { name: "Select Olive Oil" }));
    fireEvent.click(within(table1).getByRole("checkbox", { name: "Select Balsamic Vinegar" }));
    fireEvent.click(screen.getByTestId("products-bulk-bar").querySelector('button[aria-haspopup="menu"]')!);
    fireEvent.click(within(screen.getByTestId("bulk-more-menu")).getByRole("menuitem", { name: "Open" }));

    await waitFor(() => expect(openCalls).toEqual(["/api/products/1/open-next", "/api/products/2/open-next"]));
    const toast = await screen.findByTestId("quick-consume-toast");
    expect(toast).toHaveTextContent("Opened 2 items");
    expect(screen.queryByTestId("products-bulk-bar")).not.toBeInTheDocument();

    fireEvent.click(within(toast).getByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(undoCalls).toEqual([
        { url: "/api/items/201", body: { opened_on_date: null, due_on_date: "2027-06-01" } },
        { url: "/api/items/202", body: { opened_on_date: null, due_on_date: null } },
      ])
    );

    // 3. Partial failure with quick_actions_enabled: false keeps failed ID selected and shows error + Undo.
    view1.unmount();
    quickActionsEnabled = false;
    failSecond = true;
    openCalls.length = 0;

    renderProductsPageWithLayout("/?status=all");
    const table2 = await screen.findByTestId("products-table");
    fireEvent.click(within(table2).getByRole("checkbox", { name: "Select Olive Oil" }));
    fireEvent.click(within(table2).getByRole("checkbox", { name: "Select Balsamic Vinegar" }));
    fireEvent.click(screen.getByTestId("products-bulk-bar").querySelector('button[aria-haspopup="menu"]')!);
    fireEvent.click(within(screen.getByTestId("bulk-more-menu")).getByRole("menuitem", { name: "Open" }));

    await waitFor(() => expect(screen.getByTestId("products-error-toast")).toHaveTextContent("Failed to open 1 of 2 product(s)."));
    expect(await screen.findByTestId("quick-consume-toast")).toHaveTextContent("Opened 1 Olive Oil from Shelf");
    expect(within(table2).getByRole("checkbox", { name: "Select Olive Oil" })).not.toBeChecked();
    expect(within(table2).getByRole("checkbox", { name: "Select Balsamic Vinegar" })).toBeChecked();
  });

  it("displays fractional effective_stock_count inside stock pill on tracked products", async () => {
    const partial = {
      ...RICH_MOCK_PRODUCTS[0],
      id: 91,
      name: "Bread Flour",
      track_partial_stock: true,
      in_stock_count: 2,
      effective_stock_count: 1.5,
      depletion_forecast: {
        estimated_remaining_percent: 50,
        estimated_depletion_date: "2027-01-03",
        days_until_depletion: 8,
      },
    };
    const decayedZero = {
      ...RICH_MOCK_PRODUCTS[0],
      id: 92,
      name: "Olive Oil",
      track_partial_stock: true,
      in_stock_count: 1,
      effective_stock_count: 0,
      depletion_forecast: {
        estimated_remaining_percent: 0,
        estimated_depletion_date: "2026-12-20",
        days_until_depletion: -6,
      },
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/auth/status") {
          return new Response(JSON.stringify({ initialized: true, oidc_enabled: false, oidc_force: false, llm_enabled: false, user: { id: 1, email: "a@b.c", role: "member" } }), { status: 200 });
        }
        if (url.startsWith("/api/products?")) {
          return new Response(JSON.stringify({ products: [partial, decayedZero] }), { status: 200 });
        }
        return new Response(JSON.stringify({ categories: [], locations: [] }), { status: 200 });
      })
    );

    renderProductsPageWithLayout("/?status=all");
    expect(await screen.findByText("1.5 in stock")).toBeInTheDocument();
    expect(within(screen.getByTestId("products-table")).getByText("1.5")).toBeInTheDocument();
    expect(screen.queryByTestId("product-partial-badge-91")).not.toBeInTheDocument();
    expect(screen.queryByTestId("product-partial-badge-desktop-91")).not.toBeInTheDocument();

    const zeroMobile = screen.getByText("~0 in stock");
    expect(zeroMobile).toHaveAttribute("title", "1 physical unit(s) in stock");
    const zeroDesktop = within(screen.getByTestId("products-table")).getByText("~0");
    expect(zeroDesktop).toHaveAttribute("title", "1 physical unit(s) in stock");
  });

  it("opens bulk edit modal from More -> Edit for single and multiple products, saves, and closes on filter change", async () => {
    const bulkCalls: Array<{ url: string; body: unknown }> = [];
    const prodA = {
      ...RICH_MOCK_PRODUCTS[0],
      id: 201,
      name: "Oats",
      category_id: 1,
      category_name: "Pantry",
      default_location_id: 10,
      default_location_name: "Shelf",
      default_due_days: 30,
      use_average_for_due_date: false,
      disable_due_date: false,
      label_print_mode: "per_item",
      minimum_value: 2,
      track_partial_stock: false,
      replenish_lead_days: null,
    };
    const prodB = {
      ...prodA,
      id: 202,
      name: "Rice",
      category_id: 2,
      category_name: "Grains",
      default_location_id: 10,
      default_location_name: "Shelf",
      default_due_days: 60,
    };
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
              printers_enabled: true,
              user: { id: 1, email: "a@b.c", role: "member" },
            }),
            { status: 200 }
          );
        }
        if (url === "/api/categories") {
          return new Response(
            JSON.stringify({
              categories: [
                { id: 1, name: "Pantry", parent_id: null, hierarchy_name: "Pantry" },
                { id: 2, name: "Grains", parent_id: null, hierarchy_name: "Grains" },
              ],
            }),
            { status: 200 }
          );
        }
        if (url === "/api/locations") {
          return new Response(
            JSON.stringify({
              locations: [
                { id: 10, name: "Shelf", parent_id: null, hierarchy_name: "Shelf", is_freezer: false },
                { id: 11, name: "Cabinet", parent_id: null, hierarchy_name: "Cabinet", is_freezer: false },
              ],
            }),
            { status: 200 }
          );
        }
        if (url.startsWith("/api/products?")) {
          return new Response(JSON.stringify({ products: [prodA, prodB] }), { status: 200 });
        }
        if (url === "/api/products/bulk" && init?.method === "POST") {
          bulkCalls.push({ url, body: JSON.parse(String(init.body)) });
          return new Response(JSON.stringify({ processed: 1 }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    renderProductsPageWithLayout("/?status=all");
    const table = await screen.findByTestId("products-table");

    // Single selection opens modal in place (no navigation) and saves.
    fireEvent.click(within(table).getByRole("checkbox", { name: "Select Oats" }));
    fireEvent.click(screen.getByTestId("products-bulk-bar").querySelector('button[aria-haspopup="menu"]')!);
    fireEvent.click(within(screen.getByTestId("bulk-more-menu")).getByRole("menuitem", { name: "Edit" }));

    const singleModal = await screen.findByTestId("product-bulk-edit-modal");
    expect(within(singleModal).getByRole("heading", { name: "Edit Product" })).toBeInTheDocument();
    fireEvent.change(within(singleModal).getByLabelText("Due Date Tracking policy"), {
      target: { value: "disabled" },
    });
    fireEvent.click(within(singleModal).getByRole("button", { name: "Save Changes" }));

    await waitFor(() =>
      expect(bulkCalls).toEqual([
        { url: "/api/products/bulk", body: { action: "update", product_ids: [201], fields: { disable_due_date: true } } },
      ])
    );
    expect(await screen.findByTestId("bulk-status-toast")).toHaveTextContent("Product updated.");
    expect(screen.queryByTestId("products-bulk-bar")).not.toBeInTheDocument();

    // Multi-selection shows mixed indicators, saves, and shows multi toast.
    fireEvent.click(within(table).getByRole("checkbox", { name: "Select Oats" }));
    fireEvent.click(within(table).getByRole("checkbox", { name: "Select Rice" }));
    fireEvent.click(screen.getByTestId("products-bulk-bar").querySelector('button[aria-haspopup="menu"]')!);
    fireEvent.click(within(screen.getByTestId("bulk-more-menu")).getByRole("menuitem", { name: "Edit" }));

    const multiModal = await screen.findByTestId("product-bulk-edit-modal");
    expect(within(multiModal).getByRole("heading", { name: "Edit 2 Products" })).toBeInTheDocument();
    expect(within(multiModal).getByLabelText("Category")).toHaveTextContent("Varies");
    fireEvent.change(within(multiModal).getByLabelText("Due Date Tracking policy"), {
      target: { value: "rolling" },
    });
    expect(within(multiModal).getByRole("checkbox", { name: "Apply Due Date Tracking policy" })).toBeChecked();
    fireEvent.click(within(multiModal).getByRole("button", { name: "Update 2 Products" }));

    await waitFor(() => expect(bulkCalls).toHaveLength(2));
    expect(bulkCalls[1].body).toEqual({
      action: "update",
      product_ids: [201, 202],
      fields: {
        disable_due_date: false,
        use_average_for_due_date: true,
        default_due_days: null,
      },
    });
    expect(await screen.findByTestId("bulk-status-toast")).toHaveTextContent("Updated 2 products.");

    // Changing search filter dismisses open modal.
    fireEvent.click(within(table).getByRole("checkbox", { name: "Select Oats" }));
    fireEvent.click(screen.getByTestId("products-bulk-bar").querySelector('button[aria-haspopup="menu"]')!);
    fireEvent.click(within(screen.getByTestId("bulk-more-menu")).getByRole("menuitem", { name: "Edit" }));
    expect(await screen.findByTestId("product-bulk-edit-modal")).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText("Filter products..."), { target: { value: "Oats" } });
    await waitFor(() => expect(screen.queryByTestId("product-bulk-edit-modal")).not.toBeInTheDocument());
  });

  it("renders stacked desktop and inline mobile multi-location breakdowns with +N more and full tooltip", async () => {
    const products = [
      {
        ...RICH_MOCK_PRODUCTS[0],
        id: 301,
        name: "Single Loc Item",
        category_name: "Pantry",
        in_stock_count: 8,
        next_location_name: "HWR",
        location_counts: [{ location_id: 1, location_name: "HWR", count: 8 }],
      },
      {
        ...RICH_MOCK_PRODUCTS[0],
        id: 302,
        name: "Thai Basil",
        category_name: "Spices",
        in_stock_count: 8,
        next_location_name: "HWR",
        location_counts: [
          { location_id: 1, location_name: "HWR", count: 7 },
          { location_id: 2, location_name: "Guest Room", count: 1 },
        ],
      },
      {
        ...RICH_MOCK_PRODUCTS[0],
        id: 303,
        name: "Four Loc Item",
        category_name: "Spices",
        in_stock_count: 9,
        next_location_name: "HWR",
        location_counts: [
          { location_id: 1, location_name: "HWR", count: 5 },
          { location_id: 2, location_name: "Guest Room", count: 2 },
          { location_id: 3, location_name: "Garage", count: 1 },
          { location_id: 4, location_name: "Cellar", count: 1 },
        ],
      },
      {
        ...RICH_MOCK_PRODUCTS[0],
        id: 304,
        name: "No Loc Item",
        category_name: "Misc",
        in_stock_count: 0,
        next_location_name: "",
        location_counts: [],
      },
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
              printers_enabled: false,
              user: { id: 1, email: "a@b.c", role: "member" },
            }),
            { status: 200 }
          );
        }
        if (url.startsWith("/api/categories")) {
          return new Response(JSON.stringify({ categories: [] }), { status: 200 });
        }
        if (url.startsWith("/api/locations")) {
          return new Response(JSON.stringify({ locations: [] }), { status: 200 });
        }
        if (url.startsWith("/api/products")) {
          return new Response(
            JSON.stringify({
              products,
              status_counts: { in_stock: 3, due_soon: 0, overdue: 0, all: 4 },
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/?status=all"]}>
          <Routes>
            <Route path="/" element={<ProductsPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const table = await screen.findByTestId("products-table");
    const mobileCards = screen.getByTestId("products-card-list");

    // 1 location stays unchanged without (8)
    const singleRow = within(table).getByText("Single Loc Item").closest("tr")!;
    expect(within(singleRow).getByText("HWR")).toBeInTheDocument();
    expect(within(singleRow).queryByText("HWR (8)")).not.toBeInTheDocument();

    // 2 locations: stacked leading count pill + hanging indent on both desktop and mobile (Category on its own line on mobile)
    const basilRow = within(table).getByText("Thai Basil").closest("tr")!;
    const basilDesktopBreakdown = within(basilRow).getByTitle("HWR (7), Guest Room (1)");
    expect(basilDesktopBreakdown).toHaveTextContent("7HWR1Guest Room");
    const basilCard = within(mobileCards).getByText("Thai Basil").closest<HTMLElement>("div.group")!;
    expect(within(basilCard).getByText("Spices")).toBeInTheDocument();
    const basilMobileBreakdown = within(basilCard).getByTitle("HWR (7), Guest Room (1)");
    expect(basilMobileBreakdown).toHaveTextContent("7HWR1Guest Room");

    // 4 locations capped at 2 + "+2 more" with full tooltip on both desktop and mobile
    const fourRow = within(table).getByText("Four Loc Item").closest("tr")!;
    const fourTooltip = "HWR (5), Guest Room (2), Garage (1), Cellar (1)";
    expect(within(fourRow).getByTitle(fourTooltip)).toHaveTextContent("5HWR2Guest Room+2 more");
    const fourCard = within(mobileCards).getByText("Four Loc Item").closest<HTMLElement>("div.group")!;
    expect(within(fourCard).getByTitle(fourTooltip)).toHaveTextContent("5HWR2Guest Room+2 more");

    // 0 locations falls back to dash on desktop and omits segment on mobile
    const emptyRow = within(table).getByText("No Loc Item").closest("tr")!;
    expect(within(emptyRow).getAllByText("—").length).toBeGreaterThanOrEqual(1);
    const emptyCard = within(mobileCards).getByText("No Loc Item").closest("div.group")!;
    expect(emptyCard).not.toHaveTextContent("Misc •");
  });

  it("scopes quick and bulk stock actions to active location_id filter and updates Consume All dialog copy", async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    const prod = {
      ...RICH_MOCK_PRODUCTS[0],
      id: 401,
      name: "Thai Basil",
      in_stock_count: 2,
      unopened_count: 2,
      next_location_name: "Guest Room",
      location_counts: [{ location_id: 2, location_name: "Guest Room", count: 2 }],
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === "POST") {
          calls.push({ url, body: init.body ? JSON.parse(String(init.body)) : undefined });
          if (url.endsWith("/open-next")) {
            return new Response(
              JSON.stringify({
                item: { id: 91, product_id: 401, product_name: "Thai Basil", location_name: "Guest Room", opened_on_date: "2026-12-27", due_on_date: "2026-12-31" },
                previous: { id: 91, opened_on_date: null, due_on_date: "2026-12-31" },
              }),
              { status: 200 }
            );
          }
          if (url.endsWith("/consume-next")) {
            return new Response(
              JSON.stringify({
                item: { id: 91, product_id: 401, product_name: "Thai Basil", location_name: "Guest Room", consumed_on_date: "2026-12-27" },
                previous: { id: 91, consumed_on_date: null },
              }),
              { status: 200 }
            );
          }
          if (url.endsWith("/consume-all")) {
            return new Response(
              JSON.stringify({
                items: [
                  { id: 91, product_id: 401, product_name: "Thai Basil", location_name: "Guest Room" },
                  { id: 92, product_id: 401, product_name: "Thai Basil", location_name: "Guest Room" },
                ],
                consumed_count: 2,
              }),
              { status: 200 }
            );
          }
        }
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({
              initialized: true,
              oidc_enabled: false,
              oidc_force: false,
              llm_enabled: false,
              printers_enabled: false,
              quick_actions_enabled: true,
              user: { id: 1, email: "a@b.c", role: "member" },
            }),
            { status: 200 }
          );
        }
        if (url.startsWith("/api/categories")) {
          return new Response(JSON.stringify({ categories: [] }), { status: 200 });
        }
        if (url.startsWith("/api/locations")) {
          return new Response(
            JSON.stringify({
              locations: [{ id: 2, name: "Guest Room", parent_id: null, hierarchy_name: "Guest Room" }],
            }),
            { status: 200 }
          );
        }
        if (url.startsWith("/api/products")) {
          return new Response(
            JSON.stringify({
              products: [prod],
              status_counts: { in_stock: 1, due_soon: 0, overdue: 0, all: 1 },
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/?status=in_stock&location_id=2"]}>
          <Routes>
            <Route path="/" element={<ProductsPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const table = await screen.findByTestId("products-table");

    // Quick Open & Quick Consume include location_id: 2
    fireEvent.click(within(table).getByRole("button", { name: "Quick open Thai Basil" }));
    await waitFor(() =>
      expect(calls.some((c) => c.url === "/api/products/401/open-next")).toBe(true)
    );
    expect(calls[calls.length - 1].body).toEqual({ location_id: 2 });

    fireEvent.click(within(table).getByRole("button", { name: "Quick consume Thai Basil" }));
    await waitFor(() =>
      expect(calls.some((c) => c.url === "/api/products/401/consume-next")).toBe(true)
    );
    expect(calls[calls.length - 1].body).toEqual({ location_id: 2 });

    // Bulk Open
    fireEvent.click(within(table).getByRole("checkbox", { name: "Select Thai Basil" }));
    fireEvent.click(screen.getByTestId("products-bulk-bar").querySelector('button[aria-haspopup="menu"]')!);
    fireEvent.click(within(screen.getByTestId("bulk-more-menu")).getByRole("menuitem", { name: "Open" }));
    await waitFor(() =>
      expect(calls.filter((c) => c.url === "/api/products/401/open-next")).toHaveLength(2)
    );
    expect(calls[calls.length - 1].body).toEqual({ location_id: 2 });

    // Bulk Consume
    fireEvent.click(within(table).getByRole("checkbox", { name: "Select Thai Basil" }));
    fireEvent.click(within(screen.getByTestId("products-bulk-bar")).getByRole("button", { name: "Consume" }));
    await waitFor(() =>
      expect(calls.filter((c) => c.url === "/api/products/401/consume-next")).toHaveLength(2)
    );
    expect(calls[calls.length - 1].body).toEqual({ location_id: 2 });

    // Bulk Mark Spoiled includes reason + location_id
    fireEvent.click(within(table).getByRole("checkbox", { name: "Select Thai Basil" }));
    fireEvent.click(screen.getByTestId("products-bulk-bar").querySelector('button[aria-haspopup="menu"]')!);
    fireEvent.click(within(screen.getByTestId("bulk-more-menu")).getByRole("menuitem", { name: "Mark Spoiled" }));
    await waitFor(() =>
      expect(calls.filter((c) => c.url === "/api/products/401/consume-next")).toHaveLength(3)
    );
    expect(calls[calls.length - 1].body).toEqual({ reason: "spoiled", location_id: 2 });

    // Bulk Consume All dialog names Guest Room and sends location_id: 2
    fireEvent.click(within(table).getByRole("checkbox", { name: "Select Thai Basil" }));
    fireEvent.click(screen.getByTestId("products-bulk-bar").querySelector('button[aria-haspopup="menu"]')!);
    fireEvent.click(within(screen.getByTestId("bulk-more-menu")).getByRole("menuitem", { name: "Consume All" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Consume all 2 items in Guest Room for 1 selected product (Thai Basil)?");
    fireEvent.click(within(dialog).getByRole("button", { name: "Consume All" }));
    await waitFor(() =>
      expect(calls.some((c) => c.url === "/api/products/401/consume-all")).toBe(true)
    );
    expect(calls[calls.length - 1].body).toEqual({ location_id: 2 });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Consume All Items" })).not.toBeInTheDocument());
  });
});
