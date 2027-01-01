import React, { useState } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MobileDockContext } from "../components/Layout";
import { ProductDetailPage } from "./ProductDetailPage";


function chooseMenuItem(label: string) {
  fireEvent.click(screen.getByRole("menuitem", { name: label }));
}

function openItemMenu(
  scope: HTMLElement,
  kind: "desktop" | "mobile",
  itemId: number
) {
  const name = kind === "desktop" ? `Actions for item #${itemId}` : `Mobile actions for item #${itemId}`;
  fireEvent.click(within(scope).getByRole("button", { name }));
}

function editItemViaMenu(scope: HTMLElement, kind: "desktop" | "mobile", itemId: number) {
  openItemMenu(scope, kind, itemId);
  chooseMenuItem("Edit");
}

function editMenuPrintItem(itemId: number) {
  const desktopRow = screen.getByTestId(`item-desktop-row-${itemId}`);
  openItemMenu(desktopRow, "desktop", itemId);
  chooseMenuItem("Print Label");
}

function expandVariantBarcode(variantId: number) {
  const card = screen.getByTestId(`variant-card-${variantId}`);
  fireEvent.click(within(card).getByRole("button", { name: "+ Add barcode" }));
}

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
    count_value: null,
    count_unit: null,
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
      count_value: null,
      count_unit: null,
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
      count_value: null,
      count_unit: null,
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

    // Accessible header controls: Add to List, neutral secondary Edit, and Product actions menu
    expect(screen.getByRole("button", { name: "Add to Shopping List" })).toBeInTheDocument();
    const editProductLink = screen.getByRole("link", { name: "Edit Product" });
    expect(editProductLink).toBeInTheDocument();
    expect(editProductLink).not.toHaveClass("bg-indigo-600");
    expect(editProductLink).toHaveClass("border");
    fireEvent.click(screen.getByRole("button", { name: "Product actions" }));
    const headerMenu = screen.getByRole("menu", { name: "Product actions" });
    expect(within(headerMenu).getByRole("menuitem", { name: "Print Label" })).toBeInTheDocument();
    expect(within(headerMenu).getByRole("menuitem", { name: "Delete Product" })).toHaveClass("text-rose-700");
    expect(headerMenu.querySelectorAll(".border-t")).toHaveLength(1);
    fireEvent.keyDown(document, { key: "Escape" });

    // Item omits #id, displays variant first without "Variant:" prefix, and has no inline per-item select
    const variantLabels = screen.getAllByTestId("item-variant-5");
    expect(variantLabels.length).toBeGreaterThanOrEqual(2);
    for (const label of variantLabels) expect(label.textContent).toBe("Default");
    expect(screen.queryByText("#5")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Variant for item #5")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Mobile variant for item #5")).not.toBeInTheDocument();

    // Mobile stacked item card exists and supports bulk selection + bulk variant update via ItemEditModal
    expect(screen.getByTestId("items-mobile-list")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Select item #5"));
    const bulkBar = screen.getByTestId("items-bulk-bar");
    expect(bulkBar).toHaveTextContent("1 selected:");

    fireEvent.click(within(bulkBar).getByRole("button", { name: "Edit" }));
    const editDialog = screen.getByTestId("item-edit-modal");
    expect(editDialog.className).toContain("pb-[env(safe-area-inset-bottom)]");
    expect(editDialog.className).toContain("sm:pb-0");
    fireEvent.change(within(editDialog).getByLabelText("Edit variant"), { target: { value: "11" } });
    fireEvent.click(within(editDialog).getByRole("button", { name: "Save Changes" }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/items/5",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ variant_id: 11 }),
        })
      )
    );

    // Edit variant via VariantModal from the variant ActionMenu
    fireEvent.click(screen.getByRole("button", { name: "Actions for variant Default" }));
    chooseMenuItem("Edit Variant");
    const variantDialog = screen.getByTestId("variant-modal");
    const editInput = within(variantDialog).getByLabelText("Variant name");
    fireEvent.change(editInput, { target: { value: "12 oz Can" } });
    fireEvent.click(within(variantDialog).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/variants/10",
        expect.objectContaining({ method: "PATCH" })
      )
    );

    // Scan-to-fill barcode modal populates the variant's barcode input, and 409 error is surfaced
    expandVariantBarcode(10);
    fireEvent.click(screen.getByRole("button", { name: "Scan barcode for Default" }));
    const modalInput = screen.getByLabelText("Barcode or search input");
    fireEvent.change(modalInput, { target: { value: "049000028904" } });
    fireEvent.submit(modalInput.closest("form")!);

    const barcodeInput = screen.getByLabelText("Barcode for Default") as HTMLInputElement;
    expect(barcodeInput.value).toBe("049000028904");
    const addBarcodeBtn = within(barcodeInput.closest("form")!).getByRole("button", { name: "Add" });
    expect(addBarcodeBtn.className).toContain("hover:text-white");
    expect(addBarcodeBtn.className).not.toContain("hover:text-slate-900");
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

    await waitFor(() => expect(screen.getByTestId("variant-card-10")).toBeInTheDocument());
    expandVariantBarcode(10);
    const scanBtn = screen.getByRole("button", { name: "Scan barcode for Default" });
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

  it("renders all bulk item action controls at a uniform h-8 height in the floating bar", async () => {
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

    const bulkBar = screen.getByTestId("items-bulk-bar");
    const bar = within(bulkBar);

    const controls = [
      bar.getByRole("button", { name: "Clear selection" }),
      bar.getByRole("button", { name: "Consume" }),
      bar.getByRole("button", { name: "Edit" }),
      bulkBar.querySelector('button[aria-haspopup="menu"]') as HTMLElement,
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

    // Header Print Label menu item and Label Mode metadata tile are omitted, without a leading divider
    fireEvent.click(screen.getByRole("button", { name: "Product actions" }));
    const headerMenu = screen.getByRole("menu", { name: "Product actions" });
    expect(within(headerMenu).queryByRole("menuitem", { name: "Print Label" })).not.toBeInTheDocument();
    expect(within(headerMenu).getByRole("menuitem", { name: "Delete Product" })).toBeInTheDocument();
    expect(headerMenu.querySelectorAll(".border-t")).toHaveLength(0);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByText("Label Mode")).not.toBeInTheDocument();
    expect(screen.queryByText("One label per item")).not.toBeInTheDocument();

    // Item ActionMenus omit Print Label
    const mobileCard = screen.getByTestId("item-mobile-card-5");
    openItemMenu(mobileCard, "mobile", 5);
    expect(screen.queryByRole("menuitem", { name: "Print Label" })).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Delete Item" })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });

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
    fireEvent.click(screen.getByRole("button", { name: "Product actions" }));
    chooseMenuItem("Delete Product");
    const confirmDialog = await screen.findByRole("dialog", { name: "Delete Product" });
    expect(confirmDialog).toHaveTextContent("Delete Coca-Cola Original Taste Soda and all its items?");
    fireEvent.click(within(confirmDialog).getByRole("button", { name: "Delete Product" }));

    expect(await screen.findByText("Inventory Home")).toBeInTheDocument();
    expect(removeSpy).toHaveBeenCalledWith({ queryKey: ["product", "1"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["products"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["product"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["quick-search"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["location"] });
  });

  it("cancels header Delete Product and displays inline role=alert error on DELETE failure", async () => {
    let deleteAttempts = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/products/1" && init?.method === "DELETE") {
          deleteAttempts += 1;
          return new Response(JSON.stringify({ error: "Cannot delete product" }), { status: 409 });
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
            <Route path="/" element={<div>Inventory Home</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => expect(screen.getByText("Coca-Cola Original Taste Soda")).toBeInTheDocument());

    // Cancel via Escape sends no DELETE
    fireEvent.click(screen.getByRole("button", { name: "Product actions" }));
    chooseMenuItem("Delete Product");
    expect(await screen.findByRole("dialog", { name: "Delete Product" })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Delete Product" })).not.toBeInTheDocument()
    );
    expect(deleteAttempts).toBe(0);

    // Failed DELETE keeps dialog open with inline alert
    fireEvent.click(screen.getByRole("button", { name: "Product actions" }));
    chooseMenuItem("Delete Product");
    const confirmDialog = await screen.findByRole("dialog", { name: "Delete Product" });
    fireEvent.click(within(confirmDialog).getByRole("button", { name: "Delete Product" }));
    expect(await within(confirmDialog).findByRole("alert")).toHaveTextContent("Cannot delete product");
    expect(deleteAttempts).toBe(1);
    expect(screen.getByRole("dialog", { name: "Delete Product" })).toBeInTheDocument();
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
          count_value: null,
          count_unit: null,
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
    const variantCard = screen.getByTestId("variant-card-12");
    expect(within(variantCard).getByRole("button", { name: "+ Add barcode" })).toBeInTheDocument();
    expect(within(variantCard).getByRole("button", { name: "Actions for variant Legacy Imported Variant" })).toBeInTheDocument();
    fireEvent.click(within(variantCard).getByRole("button", { name: "+ Add barcode" }));
    expect(screen.getByLabelText("Barcode for Legacy Imported Variant")).toBeInTheDocument();
  });

  it("displays existing item notes and supports adding, editing, and clearing notes via ItemEditModal", async () => {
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

    // Existing note is rendered in both mobile card (with light-mode bg-slate-50 contrast) and desktop table
    const mobileNote = within(mobileList).getByText("Imported from legacy app");
    expect(mobileNote).toBeInTheDocument();
    expect(mobileNote.parentElement).toHaveClass("bg-slate-50");
    expect(within(desktopTable).getByText("Imported from legacy app")).toBeInTheDocument();

    // Edit note from desktop item ActionMenu -> ItemEditModal
    editItemViaMenu(desktopTable, "desktop", 5);
    let editModal = screen.getByTestId("item-edit-modal");
    const notesTextarea = within(editModal).getByLabelText("Edit notes");
    expect(notesTextarea).toHaveValue("Imported from legacy app");
    fireEvent.change(notesTextarea, { target: { value: "  Keep chilled  " } });
    fireEvent.click(within(editModal).getByRole("button", { name: "Save Changes" }));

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

    // Clear note from mobile item ActionMenu -> ItemEditModal
    editItemViaMenu(mobileList, "mobile", 5);
    editModal = screen.getByTestId("item-edit-modal");
    fireEvent.change(within(editModal).getByLabelText("Edit notes"), { target: { value: "   " } });
    fireEvent.click(within(editModal).getByRole("button", { name: "Save Changes" }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/items/5",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ notes: null }),
        })
      )
    );
    await waitFor(() => expect(within(mobileList).queryByText("Keep chilled")).not.toBeInTheDocument());

    // Add a new note to an item with null notes
    editItemViaMenu(mobileList, "mobile", 5);
    editModal = screen.getByTestId("item-edit-modal");
    fireEvent.change(within(editModal).getByLabelText("Edit notes"), {
      target: { value: "Opened Friday" },
    });
    fireEvent.click(within(editModal).getByRole("button", { name: "Save Changes" }));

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

      await waitFor(() => expect(screen.getByTestId("variant-card-10")).toBeInTheDocument());
      expandVariantBarcode(10);
      const scanBtn = screen.getByRole("button", { name: "Scan barcode for Default" });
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

  it("shows Opened badges and omits Open in item ActionMenus for already-opened items while preserving bulk Open rules", async () => {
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

      // Mobile cards: opened item displays Opened badge; per-item Open/Edit/Mark Spoiled live in the ActionMenu.
      const mobileList = screen.getByTestId("items-mobile-list");
      const mobileCards = Array.from(mobileList.children) as HTMLElement[];
      expect(mobileCards).toHaveLength(2);
      expect(within(mobileCards[0]).getByText("Opened 2026-11-28")).toBeInTheDocument();
      expect(within(mobileCards[0]).queryByRole("button", { name: "Open" })).not.toBeInTheDocument();
      expect(within(mobileCards[0]).getByRole("button", { name: "Consume" })).toBeInTheDocument();
      expect(within(mobileCards[0]).getByRole("button", { name: "Mobile actions for item #50" })).toBeInTheDocument();

      openItemMenu(mobileCards[0], "mobile", 50);
      expect(screen.queryByRole("menuitem", { name: "Open" })).not.toBeInTheDocument();
      expect(screen.getByRole("menuitem", { name: "Edit" })).toBeInTheDocument();
      expect(screen.getByRole("menuitem", { name: "Mark Spoiled" })).toBeInTheDocument();
      if (printersEnabled) {
        expect(screen.getByRole("menuitem", { name: "Print Label" })).toBeInTheDocument();
      } else {
        expect(screen.queryByRole("menuitem", { name: "Print Label" })).not.toBeInTheDocument();
      }
      expect(screen.getByRole("menuitem", { name: "Delete Item" })).toHaveClass("text-rose-700");
      fireEvent.keyDown(document, { key: "Escape" });

      openItemMenu(mobileCards[1], "mobile", 51);
      expect(screen.getByRole("menuitem", { name: "Open" })).toBeInTheDocument();
      fireEvent.keyDown(document, { key: "Escape" });

      // Desktop table: opened row shows Opened badge and omits Open from its ActionMenu.
      const desktopRows = screen.getAllByRole("row").slice(1);
      expect(desktopRows).toHaveLength(2);
      expect(within(desktopRows[0]).getByText("Opened 2026-11-28")).toBeInTheDocument();
      expect(within(desktopRows[0]).getByRole("button", { name: "Consume" })).toBeInTheDocument();
      openItemMenu(desktopRows[0], "desktop", 50);
      expect(screen.queryByRole("menuitem", { name: "Open" })).not.toBeInTheDocument();
      expect(screen.getByRole("menuitem", { name: "Edit" })).toBeInTheDocument();
      fireEvent.keyDown(document, { key: "Escape" });

      openItemMenu(desktopRows[1], "desktop", 51);
      expect(screen.getByRole("menuitem", { name: "Open" })).toBeInTheDocument();
      fireEvent.keyDown(document, { key: "Escape" });

      // Bulk selection: selecting only already-opened item #50 hides Open in More
      // menu while retaining Mark Spoiled (and omitting Reprint Labels when printers are off).
      fireEvent.click(screen.getByLabelText("Select item #50"));
      const bulkBar = screen.getByTestId("items-bulk-bar");
      expect(within(bulkBar).getByRole("button", { name: "Consume" })).toBeInTheDocument();
      expect(within(bulkBar).getByRole("button", { name: "Edit" })).toBeInTheDocument();
      const moreBtn = bulkBar.querySelector('button[aria-haspopup="menu"]');
      expect(moreBtn).not.toBeNull();
      fireEvent.click(moreBtn!);
      const menu = screen.getByTestId("items-bulk-more-menu");
      expect(within(menu).queryByRole("menuitem", { name: "Open" })).not.toBeInTheDocument();
      expect(within(menu).getByRole("menuitem", { name: "Mark Spoiled" })).toBeInTheDocument();
      if (printersEnabled) {
        expect(within(menu).getByRole("menuitem", { name: "Reprint Labels" })).toBeInTheDocument();
      } else {
        expect(within(menu).queryByRole("menuitem", { name: "Reprint Labels" })).not.toBeInTheDocument();
      }
      fireEvent.click(moreBtn!);

      // Selecting unopened item #51 as well shows Open in More menu.
      fireEvent.click(screen.getByLabelText("Select item #51"));
      const mixedMoreBtn = bulkBar.querySelector('button[aria-haspopup="menu"]')!;
      expect(mixedMoreBtn).not.toBeNull();
      fireEvent.click(mixedMoreBtn);
      const mixedMenu = screen.getByTestId("items-bulk-more-menu");
      expect(within(mixedMenu).getByRole("menuitem", { name: "Open" })).toBeInTheDocument();

      unmount();
    };

    await runCheck(true);
    await runCheck(false);
  });

  it("opens returned browser PDF batch URLs on bulk Reprint Labels and Add Item modal", async () => {
    const batchBulkUrl = "/api/labels/batch/pdf?entity_type=item&ids=5,6&printer_id=1";
    const addModalPdfUrl = "/api/labels/batch/pdf?entity_type=item&ids=7&printer_id=1";
    const twoItemProduct = {
      ...MOCK_PRODUCT_RESPONSE,
      product: { ...MOCK_PRODUCT_RESPONSE.product, default_location_id: 1, in_stock_count: 2 },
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
      if (url === "/api/workflows/purchase" && init?.method === "POST") {
        return new Response(JSON.stringify({ product: twoItemProduct.product, items: [{ id: 7 }], pdf_urls: [addModalPdfUrl] }), { status: 201 });
      }
      if (url === "/api/items/5/open" && init?.method === "POST") {
        return new Response(JSON.stringify({ item: { id: 5 }, pdf_urls: ["/api/labels/item/5/pdf?printer_id=1"] }), { status: 200 });
      }
      if (url === batchBulkUrl || url === addModalPdfUrl || url === "/api/labels/item/5/pdf?printer_id=1") {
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

      const bulkBar = screen.getByTestId("items-bulk-bar");
      fireEvent.click(bulkBar.querySelector('button[aria-haspopup="menu"]')!);
      fireEvent.click(within(screen.getByTestId("items-bulk-more-menu")).getByRole("menuitem", { name: "Reprint Labels" }));

      await waitFor(() =>
        expect(fetchMock).toHaveBeenCalledWith(batchBulkUrl, expect.objectContaining({ credentials: "include" }))
      );

      fireEvent.click(screen.getByRole("button", { name: "Add Item" }));
      const addModal = screen.getByTestId("add-item-modal");
      fireEvent.click(within(addModal).getByRole("button", { name: "Add Item" }));
      await waitFor(() =>
        expect(fetchMock).toHaveBeenCalledWith(addModalPdfUrl, expect.objectContaining({ credentials: "include" }))
      );
      await waitFor(() => expect(screen.queryByTestId("add-item-modal")).not.toBeInTheDocument());

      const desktopRows = screen.getAllByRole("row").slice(1);
      openItemMenu(desktopRows[0], "desktop", 5);
      chooseMenuItem("Open");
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

  it("displays print_warnings on item Print, bulk Reprint Labels, and Add Item modal actions", async () => {
    const productWithLoc = {
      ...MOCK_PRODUCT_RESPONSE,
      product: { ...MOCK_PRODUCT_RESPONSE.product, default_location_id: 1 },
    };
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
          return new Response(JSON.stringify(productWithLoc), { status: 200 });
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
        if (url === "/api/workflows/purchase" && method === "POST") {
          return new Response(
            JSON.stringify({ product: productWithLoc.product, items: [{ id: 99 }], print_warnings: ["Zebra ZSB: offline"] }),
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

    // 1. Item-level Print Label menu action surfaces print_warnings in floating toast
    editMenuPrintItem(5);
    expect(await screen.findByText("Print warning: Zebra ZSB: ipp print-job failed")).toBeInTheDocument();

    // 2. Bulk Reprint Labels surfaces print_warnings
    fireEvent.click(screen.getByLabelText("Select item #5"));
    const bulkBar = screen.getByTestId("items-bulk-bar");
    fireEvent.click(bulkBar.querySelector('button[aria-haspopup="menu"]')!);
    fireEvent.click(within(screen.getByTestId("items-bulk-more-menu")).getByRole("menuitem", { name: "Reprint Labels" }));
    expect(await screen.findByText("Print warning: Zebra ZSB: bulk busy")).toBeInTheDocument();

    // 3. Add Item modal surfaces print_warnings and closes
    fireEvent.click(screen.getByRole("button", { name: "Add Item" }));
    const addModal = screen.getByTestId("add-item-modal");
    fireEvent.click(within(addModal).getByRole("button", { name: "Add Item" }));
    expect(await screen.findByText("Added 1 item(s). Print warning: Zebra ZSB: offline")).toBeInTheDocument();
  });

  it("renders Price History (Last Price, Lowest Price, unit price, grouped rows), empty state without $0.00, and ItemEditModal store/price editing", async () => {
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
    expect(within(phSection).getAllByText("$0.37 / oz").length).toBeGreaterThanOrEqual(1);
    expect(within(phSection).getAllByText("$0.25 / oz").length).toBeGreaterThanOrEqual(1);
    expect(within(phSection).getByText("×3")).toBeInTheDocument();

    // Edit item #5 store and price via ItemEditModal
    const mobileList = screen.getByTestId("items-mobile-list");
    editItemViaMenu(mobileList, "mobile", 5);
    const editModal = screen.getByTestId("item-edit-modal");
    fireEvent.change(within(editModal).getByLabelText("Edit store"), { target: { value: "1" } });
    fireEvent.change(within(editModal).getByLabelText("Edit item price"), { target: { value: "4.25" } });
    fireEvent.click(within(editModal).getByRole("button", { name: "Save Changes" }));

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

  it("supports multi-store shrinkflation chart, Unit/Item toggle, missing-weight fallback, and 3M/1Y/All filtering", async () => {
    const shrinkflationAllResponse = {
      range: "all",
      has_any_entries: true,
      total_priced_entries: 4,
      comparison_basis: "unit_price",
      comparison_unit: "100g",
      unit_trend_status: "available",
      last_purchase: {
        price_cents: 380,
        store_id: 1,
        store_name: "Aldi",
        purchased_on_date: "2026-03-15",
        variant_id: 11,
        variant_name: "400 g",
        unit_price_cents: 95,
        unit_price_unit: "100g",
        measurement_value: 400,
        measurement_unit: "g",
        comparable_unit_price_cents: 95,
        comparable_unit_price_unit: "100g",
      },
      lowest_price: {
        price_cents: 385,
        store_id: 2,
        store_name: "Trader Joe's",
        purchased_on_date: "2026-02-18",
        variant_id: 10,
        variant_name: "500 g",
        unit_price_cents: 77,
        unit_price_unit: "100g",
        measurement_value: 500,
        measurement_unit: "g",
        comparable_unit_price_cents: 77,
        comparable_unit_price_unit: "100g",
      },
      trend: {
        basis: "unit_price",
        unit: "100g",
        direction: "up",
        percent_change: 18.8,
        prior_avg: 80,
        latest: 95,
        prior_count: 3,
      },
      deal: null,
      store_summaries: [
        {
          store_id: 2,
          store_name: "Trader Joe's",
          latest: {
            price_cents: 385,
            store_id: 2,
            store_name: "Trader Joe's",
            purchased_on_date: "2026-02-18",
            variant_id: 10,
            variant_name: "500 g",
            unit_price_cents: 77,
            unit_price_unit: "100g",
            comparable_unit_price_cents: 77,
            comparable_unit_price_unit: "100g",
          },
          lowest: {
            price_cents: 385,
            store_id: 2,
            store_name: "Trader Joe's",
            purchased_on_date: "2026-02-18",
            variant_id: 10,
            variant_name: "500 g",
            unit_price_cents: 77,
            unit_price_unit: "100g",
            comparable_unit_price_cents: 77,
            comparable_unit_price_unit: "100g",
          },
          last_purchased_date: "2026-02-18",
          entry_count: 2,
        },
        {
          store_id: 1,
          store_name: "Aldi",
          latest: {
            price_cents: 380,
            store_id: 1,
            store_name: "Aldi",
            purchased_on_date: "2026-03-15",
            variant_id: 11,
            variant_name: "400 g",
            unit_price_cents: 95,
            unit_price_unit: "100g",
            comparable_unit_price_cents: 95,
            comparable_unit_price_unit: "100g",
          },
          lowest: {
            price_cents: 400,
            store_id: 1,
            store_name: "Aldi",
            purchased_on_date: "2026-01-20",
            variant_id: 10,
            variant_name: "500 g",
            unit_price_cents: 80,
            unit_price_unit: "100g",
            comparable_unit_price_cents: 80,
            comparable_unit_price_unit: "100g",
          },
          last_purchased_date: "2026-03-15",
          entry_count: 2,
        },
      ],
      entries: [
        {
          purchased_on_date: "2026-03-15",
          store_id: 1,
          store_name: "Aldi",
          variant_id: 11,
          variant_name: "400 g",
          quantity: 1,
          price_cents: 380,
          unit_price_cents: 95,
          unit_price_unit: "100g",
          measurement_value: 400,
          measurement_unit: "g",
          comparable_unit_price_cents: 95,
          comparable_unit_price_unit: "100g",
        },
        {
          purchased_on_date: "2026-02-18",
          store_id: 2,
          store_name: "Trader Joe's",
          variant_id: 10,
          variant_name: "500 g",
          quantity: 1,
          price_cents: 385,
          unit_price_cents: 77,
          unit_price_unit: "100g",
          measurement_value: 500,
          measurement_unit: "g",
          comparable_unit_price_cents: 77,
          comparable_unit_price_unit: "100g",
        },
        {
          purchased_on_date: "2026-01-20",
          store_id: 1,
          store_name: "Aldi",
          variant_id: 10,
          variant_name: "500 g",
          quantity: 1,
          price_cents: 400,
          unit_price_cents: 80,
          unit_price_unit: "100g",
          measurement_value: 500,
          measurement_unit: "g",
          comparable_unit_price_cents: 80,
          comparable_unit_price_unit: "100g",
        },
        {
          purchased_on_date: "2026-01-05",
          store_id: 2,
          store_name: "Trader Joe's",
          variant_id: 10,
          variant_name: "500 g",
          quantity: 1,
          price_cents: 415,
          unit_price_cents: 83,
          unit_price_unit: "100g",
          measurement_value: 500,
          measurement_unit: "g",
          comparable_unit_price_cents: 83,
          comparable_unit_price_unit: "100g",
        },
      ],
    };

    const single3mResponse = {
      range: "3m",
      has_any_entries: true,
      total_priced_entries: 4,
      comparison_basis: "unit_price",
      comparison_unit: "100g",
      unit_trend_status: "insufficient_history",
      last_purchase: shrinkflationAllResponse.last_purchase,
      lowest_price: shrinkflationAllResponse.last_purchase,
      trend: null,
      deal: null,
      store_summaries: [shrinkflationAllResponse.store_summaries[1]],
      entries: [shrinkflationAllResponse.entries[0]],
    };

    const empty1yResponse = {
      range: "1y",
      has_any_entries: true,
      total_priced_entries: 4,
      comparison_basis: "item_price",
      comparison_unit: null,
      unit_trend_status: "insufficient_history",
      last_purchase: null,
      lowest_price: null,
      trend: null,
      deal: null,
      store_summaries: [],
      entries: [],
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({ initialized: true, printers_enabled: false, currency_code: "USD", user: { id: 1, email: "a@b.c", role: "member" } }),
            { status: 200 }
          );
        }
        if (url === "/api/products/1") {
          return new Response(JSON.stringify(MOCK_PRODUCT_RESPONSE), { status: 200 });
        }
        if (url === "/api/products/1/price-history?range=all") {
          return new Response(JSON.stringify(shrinkflationAllResponse), { status: 200 });
        }
        if (url === "/api/products/1/price-history?range=3m") {
          return new Response(JSON.stringify(single3mResponse), { status: 200 });
        }
        if (url === "/api/products/1/price-history?range=1y") {
          return new Response(JSON.stringify(empty1yResponse), { status: 200 });
        }
        if (url === "/api/locations") return new Response(JSON.stringify({ locations: [] }), { status: 200 });
        if (url === "/api/store-layouts") return new Response(JSON.stringify({ store_layouts: [] }), { status: 200 });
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

    const ph = await screen.findByTestId("price-history-section");
    const lastCard = await within(ph).findByTestId("price-history-last-card");
    const lowestCard = within(ph).getByTestId("price-history-lowest-card");

    // Default Unit Price view
    await waitFor(() => {
      expect(within(lastCard).getByText("$0.95 / 100 g")).toBeInTheDocument();
    });
    expect(within(lastCard).getByText("(400 g)")).toBeInTheDocument();
    expect(within(lastCard).getByTestId("price-history-trend-badge")).toHaveTextContent("↑ Unit price up 18.8%");
    expect(within(lastCard).getByTestId("price-history-trend-subtext")).toHaveTextContent("Prior 3 avg $0.80 → $0.95 / 100 g");
    expect(within(lowestCard).getByText("$0.77 / 100 g")).toBeInTheDocument();
    expect(within(lowestCard).getByText("(500 g)")).toBeInTheDocument();

    const chart = within(ph).getByTestId("price-history-chart");
    expect(within(chart).getByText("Unit Price (USD / 100 g)")).toBeInTheDocument();
    expect(within(chart).getByText("All 4 avg ($0.84 / 100 g)")).toBeInTheDocument();
    expect(within(ph).getByTestId("price-history-store-summaries")).toBeInTheDocument();
    expect(within(ph).getByTestId("store-summary-card-2")).toHaveTextContent("Trader Joe's");
    expect(within(ph).getByTestId("store-summary-card-1")).toHaveTextContent("Aldi");

    // Interactive chart tooltip via keyboard focus / click
    const pointBtns = within(chart).getAllByRole("button");
    fireEvent.focus(pointBtns[pointBtns.length - 1]);
    expect(within(chart).getByTestId("price-history-chart-tooltip")).toHaveTextContent("2026-03-15");

    // Toggle to Item Price -> chart and hero prices update, trend & Lowest Price remain anchored to unit price
    fireEvent.click(within(ph).getByRole("radio", { name: "Item Price" }));
    expect(within(chart).getByText("Item Price (USD)")).toBeInTheDocument();
    expect(within(chart).getByText("All 4 avg ($3.95)")).toBeInTheDocument();
    expect(within(lastCard).getByText("$3.80")).toBeInTheDocument();
    expect(within(lastCard).getByTestId("price-history-trend-badge")).toHaveTextContent("↑ Unit price up 18.8%");
    expect(within(lastCard).getByTestId("price-history-trend-subtext")).toHaveTextContent("Prior 3 avg $0.80 → $0.95 / 100 g");
    expect(within(lowestCard).getByText("$3.85")).toBeInTheDocument();

    // Switch All -> 3M with 1 remaining purchase: price stays visible, trend/deal/chart hide without "Unit trend unavailable"
    fireEvent.click(within(ph).getByRole("radio", { name: "3M" }));
    const singleNote = await within(ph).findByTestId("price-history-single-range-note");
    expect(singleNote).toBeInTheDocument();
    expect(within(ph).getByTestId("price-history-last-card")).toHaveTextContent("$0.95 / 100 g");
    expect(within(ph).queryByTestId("price-history-trend-badge")).not.toBeInTheDocument();
    expect(within(ph).queryByTestId("price-history-deal-badge")).not.toBeInTheDocument();
    expect(within(ph).queryByTestId("price-history-chart")).not.toBeInTheDocument();
    expect(within(ph).queryByText(/Unit trend unavailable/i)).not.toBeInTheDocument();

    // Switch to 1Y (empty range) and reset back to All
    fireEvent.click(within(ph).getByRole("radio", { name: "1Y" }));
    const emptyRange = await within(ph).findByTestId("price-history-empty-range");
    fireEvent.click(within(emptyRange).getByRole("button", { name: "View all history" }));
    await waitFor(() => {
      expect(within(ph).getByTestId("price-history-trend-badge")).toHaveTextContent("↑ Unit price up 18.8%");
      expect(within(ph).getByTestId("price-history-chart")).toBeInTheDocument();
    });
    unmount();

    // Missing weight fallback + unmeasured product check
    const missingWeightResponse = {
      range: "all",
      has_any_entries: true,
      total_priced_entries: 3,
      comparison_basis: "item_price",
      comparison_unit: null,
      unit_trend_status: "partial_or_incomparable",
      last_purchase: {
        price_cents: 380,
        store_id: 1,
        store_name: "Aldi",
        purchased_on_date: "2026-03-15",
        variant_id: null,
        variant_name: "Default",
        unit_price_cents: null,
        unit_price_unit: null,
      },
      lowest_price: {
        price_cents: 380,
        store_id: 1,
        store_name: "Aldi",
        purchased_on_date: "2026-03-15",
        variant_id: null,
        variant_name: "Default",
        unit_price_cents: null,
        unit_price_unit: null,
      },
      trend: {
        basis: "item_price",
        unit: null,
        direction: "down",
        percent_change: -5,
        prior_avg: 400,
        latest: 380,
        prior_count: 2,
      },
      deal: "lowest",
      store_summaries: [],
      entries: [
        { purchased_on_date: "2026-03-15", store_id: 1, store_name: "Aldi", variant_id: null, variant_name: "Default", quantity: 1, price_cents: 380, unit_price_cents: null, unit_price_unit: null },
        { purchased_on_date: "2026-02-18", store_id: 2, store_name: "Trader Joe's", variant_id: null, variant_name: "Default", quantity: 1, price_cents: 385, unit_price_cents: null, unit_price_unit: null },
        { purchased_on_date: "2026-01-05", store_id: 2, store_name: "Trader Joe's", variant_id: 10, variant_name: "500 g", quantity: 1, price_cents: 415, unit_price_cents: 83, unit_price_unit: "100g", measurement_value: 500, measurement_unit: "g" },
      ],
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/auth/status") {
          return new Response(JSON.stringify({ initialized: true, printers_enabled: false, currency_code: "USD", user: { id: 1, email: "a@b.c", role: "member" } }), { status: 200 });
        }
        if (url === "/api/products/1") return new Response(JSON.stringify(MOCK_PRODUCT_RESPONSE), { status: 200 });
        if (url.startsWith("/api/products/1/price-history")) return new Response(JSON.stringify(missingWeightResponse), { status: 200 });
        if (url === "/api/locations") return new Response(JSON.stringify({ locations: [] }), { status: 200 });
        if (url === "/api/store-layouts") return new Response(JSON.stringify({ store_layouts: [] }), { status: 200 });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      })
    );

    const qc2 = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view2 = render(
      <QueryClientProvider client={qc2}>
        <MemoryRouter initialEntries={["/products/1"]}>
          <Routes>
            <Route path="/products/:id" element={<ProductDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const ph2 = await screen.findByTestId("price-history-section");
    await waitFor(() => {
      expect(within(ph2).getByTestId("price-history-trend-badge")).toHaveTextContent("↓ Item price down 5%");
    });
    expect(within(ph2).getByRole("radio", { name: "Unit Price" })).toBeDisabled();
    expect(within(ph2).getByTestId("price-history-deal-badge")).toHaveTextContent("Lowest");
    expect(within(ph2).getByTestId("price-history-trend-subtext")).toHaveTextContent(
      "Prior 2 avg $4.00 → $3.80 · Unit trend unavailable"
    );
    expect(within(ph2).getByTestId("price-history-chart")).toHaveTextContent("All 3 avg ($3.93)");
    view2.unmount();

    // Unmeasured product hides Unit Price toggle and omits "Unit trend unavailable"
    const unmeasuredResponse = {
      ...missingWeightResponse,
      total_priced_entries: 2,
      unit_trend_status: "no_measurements",
      trend: { basis: "item_price", unit: null, direction: "down", percent_change: -5, prior_avg: 400, latest: 380, prior_count: 1 },
      entries: missingWeightResponse.entries.slice(0, 2),
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/auth/status") {
          return new Response(JSON.stringify({ initialized: true, printers_enabled: false, currency_code: "USD", user: { id: 1, email: "a@b.c", role: "member" } }), { status: 200 });
        }
        if (url === "/api/products/1") return new Response(JSON.stringify(MOCK_PRODUCT_RESPONSE), { status: 200 });
        if (url.startsWith("/api/products/1/price-history")) return new Response(JSON.stringify(unmeasuredResponse), { status: 200 });
        if (url === "/api/locations") return new Response(JSON.stringify({ locations: [] }), { status: 200 });
        if (url === "/api/store-layouts") return new Response(JSON.stringify({ store_layouts: [] }), { status: 200 });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      })
    );

    const qc3 = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc3}>
        <MemoryRouter initialEntries={["/products/1"]}>
          <Routes>
            <Route path="/products/:id" element={<ProductDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const ph3 = await screen.findByTestId("price-history-section");
    await waitFor(() => {
      expect(within(ph3).getByTestId("price-history-trend-badge")).toHaveTextContent("↓ Item price down 5%");
    });
    expect(within(ph3).queryByRole("radio", { name: "Unit Price" })).not.toBeInTheDocument();
    expect(within(ph3).queryByText(/Unit trend unavailable/i)).not.toBeInTheDocument();
  });

  it("adapts SVG viewBox 1:1 on narrow mobile widths and renders inline point readout", async () => {
    const origResizeObserver = globalThis.ResizeObserver;
    class MockResizeObserver {
      private cb: ResizeObserverCallback;
      constructor(cb: ResizeObserverCallback) {
        this.cb = cb;
      }
      observe(target: Element) {
        this.cb(
          [{ target, contentRect: { width: 340, height: 176 } as DOMRectReadOnly } as ResizeObserverEntry],
          this as unknown as ResizeObserver
        );
      }
      unobserve() {}
      disconnect() {}
    }
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;

    try {
      const mobileHistory = {
        range: "all",
        has_any_entries: true,
        total_priced_entries: 2,
        comparison_basis: "unit_price",
        comparison_unit: "oz",
        unit_trend_status: "available",
        last_purchase: {
          price_cents: 179,
          store_id: 1,
          store_name: "Aldi",
          purchased_on_date: "2026-12-17",
          variant_id: 10,
          variant_name: "15 oz",
          unit_price_cents: 11.93,
          unit_price_unit: "oz",
          measurement_value: 15,
          measurement_unit: "oz",
        },
        lowest_price: {
          price_cents: 129,
          store_id: 2,
          store_name: "Valley Bulk Club",
          purchased_on_date: "2026-11-18",
          variant_id: 10,
          variant_name: "15 oz",
          unit_price_cents: 8.6,
          unit_price_unit: "oz",
          measurement_value: 15,
          measurement_unit: "oz",
        },
        trend: {
          basis: "unit_price",
          unit: "oz",
          direction: "up",
          percent_change: 38.7,
          prior_avg: 8.6,
          latest: 11.93,
          prior_count: 1,
        },
        deal: null,
        store_summaries: [],
        entries: [
          {
            purchased_on_date: "2026-12-17",
            store_id: 1,
            store_name: "Aldi",
            variant_id: 10,
            variant_name: "15 oz",
            quantity: 1,
            price_cents: 179,
            unit_price_cents: 11.93,
            unit_price_unit: "oz",
            measurement_value: 15,
            measurement_unit: "oz",
            comparable_unit_price_cents: 11.93,
            comparable_unit_price_unit: "oz",
          },
          {
            purchased_on_date: "2026-11-18",
            store_id: 2,
            store_name: "Valley Bulk Club",
            variant_id: 10,
            variant_name: "15 oz",
            quantity: 1,
            price_cents: 129,
            unit_price_cents: 8.6,
            unit_price_unit: "oz",
            measurement_value: 15,
            measurement_unit: "oz",
            comparable_unit_price_cents: 8.6,
            comparable_unit_price_unit: "oz",
          },
        ],
      };

      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) => {
          if (url === "/api/auth/status") {
            return new Response(
              JSON.stringify({ initialized: true, printers_enabled: false, currency_code: "USD", user: { id: 1, email: "a@b.c", role: "member" } }),
              { status: 200 }
            );
          }
          if (url === "/api/products/1") return new Response(JSON.stringify(MOCK_PRODUCT_RESPONSE), { status: 200 });
          if (url.startsWith("/api/products/1/price-history")) return new Response(JSON.stringify(mobileHistory), { status: 200 });
          if (url === "/api/locations") return new Response(JSON.stringify({ locations: [] }), { status: 200 });
          if (url === "/api/store-layouts") return new Response(JSON.stringify({ store_layouts: [] }), { status: 200 });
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

      const chart = await screen.findByTestId("price-history-chart");
      const svg = within(chart).getByRole("img");
      await waitFor(() => {
        expect(svg).toHaveAttribute("viewBox", "0 0 340 176");
      });

      const pointBtns = within(chart).getAllByRole("button");
      fireEvent.click(pointBtns[pointBtns.length - 1]);
      const mobileReadout = within(chart).getByTestId("price-history-chart-mobile-readout");
      expect(mobileReadout).toHaveTextContent("2026-12-17");
      expect(mobileReadout).toHaveTextContent("Aldi");
      expect(mobileReadout).toHaveTextContent("$1.79");
      expect(mobileReadout).toHaveTextContent("$0.12 / oz");
    } finally {
      globalThis.ResizeObserver = origResizeObserver;
    }
  });

  it("renders Last Purchase and Lowest Price summary cards in comparable_unit_price_unit when present", async () => {
    const mixedUnitHistory = {
      range: "all",
      has_any_entries: true,
      total_priced_entries: 2,
      comparison_basis: "unit_price",
      comparison_unit: "lb",
      unit_trend_status: "available",
      last_purchase: {
        price_cents: 1799,
        store_id: 1,
        store_name: "Costco",
        purchased_on_date: "2026-03-15",
        variant_id: 20,
        variant_name: "3 lb Pack",
        unit_price_cents: 599.67,
        unit_price_unit: "lb",
        measurement_value: 3,
        measurement_unit: "lb",
        comparable_unit_price_cents: 599.67,
        comparable_unit_price_unit: "lb",
      },
      lowest_price: {
        price_cents: 400,
        store_id: 2,
        store_name: "Aldi",
        purchased_on_date: "2026-01-10",
        variant_id: 10,
        variant_name: "16 oz Pack",
        unit_price_cents: 25,
        unit_price_unit: "oz",
        measurement_value: 16,
        measurement_unit: "oz",
        comparable_unit_price_cents: 400,
        comparable_unit_price_unit: "lb",
      },
      trend: {
        basis: "unit_price",
        unit: "lb",
        direction: "up",
        percent_change: 49.9,
        prior_avg: 400,
        latest: 599.67,
        prior_count: 1,
      },
      deal: null,
      store_summaries: [],
      entries: [
        {
          purchased_on_date: "2026-03-15",
          store_id: 1,
          store_name: "Costco",
          variant_id: 20,
          variant_name: "3 lb Pack",
          quantity: 1,
          price_cents: 1799,
          unit_price_cents: 599.67,
          unit_price_unit: "lb",
          measurement_value: 3,
          measurement_unit: "lb",
          comparable_unit_price_cents: 599.67,
          comparable_unit_price_unit: "lb",
        },
        {
          purchased_on_date: "2026-01-10",
          store_id: 2,
          store_name: "Aldi",
          variant_id: 10,
          variant_name: "16 oz Pack",
          quantity: 1,
          price_cents: 400,
          unit_price_cents: 25,
          unit_price_unit: "oz",
          measurement_value: 16,
          measurement_unit: "oz",
          comparable_unit_price_cents: 400,
          comparable_unit_price_unit: "lb",
        },
      ],
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({ initialized: true, printers_enabled: false, currency_code: "USD", user: { id: 1, email: "a@b.c", role: "member" } }),
            { status: 200 }
          );
        }
        if (url === "/api/products/1") return new Response(JSON.stringify(MOCK_PRODUCT_RESPONSE), { status: 200 });
        if (url.startsWith("/api/products/1/price-history")) return new Response(JSON.stringify(mixedUnitHistory), { status: 200 });
        if (url === "/api/locations") return new Response(JSON.stringify({ locations: [] }), { status: 200 });
        if (url === "/api/store-layouts") return new Response(JSON.stringify({ store_layouts: [] }), { status: 200 });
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

    const lastCard = await screen.findByTestId("price-history-last-card");
    const lowestCard = screen.getByTestId("price-history-lowest-card");
    await waitFor(() => {
      expect(lastCard).toHaveTextContent("$6.00 / lb");
      expect(lowestCard).toHaveTextContent("$4.00 / lb");
    });
  });

  it("evaluates arithmetic expressions in ItemEditModal price field", async () => {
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
    editItemViaMenu(mobileList, "mobile", 5);
    const editModal = screen.getByTestId("item-edit-modal");
    const priceInput = within(editModal).getByLabelText("Edit item price");
    fireEvent.change(priceInput, { target: { value: "9.99 / 3" } });
    fireEvent.blur(priceInput);
    expect(priceInput).toHaveValue("3.33");

    fireEvent.click(within(editModal).getByRole("button", { name: "Save Changes" }));
    await waitFor(() => expect(patchBody).not.toBeNull());
    expect(patchBody).toEqual({ price_cents: 333 });
  });

  it("opens AddItemModal without scanner, exposes variants, submits purchase workflow, and closes on save", async () => {
    let purchaseBody: Record<string, unknown> | null = null;
    const productResp = {
      ...MOCK_PRODUCT_RESPONSE,
      product: { ...MOCK_PRODUCT_RESPONSE.product, default_location_id: 2 },
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({ initialized: true, printers_enabled: false, currency_code: "USD", user: { id: 1, email: "a@b.c", role: "admin" } }),
            { status: 200 }
          );
        }
        if (url === "/api/products/1") {
          return new Response(JSON.stringify(productResp), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(
            JSON.stringify({
              locations: [
                { id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" },
                { id: 2, name: "Pantry", parent_id: null, is_freezer: false, hierarchy_name: "Pantry" },
              ],
            }),
            { status: 200 }
          );
        }
        if (url === "/api/store-layouts") {
          return new Response(
            JSON.stringify({ store_layouts: [{ id: 1, name: "Aldi", categories: [], created_at: "", updated_at: "" }] }),
            { status: 200 }
          );
        }
        if (url === "/api/workflows/purchase" && init?.method === "POST") {
          purchaseBody = JSON.parse(String(init.body)) as Record<string, unknown>;
          return new Response(
            JSON.stringify({ product: productResp.product, items: [{ id: 10 }, { id: 11 }] }),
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

    await waitFor(() => expect(screen.getByRole("button", { name: "Add Item" })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Add Item" }));

    const modal = screen.getByTestId("add-item-modal");
    expect(within(modal).queryByLabelText("Barcode or search input")).not.toBeInTheDocument();

    // Variant selector is immediately accessible without expanding Variant & Barcode Details
    fireEvent.change(within(modal).getByLabelText("Existing variant"), { target: { value: "11" } });
    fireEvent.change(within(modal).getByLabelText("Quantity"), { target: { value: "2" } });
    fireEvent.change(within(modal).getByLabelText("Store"), { target: { value: "1" } });
    fireEvent.change(within(modal).getByLabelText("Item price"), { target: { value: "4.50" } });
    fireEvent.click(within(modal).getByRole("button", { name: "Add 2 Items" }));

    await waitFor(() => expect(purchaseBody).not.toBeNull());
    expect(purchaseBody).toMatchObject({
      product_id: 1,
      variant_id: 11,
      quantity: 2,
      location_id: 2,
      store_id: 1,
      price_cents: 450,
    });
    await waitFor(() => expect(screen.queryByTestId("add-item-modal")).not.toBeInTheDocument());
    expect(screen.getByTestId("product-detail-status-toast")).toHaveTextContent("Added 2 items.");
  });

  it("supports multi-item partial edit with Each/Total pricing, mobile dock takeover, Consume Undo, VariantModal, and Escape dismissal", async () => {
    let bulkUpdateBody: Record<string, unknown> | null = null;
    let undoPatchCalled = false;
    let createVariantBody: Record<string, unknown> | null = null;

    const twoItemsResponse = {
      ...MOCK_PRODUCT_RESPONSE,
      product: { ...MOCK_PRODUCT_RESPONSE.product, in_stock_count: 2 },
      items: [
        {
          ...MOCK_PRODUCT_RESPONSE.items[0],
          id: 5,
          variant_id: 10,
          variant_name: "Default",
          store_id: 1,
          store_name: "Aldi",
          price_cents: 299,
          notes: "Note A",
        },
        {
          ...MOCK_PRODUCT_RESPONSE.items[0],
          id: 6,
          variant_id: 11,
          variant_name: "12-Pack",
          store_id: 1,
          store_name: "Aldi",
          price_cents: 499,
          notes: "Note B",
        },
      ],
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({ initialized: true, printers_enabled: true, currency_code: "USD", user: { id: 1, email: "a@b.c", role: "admin" } }),
            { status: 200 }
          );
        }
        if (url === "/api/products/1") {
          return new Response(JSON.stringify(twoItemsResponse), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(
            JSON.stringify({
              locations: [
                { id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" },
                { id: 2, name: "Freezer", parent_id: null, is_freezer: true, hierarchy_name: "Freezer" },
              ],
            }),
            { status: 200 }
          );
        }
        if (url === "/api/store-layouts") {
          return new Response(
            JSON.stringify({ store_layouts: [{ id: 1, name: "Aldi", categories: [], created_at: "", updated_at: "" }] }),
            { status: 200 }
          );
        }
        if (url === "/api/items/bulk" && init?.method === "POST") {
          const parsed = JSON.parse(String(init.body)) as Record<string, unknown>;
          if (parsed.action === "update") {
            bulkUpdateBody = parsed;
          }
          return new Response(JSON.stringify({ processed: 2, pdf_urls: [] }), { status: 200 });
        }
        if (url === "/api/items/5/consume" && init?.method === "POST") {
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (url === "/api/items/5" && init?.method === "PATCH") {
          const parsed = JSON.parse(String(init.body)) as Record<string, unknown>;
          if (parsed.consumed_on_date === null) {
            undoPatchCalled = true;
          }
          return new Response(JSON.stringify({ item: twoItemsResponse.items[0] }), { status: 200 });
        }
        if (url === "/api/products/1/variants" && init?.method === "POST") {
          createVariantBody = JSON.parse(String(init.body)) as Record<string, unknown>;
          return new Response(JSON.stringify({ variant: { id: 20 } }), { status: 201 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      })
    );

    const parentEscapeSpy = vi.fn();
    window.addEventListener("keydown", parentEscapeSpy);

    const Host: React.FC = () => {
      const [dock, setDock] = useState<React.ReactNode | null>(null);
      return (
        <MobileDockContext.Provider value={{ setMobileDock: setDock }}>
          <ProductDetailPage />
          <div data-testid="test-mobile-dock-host">{dock}</div>
        </MobileDockContext.Provider>
      );
    };

    try {
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={["/products/1"]}>
            <Routes>
              <Route path="/products/:id" element={<Host />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      );

      await waitFor(() => expect(screen.getByLabelText("Select item #5")).toBeInTheDocument());

      // Select both items: card/row get indigo highlights and mobile dock takes over
      fireEvent.click(screen.getByLabelText("Select item #5"));
      fireEvent.click(screen.getByLabelText("Select item #6"));
      expect(screen.getByTestId("item-mobile-card-5").className).toContain("border-indigo-400");
      expect(screen.getByTestId("item-desktop-row-5").className).toContain("bg-indigo-50/70");

      const dock = screen.getByTestId("items-mobile-bulk-dock");
      expect(dock).toHaveTextContent("Clear (2)");
      fireEvent.click(within(dock).getByRole("button", { name: "Edit" }));

      // Multi-item ItemEditModal: Total mode divides across 2 items, checkboxes control applied fields
      const editModal = screen.getByTestId("item-edit-modal");
      expect(within(editModal).getByRole("heading", { name: "Edit 2 Items" })).toBeInTheDocument();
      expect(within(editModal).getByLabelText("Edit notes")).toHaveAttribute("placeholder", "Varies");
      const priceCheckbox = within(editModal).getByRole("checkbox", { name: "Apply Item Price (USD)" });
      const notesCheckbox = within(editModal).getByRole("checkbox", { name: "Apply Notes" });
      const storeCheckbox = within(editModal).getByRole("checkbox", { name: "Apply Store" });
      expect(priceCheckbox).not.toBeChecked();
      expect(notesCheckbox).not.toBeChecked();
      expect(storeCheckbox).not.toBeChecked();
      expect(within(editModal).queryByRole("button", { name: "Clear Notes" })).not.toBeInTheDocument();

      // Edit Store -> auto-checks; uncheck -> restores Varies and omits from payload
      fireEvent.click(storeCheckbox);
      expect(storeCheckbox).toBeChecked();
      fireEvent.click(storeCheckbox);
      expect(storeCheckbox).not.toBeChecked();

      fireEvent.click(within(editModal).getByRole("radio", { name: "Total" }));
      fireEvent.change(within(editModal).getByLabelText("Edit total price"), { target: { value: "10.00" } });
      expect(priceCheckbox).toBeChecked();
      expect(within(editModal).getByTestId("edit-derived-unit-price")).toHaveTextContent("= $5.00 each (÷ 2)");
      // Check blank Notes box to clear across selected items
      fireEvent.click(notesCheckbox);
      expect(within(editModal).getByText("Will clear")).toBeInTheDocument();
      fireEvent.click(within(editModal).getByRole("button", { name: "Save Changes (2)" }));

      await waitFor(() => expect(bulkUpdateBody).not.toBeNull());
      expect(bulkUpdateBody).toEqual({
        action: "update",
        item_ids: [5, 6],
        fields: {
          price_cents: 500,
          notes: null,
        },
      });

      // Single-item Consume shows 8s Undo toast and reverts consumed_on_date: null
      const desktopRows = screen.getAllByRole("row").slice(1);
      fireEvent.click(within(desktopRows[0]).getByRole("button", { name: "Consume" }));
      const undoToast = await screen.findByTestId("consume-undo-toast");
      expect(undoToast).toHaveTextContent("Consumed 1 Coca-Cola Original Taste Soda");
      fireEvent.click(within(undoToast).getByRole("button", { name: "Undo" }));
      await waitFor(() => expect(undoPatchCalled).toBe(true));

      // VariantModal uses MeasurementFields and submits variant creation
      fireEvent.click(screen.getByRole("button", { name: "Add Variant" }));
      const variantModal = screen.getByTestId("variant-modal");
      fireEvent.change(within(variantModal).getByLabelText("Variant name"), { target: { value: "2-Liter" } });
      fireEvent.click(within(variantModal).getByRole("button", { name: /Measurement \(Optional\)/i }));
      fireEvent.change(within(variantModal).getByLabelText("Variant measurement type"), { target: { value: "volume" } });
      fireEvent.change(within(variantModal).getByLabelText("Variant measurement value"), { target: { value: "2" } });
      fireEvent.change(within(variantModal).getByLabelText("Variant measurement unit"), { target: { value: "l" } });
      fireEvent.click(within(variantModal).getByRole("button", { name: "Save Variant" }));

      await waitFor(() => expect(createVariantBody).not.toBeNull());
      expect(createVariantBody).toMatchObject({
        name: "2-Liter",
        volume_value: 2,
        volume_unit: "l",
      });

      // Escape closes AddItemModal without bubbling to window navigation shortcuts
      fireEvent.click(screen.getByRole("button", { name: "Add Item" }));
      expect(screen.getByTestId("add-item-modal")).toBeInTheDocument();
      fireEvent.keyDown(document, { key: "Escape" });
      expect(screen.queryByTestId("add-item-modal")).not.toBeInTheDocument();
      expect(parentEscapeSpy).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("keydown", parentEscapeSpy);
    }
  });

  it("marks items spoiled and restores consumed history", async () => {
    const consumedItem = {
      id: 9,
      product_id: 1,
      product_name: "Coca-Cola Original Taste Soda",
      variant_id: 10,
      variant_name: "Default",
      location_id: 1,
      location_name: "Fridge",
      purchased_on_date: "2026-11-01",
      opened_on_date: null,
      due_on_date: "2026-11-20",
      consumed_on_date: "2026-11-19",
      consumed_reason: "spoiled",
      notes: null,
    };
    const detail = {
      ...MOCK_PRODUCT_RESPONSE,
      recent_consumed: [consumedItem],
    };

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/auth/status") {
        return new Response(JSON.stringify({ initialized: true, oidc_enabled: false, oidc_force: false, printers_enabled: false, user: { id: 1, email: "a@b.c", role: "admin" } }), { status: 200 });
      }
      if (url === "/api/products/1" && !init?.method) {
        return new Response(JSON.stringify(detail), { status: 200 });
      }
      if (url === "/api/locations") {
        return new Response(JSON.stringify({ locations: [{ id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" }] }), { status: 200 });
      }
      if (url === "/api/store-layouts") {
        return new Response(JSON.stringify({ store_layouts: [] }), { status: 200 });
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

    // Spoiling is bulk-only: no per-item Mark Spoiled control is rendered.
    expect(screen.queryByRole("button", { name: /Mark Spoiled/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Select item #5"));
    const bulkBar = screen.getByTestId("items-bulk-bar");
    fireEvent.click(bulkBar.querySelector('button[aria-haspopup="menu"]')!);
    fireEvent.click(screen.getByRole("menuitem", { name: "Mark Spoiled" }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/items/bulk",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ action: "consume", item_ids: [5], reason: "spoiled" }),
        })
      )
    );

    // Consumed History is collapsed by default, shows the Spoiled badge, and restores the item.
    expect(screen.queryByTestId("consumed-history-item-9")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Consumed History \(1\)/i }));
    const historyRow = screen.getByTestId("consumed-history-item-9");
    expect(historyRow).toHaveTextContent("Spoiled");
    fireEvent.click(within(historyRow).getByRole("button", { name: "Restore item #9" }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/items/9",
        expect.objectContaining({ method: "PATCH", body: JSON.stringify({ consumed_on_date: null }) })
      )
    );
  });

  it("supports optional Item Name in AddItemModal, ItemEditModal, Items in Stock, and Consumed History", async () => {
    let itemsList = [
      {
        ...MOCK_PRODUCT_RESPONSE.items[0],
        id: 21,
        product_name: "Leftovers",
        name: "Chicken Tortilla Soup",
      },
    ];
    let useItemNames = true;
    const purchasePayloads: Array<Record<string, unknown>> = [];
    const patchPayloads: Array<Record<string, unknown>> = [];

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/auth/status") {
        return new Response(JSON.stringify({ initialized: true, oidc_enabled: false, oidc_force: false, printers_enabled: false, user: { id: 1, email: "a@b.c", role: "admin" } }), { status: 200 });
      }
      if (url === "/api/products/1" && !init?.method) {
        return new Response(
          JSON.stringify({
            ...MOCK_PRODUCT_RESPONSE,
            product: { ...MOCK_PRODUCT_RESPONSE.product, name: "Leftovers", use_item_names: useItemNames },
            items: itemsList,
            recent_consumed: [
              {
                ...MOCK_PRODUCT_RESPONSE.items[0],
                id: 30,
                product_name: "Leftovers",
                name: "Beef Chili",
                consumed_on_date: "2026-11-20",
                consumed_reason: "used",
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url === "/api/locations") {
        return new Response(JSON.stringify({ locations: [{ id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" }] }), { status: 200 });
      }
      if (url === "/api/store-layouts") {
        return new Response(JSON.stringify({ store_layouts: [] }), { status: 200 });
      }
      if (url === "/api/workflows/purchase" && init?.method === "POST") {
        const body = JSON.parse(String(init.body));
        purchasePayloads.push(body);
        const created = {
          ...MOCK_PRODUCT_RESPONSE.items[0],
          id: 22 + purchasePayloads.length,
          product_name: "Leftovers",
          name: body.name ?? null,
        };
        itemsList = [...itemsList, created];
        return new Response(JSON.stringify({ product: { ...MOCK_PRODUCT_RESPONSE.product, name: "Leftovers", use_item_names: useItemNames }, items: [created] }), { status: 201 });
      }
      if (url === "/api/items/21" && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body));
        patchPayloads.push(body);
        itemsList = itemsList.map((it) => (it.id === 21 ? { ...it, name: body.name } : it));
        return new Response(JSON.stringify({ item: { ...itemsList[0] } }), { status: 200 });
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

    await waitFor(() => expect(screen.getByText("Leftovers")).toBeInTheDocument());
    expect(within(screen.getByTestId("items-mobile-list")).getByText("Chicken Tortilla Soup")).toBeInTheDocument();
    expect(within(screen.getByRole("table")).getByText("Chicken Tortilla Soup")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Consumed History \(1\)/i }));
    expect(screen.getByTestId("consumed-history-item-30")).toHaveTextContent("Beef Chili");

    // 1. Add Item with name
    fireEvent.click(screen.getByRole("button", { name: /Add Item/i }));
    let addModal = await screen.findByTestId("add-item-modal");
    const nameInput = within(addModal).getByLabelText("Item Name") as HTMLInputElement;
    expect(nameInput.required).toBe(false);
    fireEvent.change(nameInput, { target: { value: "  Lentil Soup  " } });
    fireEvent.click(within(addModal).getByRole("button", { name: "Add Item" }));
    await waitFor(() => expect(purchasePayloads).toHaveLength(1));
    expect(purchasePayloads[0].name).toBe("Lentil Soup");

    // 2. Add Item leaving optional name blank
    fireEvent.click(screen.getByRole("button", { name: /Add Item/i }));
    addModal = await screen.findByTestId("add-item-modal");
    fireEvent.click(within(addModal).getByRole("button", { name: "Add Item" }));
    await waitFor(() => expect(purchasePayloads).toHaveLength(2));
    expect(purchasePayloads[1].name).toBeUndefined();

    // 3. Edit Item name via ItemEditModal and then clear it
    editItemViaMenu(screen.getByRole("table"), "desktop", 21);
    let editModal = await screen.findByTestId("item-edit-modal");
    const editNameInput = within(editModal).getByLabelText("Edit item name");
    expect(editNameInput).toHaveValue("Chicken Tortilla Soup");
    fireEvent.change(editNameInput, { target: { value: "Spicy Tortilla Soup" } });
    fireEvent.click(within(editModal).getByRole("button", { name: "Save Changes" }));
    await waitFor(() => expect(patchPayloads).toHaveLength(1));
    expect(patchPayloads[0]).toEqual({ name: "Spicy Tortilla Soup" });

    // 4. Even if use_item_names is later disabled, ItemEditModal still shows Item Name when item has a name, while AddItemModal hides it
    useItemNames = false;
    await qc.invalidateQueries({ queryKey: ["product", "1"] });
    await waitFor(() => expect(within(screen.getByRole("table")).getByText("Spicy Tortilla Soup")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: /Add Item/i }));
    addModal = await screen.findByTestId("add-item-modal");
    expect(within(addModal).queryByLabelText("Item Name")).not.toBeInTheDocument();
    fireEvent.click(within(addModal).getByRole("button", { name: "Close add item modal" }));

    editItemViaMenu(screen.getByRole("table"), "desktop", 21);
    editModal = await screen.findByTestId("item-edit-modal");
    expect(within(editModal).getByLabelText("Edit item name")).toHaveValue("Spicy Tortilla Soup");
    fireEvent.click(within(editModal).getByRole("button", { name: "Clear Item Name" }));
    fireEvent.click(within(editModal).getByRole("button", { name: "Save Changes" }));
    await waitFor(() => expect(patchPayloads).toHaveLength(2));
    expect(patchPayloads[1]).toEqual({ name: null });
  });

  it("bulk deletes selected items from desktop More menu and mobile dock sheet with confirmation and partial-failure handling", async () => {
    let currentItems = [
      { ...MOCK_PRODUCT_RESPONSE.items[0], id: 5 },
      { ...MOCK_PRODUCT_RESPONSE.items[0], id: 6 },
    ];
    let failDeleteIds = new Set<number>();
    const deleteCalls: string[] = [];

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/auth/status") {
        return new Response(
          JSON.stringify({
            initialized: true,
            oidc_enabled: false,
            oidc_force: false,
            printers_enabled: false,
            user: { id: 1, email: "a@b.c", role: "admin" },
          }),
          { status: 200 }
        );
      }
      if (url === "/api/products/1" && !init?.method) {
        return new Response(
          JSON.stringify({
            ...MOCK_PRODUCT_RESPONSE,
            product: { ...MOCK_PRODUCT_RESPONSE.product, in_stock_count: currentItems.length },
            items: currentItems,
          }),
          { status: 200 }
        );
      }
      if (url === "/api/locations") {
        return new Response(
          JSON.stringify({ locations: [{ id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" }] }),
          { status: 200 }
        );
      }
      if (url === "/api/store-layouts") {
        return new Response(JSON.stringify({ store_layouts: [] }), { status: 200 });
      }
      if (url.startsWith("/api/items/") && init?.method === "DELETE") {
        deleteCalls.push(url);
        const itemId = Number(url.split("/").pop());
        if (failDeleteIds.has(itemId)) {
          return new Response(JSON.stringify({ error: "delete failed" }), { status: 500 });
        }
        currentItems = currentItems.filter((it) => it.id !== itemId);
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const Host: React.FC = () => {
      const [dock, setDock] = useState<React.ReactNode | null>(null);
      return (
        <MobileDockContext.Provider value={{ setMobileDock: setDock }}>
          <ProductDetailPage />
          <div data-testid="test-mobile-dock-host">{dock}</div>
        </MobileDockContext.Provider>
      );
    };

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { unmount } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/products/1"]}>
          <Routes>
            <Route path="/products/:id" element={<Host />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    try {
      await waitFor(() => expect(screen.getByLabelText("Select item #5")).toBeInTheDocument());

      // 1. Desktop More menu: canceling confirmation sends no DELETE requests and preserves selection
      fireEvent.click(screen.getByLabelText("Select item #5"));
      const bulkBar = screen.getByTestId("items-bulk-bar");
      expect(bulkBar).toHaveTextContent("1 selected:");

      fireEvent.click(bulkBar.querySelector('button[aria-haspopup="menu"]')!);
      const desktopMenu = screen.getByTestId("items-bulk-more-menu");
      const desktopDelete = within(desktopMenu).getByRole("menuitem", { name: "Delete Item" });
      expect(desktopDelete).toHaveClass("text-rose-700");
      expect(desktopDelete.previousElementSibling).toHaveClass("border-t");
      fireEvent.click(desktopDelete);

      const cancelDialog = await screen.findByRole("dialog", { name: "Delete Item" });
      expect(cancelDialog).toHaveTextContent("Delete 1 selected item?");
      fireEvent.click(within(cancelDialog).getByRole("button", { name: "Cancel" }));
      expect(screen.queryByRole("dialog", { name: "Delete Item" })).not.toBeInTheDocument();
      expect(deleteCalls).toHaveLength(0);
      expect(screen.getByTestId("items-bulk-bar")).toHaveTextContent("1 selected:");

      // 2. Desktop More menu: confirming plural deletion removes both items and shows status toast
      fireEvent.click(screen.getByLabelText("Select item #6"));
      expect(screen.getByTestId("items-bulk-bar")).toHaveTextContent("2 selected:");

      fireEvent.click(screen.getByTestId("items-bulk-bar").querySelector('button[aria-haspopup="menu"]')!);
      fireEvent.click(within(screen.getByTestId("items-bulk-more-menu")).getByRole("menuitem", { name: "Delete Item" }));

      const pluralDialog = await screen.findByRole("dialog", { name: "Delete Items" });
      expect(pluralDialog).toHaveTextContent("Delete 2 selected items?");
      fireEvent.click(within(pluralDialog).getByRole("button", { name: "Delete Items" }));
      await waitFor(() => expect(deleteCalls).toEqual(["/api/items/5", "/api/items/6"]));
      await waitFor(() => expect(screen.queryByTestId("items-bulk-bar")).not.toBeInTheDocument());
      expect(await screen.findByTestId("product-detail-status-toast")).toHaveTextContent("Deleted 2 items.");
      expect(screen.getByText("Items in Stock (0)")).toBeInTheDocument();

      // 3. Mobile dock More sheet: single-item deletion succeeds and shows status toast
      currentItems = [
        { ...MOCK_PRODUCT_RESPONSE.items[0], id: 5 },
        { ...MOCK_PRODUCT_RESPONSE.items[0], id: 6 },
      ];
      deleteCalls.length = 0;
      await qc.invalidateQueries({ queryKey: ["product", "1"] });
      await waitFor(() => expect(screen.getByLabelText("Select item #5")).toBeInTheDocument());

      fireEvent.click(screen.getByLabelText("Select item #5"));
      const dock = screen.getByTestId("items-mobile-bulk-dock");
      fireEvent.click(within(dock).getByRole("button", { name: "More bulk actions" }));
      const mobileSheet = screen.getByTestId("items-bulk-mobile-sheet");
      const mobileDelete = within(mobileSheet).getByRole("button", { name: "Delete Item" });
      expect(mobileDelete).toHaveClass("text-rose-700");
      expect(mobileDelete.previousElementSibling).toHaveClass("border-t");

      fireEvent.click(mobileDelete);
      const mobileDialog = await screen.findByRole("dialog", { name: "Delete Item" });
      expect(mobileDialog).toHaveTextContent("Delete 1 selected item?");
      fireEvent.click(within(mobileDialog).getByRole("button", { name: "Delete Item" }));
      await waitFor(() => expect(deleteCalls).toEqual(["/api/items/5"]));
      await waitFor(() => expect(screen.queryByTestId("items-mobile-bulk-dock")).not.toBeInTheDocument());
      expect(await screen.findByTestId("product-detail-status-toast")).toHaveTextContent("Deleted 1 item.");
      expect(screen.queryByTestId("item-mobile-card-5")).not.toBeInTheDocument();
      expect(screen.getByTestId("item-mobile-card-6")).toBeInTheDocument();

      // 4. Partial failure keeps failed IDs selected, refreshes deleted items, and shows error toast
      currentItems = [
        { ...MOCK_PRODUCT_RESPONSE.items[0], id: 5 },
        { ...MOCK_PRODUCT_RESPONSE.items[0], id: 6 },
      ];
      deleteCalls.length = 0;
      failDeleteIds = new Set([6]);
      await qc.invalidateQueries({ queryKey: ["product", "1"] });
      await waitFor(() => expect(screen.getByLabelText("Select item #5")).toBeInTheDocument());

      fireEvent.click(screen.getByLabelText("Select item #5"));
      fireEvent.click(screen.getByLabelText("Select item #6"));

      fireEvent.click(screen.getByTestId("items-bulk-bar").querySelector('button[aria-haspopup="menu"]')!);
      fireEvent.click(within(screen.getByTestId("items-bulk-more-menu")).getByRole("menuitem", { name: "Delete Item" }));
      const partialDialog = await screen.findByRole("dialog", { name: "Delete Items" });
      fireEvent.click(within(partialDialog).getByRole("button", { name: "Delete Items" }));

      await waitFor(() => expect(deleteCalls).toEqual(["/api/items/5", "/api/items/6"]));
      expect(await screen.findByTestId("product-detail-error-toast")).toHaveTextContent(
        "Failed to delete 1 of 2 item(s)."
      );
      await waitFor(() => expect(screen.queryByTestId("item-mobile-card-5")).not.toBeInTheDocument());
      expect(screen.getByTestId("items-bulk-bar")).toHaveTextContent("1 selected:");
      expect(screen.getByLabelText("Select item #6")).toBeChecked();
    } finally {
      unmount();
    }
  });
});

describe("ProductDetailPage count measurements", () => {
  it("displays product and variant count measurements", async () => {
    vi.restoreAllMocks();
    const countProductResponse = {
      ...MOCK_PRODUCT_RESPONSE,
      product: {
        ...MOCK_PRODUCT_RESPONSE.product,
        count_value: 12,
        count_unit: "ct",
      },
      variants: [
        {
          ...MOCK_PRODUCT_RESPONSE.variants[0],
          name: "18 Count",
          count_value: 18,
          count_unit: "ct",
          barcodes: [],
        },
      ],
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({ initialized: true, oidc_enabled: false, oidc_force: false, printers_enabled: false, user: { id: 1, email: "a@b.c", role: "admin" } }),
            { status: 200 }
          );
        }
        if (url === "/api/products/1" && !init?.method) {
          return new Response(JSON.stringify(countProductResponse), { status: 200 });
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
    expect(screen.getByText("Measurement")).toBeInTheDocument();
    expect(screen.getByText("12 ct")).toBeInTheDocument();
    expect(screen.getByText("18 Count")).toBeInTheDocument();
    expect(screen.getByText("18 ct")).toBeInTheDocument();
  });

  it("masks sensitive custom fields, toggles Reveal/Hide via ?include_sensitive=true, and omits Copy button", async () => {
    const baseDetail = {
      ...MOCK_PRODUCT_RESPONSE,
      category_custom_fields: [
        { id: 1, category_id: 1, key: "issuer", name: "Issuer", scope: "product", field_type: "text", required: false, sensitive: false, sort_order: 0, inherited: false },
        { id: 2, category_id: 1, key: "pin", name: "PIN", scope: "item", field_type: "text", required: false, sensitive: true, sort_order: 1, inherited: false },
      ],
      product: {
        ...MOCK_PRODUCT_RESPONSE.product,
        custom_fields: { issuer: "Target" },
      },
      items: [
        {
          ...MOCK_PRODUCT_RESPONSE.items[0],
          custom_fields: {},
          sensitive_fields_set: ["pin"],
        },
      ],
    };

    const revealedDetail = {
      ...baseDetail,
      items: [
        {
          ...baseDetail.items[0],
          custom_fields: { pin: "0451" },
        },
      ],
    };

    let revealedRequested = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({ initialized: true, oidc_enabled: false, oidc_force: false, printers_enabled: false, user: { id: 1, email: "a@b.c", role: "admin" } }),
            { status: 200 }
          );
        }
        if (url === "/api/products/1?include_sensitive=true") {
          revealedRequested = true;
          return new Response(JSON.stringify(revealedDetail), { status: 200 });
        }
        if (url === "/api/products/1") {
          return new Response(JSON.stringify(baseDetail), { status: 200 });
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

    await waitFor(() => expect(screen.getByTestId("product-custom-fields")).toBeInTheDocument());
    expect(screen.getByText("Target")).toBeInTheDocument();

    const desktopCF = screen.getByTestId("item-desktop-cf-5-pin");
    expect(within(desktopCF).getByText("••••")).toBeInTheDocument();
    expect(revealedRequested).toBe(false);

    // Reveal sensitive value — no Copy button should render.
    fireEvent.click(within(desktopCF).getByRole("button", { name: "Reveal PIN" }));
    await waitFor(() => expect(within(desktopCF).getByText("0451")).toBeInTheDocument());
    expect(revealedRequested).toBe(true);
    expect(within(desktopCF).queryByRole("button", { name: /Copy/i })).not.toBeInTheDocument();

    // Hide returns display to masked bullets.
    fireEvent.click(within(desktopCF).getByRole("button", { name: "Hide PIN" }));
    await waitFor(() => expect(within(desktopCF).getByText("••••")).toBeInTheDocument());
  });

  it("exposes product-scoped custom fields in AddItemModal when attaching a new variant and submits variant_custom_fields", async () => {
    let purchaseBody: Record<string, unknown> | null = null;
    const detail = {
      ...MOCK_PRODUCT_RESPONSE,
      category_custom_fields: [
        { id: 1, category_id: 1, key: "calories", name: "Calories", scope: "product", field_type: "number", required: false, sensitive: false, sort_order: 0, inherited: false },
        { id: 2, category_id: 1, key: "lot", name: "Lot", scope: "item", field_type: "text", required: false, sensitive: false, sort_order: 1, inherited: false },
      ],
      product: {
        ...MOCK_PRODUCT_RESPONSE.product,
        custom_fields: { calories: 140 },
      },
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({ initialized: true, oidc_enabled: false, oidc_force: false, printers_enabled: false, user: { id: 1, email: "a@b.c", role: "admin" } }),
            { status: 200 }
          );
        }
        if (url === "/api/products/1") {
          return new Response(JSON.stringify(detail), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations: [{ id: 2, name: "Pantry", parent_id: null, is_freezer: false, hierarchy_name: "Pantry" }] }), { status: 200 });
        }
        if (url === "/api/store-layouts") {
          return new Response(JSON.stringify({ store_layouts: [] }), { status: 200 });
        }
        if (url === "/api/workflows/purchase" && init?.method === "POST") {
          purchaseBody = JSON.parse(String(init.body));
          return new Response(JSON.stringify({ product: detail.product, items: [{ id: 99 }] }), { status: 201 });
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

    fireEvent.click(await screen.findByRole("button", { name: "Add Item" }));
    const modal = await screen.findByTestId("add-item-modal");
    expect(modal.className).toContain("pb-[env(safe-area-inset-bottom)]");
    expect(modal.className).toContain("sm:pb-0");
    const addItemFooter = within(modal).getByTestId("add-item-modal-footer");
    const addItemForm = document.getElementById("add-item-modal-form")!;
    expect(addItemForm).not.toContainElement(addItemFooter);
    fireEvent.click(within(modal).getByRole("button", { name: /Variant & Barcode Details/i }));

    const variantCal = within(modal).getByLabelText("Variant custom field Calories") as HTMLInputElement;
    expect(variantCal.placeholder).toBe("Inherit (140)");
    fireEvent.change(within(modal).getByLabelText("Variant name"), { target: { value: "Zero Sugar" } });
    fireEvent.change(variantCal, { target: { value: "0" } });
    fireEvent.click(within(addItemFooter).getByRole("button", { name: "Add Item" }));

    await waitFor(() => expect(purchaseBody).not.toBeNull());
    expect(purchaseBody).toMatchObject({
      product_id: 1,
      variant_name: "Zero Sugar",
      variant_custom_fields: { calories: 0 },
    });
  });

  it("renders populated product custom fields in a divided row inside the Metadata Summary card and supports sensitive Reveal/Hide", async () => {
    const baseDetail = {
      ...MOCK_PRODUCT_RESPONSE,
      category_custom_fields: [
        { id: 1, category_id: 1, key: "organic", name: "Organic", scope: "product", field_type: "boolean", required: false, sensitive: false, sort_order: 0, inherited: false },
        { id: 2, category_id: 1, key: "serial", name: "Serial Number", scope: "product", field_type: "text", required: false, sensitive: true, sort_order: 1, inherited: false },
      ],
      product: {
        ...MOCK_PRODUCT_RESPONSE.product,
        custom_fields: { organic: false },
        sensitive_fields_set: ["serial"],
      },
    };
    const revealedDetail = {
      ...baseDetail,
      product: {
        ...baseDetail.product,
        custom_fields: { organic: false, serial: "SN-4200" },
      },
    };
    let revealedRequested = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({ initialized: true, oidc_enabled: false, oidc_force: false, printers_enabled: false, user: { id: 1, email: "a@b.c", role: "admin" } }),
            { status: 200 }
          );
        }
        if (url === "/api/products/1?include_sensitive=true") {
          revealedRequested = true;
          return new Response(JSON.stringify(revealedDetail), { status: 200 });
        }
        if (url === "/api/products/1") {
          return new Response(JSON.stringify(baseDetail), { status: 200 });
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

    const card = await screen.findByTestId("product-metadata-card");
    const cfRow = within(card).getByTestId("product-custom-fields");
    expect(cfRow).toBeInTheDocument();
    expect(cfRow.className).toContain("border-t");
    expect(within(cfRow).getByText("Organic")).toBeInTheDocument();
    expect(within(cfRow).getByText("No")).toBeInTheDocument();

    const serialTile = within(cfRow).getByTestId("product-custom-fields-serial");
    expect(within(serialTile).getByText("••••")).toBeInTheDocument();
    expect(revealedRequested).toBe(false);

    fireEvent.click(within(serialTile).getByRole("button", { name: "Reveal Serial Number" }));
    await waitFor(() => expect(within(serialTile).getByText("SN-4200")).toBeInTheDocument());
    expect(revealedRequested).toBe(true);
    expect(within(serialTile).queryByRole("button", { name: /Copy/i })).not.toBeInTheDocument();

    fireEvent.click(within(serialTile).getByRole("button", { name: "Hide Serial Number" }));
    await waitFor(() => expect(within(serialTile).getByText("••••")).toBeInTheDocument());
  });

  it("omits the custom-fields divider row inside the Metadata Summary card when no product custom fields are populated", async () => {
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
          return new Response(
            JSON.stringify({
              ...MOCK_PRODUCT_RESPONSE,
              category_custom_fields: [
                { id: 1, category_id: 1, key: "organic", name: "Organic", scope: "product", field_type: "boolean", required: false, sensitive: false, sort_order: 0, inherited: false },
              ],
              product: { ...MOCK_PRODUCT_RESPONSE.product, custom_fields: {} },
            }),
            { status: 200 }
          );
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

    const card = await screen.findByTestId("product-metadata-card");
    expect(within(card).queryByTestId("product-custom-fields")).not.toBeInTheDocument();
  });

  it("renders non-sensitive image custom fields as thumbnails that open a zoom lightbox", async () => {
    const detail = {
      ...MOCK_PRODUCT_RESPONSE,
      category_custom_fields: [
        { id: 1, category_id: 1, key: "cooking_instructions", name: "Cooking Instructions", scope: "product", field_type: "image", required: false, sensitive: false, sort_order: 0, inherited: false },
      ],
      product: {
        ...MOCK_PRODUCT_RESPONSE.product,
        custom_fields: { cooking_instructions: "0123456789abcdef0123456789abcdef" },
      },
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
          return new Response(JSON.stringify(detail), { status: 200 });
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

    const card = await screen.findByTestId("product-metadata-card");
    const cfRow = within(card).getByTestId("product-custom-fields");
    const thumb = within(cfRow).getByRole("button", { name: "Zoom Cooking Instructions" });
    expect(within(thumb).getByRole("img", { name: "Cooking Instructions" })).toHaveAttribute(
      "src",
      "/api/custom-field-images/0123456789abcdef0123456789abcdef"
    );

    fireEvent.click(thumb);
    expect(screen.getByTestId("image-lightbox")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close image" }));
    expect(screen.queryByTestId("image-lightbox")).not.toBeInTheDocument();

    fireEvent.click(thumb);
    fireEvent.click(screen.getByTestId("image-lightbox"));
    expect(screen.queryByTestId("image-lightbox")).not.toBeInTheDocument();

    fireEvent.click(thumb);
    expect(screen.getByTestId("image-lightbox")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("image-lightbox")).not.toBeInTheDocument();
  });

  it("renders sensitive image custom fields as blurred placeholders that reveal on click and hide again", async () => {
    const baseDetail = {
      ...MOCK_PRODUCT_RESPONSE,
      category_custom_fields: [
        { id: 2, category_id: 1, key: "serial_photo", name: "Serial Photo", scope: "product", field_type: "image", required: false, sensitive: true, sort_order: 1, inherited: false },
      ],
      product: {
        ...MOCK_PRODUCT_RESPONSE.product,
        custom_fields: {},
        sensitive_fields_set: ["serial_photo"],
      },
    };
    const revealedDetail = {
      ...baseDetail,
      product: {
        ...baseDetail.product,
        custom_fields: { serial_photo: "abcdef0123456789abcdef0123456789" },
      },
    };
    let revealedRequested = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({ initialized: true, oidc_enabled: false, oidc_force: false, printers_enabled: false, user: { id: 1, email: "a@b.c", role: "admin" } }),
            { status: 200 }
          );
        }
        if (url === "/api/products/1?include_sensitive=true") {
          revealedRequested = true;
          return new Response(JSON.stringify(revealedDetail), { status: 200 });
        }
        if (url === "/api/products/1") {
          return new Response(JSON.stringify(baseDetail), { status: 200 });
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

    const card = await screen.findByTestId("product-metadata-card");
    const cfRow = within(card).getByTestId("product-custom-fields");
    const placeholder = within(cfRow).getByTestId("product-custom-fields-serial_photo-placeholder");
    expect(within(cfRow).queryByTestId("product-custom-fields-serial_photo-thumb")).not.toBeInTheDocument();
    expect(within(cfRow).queryByRole("img", { name: "Serial Photo" })).not.toBeInTheDocument();
    expect(revealedRequested).toBe(false);

    fireEvent.click(placeholder);
    await waitFor(() =>
      expect(within(cfRow).getByTestId("product-custom-fields-serial_photo-thumb")).toBeInTheDocument()
    );
    expect(revealedRequested).toBe(true);
    expect(within(cfRow).getByRole("img", { name: "Serial Photo" })).toHaveAttribute(
      "src",
      "/api/custom-field-images/abcdef0123456789abcdef0123456789"
    );

    fireEvent.click(within(cfRow).getByRole("button", { name: "Zoom Serial Photo" }));
    expect(screen.getByTestId("image-lightbox")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("image-lightbox")).not.toBeInTheDocument();

    fireEvent.click(within(cfRow).getByRole("button", { name: "Hide Serial Photo" }));
    await waitFor(() =>
      expect(within(cfRow).getByTestId("product-custom-fields-serial_photo-placeholder")).toBeInTheDocument()
    );
    expect(within(cfRow).queryByRole("img", { name: "Serial Photo" })).not.toBeInTheDocument();
  });
});

describe("ProductDetailPage action hierarchy, compact items, and Price History polish", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function jsonResponse(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  }

  function renderDetail(initialEntry = "/products/1") {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route path="/products/:id" element={<ProductDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );
  }

  function mockBaseFetch(
    productResponse: unknown,
    fetchMock: ReturnType<typeof vi.fn>,
    printersEnabled = false
  ) {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === "/api/auth/status") {
        return jsonResponse({
          initialized: true,
          oidc_enabled: false,
          oidc_force: false,
          printers_enabled: printersEnabled,
          currency_code: "USD",
          user: { id: 1, email: "a@b.c", role: "admin" },
        });
      }
      if (url === "/api/products/1" && (!init?.method || init.method === "GET")) {
        return jsonResponse(productResponse);
      }
      if (url === "/api/locations") {
        return jsonResponse({ locations: [] });
      }
      if (url === "/api/store-layouts") {
        return jsonResponse({ store_layouts: [] });
      }
      return jsonResponse({ ok: true });
    });
    vi.stubGlobal("fetch", fetchMock);
  }

  it("renders a 5-column desktop Items in Stock table and compact mobile cards", async () => {
    const response = {
      ...MOCK_PRODUCT_RESPONSE,
      product: { ...MOCK_PRODUCT_RESPONSE.product, name: "Olive Oil", use_item_names: true, use_item_measurements: true },
      items: [
        {
          id: 5,
          product_id: 1,
          product_name: "Olive Oil",
          name: "Cold Pressed",
          variant_id: null,
          variant_name: "",
          location_id: 1,
          location_name: "Pantry",
          store_name: "Market",
          price_cents: 749,
          weight_value: 1.5,
          weight_unit: "lb",
          purchased_on_date: "2026-11-01",
          opened_on_date: "2026-11-05",
          due_on_date: "2020-01-01",
          consumed_on_date: null,
          notes: "Keep away from light",
        },
      ],
    };
    const fetchMock = vi.fn();
    mockBaseFetch(response, fetchMock);
    renderDetail();

    await screen.findByText("Olive Oil");
    const table = screen.getByRole("table");
    const headers = within(table)
      .getAllByRole("columnheader")
      .map((h) => h.textContent?.trim());
    expect(headers).toEqual(["", "Item / Variant", "Location", "Purchase", "Due", "Actions"]);
    expect(headers).not.toContain("Opened");
    expect(headers).not.toContain("Notes");

    const row = screen.getByTestId("item-desktop-row-5");
    expect(within(row).getByTestId("item-name-5")).toHaveTextContent("Cold Pressed");
    expect(within(row).getByText("1.5 lb")).toBeInTheDocument();
    expect(within(row).getByText("Keep away from light")).toBeInTheDocument();
    expect(within(row).getByText(/Overdue/)).toBeInTheDocument();
    expect(within(row).getByText("Opened 2026-11-05")).toBeInTheDocument();
    expect(within(row).getByText("$7.49")).toBeInTheDocument();
    expect(within(row).getByText("Market")).toBeInTheDocument();
    expect(within(row).getByText("Purchased 2026-11-01")).toBeInTheDocument();
    expect(within(row).getByRole("button", { name: "Consume" })).toHaveClass("border-slate-300", "hover:border-amber-400");
    expect(within(row).getByRole("button", { name: "Actions for item #5" })).toBeInTheDocument();

    const mobileCard = screen.getByTestId("item-mobile-card-5");
    expect(within(mobileCard).getByTestId("item-name-5")).toHaveTextContent("Cold Pressed");
    expect(within(mobileCard).getByText("1.5 lb")).toBeInTheDocument();
    expect(within(mobileCard).getByTestId("item-mobile-purchase-5")).toHaveTextContent(
      "$7.49 · Market · Purchased 2026-11-01"
    );
    expect(within(mobileCard).getByText(/Overdue/)).toBeInTheDocument();
    expect(within(mobileCard).getByText("Opened 2026-11-05")).toBeInTheDocument();
    expect(within(mobileCard).getByText("Keep away from light")).toBeInTheDocument();
    expect(within(mobileCard).queryByText("Opened —")).not.toBeInTheDocument();
    expect(within(mobileCard).getByRole("button", { name: "Consume" })).toBeInTheDocument();
    expect(within(mobileCard).getByRole("button", { name: "Mobile actions for item #5" })).toBeInTheDocument();
  });

  it("marks a single item spoiled and deletes a single item from the row ActionMenu with confirmation", async () => {
    const fetchMock = vi.fn();
    mockBaseFetch(MOCK_PRODUCT_RESPONSE, fetchMock);
    let failFirstDelete = true;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === "/api/items/5" && init?.method === "DELETE" && failFirstDelete) {
        failFirstDelete = false;
        return new Response(JSON.stringify({ error: "Item delete failed" }), { status: 500 });
      }
      if (url === "/api/products/1") {
        return new Response(JSON.stringify(MOCK_PRODUCT_RESPONSE), { status: 200 });
      }
      if (url === "/api/locations") {
        return new Response(JSON.stringify({ locations: [] }), { status: 200 });
      }
      if (url === "/api/store-layouts") {
        return new Response(JSON.stringify({ store_layouts: [] }), { status: 200 });
      }
      if (url === "/api/items/bulk") {
        return new Response(JSON.stringify({ items: [{ id: 5 }], pdf_urls: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    renderDetail();
    await screen.findByText("Coca-Cola Original Taste Soda");

    const row = screen.getByTestId("item-desktop-row-5");
    openItemMenu(row, "desktop", 5);
    expect(screen.getByRole("menuitem", { name: "Open" })).toBeInTheDocument();
    chooseMenuItem("Mark Spoiled");
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/items/bulk",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ action: "consume", item_ids: [5], reason: "spoiled" }),
        })
      )
    );
    expect(await screen.findByTestId("consume-undo-toast")).toHaveTextContent("Marked spoiled");

    // Cancel deletion leaves the item unchanged.
    openItemMenu(row, "desktop", 5);
    chooseMenuItem("Delete Item");
    const cancelDialog = await screen.findByRole("dialog", { name: "Delete Item" });
    expect(cancelDialog).toHaveTextContent("Delete this item?");
    fireEvent.click(within(cancelDialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog", { name: "Delete Item" })).not.toBeInTheDocument();
    expect(
      fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === "DELETE")
    ).toHaveLength(0);

    // Failed DELETE shows inline role=alert error inside ConfirmModal; retry succeeds.
    openItemMenu(row, "desktop", 5);
    chooseMenuItem("Delete Item");
    const confirmDialog = await screen.findByRole("dialog", { name: "Delete Item" });
    fireEvent.click(within(confirmDialog).getByRole("button", { name: "Delete Item" }));
    expect(await within(confirmDialog).findByRole("alert")).toHaveTextContent("Item delete failed");
    expect(screen.getByRole("dialog", { name: "Delete Item" })).toBeInTheDocument();

    fireEvent.click(within(confirmDialog).getByRole("button", { name: "Delete Item" }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/items/5",
        expect.objectContaining({ method: "DELETE" })
      )
    );
    expect(await screen.findByTestId("product-detail-status-toast")).toHaveTextContent("Deleted 1 item.");
  });

  it("collapses the variant barcode form behind + Add barcode, preserves drafts, and keeps it open after adding", async () => {
    const fetchMock = vi.fn();
    mockBaseFetch(MOCK_PRODUCT_RESPONSE, fetchMock);
    renderDetail();
    await screen.findByText("Coca-Cola Original Taste Soda");

    const card = screen.getByTestId("variant-card-10");
    expect(within(card).queryByLabelText("Barcode for Default")).not.toBeInTheDocument();
    fireEvent.click(within(card).getByRole("button", { name: "+ Add barcode" }));
    const input = within(card).getByLabelText("Barcode for Default") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "999000111" } });

    fireEvent.click(within(card).getByRole("button", { name: "Hide add barcode for Default" }));
    expect(within(card).queryByLabelText("Barcode for Default")).not.toBeInTheDocument();
    fireEvent.click(within(card).getByRole("button", { name: "+ Add barcode" }));
    expect(within(card).getByLabelText("Barcode for Default")).toHaveValue("999000111");

    fireEvent.submit(within(card).getByLabelText("Barcode for Default").closest("form")!);
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/variants/10/barcodes",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ barcode: "999000111", default_quantity: 1 }),
        })
      )
    );
    expect(within(card).getByLabelText("Barcode for Default")).toBeInTheDocument();

    fireEvent.click(within(card).getByRole("button", { name: "Actions for variant Default" }));
    const menu = screen.getByRole("menu", { name: "Actions for variant Default" });
    expect(within(menu).getByRole("menuitem", { name: "Edit Variant" })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "Delete Variant" })).toHaveClass("text-rose-700");
    expect(menu.querySelectorAll(".border-t")).toHaveLength(1);
  });

  it("uses a 3-column desktop store grid, caps purchases at 5 with an expand/collapse toggle, resets on range change, and omits the toggle for 5 or fewer entries", async () => {
    const makeEntries = (count: number) =>
      Array.from({ length: count }, (_, idx) => {
        const day = String(idx + 1).padStart(2, "0");
        const storeId = (idx % 3) + 1;
        const storeName = ["Aldi", "Market", "Whole Foods"][idx % 3];
        return {
          purchased_on_date: `2026-01-${day}`,
          store_id: storeId,
          store_name: storeName,
          variant_id: 10,
          variant_name: "Default",
          quantity: 1,
          price_cents: 300 + idx,
          unit_price_cents: 300 + idx,
          unit_price_unit: "100g",
        };
      });
    const makeSummary = (storeId: number, storeName: string, idx: number) => {
      const entry = {
        price_cents: 300 + idx,
        store_id: storeId,
        store_name: storeName,
        purchased_on_date: `2026-01-${String(idx + 1).padStart(2, "0")}`,
        variant_id: 10,
        variant_name: "Default",
        unit_price_cents: 300 + idx,
        unit_price_unit: "100g",
      };
      return {
        store_id: storeId,
        store_name: storeName,
        latest: entry,
        lowest: entry,
        last_purchased_date: entry.purchased_on_date,
        entry_count: 1,
      };
    };
    const makeHistory = (count: number) => ({
      range: "all",
      has_any_entries: true,
      total_priced_entries: count,
      comparison_basis: "item_price",
      comparison_unit: null,
      unit_trend_status: "available",
      last_purchase: null,
      lowest_price: null,
      trend: null,
      deal: null,
      store_summaries: [
        makeSummary(2, "Market", 1),
        makeSummary(1, "Aldi", 0),
        makeSummary(3, "Whole Foods", 2),
      ],
      entries: makeEntries(count),
    });

    const fetchMock = vi.fn();
    mockBaseFetch(MOCK_PRODUCT_RESPONSE, fetchMock);
    const originalImpl = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/products/1/price-history")) {
        const range = new URL(url, "http://localhost").searchParams.get("range");
        return jsonResponse(makeHistory(range === "3m" ? 13 : 13));
      }
      return originalImpl(url, init);
    });

    const { unmount } = renderDetail();
    const section = await screen.findByTestId("price-history-section");
    const summaries = within(section).getByTestId("price-history-store-summaries");
    expect(summaries).toHaveClass("sm:grid-cols-2", "lg:grid-cols-3");

    const table = within(section).getByRole("table");
    const ledgerTableWrapper = table.parentElement!;
    expect(ledgerTableWrapper).toHaveClass("hidden", "nav:@[680px]:block");
    expect(ledgerTableWrapper.parentElement).toHaveClass("@container");
    expect(ledgerTableWrapper.previousElementSibling).toHaveClass("nav:@[680px]:hidden");

    const itemsMobileList = screen.getByTestId("items-mobile-list");
    expect(itemsMobileList).toHaveClass("nav:@[740px]:hidden");
    expect(itemsMobileList.parentElement).toHaveClass("@container");
    expect(itemsMobileList.nextElementSibling).toHaveClass("hidden", "nav:@[740px]:block");
    expect(within(table).getAllByRole("row")).toHaveLength(6);
    const showAllBtn = within(section).getByRole("button", { name: "Show all 13 purchases" });
    expect(showAllBtn).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(showAllBtn);
    expect(within(table).getAllByRole("row")).toHaveLength(14);
    expect(within(section).getByRole("button", { name: "Show fewer" })).toHaveAttribute("aria-expanded", "true");

    fireEvent.click(within(section).getByRole("radio", { name: "3M" }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith("/api/products/1/price-history?range=3m", expect.anything())
    );
    await waitFor(() => {
      const refreshedTable = within(section).getByRole("table");
      expect(within(refreshedTable).getAllByRole("row")).toHaveLength(6);
    });
    expect(within(section).getByRole("button", { name: "Show all 13 purchases" })).toHaveAttribute(
      "aria-expanded",
      "false"
    );
    unmount();

    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/products/1/price-history")) {
        return jsonResponse(makeHistory(5));
      }
      return originalImpl(url, init);
    });
    renderDetail();
    const shortSection = await screen.findByTestId("price-history-section");
    await waitFor(() => expect(within(shortSection).getByRole("table")).toBeInTheDocument());
    expect(within(shortSection).queryByRole("button", { name: /Show all/ })).not.toBeInTheDocument();
    expect(within(shortSection).queryByRole("button", { name: "Show fewer" })).not.toBeInTheDocument();
  });

  it("places mobile item checkboxes in the top-right header, spans details full width, labels Due/Overdue pills in the footer, and omits unset due dates", async () => {
    const response = {
      ...MOCK_PRODUCT_RESPONSE,
      product: {
        ...MOCK_PRODUCT_RESPONSE.product,
        in_stock_count: 3,
      },
      items: [
        {
          ...MOCK_PRODUCT_RESPONSE.items[0],
          id: 101,
          variant_id: 10,
          variant_name: "Original",
          location_name: "Fridge > Top Shelf",
          purchased_on_date: "2026-12-01",
          opened_on_date: null,
          due_on_date: "2099-12-31",
          store_name: "Aldi",
          price_cents: 499,
          notes: "Full width note",
        },
        {
          ...MOCK_PRODUCT_RESPONSE.items[0],
          id: 102,
          variant_id: 10,
          variant_name: "Spicy",
          location_name: "Pantry",
          purchased_on_date: "2020-01-01",
          opened_on_date: "2020-01-10",
          due_on_date: "2020-01-15",
          store_name: null,
          price_cents: null,
          notes: null,
        },
        {
          ...MOCK_PRODUCT_RESPONSE.items[0],
          id: 103,
          variant_id: null,
          variant_name: null,
          location_name: "Cellar",
          purchased_on_date: null,
          opened_on_date: null,
          due_on_date: null,
          store_name: null,
          price_cents: null,
          notes: null,
        },
      ],
    };
    const fetchMock = vi.fn();
    mockBaseFetch(response, fetchMock);
    const Host: React.FC = () => {
      const [dock, setDock] = useState<React.ReactNode | null>(null);
      return (
        <MobileDockContext.Provider value={{ setMobileDock: setDock }}>
          <ProductDetailPage />
          <div data-testid="test-mobile-dock-host">{dock}</div>
        </MobileDockContext.Provider>
      );
    };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/products/1"]}>
          <Routes>
            <Route path="/products/:id" element={<Host />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    await screen.findByText("Coca-Cola Original Taste Soda");

    // Item A (future due date, unopened, with purchase summary and notes)
    const cardA = screen.getByTestId("item-mobile-card-101");
    const headerA = screen.getByTestId("item-mobile-header-101");
    const checkboxA = within(headerA).getByRole("checkbox", { name: "Select item #101" });
    const checkboxLabelA = checkboxA.closest("label");
    expect(checkboxLabelA).toHaveClass("-m-2", "p-2");
    expect(headerA.lastElementChild).toBe(checkboxLabelA);
    expect(headerA.firstElementChild).toHaveTextContent("Original");
    expect(headerA.firstElementChild).toHaveTextContent("Fridge > Top Shelf");

    const purchaseA = screen.getByTestId("item-mobile-purchase-101");
    expect(purchaseA.parentElement).toBe(cardA);
    expect(within(cardA).getByText("Full width note").parentElement?.parentElement).toBe(cardA);

    const footerA = screen.getByTestId("item-mobile-footer-101");
    const duePillA = within(footerA).getByText("Due 2099-12-31");
    expect(duePillA).toHaveClass("bg-slate-100");
    expect(within(footerA).queryByText(/Opened/)).not.toBeInTheDocument();

    // Card body tap does NOT select; checkbox tap highlights card and shows bulk dock
    fireEvent.click(purchaseA);
    expect(checkboxA).not.toBeChecked();
    expect(screen.queryByTestId("items-mobile-bulk-dock")).not.toBeInTheDocument();
    fireEvent.click(checkboxA);
    expect(checkboxA).toBeChecked();
    expect(cardA).toHaveClass("border-indigo-400");
    expect(screen.getByTestId("items-mobile-bulk-dock")).toBeInTheDocument();
    fireEvent.click(checkboxA);

    // Item B (overdue + opened)
    const footerB = screen.getByTestId("item-mobile-footer-102");
    const overduePillB = within(footerB).getByText("Overdue 2020-01-15");
    expect(overduePillB).toHaveClass("bg-rose-100");
    const openedPillB = within(footerB).getByText("Opened 2020-01-10");
    expect(openedPillB).toHaveClass("bg-amber-100");

    // Item C (no due date, unopened): omit due badge and "—", actions remain right-aligned via ml-auto
    const footerC = screen.getByTestId("item-mobile-footer-103");
    expect(within(footerC).queryByText(/Due/)).not.toBeInTheDocument();
    expect(within(footerC).queryByText(/Overdue/)).not.toBeInTheDocument();
    expect(within(footerC).queryByText("—")).not.toBeInTheDocument();
    const consumeC = within(footerC).getByRole("button", { name: "Consume" });
    const actionsBtnC = within(footerC).getByRole("button", { name: "Mobile actions for item #103" });
    expect(consumeC.parentElement).toHaveClass("ml-auto");
    expect(actionsBtnC.closest("div.ml-auto")).toBe(consumeC.parentElement);

    // Desktop table remains unchanged (still renders "—" in the Due column for item C)
    const desktopRowC = screen.getByTestId("item-desktop-row-103");
    const desktopCellsC = within(desktopRowC).getAllByRole("cell");
    expect(desktopCellsC[4]).toHaveTextContent("—");
  });

  it("hides due-date tile, desktop Due column, mobile due pills, and modal Due Date inputs when disable_due_date is true", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({
              initialized: true,
              oidc_enabled: false,
              oidc_force: false,
              printers_enabled: false,
              user: { id: 1, email: "a@b.c", role: "admin" },
            }),
            { status: 200 }
          );
        }
        if (url === "/api/products/1") {
          return new Response(
            JSON.stringify({
              ...MOCK_PRODUCT_RESPONSE,
              product: {
                ...MOCK_PRODUCT_RESPONSE.product,
                name: "Paper Towels",
                disable_due_date: true,
                default_due_days: 14,
                in_stock_count: 1,
              },
              items: [
                {
                  ...MOCK_PRODUCT_RESPONSE.items[0],
                  id: 201,
                  due_on_date: "2020-01-15",
                  opened_on_date: "2026-12-01",
                },
              ],
            }),
            { status: 200 }
          );
        }
        if (url === "/api/locations") {
          return new Response(
            JSON.stringify({ locations: [{ id: 1, name: "Closet", parent_id: null, is_freezer: false, hierarchy_name: "Closet" }] }),
            { status: 200 }
          );
        }
        if (url === "/api/store-layouts") {
          return new Response(JSON.stringify({ store_layouts: [] }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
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

    await screen.findByText("Paper Towels");

    // Metadata card omits Default Due Days tile.
    expect(within(screen.getByTestId("product-metadata-card")).queryByText("Default Due Days")).not.toBeInTheDocument();

    // Desktop table omits Due column and moves Opened badge into Item / Variant cell.
    const table = screen.getByRole("table");
    const headers = within(table).getAllByRole("columnheader").map((th) => th.textContent?.trim());
    expect(headers).toEqual(["", "Item / Variant", "Location", "Purchase", "Actions"]);
    const desktopRow = screen.getByTestId("item-desktop-row-201");
    const desktopCells = within(desktopRow).getAllByRole("cell");
    expect(within(desktopCells[1]).getByText("Opened 2026-12-01")).toBeInTheDocument();
    expect(within(desktopRow).queryByText(/2020-01-15/)).not.toBeInTheDocument();

    // Mobile card suppresses legacy overdue/due pills while keeping Opened badge.
    const mobileFooter = screen.getByTestId("item-mobile-footer-201");
    expect(within(mobileFooter).queryByText(/Overdue/i)).not.toBeInTheDocument();
    expect(within(mobileFooter).queryByText(/Due /i)).not.toBeInTheDocument();
    expect(within(mobileFooter).getByText("Opened 2026-12-01")).toBeInTheDocument();

    // Add Item modal omits Due Date input.
    fireEvent.click(screen.getByRole("button", { name: /Add Item/i }));
    const addModal = await screen.findByTestId("add-item-modal");
    expect(within(addModal).queryByLabelText("Due Date")).not.toBeInTheDocument();
    fireEvent.click(within(addModal).getByRole("button", { name: "Close add item modal" }));

    // ItemEditModal omits Due Date input while keeping Purchased Date and Opened Date.
    editItemViaMenu(table, "desktop", 201);
    const editModal = await screen.findByTestId("item-edit-modal");
    expect(within(editModal).queryByLabelText("Due Date")).not.toBeInTheDocument();
    expect(within(editModal).getByLabelText("Purchased Date")).toBeInTheDocument();
    expect(within(editModal).getByLabelText("Opened Date")).toBeInTheDocument();
  });

  it("pre-fills Item Measurement from selected measured variants, reverts on unmeasured/default, preserves manual edits, and supports inline variant measurement", async () => {
    const submittedBodies: Array<Record<string, unknown>> = [];
    const varProdResponse = {
      ...MOCK_PRODUCT_RESPONSE,
      product: {
        ...MOCK_PRODUCT_RESPONSE.product,
        name: "Olive Oil",
        default_location_id: 1,
        use_item_measurements: true,
        volume_value: null,
        volume_unit: "ml",
        weight_value: null,
        weight_unit: null,
        length_value: null,
        length_unit: null,
        count_value: null,
        count_unit: null,
      },
      variants: [
        {
          id: 101,
          product_id: 1,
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
          id: 102,
          product_id: 1,
          name: "Tin 1L",
          volume_value: 1,
          volume_unit: "l",
          weight_value: null,
          weight_unit: null,
          length_value: null,
          length_unit: null,
          count_value: null,
          count_unit: null,
          barcodes: [],
        },
        {
          id: 103,
          product_id: 1,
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
      ],
      items: [],
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/products/1") {
        return new Response(JSON.stringify(varProdResponse), { status: 200 });
      }
      if (url === "/api/locations") {
        return new Response(
          JSON.stringify({
            locations: [{ id: 1, name: "Pantry", hierarchy_name: "Pantry", parent_id: null, is_freezer: false }],
          }),
          { status: 200 }
        );
      }
      if (url === "/api/store-layouts") {
        return new Response(JSON.stringify({ store_layouts: [] }), { status: 200 });
      }
      if (url === "/api/workflows/purchase" && init?.method === "POST") {
        submittedBodies.push(JSON.parse(String(init.body)));
        return new Response(
          JSON.stringify({ product: varProdResponse.product, items: [{ id: 99 }], print_warnings: [], pdf_urls: [] }),
          { status: 201 }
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

    await screen.findByText("Olive Oil");
    fireEvent.click(screen.getByRole("button", { name: /Add Item/i }));
    const modal = await screen.findByTestId("add-item-modal");

    const variantSelect = within(modal).getByLabelText("Existing variant");
    const measType = within(modal).getByLabelText("Item measurement type") as HTMLSelectElement;
    const measVal = within(modal).getByLabelText("Item measurement value") as HTMLInputElement;
    const measUnit = within(modal).getByLabelText("Item measurement unit") as HTMLSelectElement;

    // Initial state: product unit-only default (ml, empty value)
    expect(measType.value).toBe("volume");
    expect(measVal.value).toBe("");
    expect(measUnit.value).toBe("ml");

    // Pick Variant A (750 ml) -> pre-fills
    fireEvent.change(variantSelect, { target: { value: "101" } });
    expect(measType.value).toBe("volume");
    expect(measVal.value).toBe("750");
    expect(measUnit.value).toBe("ml");

    // Switch to Variant B (1 l) -> updates
    fireEvent.change(variantSelect, { target: { value: "102" } });
    expect(measType.value).toBe("volume");
    expect(measVal.value).toBe("1");
    expect(measUnit.value).toBe("l");

    // Switch to unmeasured variant -> reverts to product default unit (ml, empty value)
    fireEvent.change(variantSelect, { target: { value: "103" } });
    expect(measType.value).toBe("volume");
    expect(measVal.value).toBe("");
    expect(measUnit.value).toBe("ml");

    // Inline variant measurement pre-fills Item Measurement when untouched
    fireEvent.change(variantSelect, { target: { value: "" } });
    fireEvent.click(within(modal).getByRole("button", { name: /Variant & Barcode Details/i }));
    fireEvent.click(within(modal).getByRole("button", { name: /Variant Measurement/i }));
    fireEvent.change(within(modal).getByLabelText("Variant measurement type"), { target: { value: "volume" } });
    fireEvent.change(within(modal).getByLabelText("Variant measurement value"), { target: { value: "500" } });
    fireEvent.change(within(modal).getByLabelText("Variant measurement unit"), { target: { value: "ml" } });
    expect(measVal.value).toBe("500");
    expect(measUnit.value).toBe("ml");

    // Select Variant A (750 ml), enter Unit price, and tweak before submitting -> persists tweaked value
    fireEvent.change(variantSelect, { target: { value: "101" } });
    expect(measVal.value).toBe("750");
    fireEvent.change(within(modal).getByLabelText("Unit price"), { target: { value: "0.02" } });
    fireEvent.change(measVal, { target: { value: "725" } });

    // Switching variant after manual edit preserves manual edit (725 ml)
    fireEvent.change(variantSelect, { target: { value: "102" } });
    expect(measVal.value).toBe("725");
    expect(measUnit.value).toBe("ml");

    fireEvent.click(within(modal).getByRole("button", { name: /^Add Item$/i }));
    await waitFor(() => expect(submittedBodies).toHaveLength(1));
    expect(submittedBodies[0]).toMatchObject({
      variant_id: 102,
      volume_value: 725,
      volume_unit: "ml",
      price_cents: 1450,
    });
  });

  it("does not populate Item Measurement or show Unit price mode for fixed-measurement products in Add Item", async () => {
    const fixedProdResponse = {
      ...MOCK_PRODUCT_RESPONSE,
      product: {
        ...MOCK_PRODUCT_RESPONSE.product,
        name: "Fixed Juice",
        default_location_id: 1,
        use_item_measurements: false,
        volume_value: 500,
        volume_unit: "ml",
      },
      variants: [
        {
          id: 201,
          product_id: 1,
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
      ],
      items: [],
    };
    const submittedBodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url === "/api/products/1") {
          return new Response(JSON.stringify(fixedProdResponse), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(
            JSON.stringify({
              locations: [{ id: 1, name: "Fridge", hierarchy_name: "Fridge", parent_id: null, is_freezer: false }],
            }),
            { status: 200 }
          );
        }
        if (url === "/api/store-layouts") {
          return new Response(JSON.stringify({ store_layouts: [] }), { status: 200 });
        }
        if (url === "/api/workflows/purchase" && init?.method === "POST") {
          submittedBodies.push(JSON.parse(String(init.body)));
          return new Response(
            JSON.stringify({ product: fixedProdResponse.product, items: [{ id: 88 }], print_warnings: [], pdf_urls: [] }),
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

    await screen.findByText("Fixed Juice");
    fireEvent.click(screen.getByRole("button", { name: /Add Item/i }));
    const modal = await screen.findByTestId("add-item-modal");

    fireEvent.change(within(modal).getByLabelText("Existing variant"), { target: { value: "201" } });
    expect(within(modal).queryByLabelText("Item measurement type")).not.toBeInTheDocument();
    expect(within(modal).queryByRole("radio", { name: "Unit" })).not.toBeInTheDocument();

    fireEvent.click(within(modal).getByRole("button", { name: /^Add Item$/i }));
    await waitFor(() => expect(submittedBodies).toHaveLength(1));
    expect(submittedBodies[0]).toMatchObject({
      variant_id: 201,
      volume_value: null,
      volume_unit: null,
    });
  });

  it("highlights and scrolls to an in-stock item when opened with ?item=<id>", async () => {
    const scrollSpy = vi.fn();
    Element.prototype.scrollIntoView = scrollSpy;
    const response = {
      ...MOCK_PRODUCT_RESPONSE,
      items: [
        { ...MOCK_PRODUCT_RESPONSE.items[0], id: 42, name: "Scanned Jar" },
        { ...MOCK_PRODUCT_RESPONSE.items[0], id: 43, name: "Other Jar" },
      ],
    };
    const fetchMock = vi.fn();
    mockBaseFetch(response, fetchMock);

    renderDetail("/products/1?item=42");
    const desktopRow = await screen.findByTestId("item-desktop-row-42");
    const mobileCard = screen.getByTestId("item-mobile-card-42");
    expect(screen.queryByRole("columnheader", { name: "Level" })).not.toBeInTheDocument();
    expect(desktopRow).toHaveAttribute("data-highlighted", "true");
    expect(desktopRow.className).toContain("ring-indigo-500/70");
    expect(mobileCard).toHaveAttribute("data-highlighted", "true");
    expect(mobileCard.className).toContain("ring-indigo-500/60");
    expect(screen.getByTestId("item-desktop-row-43")).not.toHaveAttribute("data-highlighted");
    expect(screen.getByTestId("item-mobile-card-43")).not.toHaveAttribute("data-highlighted");
    await waitFor(() => expect(scrollSpy).toHaveBeenCalled());
  });

  it("auto-expands Consumed History, highlights the item, scrolls, and shows toast for consumed ?item=<id>&notice=item_already_consumed", async () => {
    const scrollSpy = vi.fn();
    Element.prototype.scrollIntoView = scrollSpy;
    const response = {
      ...MOCK_PRODUCT_RESPONSE,
      recent_consumed: [
        {
          ...MOCK_PRODUCT_RESPONSE.items[0],
          id: 42,
          name: "Finished Jar",
          consumed_on_date: "2026-11-20",
          consumed_reason: "used",
        },
      ],
    };
    const fetchMock = vi.fn();
    mockBaseFetch(response, fetchMock);

    renderDetail("/products/1?item=42&notice=item_already_consumed");
    const consumedRow = await screen.findByTestId("consumed-history-item-42");
    expect(consumedRow).toHaveAttribute("data-highlighted", "true");
    expect(consumedRow.className).toContain("ring-indigo-500/60");
    expect(within(consumedRow).getByRole("button", { name: /Restore/i })).toBeInTheDocument();
    expect(screen.getByTestId("product-detail-status-toast")).toBeInTheDocument();
    await waitFor(() => expect(scrollSpy).toHaveBeenCalled());
  });

  it("ignores unknown or invalid ?item query parameters without highlighting or expanding Consumed History", async () => {
    const response = {
      ...MOCK_PRODUCT_RESPONSE,
      recent_consumed: [
        {
          ...MOCK_PRODUCT_RESPONSE.items[0],
          id: 77,
          consumed_on_date: "2026-11-20",
          consumed_reason: "used",
        },
      ],
    };
    const fetchMock = vi.fn();
    mockBaseFetch(response, fetchMock);

    const { unmount } = renderDetail("/products/1?item=999999");
    await screen.findByTestId("consumed-history-section");
    expect(document.querySelector('[data-highlighted="true"]')).toBeNull();
    expect(screen.queryByTestId("consumed-history-item-77")).not.toBeInTheDocument();
    unmount();

    renderDetail("/products/1?item=abc");
    await screen.findByTestId("consumed-history-section");
    expect(document.querySelector('[data-highlighted="true"]')).toBeNull();
    expect(screen.queryByTestId("consumed-history-item-77")).not.toBeInTheDocument();
  });

  it("renders partial stock controls, clamps slider to 1..100, auto-opens unopened items with Undo, and supports ItemEditModal", async () => {
    const patches: Array<{ url: string; body: Record<string, unknown> }> = [];
    const response = {
      ...MOCK_PRODUCT_RESPONSE,
      product: {
        ...MOCK_PRODUCT_RESPONSE.product,
        track_partial_stock: true,
        replenish_lead_days: 7,
        depletion_forecast: {
          estimated_remaining_percent: 45,
          estimated_depletion_date: "2027-01-03",
          days_until_depletion: 8,
        },
      },
      items: [
        {
          ...MOCK_PRODUCT_RESPONSE.items[0],
          id: 51,
          opened_on_date: "2026-12-10",
          remaining_percent: 50,
          remaining_updated_at: "2026-12-20",
          depletion_forecast: {
            estimated_remaining_percent: 45,
            estimated_depletion_date: "2027-01-03",
            days_until_depletion: 8,
          },
        },
        {
          ...MOCK_PRODUCT_RESPONSE.items[0],
          id: 52,
          opened_on_date: null,
          due_on_date: "2027-06-01",
          remaining_percent: null,
          remaining_updated_at: null,
          depletion_forecast: null,
        },
      ],
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/status") {
          return jsonResponse({
            initialized: true,
            oidc_enabled: false,
            oidc_force: false,
            printers_enabled: false,
            currency_code: "USD",
            user: { id: 1, email: "a@b.c", role: "admin" },
          });
        }
        if (url === "/api/products/1" && (!init?.method || init.method === "GET")) {
          return jsonResponse(response);
        }
        if (url === "/api/locations") {
          return jsonResponse({ locations: [] });
        }
        if (url === "/api/store-layouts") {
          return jsonResponse({ store_layouts: [] });
        }
        if (url.startsWith("/api/items/") && init?.method === "PATCH") {
          const body = JSON.parse(String(init.body));
          patches.push({ url, body });
          return jsonResponse({ item: { ...response.items[1], ...body } });
        }
        return jsonResponse({ ok: true });
      })
    );

    renderDetail("/products/1");
    expect(await screen.findByRole("columnheader", { name: "Level" })).toBeInTheDocument();
    const openedDesktopRow = screen.getByTestId("item-desktop-row-51");
    const desktopCells = openedDesktopRow.querySelectorAll("td");
    const desktopControl = within(openedDesktopRow).getByTestId("partial-stock-51");
    expect(desktopControl).toHaveAttribute("data-variant", "compact");
    expect(desktopCells[1].contains(desktopControl)).toBe(false);
    expect(desktopCells[desktopCells.length - 2].contains(desktopControl)).toBe(true);
    const mobileCard = screen.getByTestId("item-mobile-card-51");
    expect(within(mobileCard).getByTestId("partial-stock-51")).toHaveAttribute("data-variant", "card");

    const controls = screen.getAllByTestId("partial-stock-51");
    const firstOpenedControl = controls[0];
    expect(within(firstOpenedControl).getByText("~45% left")).toBeInTheDocument();
    expect(within(firstOpenedControl).getByText("Est. empty in 8d")).toBeInTheDocument();
    const sliders = within(firstOpenedControl).getAllByRole("slider");
    expect(sliders).toHaveLength(1);
    const slider = sliders[0];
    expect(slider).toHaveAttribute("min", "1");
    expect(slider).toHaveAttribute("max", "100");
    // No duplicate static progress bar or duplicate percentage readout beside presets.
    expect(firstOpenedControl.querySelector('[aria-hidden="true"]')).toBeNull();
    expect(within(firstOpenedControl).queryByText("45%")).not.toBeInTheDocument();
    // Live top-left readout updates during drag without sending a PATCH yet.
    fireEvent.change(slider, { target: { value: "62" } });
    expect(within(firstOpenedControl).getByText("~62% left")).toBeInTheDocument();
    expect(patches).toHaveLength(0);

    // Clicking 75% on unopened item #52 sends PATCH remaining_percent: 75 and offers Undo restoring unopened state.
    const unopenedControl = screen.getAllByTestId("partial-stock-52")[0];
    fireEvent.click(within(unopenedControl).getByRole("button", { name: /Set item #52 to 75%/i }));
    await waitFor(() =>
      expect(patches[0]).toEqual({
        url: "/api/items/52",
        body: { remaining_percent: 75 },
      })
    );
    const toast = await screen.findByTestId("consume-undo-toast");
    expect(toast).toHaveTextContent("Opened today at 75% remaining.");
    fireEvent.click(within(toast).getByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(patches[1]).toEqual({
        url: "/api/items/52",
        body: {
          opened_on_date: null,
          due_on_date: "2027-06-01",
          remaining_percent: null,
          remaining_updated_at: null,
        },
      })
    );

    // Edit modal shows Remaining % field for tracked products and sends PATCH when edited.
    const desktopRow = screen.getByTestId("item-desktop-row-51");
    fireEvent.click(within(desktopRow).getByRole("button", { name: "Actions for item #51" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Edit" }));
    const dialog = await screen.findByRole("dialog");
    const pctInput = within(dialog).getByLabelText("Remaining percentage value");
    expect(pctInput).toHaveValue(50);
    fireEvent.change(pctInput, { target: { value: "35" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save Changes" }));
    await waitFor(() =>
      expect(patches[2]).toEqual({
        url: "/api/items/51",
        body: { remaining_percent: 35 },
      })
    );
  });

  it("dims parent prefixes on header category, item locations, and recently consumed locations", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/products/9") {
          return new Response(
            JSON.stringify({
              product: {
                id: 9,
                name: "Yogurt",
                category_id: 2,
                category_name: "Food > Dairy",
                default_location_id: 3,
                default_location_name: "Kitchen > Fridge",
                default_due_days: 7,
                use_average_for_due_date: false,
                minimum_value: 1,
                label_print_mode: "none",
                in_stock_count: 1,
                unopened_count: 1,
                on_shopping_list: false,
                manually_added_to_shopping_list: false,
                disable_due_date: false,
              },
              items: [
                {
                  id: 901,
                  product_id: 9,
                  location_id: 3,
                  location_name: "Kitchen > Fridge > Top Shelf",
                  due_on_date: "2099-01-01",
                },
              ],
              recent_consumed: [
                {
                  id: 902,
                  product_id: 9,
                  location_id: 4,
                  location_name: "Kitchen > Fridge > Door",
                  consumed_on_date: "2026-12-20",
                  consumed_reason: "used",
                },
              ],
              variants: [],
              barcodes: [],
            }),
            { status: 200 }
          );
        }
        if (url === "/api/auth/status") {
          return new Response(JSON.stringify({ printers_enabled: false }), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations: [] }), { status: 200 });
        }
        if (url === "/api/store-layouts") {
          return new Response(JSON.stringify({ store_layouts: [] }), { status: 200 });
        }
        if (url.includes("/price-history")) {
          return new Response(JSON.stringify({ entries: [] }), { status: 200 });
        }
        if (url.includes("/custom-fields")) {
          return new Response(JSON.stringify({ fields: [] }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/products/9"]}>
          <Routes>
            <Route path="/products/:id" element={<ProductDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    await screen.findByText("Yogurt");
    const header = screen.getByTestId("product-detail-header");
    expect(header.querySelector("span.opacity-60")?.textContent).toBe("Food > ");

    const mobileCard = screen.getByTestId("item-mobile-card-901");
    expect(mobileCard.querySelector("span.opacity-60")?.textContent).toBe("Kitchen > Fridge > ");

    const desktopRow = screen.getByTestId("item-desktop-row-901");
    expect(desktopRow.querySelector("span.opacity-60")?.textContent).toBe("Kitchen > Fridge > ");

    const consumedSection = screen.getByTestId("consumed-history-section");
    fireEvent.click(within(consumedSection).getByRole("button"));
    expect(consumedSection.querySelector("span.opacity-60")?.textContent).toBe("Kitchen > Fridge > ");
  });

  it("displays a Default Unit metadata tile for unit-only variable products and hides it when unset", async () => {
    const unitOnlyProduct = {
      ...MOCK_PRODUCT_RESPONSE,
      product: {
        ...MOCK_PRODUCT_RESPONSE.product,
        id: 20,
        name: "Bulk Oats",
        use_item_measurements: true,
        volume_value: null,
        volume_unit: null,
        weight_value: null,
        weight_unit: "kg",
        length_value: null,
        length_unit: null,
        count_value: null,
        count_unit: null,
      },
      variants: [],
      items: [],
    };
    const noUnitProduct = {
      ...unitOnlyProduct,
      product: { ...unitOnlyProduct.product, id: 21, name: "Mystery Bulk", weight_unit: null },
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url === "/api/products/20") {
          return new Response(JSON.stringify(unitOnlyProduct), { status: 200 });
        }
        if (url === "/api/products/21") {
          return new Response(JSON.stringify(noUnitProduct), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations: [] }), { status: 200 });
        }
        if (url === "/api/store-layouts") {
          return new Response(JSON.stringify({ store_layouts: [] }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { unmount } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/products/20"]}>
          <Routes>
            <Route path="/products/:id" element={<ProductDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    await screen.findByText("Bulk Oats");
    const card = screen.getByTestId("product-metadata-card");
    expect(within(card).getByText("Default Unit")).toBeInTheDocument();
    expect(within(card).getByText("kg")).toBeInTheDocument();
    unmount();

    const qc2 = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc2}>
        <MemoryRouter initialEntries={["/products/21"]}>
          <Routes>
            <Route path="/products/:id" element={<ProductDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );
    await screen.findByText("Mystery Bulk");
    expect(within(screen.getByTestId("product-metadata-card")).queryByText("Default Unit")).not.toBeInTheDocument();
  });

  it("pre-fills inline Variant Measurement in AddItemModal with default unit without triggering variant creation", async () => {
    const submittedBodies: Array<Record<string, unknown>> = [];
    const prodResponse = {
      ...MOCK_PRODUCT_RESPONSE,
      product: {
        ...MOCK_PRODUCT_RESPONSE.product,
        id: 22,
        name: "Bulk Apples",
        default_location_id: 1,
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
      },
      category_custom_fields: [
        {
          id: 50,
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
      variants: [],
      items: [],
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url === "/api/products/22") {
          return new Response(JSON.stringify(prodResponse), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(
            JSON.stringify({
              locations: [{ id: 1, name: "Pantry", hierarchy_name: "Pantry", parent_id: null, is_freezer: false }],
            }),
            { status: 200 }
          );
        }
        if (url === "/api/store-layouts") {
          return new Response(JSON.stringify({ store_layouts: [] }), { status: 200 });
        }
        if (url === "/api/workflows/purchase" && init?.method === "POST") {
          submittedBodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
          return new Response(
            JSON.stringify({ product: prodResponse.product, items: [{ id: 100 }], print_warnings: [], pdf_urls: [] }),
            { status: 201 }
          );
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/products/22"]}>
          <Routes>
            <Route path="/products/:id" element={<ProductDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    await screen.findByText("Bulk Apples");
    fireEvent.click(screen.getByRole("button", { name: /Add Item/i }));
    const modal = await screen.findByTestId("add-item-modal");

    // Expand inline Variant & Barcode Details -> Variant Measurement
    fireEvent.click(within(modal).getByRole("button", { name: /Variant & Barcode Details/i }));
    fireEvent.click(within(modal).getByRole("button", { name: /Variant Measurement/i }));
    expect(within(modal).getByLabelText("Variant measurement type")).toHaveValue("weight");
    expect(within(modal).getByLabelText("Variant measurement value")).toHaveValue("");
    expect(within(modal).getByLabelText("Variant measurement unit")).toHaveValue("kg");

    // Submitting without variant name, barcode, or positive variant measurement must NOT trigger required variant custom fields
    fireEvent.click(within(modal).getByRole("button", { name: /^Add Item$/i }));
    await waitFor(() => expect(submittedBodies).toHaveLength(1));
    expect(submittedBodies[0]).toMatchObject({
      product_id: 22,
      variant_weight_value: null,
      variant_weight_unit: null,
    });
  });
});
