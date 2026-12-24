import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SearchPage } from "./SearchPage";
import { ProductDetailPage } from "./ProductDetailPage";

const MOCK_SEARCH_PRODUCTS = [
  { id: 1, name: "Coca-Cola Original Taste Soda", in_stock_count: 3 },
  { id: 2, name: "Ginger Ale Soda", in_stock_count: 1 },
];

const MOCK_PRODUCT_DETAIL = {
  product: {
    id: 1,
    name: "Coca-Cola Original Taste Soda",
    category_id: 1,
    category_name: "Beverages",
    default_location_id: 1,
    default_location_name: "Fridge",
    default_due_days: 30,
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
    in_stock_count: 3,
    next_due_on_date: null,
    next_location_name: "Fridge",
    on_shopping_list: false,
    low_stock: false,
    low_stock_amount: null,
    due_soon: false,
    overdue: false,
  },
  variants: [],
  items: [],
};

const LocationAndBackControls = () => {
  const loc = useLocation();
  const navigate = useNavigate();
  return (
    <div>
      <div data-testid="current-url">{loc.pathname + loc.search}</div>
      <button type="button" onClick={() => navigate(-1)}>
        Browser Back
      </button>
    </div>
  );
};

describe("SearchPage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("queries products, syncs ?q= in URL, and restores search results on both in-app back and browser back", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.startsWith("/api/products?status=all&q=")) {
        return new Response(JSON.stringify({ products: MOCK_SEARCH_PRODUCTS }), { status: 200 });
      }
      if (url === "/api/products/1") {
        return new Response(JSON.stringify(MOCK_PRODUCT_DETAIL), { status: 200 });
      }
      return new Response(JSON.stringify({ locations: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);
      return 0;
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/search"]}>
          <LocationAndBackControls />
          <main id="main-content">
            <Routes>
              <Route path="/search" element={<SearchPage />} />
              <Route path="/products/:id" element={<ProductDetailPage />} />
            </Routes>
          </main>
        </MemoryRouter>
      </QueryClientProvider>
    );

    // Initial empty search omits divider and empty-results message
    expect(screen.queryByRole("separator")).not.toBeInTheDocument();
    expect(screen.queryByText("No products match this search.")).not.toBeInTheDocument();

    // Verify search input box matches Inventory filter box dimensions (rounded-xl, py-2, pl-9, no p-4 card padding)
    const searchBox = screen.getByTestId("search-page-box");
    expect(searchBox.className).toContain("rounded-xl");
    expect(searchBox.className).not.toContain("p-4");
    const input = screen.getByPlaceholderText("Search products...") as HTMLInputElement;
    expect(input.className).toContain("py-2");
    expect(input.className).toContain("pl-9");
    fireEvent.change(input, { target: { value: "soda" } });

    expect(screen.getByTestId("current-url").textContent).toBe("/search?q=soda");
    await waitFor(() => expect(screen.getByText("Coca-Cola Original Taste Soda")).toBeInTheDocument());
    expect(screen.getByRole("separator")).toBeInTheDocument();
    expect(screen.queryByText("No products match this search.")).not.toBeInTheDocument();
    expect(screen.getByText("3 in stock")).toBeInTheDocument();
    expect(screen.getByText("Ginger Ale Soda")).toBeInTheDocument();

    // Navigate to a search result
    fireEvent.click(screen.getByText("Coca-Cola Original Taste Soda"));
    await waitFor(() => expect(screen.getByTestId("current-url").textContent).toBe("/products/1"));

    // Browser back returns to /search?q=soda with prior search results intact
    fireEvent.click(screen.getByRole("button", { name: "Browser Back" }));
    await waitFor(() => expect(screen.getByTestId("current-url").textContent).toBe("/search?q=soda"));
    expect((screen.getByPlaceholderText("Search products...") as HTMLInputElement).value).toBe("soda");
    expect(screen.getByText("Coca-Cola Original Taste Soda")).toBeInTheDocument();
    expect(screen.getByText("Ginger Ale Soda")).toBeInTheDocument();

    // Navigate to result again after scrolling and use ProductDetailPage's in-app back link
    const mainEl = document.getElementById("main-content")!;
    mainEl.scrollTop = 260;
    fireEvent.click(screen.getByText("Coca-Cola Original Taste Soda"));
    const backLink = await waitFor(() => screen.getByRole("link", { name: "Back to search results" }));
    mainEl.scrollTop = 0;
    fireEvent.click(backLink);
    await waitFor(() => expect(screen.getByTestId("current-url").textContent).toBe("/search?q=soda"));
    expect((screen.getByPlaceholderText("Search products...") as HTMLInputElement).value).toBe("soda");
    expect(screen.getByText("Ginger Ale Soda")).toBeInTheDocument();
    await waitFor(() => expect(mainEl.scrollTop).toBe(260));
  });

  it("shows divider and empty-results message when a non-empty search returns no products, and hides both when cleared", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ products: [] }), { status: 200 }))
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/search"]}>
          <Routes>
            <Route path="/search" element={<SearchPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(screen.queryByRole("separator")).not.toBeInTheDocument();

    const input = screen.getByPlaceholderText("Search products...") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "nonexistent" } });

    await waitFor(() => expect(screen.getByText("No products match this search.")).toBeInTheDocument());
    expect(screen.getByRole("separator")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(screen.queryByRole("separator")).not.toBeInTheDocument();
    expect(screen.queryByText("No products match this search.")).not.toBeInTheDocument();
  });

  it("renders rich product metadata, matched custom item names, and supports keyboard navigation on /search", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.startsWith("/api/products?status=all&q=")) {
          return new Response(
            JSON.stringify({
              products: [
                {
                  id: 10,
                  name: "Leftovers",
                  category_name: "Prepared Food",
                  default_location_name: "Kitchen",
                  next_location_name: "Freezer",
                  in_stock_count: 2,
                  next_due_on_date: "2026-12-10",
                  overdue: true,
                  matched_item_names: ["Chicken Tortilla Soup"],
                },
                {
                  id: 11,
                  name: "Tortilla Chips",
                  category_name: "Snacks",
                  default_location_name: "Pantry",
                  in_stock_count: 1,
                  on_shopping_list: true,
                  low_stock_amount: 1,
                },
              ],
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify(MOCK_PRODUCT_DETAIL), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/search?q=tortilla"]}>
          <LocationAndBackControls />
          <Routes>
            <Route path="/search" element={<SearchPage />} />
            <Route path="/products/:id" element={<ProductDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const options = await screen.findAllByRole("option");
    expect(options[0]).toHaveTextContent("Leftovers · Chicken Tortilla Soup");
    expect(options[0]).toHaveTextContent("Prepared Food • Freezer");
    expect(options[0]).toHaveTextContent("Overdue (2026-12-10)");
    expect(options[1]).toHaveTextContent("Need 1");

    const input = screen.getByPlaceholderText("Search products...");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => expect(screen.getByTestId("current-url").textContent).toBe("/products/11"));
    expect(await screen.findByRole("link", { name: "Back to search results" })).toHaveAttribute(
      "href",
      "/search?q=tortilla"
    );
  });

  it("renders matched variant names on /search", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.startsWith("/api/products?status=all&q=")) {
          return new Response(
            JSON.stringify({
              products: [
                {
                  id: 20,
                  name: "Pasta",
                  category_name: "Pantry",
                  default_location_name: "Cupboard",
                  in_stock_count: 2,
                  matched_variant_names: ["Spaghetti 16 oz Box"],
                },
              ],
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify(MOCK_PRODUCT_DETAIL), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/search?q=spaghetti"]}>
          <Routes>
            <Route path="/search" element={<SearchPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const options = await screen.findAllByRole("option");
    expect(options).toHaveLength(1);
    expect(options[0]).toHaveTextContent("Pasta · Spaghetti 16 oz Box");
  });

  it("shows direct QR action on /search?q=<qr-url> without auto-redirect loop and navigates on click or Enter", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ products: [] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const qrUrl = "https://my.itemizedapp.com/go/i/42";
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[`/search?q=${encodeURIComponent(qrUrl)}`]}>
          <LocationAndBackControls />
          <Routes>
            <Route path="/search" element={<SearchPage />} />
            <Route path="/go/:kind/:id" element={<div>QR Action Target</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    // Does not auto-redirect on mount/reload and skips /api/products
    expect(screen.getByTestId("current-url").textContent).toBe(`/search?q=${encodeURIComponent(qrUrl)}`);
    expect(screen.queryByText("QR Action Target")).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    const option = screen.getByRole("option");
    expect(option).toHaveTextContent("Open item quick action");
    expect(option).toHaveTextContent("/go/i/42");

    fireEvent.click(option);
    await waitFor(() => expect(screen.getByTestId("current-url").textContent).toBe("/go/i/42"));
    expect(screen.getByText("QR Action Target")).toBeInTheDocument();

    // Navigating back stays on /search?q=... without looping back to /go/i/42
    fireEvent.click(screen.getByRole("button", { name: "Browser Back" }));
    await waitFor(() =>
      expect(screen.getByTestId("current-url").textContent).toBe(`/search?q=${encodeURIComponent(qrUrl)}`)
    );
    expect(screen.queryByText("QR Action Target")).not.toBeInTheDocument();
  });
});
