import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const { prepareZXingModuleMock, readBarcodesMock } = vi.hoisted(() => ({
  prepareZXingModuleMock: vi.fn(),
  readBarcodesMock: vi.fn(),
}));

vi.mock("zxing-wasm/reader", () => ({
  prepareZXingModule: prepareZXingModuleMock,
  readBarcodes: readBarcodesMock,
}));

vi.mock("zxing-wasm/reader/zxing_reader.wasm?url", () => ({
  default: "/assets/zxing_reader-test.wasm",
}));

import { QuickSearchContent, QuickSearchModal } from "./QuickSearch";
import { SCANNER_CAMERA_DEFAULT_STORAGE_KEY } from "../utils/scannerPreferences";
import { Product } from "../api";

function makeProduct(overrides: Partial<Product>): Product {
  return {
    id: 1,
    name: "Product",
    category_id: 1,
    category_name: "Groceries",
    default_location_id: 1,
    default_location_name: "Pantry",
    default_due_days: 7,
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
    unopened_count: 1,
    next_due_on_date: null,
    on_shopping_list: false,
    low_stock: false,
    low_stock_amount: null,
    due_soon: false,
    overdue: false,
    ...overrides,
  };
}

describe("QuickSearch", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    prepareZXingModuleMock.mockReset();
    prepareZXingModuleMock.mockResolvedValue({});
    readBarcodesMock.mockReset();
    readBarcodesMock.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.useRealTimers();
    delete (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector;
  });

  it("renders rich metadata, status badges, matched item names with truncation, iOS-safe input, and no bulk/merge controls", async () => {
    const products: Product[] = [
      makeProduct({
        id: 10,
        name: "Leftovers",
        category_name: "Prepared Food",
        default_location_name: "Kitchen",
        next_location_name: "Freezer",
        in_stock_count: 2,
        next_due_on_date: "2026-12-10",
        overdue: true,
        matched_item_names: ["Chicken Tortilla Soup"],
      }),
      makeProduct({
        id: 11,
        name: "Meal Prep",
        category_name: "Prepared Food",
        default_location_name: "Fridge",
        in_stock_count: 3,
        next_due_on_date: "2026-12-18",
        due_soon: true,
        on_shopping_list: true,
        low_stock_amount: 2,
        matched_item_names: ["Tortilla Espanola", "Beef Chili", "Tomato Soup"],
      }),
      makeProduct({
        id: 12,
        name: "Tortilla Chips",
        category_name: "Snacks",
        default_location_name: "Pantry",
        in_stock_count: 0,
        on_shopping_list: true,
        manually_added_to_shopping_list: true,
      }),
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ products }), { status: 200 }))
    );

    const onSelect = vi.fn();
    const onClose = vi.fn();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={qc}>
        <QuickSearchModal open={true} onClose={onClose} onSelectProduct={onSelect} />
      </QueryClientProvider>
    );

    const input = screen.getByPlaceholderText("Search products...") as HTMLInputElement;
    expect(input.className).toContain("text-base");
    expect(input.className).toContain("sm:text-sm");

    fireEvent.change(input, { target: { value: "tortilla" } });

    const listbox = await screen.findByRole("listbox", { name: "Search results" });
    const options = within(listbox).getAllByRole("option");
    expect(options).toHaveLength(3);

    // Row 1: Leftovers · Chicken Tortilla Soup, next_location_name ("Freezer"), Overdue badge, stock pill
    expect(options[0]).toHaveTextContent("Leftovers · Chicken Tortilla Soup");
    expect(options[0]).toHaveTextContent("Prepared Food • Freezer");
    expect(options[0]).toHaveTextContent("2 in stock");
    expect(options[0]).toHaveTextContent("Overdue (2026-12-10)");

    // Row 2: >2 matched item names truncated with "+1 more", fallback to default_location_name ("Fridge"), Due + Need 2 badges
    expect(options[1]).toHaveTextContent("Meal Prep · Tortilla Espanola, Beef Chili +1 more");
    expect(options[1]).toHaveTextContent("Prepared Food • Fridge");
    expect(options[1]).toHaveTextContent("3 in stock");
    expect(options[1]).toHaveTextContent("Due 2026-12-18");
    expect(options[1]).toHaveTextContent("Need 2");

    // Row 3: 0 in stock, manual Shopping List badge
    expect(options[2]).toHaveTextContent("Tortilla Chips");
    expect(options[2]).toHaveTextContent("Snacks • Pantry");
    expect(options[2]).toHaveTextContent("0 in stock");
    expect(options[2]).toHaveTextContent("Shopping List");

    // No checkboxes or merge controls
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Merge/i })).not.toBeInTheDocument();
  });

  it("supports ArrowDown, ArrowUp wrapping, Enter selection, and Escape closing while input is focused", async () => {
    const products: Product[] = [
      makeProduct({ id: 1, name: "Whole Milk", in_stock_count: 2 }),
      makeProduct({ id: 2, name: "Almond Milk", in_stock_count: 1 }),
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ products }), { status: 200 }))
    );

    const onSelect = vi.fn();
    const onClose = vi.fn();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={qc}>
        <QuickSearchModal open={true} onClose={onClose} onSelectProduct={onSelect} />
      </QueryClientProvider>
    );

    const input = screen.getByPlaceholderText("Search products...");
    fireEvent.change(input, { target: { value: "milk" } });

    const options = await screen.findAllByRole("option");
    expect(options[0]).toHaveAttribute("aria-selected", "true");
    expect(options[1]).toHaveAttribute("aria-selected", "false");

    // ArrowDown selects second option; another ArrowDown wraps back to first
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(options[1]).toHaveAttribute("aria-selected", "true");
    expect(input).toHaveAttribute("aria-activedescendant", options[1].id);

    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(options[0]).toHaveAttribute("aria-selected", "true");

    // ArrowUp wraps to last option, Enter selects it
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(options[1]).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(products[1]);

    // Escape while input is focused closes modal
    input.focus();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows empty-results state and Clear search resets query", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ products: [] }), { status: 200 }))
    );

    const onQueryChange = vi.fn();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <QuickSearchContent
          mode="page"
          query="nonexistent"
          onQueryChange={onQueryChange}
          onSelectProduct={vi.fn()}
        />
      </QueryClientProvider>
    );

    expect(await screen.findByText("No products match this search.")).toBeInTheDocument();
    expect(screen.getByRole("separator")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(onQueryChange).toHaveBeenCalledWith("");

    rerender(
      <QueryClientProvider client={qc}>
        <QuickSearchContent
          mode="page"
          query=""
          onQueryChange={onQueryChange}
          onSelectProduct={vi.fn()}
        />
      </QueryClientProvider>
    );
    expect(screen.queryByRole("separator")).not.toBeInTheDocument();
    expect(screen.queryByText("No products match this search.")).not.toBeInTheDocument();
  });

  it("renders matched variant names and combines variant and item matches with deduplication and truncation", async () => {
    const products: Product[] = [
      makeProduct({
        id: 20,
        name: "Pasta",
        category_name: "Pantry",
        default_location_name: "Cupboard",
        in_stock_count: 2,
        matched_variant_names: ["Spaghetti 16 oz Box"],
      }),
      makeProduct({
        id: 21,
        name: "Meal Prep",
        category_name: "Prepared Food",
        default_location_name: "Freezer",
        in_stock_count: 4,
        matched_variant_names: ["Penne 16 oz Box", "Whole Wheat Penne"],
        matched_item_names: ["penne 16 oz box", "Baked Ziti"],
      }),
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ products }), { status: 200 }))
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <QuickSearchModal open={true} onClose={vi.fn()} onSelectProduct={vi.fn()} />
      </QueryClientProvider>
    );

    const input = screen.getByPlaceholderText("Search products...");
    fireEvent.change(input, { target: { value: "pasta" } });

    const options = await screen.findAllByRole("option");
    expect(options).toHaveLength(2);
    expect(options[0]).toHaveTextContent("Pasta · Spaghetti 16 oz Box");
    expect(options[1]).toHaveTextContent("Meal Prep · Penne 16 oz Box, Whole Wheat Penne +1 more");
  });

  it("renders a single header X button that clears text or whitespace before dismissing, while Escape dismisses immediately", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ products: [] }), { status: 200 }))
    );

    const onClose = vi.fn();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={qc}>
        <QuickSearchModal open={true} onClose={onClose} onSelectProduct={vi.fn()} />
      </QueryClientProvider>
    );

    const input = screen.getByPlaceholderText("Search products...") as HTMLInputElement;

    // Empty modal renders the camera toggle and a single trailing Close Quick Search button
    expect(screen.getAllByRole("button")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Scan with camera" })).toBeInTheDocument();
    const initialBtn = screen.getByRole("button", { name: "Close Quick Search" });
    expect(initialBtn).toHaveAttribute("title", "Close Quick Search");
    expect(screen.queryByRole("button", { name: "Clear search" })).not.toBeInTheDocument();

    // Non-empty text keeps the camera toggle and only Clear search in the fixed X slot
    fireEvent.change(input, { target: { value: "milk" } });
    expect(screen.getAllByRole("button")).toHaveLength(2);
    const clearBtn = screen.getByRole("button", { name: "Clear search" });
    expect(clearBtn).toHaveAttribute("title", "Clear search");
    expect(screen.queryByRole("button", { name: "Close Quick Search" })).not.toBeInTheDocument();

    // First click clears text, keeps modal open, and refocuses the input
    input.blur();
    fireEvent.click(clearBtn);
    expect(input.value).toBe("");
    expect(onClose).not.toHaveBeenCalled();
    expect(input).toHaveFocus();

    // Second click once empty dismisses the modal
    const closeBtn = screen.getByRole("button", { name: "Close Quick Search" });
    expect(closeBtn).toHaveAttribute("title", "Close Quick Search");
    fireEvent.click(closeBtn);
    expect(onClose).toHaveBeenCalledTimes(1);

    // Whitespace-only input also renders only Clear search (plus camera toggle) and clears first
    onClose.mockClear();
    fireEvent.change(input, { target: { value: "   " } });
    expect(screen.getAllByRole("button")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Close Quick Search" })).not.toBeInTheDocument();
    const whitespaceClearBtn = screen.getByRole("button", { name: "Clear search" });
    expect(whitespaceClearBtn).toHaveAttribute("title", "Clear search");

    input.blur();
    fireEvent.click(whitespaceClearBtn);
    expect(input.value).toBe("");
    expect(onClose).not.toHaveBeenCalled();
    expect(input).toHaveFocus();

    // Escape still dismisses immediately even when text is entered
    fireEvent.change(input, { target: { value: "milk" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("detects itemized QR URLs without calling /api/products and navigates on Enter or click", () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ products: [] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const onNavigate = vi.fn();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={qc}>
        <QuickSearchModal
          open={true}
          onClose={vi.fn()}
          onSelectProduct={vi.fn()}
          onNavigate={onNavigate}
        />
      </QueryClientProvider>
    );

    const input = screen.getByPlaceholderText("Search products...");
    fireEvent.change(input, { target: { value: "https://my.itemizedapp.com/go/i/42" } });

    // Does not auto-redirect on input change and skips /api/products
    expect(onNavigate).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByText("No products match this search.")).not.toBeInTheDocument();

    const option = screen.getByRole("option");
    expect(option).toHaveTextContent("Open item quick action");
    expect(option).toHaveTextContent("/go/i/42");
    expect(option).toHaveAttribute("aria-selected", "true");

    // Clicking the option navigates straight to the extracted /go path
    fireEvent.click(option);
    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(onNavigate).toHaveBeenCalledWith("/go/i/42");

    // Enter navigates for product and subpath location QR URLs as well
    fireEvent.change(input, { target: { value: "https://other.example/itemized/go/l/3" } });
    const locOption = screen.getByRole("option");
    expect(locOption).toHaveTextContent("Open location quick action");
    expect(locOption).toHaveTextContent("/go/l/3");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onNavigate).toHaveBeenCalledWith("/go/l/3");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("resolves bare legacy UUIDs via /api/scan/resolve on Enter and shows no-matches when unknown", async () => {
    const knownUuid = "11111111-2222-3333-4444-555555555555";
    const unknownUuid = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/scan/resolve") {
        const body = JSON.parse(String(init?.body || "{}")) as { input?: string };
        if (body.input === knownUuid) {
          return new Response(
            JSON.stringify({ kind: "product", product: makeProduct({ id: 77, name: "Oats" }), items: [] }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ kind: "unknown", input: body.input }), { status: 200 });
      }
      return new Response(JSON.stringify({ products: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const onNavigate = vi.fn();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={qc}>
        <QuickSearchModal
          open={true}
          onClose={vi.fn()}
          onSelectProduct={vi.fn()}
          onNavigate={onNavigate}
        />
      </QueryClientProvider>
    );

    const input = screen.getByPlaceholderText("Search products...");
    fireEvent.change(input, { target: { value: knownUuid } });
    expect(screen.getByRole("option")).toHaveTextContent("Look up scanned ID");
    expect(onNavigate).not.toHaveBeenCalled();

    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(onNavigate).toHaveBeenCalledWith("/products/77"));

    fireEvent.change(input, { target: { value: unknownUuid } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(await screen.findByText("No products match this search.")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith(
      expect.stringContaining("/api/products"),
      expect.anything()
    );
  });

  it("keeps camera OFF by default even when Scanner Camera is On, scans QR and barcodes, and cleans up stream/timer on Escape", async () => {
    window.localStorage.setItem(SCANNER_CAMERA_DEFAULT_STORAGE_KEY, "on");

    const stopTrack = vi.fn();
    const mockStream = {
      getTracks: () => [{ stop: stopTrack }],
      getVideoTracks: () => [{ stop: stopTrack, getSettings: () => ({}), getCapabilities: () => ({}) }],
    };
    const getUserMedia = vi.fn(async () => mockStream);
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia,
        enumerateDevices: vi.fn(async () => []),
      },
    });
    Object.defineProperty(HTMLMediaElement.prototype, "play", {
      configurable: true,
      value: vi.fn(async () => {}),
    });
    Object.defineProperty(HTMLMediaElement.prototype, "pause", {
      configurable: true,
      value: vi.fn(),
    });
    Object.defineProperty(HTMLMediaElement.prototype, "readyState", {
      configurable: true,
      get: () => 2,
    });

    let detectedValues: Array<{ rawValue: string; format: string }> = [];
    class FakeBarcodeDetector {
      static async getSupportedFormats() {
        return ["qr_code", "upc_a", "code_128"];
      }
      async detect() {
        const next = detectedValues;
        detectedValues = [];
        return next;
      }
    }
    (window as unknown as { BarcodeDetector: unknown }).BarcodeDetector = FakeBarcodeDetector;

    let rafCb: FrameRequestCallback | null = null;
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      rafCb = cb;
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());

    const fetchMock = vi.fn(async (url: string) => {
      if (url.startsWith("/api/products?status=all&q=012345678905")) {
        return new Response(
          JSON.stringify({ products: [makeProduct({ id: 55, name: "Whole Milk" })] }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ products: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const onNavigate = vi.fn();
    const onClose = vi.fn();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <QuickSearchModal
          open={true}
          onClose={onClose}
          onSelectProduct={vi.fn()}
          onNavigate={onNavigate}
        />
      </QueryClientProvider>
    );

    // Camera starts OFF even though localStorage Scanner Camera is "on"
    expect(getUserMedia).not.toHaveBeenCalled();
    const camBtn = screen.getByRole("button", { name: "Scan with camera" });
    expect(camBtn).toHaveAttribute("aria-pressed", "false");

    // 1. Scanning a retail barcode stops the camera and populates the search query with results
    fireEvent.click(camBtn);
    await waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(rafCb).not.toBeNull());

    detectedValues = [{ rawValue: "012345678905", format: "upc_a" }];
    await act(async () => {
      await (rafCb as FrameRequestCallback)(0);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 260));
    });

    await waitFor(() =>
      expect((screen.getByPlaceholderText("Search products...") as HTMLInputElement).value).toBe(
        "012345678905"
      )
    );
    expect(screen.getByRole("button", { name: "Scan with camera" })).toHaveAttribute("aria-pressed", "false");
    expect(stopTrack).toHaveBeenCalled();
    expect(await screen.findByText("Whole Milk")).toBeInTheDocument();

    // 2. Scanning an itemized QR code navigates directly after the lock-on hold
    rafCb = null;
    fireEvent.click(screen.getByRole("button", { name: "Scan with camera" }));
    await waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(rafCb).not.toBeNull());

    detectedValues = [{ rawValue: "https://itemized.local/go/i/9", format: "qr_code" }];
    await act(async () => {
      await (rafCb as FrameRequestCallback)(0);
    });
    expect(onNavigate).not.toHaveBeenCalled();
    await waitFor(() => expect(onNavigate).toHaveBeenCalledWith("/go/i/9"), { timeout: 1000 });

    // 3. Pressing Escape during a pending QR lock-on hold stops the stream and cancels navigation
    onNavigate.mockClear();
    onClose.mockClear();
    stopTrack.mockClear();
    rafCb = null;
    fireEvent.click(screen.getByRole("button", { name: "Scan with camera" }));
    await waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(rafCb).not.toBeNull());

    detectedValues = [{ rawValue: "https://itemized.local/go/p/88", format: "qr_code" }];
    await act(async () => {
      await (rafCb as FrameRequestCallback)(0);
    });
    fireEvent.keyDown(screen.getByPlaceholderText("Search products..."), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <QueryClientProvider client={qc}>
        <QuickSearchModal
          open={false}
          onClose={onClose}
          onSelectProduct={vi.fn()}
          onNavigate={onNavigate}
        />
      </QueryClientProvider>
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 260));
    });
    expect(stopTrack).toHaveBeenCalled();
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it("renders inline multi-location breakdowns consistent with ProductsPage, including +N more tooltip and single-location unchanged", async () => {
    const products = [
      makeProduct({
        id: 50,
        name: "Single Loc",
        category_name: "Pantry",
        in_stock_count: 8,
        next_location_name: "HWR",
        location_counts: [{ location_id: 1, location_name: "HWR", count: 8 }],
      }),
      makeProduct({
        id: 51,
        name: "Thai Basil",
        category_name: "Spices",
        in_stock_count: 8,
        next_location_name: "HWR",
        location_counts: [
          { location_id: 1, location_name: "HWR", count: 7 },
          { location_id: 2, location_name: "Guest Room", count: 1 },
        ],
      }),
      makeProduct({
        id: 52,
        name: "Four Loc",
        category_name: "Spices",
        in_stock_count: 9,
        next_location_name: "HWR",
        location_counts: [
          { location_id: 1, location_name: "HWR", count: 5 },
          { location_id: 2, location_name: "Guest Room", count: 2 },
          { location_id: 3, location_name: "Garage", count: 1 },
          { location_id: 4, location_name: "Cellar", count: 1 },
        ],
      }),
      makeProduct({
        id: 53,
        name: "Empty Stock",
        category_name: "Misc",
        in_stock_count: 0,
        next_location_name: "",
        default_location_name: "Cupboard",
        location_counts: [],
      }),
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ products }), { status: 200 }))
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <QuickSearchModal open={true} onClose={vi.fn()} onSelectProduct={vi.fn()} />
      </QueryClientProvider>
    );

    fireEvent.change(screen.getByPlaceholderText("Search products..."), {
      target: { value: "loc" },
    });

    const options = await screen.findAllByRole("option");
    expect(options).toHaveLength(4);
    expect(options[0]).toHaveTextContent("Pantry • HWR");
    expect(options[0]).not.toHaveTextContent("HWR (8)");
    expect(within(options[1]).getByText("Spices")).toBeInTheDocument();
    expect(within(options[1]).getByTitle("HWR (7), Guest Room (1)")).toHaveTextContent(
      "7HWR1Guest Room"
    );
    expect(within(options[2]).getByText("Spices")).toBeInTheDocument();
    expect(
      within(options[2]).getByTitle("HWR (5), Guest Room (2), Garage (1), Cellar (1)")
    ).toHaveTextContent("5HWR2Guest Room+2 more");
    expect(options[3]).toHaveTextContent("Misc • Cupboard");
  });

  it("dims parent prefixes on category, single/fallback location, and multi-location results", async () => {
    const products = [
      makeProduct({
        id: 60,
        name: "Single Nested",
        category_name: "Food > Dairy",
        in_stock_count: 1,
        next_location_name: "Kitchen > Fridge > Top Shelf",
        location_counts: [
          { location_id: 1, location_name: "Kitchen > Fridge > Top Shelf", count: 1 },
        ],
      }),
      makeProduct({
        id: 61,
        name: "Multi Nested",
        category_name: "Food > Pantry",
        in_stock_count: 3,
        location_counts: [
          { location_id: 1, location_name: "Kitchen > Fridge", count: 2 },
          { location_id: 2, location_name: "Garage > Rack", count: 1 },
        ],
      }),
      makeProduct({
        id: 62,
        name: "Fallback Nested",
        category_name: "Food > Dry",
        in_stock_count: 0,
        next_location_name: "",
        default_location_name: "Kitchen > Cupboard",
        location_counts: [],
      }),
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ products }), { status: 200 }))
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <QuickSearchModal open={true} onClose={vi.fn()} onSelectProduct={vi.fn()} />
      </QueryClientProvider>
    );

    fireEvent.change(screen.getByPlaceholderText("Search products..."), {
      target: { value: "nested" },
    });

    const options = await screen.findAllByRole("option");
    expect(options).toHaveLength(3);

    const singleDimmed = Array.from(options[0].querySelectorAll("span.opacity-60")).map(
      (el) => el.textContent
    );
    expect(singleDimmed).toEqual(["Food > ", "Kitchen > Fridge > "]);
    expect(options[0]).toHaveTextContent("Food > Dairy • Kitchen > Fridge > Top Shelf");

    const multiDimmed = Array.from(options[1].querySelectorAll("span.opacity-60")).map(
      (el) => el.textContent
    );
    expect(multiDimmed).toEqual(["Food > ", "Kitchen > ", "Garage > "]);

    const fallbackDimmed = Array.from(options[2].querySelectorAll("span.opacity-60")).map(
      (el) => el.textContent
    );
    expect(fallbackDimmed).toEqual(["Food > ", "Kitchen > "]);
  });
});
