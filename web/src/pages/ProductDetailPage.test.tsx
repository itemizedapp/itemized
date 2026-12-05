import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ProductDetailPage } from "./ProductDetailPage";

const MOCK_PRODUCT_RESPONSE = {
  product: {
    id: 1,
    name: "Coca-Cola Original Taste Soda",
    category_id: 1,
    category_name: "Beverages",
    default_location_id: 2,
    default_location_name: "Pantry",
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
    in_stock_count: 1,
    next_due_on_date: "2026-12-04",
    next_location_name: "Fridge",
    on_shopping_list: false,
    low_stock: false,
    low_stock_amount: null,
    due_soon: false,
    overdue: false,
  },
  variants: [
    {
      id: 10,
      product_id: 1,
      name: "Default",
      volume_value: null,
      volume_unit: null,
      weight_value: null,
      weight_unit: null,
      length_value: null,
      length_unit: null,
      barcodes: [{ id: 100, variant_id: 10, barcode: "049000028904", default_quantity: 1 }],
    },
    {
      id: 11,
      product_id: 1,
      name: "12-Pack",
      volume_value: null,
      volume_unit: null,
      weight_value: null,
      weight_unit: null,
      length_value: null,
      length_unit: null,
      barcodes: [],
    },
  ],
  items: [
    {
      id: 5,
      product_id: 1,
      product_name: "Coca-Cola Original Taste Soda",
      variant_id: 10,
      variant_name: "Default",
      location_id: 1,
      location_name: "Fridge",
      purchased_on_date: "2026-11-22",
      opened_on_date: null,
      due_on_date: "2026-12-04",
      consumed_on_date: null,
      notes: null,
    },
  ],
};

describe("ProductDetailPage responsive layout and variant/barcode management", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("renders accessible header actions, mobile item cards, and supports inline variant & barcode management", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/auth/status") {
        return new Response(JSON.stringify({ initialized: true, oidc_enabled: false, oidc_force: false, printers_enabled: true, user: { id: 1, email: "a@b.c", role: "admin" } }), { status: 200 });
      }
      if (url === "/api/products/1" && !init?.method) {
        return new Response(JSON.stringify(MOCK_PRODUCT_RESPONSE), { status: 200 });
      }
      if (url === "/api/locations") {
        return new Response(JSON.stringify({ locations: [{ id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" }] }), { status: 200 });
      }
      if (url === "/api/variants/10" && init?.method === "PATCH") {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url === "/api/variants/10/barcodes" && init?.method === "POST") {
        return new Response(JSON.stringify({ error: "barcode already exists" }), { status: 409 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/products/1"]}>
          <Routes>
            <Route path="/products/:id" element={<ProductDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => expect(screen.getByText("Coca-Cola Original Taste Soda")).toBeInTheDocument());

    // Header displays wrapping product name and category without truncating or showing location
    const titleEl = screen.getByRole("heading", { name: "Coca-Cola Original Taste Soda" });
    expect(titleEl.className).not.toContain("truncate");
    expect(titleEl.className).toContain("break-words");
    const categoryEl = screen.getByText("Beverages");
    expect(categoryEl.className).not.toContain("truncate");
    expect(categoryEl.className).toContain("break-words");
    expect(screen.queryByText(/Beverages\s*•/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Pantry/)).not.toBeInTheDocument();

    // Label Mode renders human-readable text rather than raw slug
    expect(screen.getByText("One label per item")).toBeInTheDocument();
    expect(screen.queryByText("per_item")).not.toBeInTheDocument();

    // Header wraps horizontally instead of forcing flex-col, and actions are right-aligned
    const header = screen.getByTestId("product-detail-header");
    expect(header).toHaveClass("flex-wrap");
    expect(header).not.toHaveClass("flex-col");
    const headerActions = screen.getByTestId("product-detail-header-actions");
    expect(headerActions).toHaveClass("ml-auto", "justify-end");

    // Accessible header buttons
    expect(screen.getByRole("button", { name: "Add to Shopping List" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Print Product Label" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Edit Product" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete Product" })).toBeInTheDocument();

    // Item omits #id, displays variant first without "Variant:" prefix, and has no inline per-item select
    expect(screen.getByTestId("item-variant-5").textContent).toBe("Default");
    expect(screen.queryByText("#5")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Variant for item #5")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Mobile variant for item #5")).not.toBeInTheDocument();

    // Mobile stacked item card exists and supports bulk selection + bulk variant update
    expect(screen.getByTestId("items-mobile-list")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Select item #5"));
    expect(screen.getByText("1 selected:")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Bulk variant"), { target: { value: "11" } });
    fireEvent.click(screen.getByRole("button", { name: "Set Variant" }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/items/bulk",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            action: "update_variant",
            item_ids: [5],
            variant_id: 11,
          }),
        })
      )
    );

    // Edit variant inline
    fireEvent.click(screen.getByRole("button", { name: "Edit variant Default" }));
    const editInput = screen.getByLabelText("Edit variant name");
    fireEvent.change(editInput, { target: { value: "12 oz Can" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/variants/10",
        expect.objectContaining({ method: "PATCH" })
      )
    );

    // Scan-to-fill barcode modal populates the variant's barcode input, and 409 error is surfaced
    fireEvent.click(screen.getByRole("button", { name: "Scan barcode for Default" }));
    const modalInput = screen.getByLabelText("Barcode or search input");
    fireEvent.change(modalInput, { target: { value: "049000028904" } });
    fireEvent.submit(modalInput.closest("form")!);

    const barcodeInput = screen.getByLabelText("Barcode for Default") as HTMLInputElement;
    expect(barcodeInput.value).toBe("049000028904");
    fireEvent.submit(barcodeInput.closest("form")!);
    await waitFor(() => expect(screen.getByText("barcode already exists")).toBeInTheDocument());
  });

  it("displays calculated rolling-average due days as ~X when use_average_for_due_date is enabled", async () => {
    const rollingResp = {
      ...MOCK_PRODUCT_RESPONSE,
      product: {
        ...MOCK_PRODUCT_RESPONSE.product,
        default_due_days: null,
        use_average_for_due_date: true,
        calculated_due_days: 14,
      },
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/products/1") {
          return new Response(JSON.stringify(rollingResp), { status: 200 });
        }
        return new Response(JSON.stringify({ locations: [] }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/products/1"]}>
          <Routes>
            <Route path="/products/:id" element={<ProductDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => expect(screen.getByTestId("default-due-days-value")).toHaveTextContent("~14"));
  });

  it("closes the Barcode Scan modal when clicking outside the dialog panel", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/products/1") {
          return new Response(JSON.stringify(MOCK_PRODUCT_RESPONSE), { status: 200 });
        }
        return new Response(JSON.stringify({ locations: [] }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/products/1"]}>
          <Routes>
            <Route path="/products/:id" element={<ProductDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const scanBtn = await waitFor(() => screen.getByRole("button", { name: "Scan barcode for Default" }));
    fireEvent.click(scanBtn);

    const dialog = screen.getByRole("dialog", { name: "Scan Variant Barcode" });
    const modalInput = screen.getByLabelText("Barcode or search input");

    // Clicking inside keeps the modal open
    fireEvent.mouseDown(modalInput);
    fireEvent.click(modalInput);
    expect(screen.getByRole("dialog", { name: "Scan Variant Barcode" })).toBeInTheDocument();

    // Clicking the backdrop closes the modal
    fireEvent.mouseDown(dialog);
    fireEvent.click(dialog);
    expect(screen.queryByRole("dialog", { name: "Scan Variant Barcode" })).not.toBeInTheDocument();
  });

  it("links the back button to location.state.from when navigated from search, defaulting to /", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/products/1") {
          return new Response(JSON.stringify(MOCK_PRODUCT_RESPONSE), { status: 200 });
        }
        return new Response(JSON.stringify({ locations: [] }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { unmount } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[{ pathname: "/products/1", state: { from: "/search?q=cola" } }]}>
          <Routes>
            <Route path="/products/:id" element={<ProductDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const searchBack = await waitFor(() => screen.getByRole("link", { name: "Back to search results" }));
    expect(searchBack).toHaveAttribute("href", "/search?q=cola");

    unmount();

    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/products/1"]}>
          <Routes>
            <Route path="/products/:id" element={<ProductDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const defaultBack = await waitFor(() => screen.getByRole("link", { name: "Back to inventory" }));
    expect(defaultBack).toHaveAttribute("href", "/");
  });

  it("renders all bulk item action controls at a uniform h-8 height", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/auth/status") {
          return new Response(JSON.stringify({ initialized: true, oidc_enabled: false, oidc_force: false, printers_enabled: true, user: { id: 1, email: "a@b.c", role: "admin" } }), { status: 200 });
        }
        if (url === "/api/products/1") {
          return new Response(JSON.stringify(MOCK_PRODUCT_RESPONSE), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(
            JSON.stringify({
              locations: [{ id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" }],
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/products/1"]}>
          <Routes>
            <Route path="/products/:id" element={<ProductDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => expect(screen.getByLabelText("Select item #5")).toBeInTheDocument());
    fireEvent.click(screen.getByLabelText("Select item #5"));

    const bulkBar = screen.getByText("1 selected:").closest("div")!;
    const bar = within(bulkBar);

    // Reveal conditional confirmation buttons (Move, Set Due, Set Variant)
    fireEvent.click(bar.getByRole("button", { name: "Bulk transfer location" }));
    fireEvent.click(screen.getByRole("button", { name: "Fridge" }));
    fireEvent.change(bar.getByLabelText("Bulk due date"), { target: { value: "2027-01-17" } });
    fireEvent.change(bar.getByLabelText("Bulk variant"), { target: { value: "11" } });

    const controls = [
      bar.getByRole("button", { name: "Consume" }),
      bar.getByRole("button", { name: "Open" }),
      bar.getByRole("button", { name: "Reprint Labels" }),
      bar.getByRole("button", { name: "Bulk transfer location" }),
      bar.getByRole("button", { name: "Move" }),
      bar.getByLabelText("Bulk due date"),
      bar.getByRole("button", { name: "Set Due" }),
      bar.getByLabelText("Bulk variant"),
      bar.getByRole("button", { name: "Set Variant" }),
    ];

    for (const control of controls) {
      expect(control).toHaveClass("h-8");
    }
  });

  it("omits print buttons and Label Mode when no printers are configured", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({ initialized: true, oidc_enabled: false, oidc_force: false, printers_enabled: false, user: { id: 1, email: "a@b.c", role: "member" } }),
            { status: 200 }
          );
        }
        if (url === "/api/products/1") {
          return new Response(JSON.stringify(MOCK_PRODUCT_RESPONSE), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations: [{ id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" }] }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/products/1"]}>
          <Routes>
            <Route path="/products/:id" element={<ProductDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => expect(screen.getByText("Coca-Cola Original Taste Soda")).toBeInTheDocument());

    // Header Print Label button and Label Mode metadata tile are omitted
    expect(screen.queryByRole("button", { name: "Print Product Label" })).not.toBeInTheDocument();
    expect(screen.queryByText("Label Mode")).not.toBeInTheDocument();
    expect(screen.queryByText("One label per item")).not.toBeInTheDocument();

    // Per-item Print buttons (mobile and desktop) are omitted
    expect(screen.queryByRole("button", { name: "Print" })).not.toBeInTheDocument();

    // Bulk action bar omits Reprint Labels
    fireEvent.click(screen.getByLabelText("Select item #5"));
    expect(screen.getByText("1 selected:")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reprint Labels" })).not.toBeInTheDocument();
  });

  it("removes product detail cache and invalidates inventory caches when deleting a product", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({ initialized: true, oidc_enabled: false, oidc_force: false, printers_enabled: false, user: { id: 1, email: "a@b.c", role: "admin" } }),
            { status: 200 }
          );
        }
        if (url === "/api/products/1" && (!init?.method || init.method === "GET")) {
          return new Response(JSON.stringify(MOCK_PRODUCT_RESPONSE), { status: 200 });
        }
        if (url === "/api/products/1" && init?.method === "DELETE") {
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations: [{ id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" }] }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      })
    );
    vi.spyOn(window, "confirm").mockReturnValue(true);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 15_000 } } });
    const removeSpy = vi.spyOn(qc, "removeQueries");
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");

    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/products/1"]}>
          <Routes>
            <Route path="/products/:id" element={<ProductDetailPage />} />
            <Route path="/" element={<div>Inventory Home</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => expect(screen.getByText("Coca-Cola Original Taste Soda")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Delete Product" }));

    expect(await screen.findByText("Inventory Home")).toBeInTheDocument();
    expect(removeSpy).toHaveBeenCalledWith({ queryKey: ["product", "1"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["products"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["product"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["quick-search"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["location"] });
  });

  it("renders cleanly when a variant omits barcodes in the API response", async () => {
    const responseWithoutBarcodes = {
      ...MOCK_PRODUCT_RESPONSE,
      variants: [
        {
          id: 12,
          product_id: 1,
          name: "Legacy Imported Variant",
          volume_value: null,
          volume_unit: null,
          weight_value: null,
          weight_unit: null,
          length_value: null,
          length_unit: null,
          // barcodes intentionally omitted (simulating legacy/partial payload)
        },
      ],
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({ initialized: true, oidc_enabled: false, oidc_force: false, printers_enabled: false, user: { id: 1, email: "a@b.c", role: "admin" } }),
            { status: 200 }
          );
        }
        if (url === "/api/products/1") {
          return new Response(JSON.stringify(responseWithoutBarcodes), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations: [] }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/products/1"]}>
          <Routes>
            <Route path="/products/:id" element={<ProductDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => expect(screen.getByText("Legacy Imported Variant")).toBeInTheDocument());
    expect(screen.getByLabelText("Barcode for Legacy Imported Variant")).toBeInTheDocument();
  });

  it("displays existing item notes and supports adding, editing, and clearing notes inline", async () => {
    let currentNotes: string | null = "Imported from legacy app";

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/auth/status") {
        return new Response(
          JSON.stringify({ initialized: true, oidc_enabled: false, oidc_force: false, printers_enabled: false, user: { id: 1, email: "a@b.c", role: "admin" } }),
          { status: 200 }
        );
      }
      if (url === "/api/products/1" && (!init?.method || init.method === "GET")) {
        return new Response(
          JSON.stringify({
            ...MOCK_PRODUCT_RESPONSE,
            items: [{ ...MOCK_PRODUCT_RESPONSE.items[0], notes: currentNotes }],
          }),
          { status: 200 }
        );
      }
      if (url === "/api/locations") {
        return new Response(JSON.stringify({ locations: [] }), { status: 200 });
      }
      if (url === "/api/items/5" && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body));
        currentNotes = body.notes ?? null;
        return new Response(
          JSON.stringify({ item: { ...MOCK_PRODUCT_RESPONSE.items[0], notes: currentNotes } }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/products/1"]}>
          <Routes>
            <Route path="/products/:id" element={<ProductDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => expect(screen.getByText("Coca-Cola Original Taste Soda")).toBeInTheDocument());

    const mobileList = screen.getByTestId("items-mobile-list");
    const desktopTable = screen.getByRole("table");

    // Existing note is rendered in both mobile card and desktop table
    expect(within(mobileList).getByText("Imported from legacy app")).toBeInTheDocument();
    expect(within(desktopTable).getByText("Imported from legacy app")).toBeInTheDocument();

    // Edit note from desktop table
    fireEvent.click(within(desktopTable).getByRole("button", { name: "Edit note for item #5" }));
    const desktopTextarea = within(desktopTable).getByLabelText("Notes for item #5");
    expect(desktopTextarea).toHaveValue("Imported from legacy app");
    fireEvent.change(desktopTextarea, { target: { value: "  Keep chilled  " } });
    fireEvent.click(within(desktopTable).getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/items/5",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ notes: "Keep chilled" }),
        })
      )
    );
    await waitFor(() => expect(within(mobileList).getByText("Keep chilled")).toBeInTheDocument());

    // Clear note from mobile card
    fireEvent.click(within(mobileList).getByRole("button", { name: "Edit note for item #5" }));
    const mobileTextarea = within(mobileList).getByLabelText("Notes for item #5");
    fireEvent.change(mobileTextarea, { target: { value: "   " } });
    fireEvent.click(within(mobileList).getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/items/5",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ notes: null }),
        })
      )
    );
    await waitFor(() =>
      expect(within(mobileList).getByRole("button", { name: "Add note for item #5" })).toBeInTheDocument()
    );

    // Add a new note to an item with null notes
    fireEvent.click(within(mobileList).getByRole("button", { name: "Add note for item #5" }));
    fireEvent.change(within(mobileList).getByLabelText("Notes for item #5"), {
      target: { value: "Opened Friday" },
    });
    fireEvent.click(within(mobileList).getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/items/5",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ notes: "Opened Friday" }),
        })
      )
    );
    await waitFor(() => expect(within(desktopTable).getByText("Opened Friday")).toBeInTheDocument());
  });

  it("ignores QR codes when scanning a variant barcode via the camera modal", async () => {
    const origSecure = Object.getOwnPropertyDescriptor(window, "isSecureContext");
    const origMediaDevices = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
    const origBarcodeDetector = Object.getOwnPropertyDescriptor(window, "BarcodeDetector");

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/products/1") {
          return new Response(JSON.stringify(MOCK_PRODUCT_RESPONSE), { status: 200 });
        }
        return new Response(JSON.stringify({ locations: [] }), { status: 200 });
      })
    );

    const stream = {
      getVideoTracks: () => [
        {
          getSettings: () => ({ deviceId: "cam-rear" }),
          getCapabilities: () => ({}),
          stop: vi.fn(),
        },
      ],
      getTracks: () => [{ stop: vi.fn() }],
    } as unknown as MediaStream;

    Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        getUserMedia: vi.fn().mockResolvedValue(stream),
        enumerateDevices: vi.fn().mockResolvedValue([]),
      },
      configurable: true,
    });
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);

    const detectWithQr = vi.fn().mockResolvedValue([
      { rawValue: "https://promo.example.com/qr", format: "qr_code" },
    ]);
    const detect1dOnly = vi.fn().mockResolvedValue([
      { rawValue: "https://promo.example.com/qr", format: "qr_code" },
      { rawValue: "049000028904", format: "upc_a" },
    ]);
    class MockBarcodeDetector {
      static async getSupportedFormats() {
        return ["qr_code", "upc_a", "ean_13"];
      }
      formats: string[];
      constructor(opts?: { formats?: string[] }) {
        this.formats = opts?.formats ?? [];
      }
      detect() {
        return this.formats.includes("qr_code") ? detectWithQr() : detect1dOnly();
      }
    }
    Object.defineProperty(window, "BarcodeDetector", {
      value: MockBarcodeDetector,
      configurable: true,
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    try {
      const { container } = render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={["/products/1"]}>
            <Routes>
              <Route path="/products/:id" element={<ProductDetailPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      );

      const scanBtn = await waitFor(() =>
        screen.getByRole("button", { name: "Scan barcode for Default" })
      );
      fireEvent.click(scanBtn);

      const dialog = screen.getByRole("dialog", { name: "Scan Variant Barcode" });
      fireEvent.click(within(dialog).getByRole("button", { name: "Start camera" }));

      const video = await waitFor(() => {
        const v = container.querySelector("video");
        expect(v).not.toBeNull();
        return v!;
      });
      Object.defineProperty(video, "readyState", { value: 4, configurable: true });
      Object.defineProperty(video, "videoWidth", { value: 1280, configurable: true });
      Object.defineProperty(video, "videoHeight", { value: 720, configurable: true });

      await waitFor(
        () => expect(screen.getByLabelText("Barcode for Default")).toHaveValue("049000028904"),
        { timeout: 2000 }
      );
      expect(detect1dOnly).toHaveBeenCalled();
      expect(detectWithQr).not.toHaveBeenCalled();
    } finally {
      if (origSecure) Object.defineProperty(window, "isSecureContext", origSecure);
      if (origMediaDevices) Object.defineProperty(navigator, "mediaDevices", origMediaDevices);
      if (origBarcodeDetector) {
        Object.defineProperty(window, "BarcodeDetector", origBarcodeDetector);
      } else {
        delete (window as unknown as Record<string, unknown>).BarcodeDetector;
      }
    }
  });

  it("omits per-item Open button for already-opened items and omits bulk Open when all selected items are opened", async () => {
    const productWithOpenedAndUnopened = {
      ...MOCK_PRODUCT_RESPONSE,
      product: { ...MOCK_PRODUCT_RESPONSE.product, name: "Beans, Black", in_stock_count: 2 },
      items: [
        {
          id: 50,
          product_id: 1,
          product_name: "Beans, Black",
          variant_id: 10,
          variant_name: "15 oz Can",
          location_id: 1,
          location_name: "Kitchen > Pantry",
          purchased_on_date: "2026-10-29",
          opened_on_date: "2026-11-28",
          due_on_date: "2028-10-28",
          consumed_on_date: null,
          notes: null,
        },
        {
          id: 51,
          product_id: 1,
          product_name: "Beans, Black",
          variant_id: 10,
          variant_name: "15 oz Can",
          location_id: 1,
          location_name: "Kitchen > Pantry",
          purchased_on_date: "2026-10-29",
          opened_on_date: null,
          due_on_date: "2028-10-28",
          consumed_on_date: null,
          notes: null,
        },
      ],
    };

    const runCheck = async (printersEnabled: boolean) => {
      const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({
              initialized: true,
              oidc_enabled: false,
              oidc_force: false,
              printers_enabled: printersEnabled,
              user: { id: 1, email: "a@b.c", role: "admin" },
            }),
            { status: 200 }
          );
        }
        if (url === "/api/products/1" && !init?.method) {
          return new Response(JSON.stringify(productWithOpenedAndUnopened), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(
            JSON.stringify({ locations: [{ id: 1, name: "Pantry", parent_id: null, is_freezer: false, hierarchy_name: "Kitchen > Pantry" }] }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      });
      vi.stubGlobal("fetch", fetchMock);

      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const { unmount } = render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={["/products/1"]}>
            <Routes>
              <Route path="/products/:id" element={<ProductDetailPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      );

      await waitFor(() => expect(screen.getByText("Beans, Black")).toBeInTheDocument());

      // Mobile list: opened item (first card) has no Open button and adjusts grid columns; unopened item (second card) has Open button.
      const mobileList = screen.getByTestId("items-mobile-list");
      const mobileCards = Array.from(mobileList.children) as HTMLElement[];
      expect(mobileCards).toHaveLength(2);
      expect(within(mobileCards[0]).queryByRole("button", { name: "Open" })).not.toBeInTheDocument();
      expect(within(mobileCards[0]).getByRole("button", { name: "Consume" })).toBeInTheDocument();
      const openedCardGrid = within(mobileCards[0]).getByRole("button", { name: "Consume" }).parentElement!;
      expect(openedCardGrid).toHaveClass(printersEnabled ? "grid-cols-2" : "grid-cols-1");

      expect(within(mobileCards[1]).getByRole("button", { name: "Open" })).toBeInTheDocument();
      const unopenedCardGrid = within(mobileCards[1]).getByRole("button", { name: "Consume" }).parentElement!;
      expect(unopenedCardGrid).toHaveClass(printersEnabled ? "grid-cols-3" : "grid-cols-2");

      // Desktop table: opened row has no Open button; unopened row has Open button.
      const desktopRows = screen.getAllByRole("row").slice(1);
      expect(desktopRows).toHaveLength(2);
      expect(within(desktopRows[0]).queryByRole("button", { name: "Open" })).not.toBeInTheDocument();
      expect(within(desktopRows[0]).getByRole("button", { name: "Consume" })).toBeInTheDocument();
      expect(within(desktopRows[1]).getByRole("button", { name: "Open" })).toBeInTheDocument();

      // Bulk selection: selecting only already-opened item #50 hides bulk Open button.
      fireEvent.click(screen.getByLabelText("Select item #50"));
      const bulkBar = screen.getByText("1 selected:").parentElement!;
      expect(within(bulkBar).getByRole("button", { name: "Consume" })).toBeInTheDocument();
      expect(within(bulkBar).queryByRole("button", { name: "Open" })).not.toBeInTheDocument();

      // Selecting unopened item #51 as well shows bulk Open button with semantic amber color tokens.
      fireEvent.click(screen.getByLabelText("Select item #51"));
      const mixedBulkBar = screen.getByText("2 selected:").parentElement!;
      expect(within(mixedBulkBar).getByRole("button", { name: "Consume" }).className).toContain("bg-amber-600");
      const bulkOpenBtn = within(mixedBulkBar).getByRole("button", { name: "Open" });
      expect(bulkOpenBtn.className).toContain("bg-amber-50");
      expect(bulkOpenBtn.className).toContain("border-amber-300");

      unmount();
    };

    await runCheck(true);
    await runCheck(false);
  });

  it("opens returned browser PDF batch URLs on bulk Reprint Labels and Quick Add Item", async () => {
    const batchBulkUrl = "/api/labels/batch/pdf?entity_type=item&ids=5,6&printer_id=1";
    const quickAddPdfUrl = "/api/labels/batch/pdf?entity_type=item&ids=7&printer_id=1";
    const twoItemProduct = {
      ...MOCK_PRODUCT_RESPONSE,
      product: { ...MOCK_PRODUCT_RESPONSE.product, in_stock_count: 2 },
      items: [
        MOCK_PRODUCT_RESPONSE.items[0],
        { ...MOCK_PRODUCT_RESPONSE.items[0], id: 6 },
      ],
    };

    const createObjectURLSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test-pdf");
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/auth/status") {
        return new Response(
          JSON.stringify({ initialized: true, oidc_enabled: false, oidc_force: false, printers_enabled: true, user: { id: 1, email: "a@b.c", role: "admin" } }),
          { status: 200 }
        );
      }
      if (url === "/api/products/1" && !init?.method) {
        return new Response(JSON.stringify(twoItemProduct), { status: 200 });
      }
      if (url === "/api/locations") {
        return new Response(JSON.stringify({ locations: [{ id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" }] }), { status: 200 });
      }
      if (url === "/api/items/bulk" && init?.method === "POST") {
        return new Response(JSON.stringify({ processed: 2, pdf_urls: [batchBulkUrl] }), { status: 200 });
      }
      if (url === "/api/items" && init?.method === "POST") {
        return new Response(JSON.stringify({ item: { id: 7 }, pdf_urls: [quickAddPdfUrl] }), { status: 201 });
      }
      if (url === "/api/items/5/open" && init?.method === "POST") {
        return new Response(JSON.stringify({ item: { id: 5 }, pdf_urls: ["/api/labels/item/5/pdf?printer_id=1"] }), { status: 200 });
      }
      if (url === batchBulkUrl || url === quickAddPdfUrl || url === "/api/labels/item/5/pdf?printer_id=1") {
        return new Response("%PDF-1.4\n%%EOF\n", { status: 200, headers: { "Content-Type": "application/pdf" } });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={["/products/1"]}>
            <Routes>
              <Route path="/products/:id" element={<ProductDetailPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      );

      await waitFor(() => expect(screen.getByLabelText("Select item #5")).toBeInTheDocument());
      fireEvent.click(screen.getByLabelText("Select item #5"));
      fireEvent.click(screen.getByLabelText("Select item #6"));
      fireEvent.click(screen.getByRole("button", { name: "Reprint Labels" }));

      await waitFor(() =>
        expect(fetchMock).toHaveBeenCalledWith(batchBulkUrl, expect.objectContaining({ credentials: "include" }))
      );

      fireEvent.click(screen.getByRole("button", { name: /Quick Add Item/i }));
      await waitFor(() =>
        expect(fetchMock).toHaveBeenCalledWith(quickAddPdfUrl, expect.objectContaining({ credentials: "include" }))
      );

      const desktopRows = screen.getAllByRole("row").slice(1);
      fireEvent.click(within(desktopRows[0]).getByRole("button", { name: "Open" }));
      await waitFor(() =>
        expect(fetchMock).toHaveBeenCalledWith(
          "/api/labels/item/5/pdf?printer_id=1",
          expect.objectContaining({ credentials: "include" })
        )
      );
    } finally {
      createObjectURLSpy.mockRestore();
    }
  });

  it("displays print_warnings on item Print, bulk Reprint Labels, and Quick Add actions", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        const method = init?.method || "GET";
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({
              initialized: true,
              oidc_enabled: false,
              oidc_force: false,
              printers_enabled: true,
              user: { id: 1, email: "a@b.c", role: "member" },
            }),
            { status: 200 }
          );
        }
        if (url === "/api/products/1") {
          return new Response(JSON.stringify(MOCK_PRODUCT_RESPONSE), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(
            JSON.stringify({
              locations: [{ id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" }],
            }),
            { status: 200 }
          );
        }
        if (url === "/api/items/5/print-label" && method === "POST") {
          return new Response(
            JSON.stringify({ ok: true, print_warnings: ["Zebra ZSB: ipp print-job failed"] }),
            { status: 200 }
          );
        }
        if (url === "/api/items/bulk" && method === "POST") {
          return new Response(
            JSON.stringify({ processed: 1, print_warnings: ["Zebra ZSB: bulk busy"] }),
            { status: 200 }
          );
        }
        if (url === "/api/items" && method === "POST") {
          return new Response(
            JSON.stringify({ items: [{ id: 99 }], print_warnings: ["Zebra ZSB: offline"] }),
            { status: 201 }
          );
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/products/1"]}>
          <Routes>
            <Route path="/products/:id" element={<ProductDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => expect(screen.getByLabelText("Select item #5")).toBeInTheDocument());

    // 1. Item-level Print button surfaces print_warnings
    const printButtons = screen.getAllByRole("button", { name: "Print" });
    fireEvent.click(printButtons[0]);
    expect(await screen.findByText("Print warning: Zebra ZSB: ipp print-job failed")).toBeInTheDocument();

    // 2. Bulk Reprint Labels surfaces print_warnings
    fireEvent.click(screen.getByLabelText("Select item #5"));
    fireEvent.click(screen.getByRole("button", { name: "Reprint Labels" }));
    expect(await screen.findByText("Print warning: Zebra ZSB: bulk busy")).toBeInTheDocument();

    // 3. Quick Add Item surfaces print_warnings
    fireEvent.click(screen.getByRole("button", { name: /Quick Add Item/i }));
    expect(await screen.findByText("Added 1 item. Print warning: Zebra ZSB: offline")).toBeInTheDocument();
  });

  it("renders Price History (Last Price, Lowest Price, unit price, grouped rows), empty state without $0.00, and inline item store/price editing", async () => {
    let patchBody: Record<string, unknown> | null = null;
    const populatedResponse = {
      ...MOCK_PRODUCT_RESPONSE,
      items: [
        {
          ...MOCK_PRODUCT_RESPONSE.items[0],
          store_id: 2,
          store_name: "Whole Foods",
          price_cents: 599,
        },
      ],
      price_history: {
        last_purchase: {
          price_cents: 599,
          store_id: 2,
          store_name: "Whole Foods",
          purchased_on_date: "2026-12-01",
          variant_id: 11,
          variant_name: "12-Pack",
          unit_price_cents: 37.4375,
          unit_price_unit: "oz",
        },
        lowest_price: {
          price_cents: 399,
          store_id: 1,
          store_name: "Aldi",
          purchased_on_date: "2026-11-15",
          variant_id: 10,
          variant_name: "Default",
          unit_price_cents: 24.9375,
          unit_price_unit: "oz",
        },
        entries: [
          {
            purchased_on_date: "2026-12-01",
            store_id: 2,
            store_name: "Whole Foods",
            variant_id: 11,
            variant_name: "12-Pack",
            quantity: 1,
            price_cents: 599,
            unit_price_cents: 37.4375,
            unit_price_unit: "oz",
          },
          {
            purchased_on_date: "2026-11-15",
            store_id: 1,
            store_name: "Aldi",
            variant_id: 10,
            variant_name: "Default",
            quantity: 3,
            price_cents: 399,
            unit_price_cents: 24.9375,
            unit_price_unit: "oz",
          },
        ],
      },
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({ initialized: true, printers_enabled: false, currency_code: "USD", user: { id: 1, email: "a@b.c", role: "member" } }),
            { status: 200 }
          );
        }
        if (url === "/api/products/1") {
          return new Response(JSON.stringify(populatedResponse), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations: [{ id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" }] }), { status: 200 });
        }
        if (url === "/api/store-layouts") {
          return new Response(
            JSON.stringify({
              store_layouts: [
                { id: 1, name: "Aldi", categories: [], created_at: "", updated_at: "" },
                { id: 2, name: "Whole Foods", categories: [], created_at: "", updated_at: "" },
              ],
            }),
            { status: 200 }
          );
        }
        if (url === "/api/items/5" && init?.method === "PATCH") {
          patchBody = JSON.parse(String(init.body)) as Record<string, unknown>;
          return new Response(JSON.stringify({ item: populatedResponse.items[0] }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { unmount } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/products/1"]}>
          <Routes>
            <Route path="/products/:id" element={<ProductDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const phSection = await screen.findByTestId("price-history-section");
    expect(within(phSection).getByText("Last Price")).toBeInTheDocument();
    expect(within(phSection).getByText("Lowest Price")).toBeInTheDocument();
    expect(within(phSection).getAllByText("$5.99").length).toBeGreaterThanOrEqual(1);
    expect(within(phSection).getAllByText("$3.99").length).toBeGreaterThanOrEqual(1);
    expect(within(phSection).getByText("($0.37 / oz)")).toBeInTheDocument();
    expect(within(phSection).getByText("($0.25 / oz)")).toBeInTheDocument();
    expect(within(phSection).getByText("×3")).toBeInTheDocument();

    // Edit item #5 store and price inline (mobile card)
    const mobileList = screen.getByTestId("items-mobile-list");
    fireEvent.click(within(mobileList).getByLabelText("Edit store or price for item #5"));
    fireEvent.change(within(mobileList).getByLabelText("Store for item #5"), { target: { value: "1" } });
    fireEvent.change(within(mobileList).getByLabelText("Price for item #5"), { target: { value: "4.25" } });
    fireEvent.click(within(mobileList).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(patchBody).not.toBeNull());
    expect(patchBody).toEqual({ store_id: 1, price_cents: 425 });
    unmount();

    // Empty price history shows clean message without $0.00
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/auth/status") {
          return new Response(JSON.stringify({ initialized: true, printers_enabled: false, currency_code: "USD", user: { id: 1, email: "a@b.c", role: "member" } }), { status: 200 });
        }
        if (url === "/api/products/1") {
          return new Response(JSON.stringify({ ...MOCK_PRODUCT_RESPONSE, price_history: { last_purchase: null, lowest_price: null, entries: [] } }), { status: 200 });
        }
        if (url === "/api/locations") return new Response(JSON.stringify({ locations: [] }), { status: 200 });
        if (url === "/api/store-layouts") return new Response(JSON.stringify({ store_layouts: [] }), { status: 200 });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      })
    );

    const qc2 = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc2}>
        <MemoryRouter initialEntries={["/products/1"]}>
          <Routes>
            <Route path="/products/:id" element={<ProductDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const emptyPh = await screen.findByTestId("price-history-section");
    expect(within(emptyPh).getByText("No store or price history recorded yet.")).toBeInTheDocument();
    expect(within(emptyPh).queryByText("$0.00")).not.toBeInTheDocument();
  });

  it("evaluates arithmetic expressions in inline item price editor", async () => {
    let patchBody: Record<string, unknown> | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({ initialized: true, printers_enabled: false, currency_code: "USD", user: { id: 1, email: "a@b.c", role: "member" } }),
            { status: 200 }
          );
        }
        if (url === "/api/products/1") {
          return new Response(
            JSON.stringify({
              ...MOCK_PRODUCT_RESPONSE,
              items: [
                {
                  id: 5,
                  product_id: 1,
                  variant_id: 1,
                  location_id: 1,
                  status: "in_stock",
                  store_id: 2,
                  store_name: "Whole Foods",
                  price_cents: 599,
                  purchased_on_date: "2026-12-01",
                  opened_on_date: null,
                  due_on_date: "2026-12-10",
                  location_name: "Fridge",
                  variant_name: "Default",
                  created_at: "2026-12-01T00:00:00Z",
                },
              ],
            }),
            { status: 200 }
          );
        }
        if (url === "/api/locations") return new Response(JSON.stringify({ locations: [] }), { status: 200 });
        if (url === "/api/store-layouts") {
          return new Response(JSON.stringify({ store_layouts: [{ id: 2, name: "Whole Foods", categories: [], created_at: "", updated_at: "" }] }), { status: 200 });
        }
        if (url === "/api/items/5" && init?.method === "PATCH") {
          patchBody = JSON.parse(String(init.body)) as Record<string, unknown>;
          return new Response(JSON.stringify({ item: MOCK_PRODUCT_RESPONSE.items[0] }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/products/1"]}>
          <Routes>
            <Route path="/products/:id" element={<ProductDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const mobileList = await screen.findByTestId("items-mobile-list");
    fireEvent.click(within(mobileList).getByLabelText("Edit store or price for item #5"));
    const priceInput = within(mobileList).getByLabelText("Price for item #5");
    fireEvent.change(priceInput, { target: { value: "9.99 / 3" } });
    fireEvent.blur(priceInput);
    expect(priceInput).toHaveValue("3.33");

    fireEvent.click(within(mobileList).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(patchBody).not.toBeNull());
    expect(patchBody).toEqual({ store_id: 2, price_cents: 333 });
  });
});
