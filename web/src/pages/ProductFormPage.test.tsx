import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ProductFormPage } from "./ProductFormPage";
import { ProductDetailPage } from "./ProductDetailPage";

describe("ProductFormPage Due Date Tracking card", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("defaults Track due dates ON, Rolling average selected, Due Days hidden, and lifecycle rules collapsed", async () => {
    let savedBody: Record<string, unknown> | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/categories") {
          return new Response(JSON.stringify({ categories: [{ id: 1, name: "Dairy", parent_id: null, hierarchy_name: "Dairy" }] }), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations: [{ id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" }] }), { status: 200 });
        }
        if (url === "/api/products" && init?.method === "POST") {
          savedBody = JSON.parse(String(init.body));
          return new Response(JSON.stringify({ product: { id: 99, ...savedBody } }), { status: 201 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/products/new"]}>
          <Routes>
            <Route path="/products/new" element={<ProductFormPage />} />
            <Route path="/products/:id" element={<div>Product Detail</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const trackToggle = screen.getByRole("checkbox", { name: /Track due dates/i }) as HTMLInputElement;
    expect(trackToggle.checked).toBe(true);

    const rollingBtn = screen.getByRole("radio", { name: "Rolling average" });
    const fixedBtn = screen.getByRole("radio", { name: "Fixed days" });
    const manualBtn = screen.getByRole("radio", { name: "Manual" });
    expect(rollingBtn).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByLabelText("Due Days")).not.toBeInTheDocument();

    const lifecycleToggle = screen.getByRole("button", { name: /Lifecycle rules/i });
    expect(lifecycleToggle).toHaveAttribute("aria-expanded", "false");
    expect(within(lifecycleToggle).getByText("None set")).toBeInTheDocument();

    // Selecting Fixed days reveals manual Due Days input.
    fireEvent.click(fixedBtn);
    const dueDaysInput = screen.getByLabelText("Due Days") as HTMLInputElement;
    fireEvent.change(dueDaysInput, { target: { value: "14" } });
    fireEvent.change(screen.getByLabelText("Product Name"), { target: { value: "Milk, Whole" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(savedBody).not.toBeNull());
    expect(savedBody).toMatchObject({
      disable_due_date: false,
      use_average_for_due_date: false,
      default_due_days: 14,
    });

    // Selecting Manual hides Due Days input.
    fireEvent.click(manualBtn);
    expect(screen.queryByLabelText("Due Days")).not.toBeInTheDocument();
  });

  it("auto-expands lifecycle rules on edit and preserves saved rules when toggling Track due dates OFF", async () => {
    let savedBody: Record<string, unknown> | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/categories") {
          return new Response(JSON.stringify({ categories: [{ id: 1, name: "Dairy", parent_id: null, hierarchy_name: "Dairy" }] }), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations: [{ id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" }] }), { status: 200 });
        }
        if (url === "/api/products/7" && !init?.method) {
          return new Response(
            JSON.stringify({
              product: {
                id: 7,
                name: "Paper Goods",
                category_id: 1,
                default_location_id: 1,
                default_due_days: 14,
                default_due_days_on_open: 5,
                default_due_days_on_freeze: 90,
                default_due_days_on_thaw: null,
                use_average_for_due_date: false,
                disable_due_date: false,
                label_print_mode: "per_item",
                minimum_value: null,
                manually_added_to_shopping_list: false,
              },
            }),
            { status: 200 }
          );
        }
        if (url === "/api/products/7" && init?.method === "PATCH") {
          savedBody = JSON.parse(String(init.body));
          return new Response(JSON.stringify({ product: { id: 7, ...savedBody } }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/products/7/edit"]}>
          <Routes>
            <Route path="/products/:id/edit" element={<ProductFormPage />} />
            <Route path="/products/:id" element={<div>Product Detail</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    await screen.findByDisplayValue("Paper Goods");
    const lifecycleToggle = screen.getByRole("button", { name: /Lifecycle rules/i });
    expect(lifecycleToggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByLabelText("On Open (days)")).toHaveValue("5");
    expect(screen.getByLabelText("On Freeze (days)")).toHaveValue("90");
    expect(screen.getByLabelText("Due Days")).toHaveValue("14");

    // Turning Track due dates OFF collapses card and preserves rules non-destructively on save.
    fireEvent.click(screen.getByRole("checkbox", { name: /Track due dates/i }));
    expect(screen.queryByRole("radiogroup", { name: "Default on purchase" })).not.toBeInTheDocument();
    expect(screen.getByText(/due date fields, labels, and expiration reminders are hidden/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(savedBody).not.toBeNull());
    expect(savedBody).toMatchObject({
      disable_due_date: true,
      use_average_for_due_date: false,
      default_due_days: 14,
      default_due_days_on_open: 5,
      default_due_days_on_freeze: 90,
      default_due_days_on_thaw: null,
    });
  });

  it("shows live similar existing products and surfaces 409 duplicate conflicts inline", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/categories") {
          return new Response(JSON.stringify({ categories: [{ id: 1, name: "Produce", parent_id: null, hierarchy_name: "Produce" }] }), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations: [{ id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" }] }), { status: 200 });
        }
        if (url.startsWith("/api/products?status=all&q=")) {
          return new Response(
            JSON.stringify({
              products: [
                { id: 12, name: "Apples, Gala", category_name: "Produce" },
                { id: 13, name: "Apples, Red", category_name: "Produce" },
              ],
            }),
            { status: 200 }
          );
        }
        if (url === "/api/products" && init?.method === "POST") {
          return new Response(
            JSON.stringify({
              error: 'A product named "Apples, Gala" already exists.',
              existing_product: { id: 12, name: "Apples, Gala" },
            }),
            { status: 409 }
          );
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/products/new"]}>
          <Routes>
            <Route path="/products/new" element={<ProductFormPage />} />
            <Route path="/products/:id" element={<div>Product Detail</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(screen.getByText(/Item, Variety, Detail/i)).toBeInTheDocument();

    const nameInput = screen.getByLabelText("Product Name");
    fireEvent.change(nameInput, { target: { value: "Apples, Gala" } });

    const similar = await screen.findByTestId("product-form-similar-products");
    expect(similar).toHaveTextContent("Apples, Gala");
    expect(similar).toHaveTextContent("Exact match");
    expect(similar).toHaveTextContent("Apples, Red");

    // Submit triggers 409 conflict surfaced inline with link to existing product
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent('A product named "Apples, Gala" already exists.');
    expect(screen.getByRole("link", { name: "View Apples, Gala" })).toHaveAttribute("href", "/products/12");
  });

  it("shows Label Print Mode when printers are enabled and omits it while preserving label_print_mode when disabled", async () => {
    const submittedBodies: Array<Record<string, unknown>> = [];
    let printersEnabled = true;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({ initialized: true, oidc_enabled: false, oidc_force: false, printers_enabled: printersEnabled, user: { id: 1, email: "a@b.c", role: "admin" } }),
            { status: 200 }
          );
        }
        if (url === "/api/categories") {
          return new Response(JSON.stringify({ categories: [{ id: 1, name: "Dairy", parent_id: null, hierarchy_name: "Dairy" }] }), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations: [{ id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" }] }), { status: 200 });
        }
        if (url === "/api/products/5" && (!init?.method || init.method === "GET")) {
          return new Response(
            JSON.stringify({
              product: {
                id: 5,
                name: "Milk, Whole",
                category_id: 1,
                category_name: "Dairy",
                default_location_id: 1,
                default_location_name: "Fridge",
                default_due_days: 7,
                default_due_days_on_open: null,
                default_due_days_on_freeze: null,
                default_due_days_on_thaw: null,
                use_average_for_due_date: false,
                label_print_mode: "single",
                minimum_value: 1,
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
                on_shopping_list: false,
                low_stock: false,
                low_stock_amount: null,
                due_soon: false,
                overdue: false,
              },
            }),
            { status: 200 }
          );
        }
        if (url === "/api/products/5" && init?.method === "PATCH") {
          submittedBodies.push(JSON.parse(String(init.body)));
          return new Response(JSON.stringify({ product: { id: 5 } }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    // 1. Printers enabled -> Label Print Mode select is rendered
    const qc1 = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { unmount } = render(
      <QueryClientProvider client={qc1}>
        <MemoryRouter initialEntries={["/products/5/edit"]}>
          <Routes>
            <Route path="/products/:id/edit" element={<ProductFormPage />} />
            <Route path="/products/:id" element={<div>Product Detail</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(await screen.findByLabelText("Label Print Mode")).toBeInTheDocument();
    unmount();

    // 2. Printers disabled -> Label Print Mode select is omitted, existing "single" mode is preserved on save
    printersEnabled = false;
    const qc2 = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc2}>
        <MemoryRouter initialEntries={["/products/5/edit"]}>
          <Routes>
            <Route path="/products/:id/edit" element={<ProductFormPage />} />
            <Route path="/products/:id" element={<div>Product Detail</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(await screen.findByDisplayValue("Milk, Whole")).toBeInTheDocument();
    expect(screen.queryByLabelText("Label Print Mode")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Product Detail")).toBeInTheDocument();
    expect(submittedBodies[0]?.label_print_mode).toBe("single");
  });

  it("allows creating a category and freezer location inline from the Product form dropdowns", async () => {
    const categories = [{ id: 1, name: "Dairy", parent_id: null, hierarchy_name: "Dairy" }];
    const locations = [{ id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" }];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/categories" && (!init?.method || init.method === "GET")) {
          return new Response(JSON.stringify({ categories }), { status: 200 });
        }
        if (url === "/api/locations" && (!init?.method || init.method === "GET")) {
          return new Response(JSON.stringify({ locations }), { status: 200 });
        }
        if (url === "/api/categories" && init?.method === "POST") {
          const body = JSON.parse(String(init.body));
          const created = { id: 2, name: body.name, parent_id: body.parent_id ?? null, hierarchy_name: body.name };
          categories.push(created);
          return new Response(JSON.stringify({ category: created }), { status: 201 });
        }
        if (url === "/api/locations" && init?.method === "POST") {
          const body = JSON.parse(String(init.body));
          const created = {
            id: 2,
            name: body.name,
            parent_id: body.parent_id ?? null,
            is_freezer: Boolean(body.is_freezer),
            hierarchy_name: body.name,
          };
          locations.push(created);
          return new Response(JSON.stringify({ location: created }), { status: 201 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/products/new"]}>
          <Routes>
            <Route path="/products/new" element={<ProductFormPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    // Create category inline
    fireEvent.click(screen.getByRole("button", { name: "Category" }));
    fireEvent.change(screen.getByLabelText("Search Category"), { target: { value: "Spices" } });
    fireEvent.click(screen.getByRole("button", { name: /Create “Spices”/ }));
    expect(await screen.findByRole("button", { name: "Category" })).toHaveTextContent("Spices");

    // Create freezer location inline
    fireEvent.click(screen.getByRole("button", { name: "Default Location" }));
    fireEvent.change(screen.getByLabelText("Search Default Location"), { target: { value: "Chest Freezer" } });
    fireEvent.click(screen.getByRole("button", { name: /Create Freezer “Chest Freezer”/ }));
    expect(await screen.findByRole("button", { name: "Default Location" })).toHaveTextContent("Chest Freezer");
  });

  it("refreshes ProductDetailPage immediately after editing a product even with staleTime: 15_000", async () => {
    let currentName = "Milk, Whole";
    const makeProduct = (name: string) => ({
      id: 5,
      name,
      category_id: 1,
      category_name: "Dairy",
      default_location_id: 1,
      default_location_name: "Fridge",
      default_due_days: 7,
      default_due_days_on_open: null,
      default_due_days_on_freeze: null,
      default_due_days_on_thaw: null,
      use_average_for_due_date: false,
      label_print_mode: "per_item",
      minimum_value: 1,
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
      next_location_name: "Fridge",
      on_shopping_list: false,
      low_stock: false,
      low_stock_amount: null,
      due_soon: false,
      overdue: false,
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({ initialized: true, oidc_enabled: false, oidc_force: false, printers_enabled: false, user: { id: 1, email: "a@b.c", role: "admin" } }),
            { status: 200 }
          );
        }
        if (url === "/api/categories") {
          return new Response(JSON.stringify({ categories: [{ id: 1, name: "Dairy", parent_id: null, hierarchy_name: "Dairy" }] }), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations: [{ id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" }] }), { status: 200 });
        }
        if (url === "/api/products/5" && (!init?.method || init.method === "GET")) {
          return new Response(JSON.stringify({ product: makeProduct(currentName), variants: [], items: [] }), { status: 200 });
        }
        if (url === "/api/products/5" && init?.method === "PATCH") {
          const body = JSON.parse(String(init.body));
          currentName = body.name;
          return new Response(JSON.stringify({ product: makeProduct(currentName) }), { status: 200 });
        }
        return new Response(JSON.stringify({ products: [] }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 15_000 } } });
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");

    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/products/5"]}>
          <Routes>
            <Route path="/products/:id" element={<ProductDetailPage />} />
            <Route path="/products/:id/edit" element={<ProductFormPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    // 1. Load ProductDetailPage so ["product", "5"] is cached and fresh for 15s
    expect(await screen.findByRole("heading", { name: "Milk, Whole" })).toBeInTheDocument();

    // 2. Navigate to Edit page and rename the product
    fireEvent.click(screen.getByRole("link", { name: "Edit Product" }));
    const nameInput = await screen.findByDisplayValue("Milk, Whole");
    fireEvent.change(nameInput, { target: { value: "Milk, Organic Whole" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    // 3. Returning to ProductDetailPage immediately shows the new name without reload
    expect(await screen.findByRole("heading", { name: "Milk, Organic Whole" })).toBeInTheDocument();
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["products"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["product"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["quick-search"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["location"] });
  });

  it("invalidates product, list, search, and location caches when creating a new product with staleTime: 15_000", async () => {
    const createdProduct = {
      id: 42,
      name: "Oat Milk, Unsweetened",
      category_id: 1,
      category_name: "Dairy",
      default_location_id: 1,
      default_location_name: "Fridge",
      default_due_days: null,
      default_due_days_on_open: null,
      default_due_days_on_freeze: null,
      default_due_days_on_thaw: null,
      use_average_for_due_date: true,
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
      in_stock_count: 0,
      next_due_on_date: null,
      on_shopping_list: false,
      low_stock: false,
      low_stock_amount: null,
      due_soon: false,
      overdue: false,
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
        if (url === "/api/categories") {
          return new Response(JSON.stringify({ categories: [{ id: 1, name: "Dairy", parent_id: null, hierarchy_name: "Dairy" }] }), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations: [{ id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" }] }), { status: 200 });
        }
        if (url === "/api/products" && init?.method === "POST") {
          return new Response(JSON.stringify({ product: createdProduct }), { status: 201 });
        }
        if (url === "/api/products/42" && (!init?.method || init.method === "GET")) {
          return new Response(JSON.stringify({ product: createdProduct, variants: [], items: [] }), { status: 200 });
        }
        return new Response(JSON.stringify({ products: [] }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 15_000 } } });
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");

    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/products/new"]}>
          <Routes>
            <Route path="/products/new" element={<ProductFormPage />} />
            <Route path="/products/:id" element={<ProductDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    fireEvent.change(screen.getByLabelText("Product Name"), { target: { value: "Oat Milk, Unsweetened" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("heading", { name: "Oat Milk, Unsweetened" })).toBeInTheDocument();
    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["products"] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["product"] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["quick-search"] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["location"] });
    });
  });

  it("renders and persists Name individual items on new and edit product forms", async () => {
    const savedBodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/categories") {
          return new Response(JSON.stringify({ categories: [{ id: 1, name: "Prepared", parent_id: null, hierarchy_name: "Prepared" }] }), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations: [{ id: 1, name: "Freezer", parent_id: null, is_freezer: true, hierarchy_name: "Freezer" }] }), { status: 200 });
        }
        if (url === "/api/products" && init?.method === "POST") {
          const body = JSON.parse(String(init.body));
          savedBodies.push(body);
          return new Response(JSON.stringify({ product: { id: 77, ...body } }), { status: 201 });
        }
        if (url === "/api/products/77" && (!init?.method || init.method === "GET")) {
          return new Response(
            JSON.stringify({
              product: {
                id: 77,
                name: "Leftovers",
                category_id: 1,
                category_name: "Prepared",
                default_location_id: 1,
                default_location_name: "Freezer",
                default_due_days: 7,
                default_due_days_on_open: null,
                default_due_days_on_freeze: null,
                default_due_days_on_thaw: null,
                use_average_for_due_date: false,
                use_item_names: true,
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
                in_stock_count: 0,
                next_due_on_date: null,
                on_shopping_list: false,
                low_stock: false,
                low_stock_amount: null,
                due_soon: false,
                overdue: false,
              },
            }),
            { status: 200 }
          );
        }
        if (url === "/api/products/77" && init?.method === "PATCH") {
          const body = JSON.parse(String(init.body));
          savedBodies.push(body);
          return new Response(JSON.stringify({ product: { id: 77, ...body } }), { status: 200 });
        }
        return new Response(JSON.stringify({ products: [] }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { unmount } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/products/new"]}>
          <Routes>
            <Route path="/products/new" element={<ProductFormPage />} />
            <Route path="/products/:id" element={<div>Product Saved</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const toggle = screen.getByRole("checkbox", { name: /Name individual items/i }) as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    fireEvent.click(toggle);
    expect(toggle.checked).toBe(true);
    fireEvent.change(screen.getByLabelText("Product Name"), { target: { value: "Leftovers" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Product Saved")).toBeInTheDocument();
    expect(savedBodies[0]).toMatchObject({ name: "Leftovers", use_item_names: true });

    unmount();

    const qcEdit = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qcEdit}>
        <MemoryRouter initialEntries={["/products/77/edit"]}>
          <Routes>
            <Route path="/products/:id/edit" element={<ProductFormPage />} />
            <Route path="/products/:id" element={<div>Product Updated</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const editToggle = await screen.findByRole("checkbox", { name: /Name individual items/i }) as HTMLInputElement;
    await waitFor(() => expect(editToggle.checked).toBe(true));
    fireEvent.click(editToggle);
    expect(editToggle.checked).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Product Updated")).toBeInTheDocument();
    expect(savedBodies[1]).toMatchObject({ name: "Leftovers", use_item_names: false });
  });
});

describe("ProductFormPage count measurement editing", () => {
  it("loads a product count measurement and submits count_value and count_unit", async () => {
    vi.restoreAllMocks();
    const savedBodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/categories") {
          return new Response(JSON.stringify({ categories: [{ id: 1, name: "Pantry", parent_id: null, hierarchy_name: "Pantry" }] }), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations: [{ id: 1, name: "Pantry", parent_id: null, is_freezer: false, hierarchy_name: "Pantry" }] }), { status: 200 });
        }
        if (url === "/api/products/55" && (!init?.method || init.method === "GET")) {
          return new Response(
            JSON.stringify({
              product: {
                id: 55,
                name: "Eggs",
                category_id: 1,
                category_name: "Pantry",
                default_location_id: 1,
                default_location_name: "Pantry",
                default_due_days: 21,
                default_due_days_on_open: null,
                default_due_days_on_freeze: null,
                default_due_days_on_thaw: null,
                use_average_for_due_date: false,
                use_item_names: false,
                label_print_mode: "none",
                minimum_value: null,
                manually_added_to_shopping_list: false,
                volume_value: null,
                volume_unit: null,
                weight_value: null,
                weight_unit: null,
                length_value: null,
                length_unit: null,
                count_value: 12,
                count_unit: "ct",
                in_stock_count: 0,
                next_due_on_date: null,
                on_shopping_list: false,
                low_stock: false,
                low_stock_amount: null,
                due_soon: false,
                overdue: false,
              },
            }),
            { status: 200 }
          );
        }
        if (url === "/api/products/55" && init?.method === "PATCH") {
          const body = JSON.parse(String(init.body));
          savedBodies.push(body);
          return new Response(JSON.stringify({ product: { id: 55, ...body } }), { status: 200 });
        }
        return new Response(JSON.stringify({ products: [] }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/products/55/edit"]}>
          <Routes>
            <Route path="/products/:id/edit" element={<ProductFormPage />} />
            <Route path="/products/:id" element={<div>Product Updated</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    fireEvent.click(await screen.findByRole("button", { name: /Measurement \(Optional\)/i }));
    await waitFor(() => expect(screen.getByLabelText("Product measurement type")).toHaveValue("count"));
    await waitFor(() => expect(screen.getByLabelText("Product measurement value")).toHaveValue("12"));
    expect(screen.getByLabelText("Product measurement unit")).toHaveValue("ct");
    expect(screen.getByText("12 ct")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Product measurement value"), { target: { value: "18" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Product Updated")).toBeInTheDocument();
    expect(savedBodies[0]).toMatchObject({ name: "Eggs", count_value: 18, count_unit: "ct" });
  });

  it("renders only product-scoped custom fields and submits custom_fields payload", async () => {
    const savedBodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/categories") {
          return new Response(JSON.stringify({ categories: [{ id: 1, name: "Food", parent_id: null, hierarchy_name: "Food" }] }), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations: [{ id: 1, name: "Pantry", parent_id: null, is_freezer: false, hierarchy_name: "Pantry" }] }), { status: 200 });
        }
        if (url === "/api/categories/1/fields") {
          return new Response(
            JSON.stringify({
              fields: [
                { id: 1, category_id: 1, key: "calories", name: "Calories", scope: "product", field_type: "number", required: false, sensitive: false, sort_order: 0, inherited: false },
                { id: 2, category_id: 1, key: "pin", name: "PIN", scope: "item", field_type: "text", required: false, sensitive: true, sort_order: 1, inherited: false },
              ],
            }),
            { status: 200 }
          );
        }
        if (url === "/api/products" && init?.method === "POST") {
          const body = JSON.parse(String(init.body));
          savedBodies.push(body);
          return new Response(JSON.stringify({ product: { id: 99, ...body } }), { status: 201 });
        }
        return new Response(JSON.stringify({ products: [] }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/products/new"]}>
          <Routes>
            <Route path="/products/new" element={<ProductFormPage />} />
            <Route path="/products/:id" element={<div>Product Created</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const calInput = await screen.findByLabelText("Custom field Calories");
    expect(screen.queryByLabelText("Custom field PIN")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Product Name"), { target: { value: "Oats" } });
    fireEvent.change(calInput, { target: { value: "150" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Product Created")).toBeInTheDocument();
    expect(savedBodies[0]).toMatchObject({
      name: "Oats",
      custom_fields: { calories: 150 },
    });
  });

  it("blocks submit when a required product custom field is empty and allows saving once populated", async () => {
    const savedBodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/categories") {
          return new Response(JSON.stringify({ categories: [{ id: 1, name: "Food", parent_id: null, hierarchy_name: "Food" }] }), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations: [{ id: 1, name: "Pantry", parent_id: null, is_freezer: false, hierarchy_name: "Pantry" }] }), { status: 200 });
        }
        if (url === "/api/categories/1/fields") {
          return new Response(
            JSON.stringify({
              fields: [
                { id: 1, category_id: 1, key: "organic", name: "Organic", scope: "product", field_type: "boolean", required: true, sensitive: false, sort_order: 0, inherited: false },
              ],
            }),
            { status: 200 }
          );
        }
        if (url === "/api/products" && init?.method === "POST") {
          const body = JSON.parse(String(init.body));
          savedBodies.push(body);
          return new Response(JSON.stringify({ product: { id: 100, ...body } }), { status: 201 });
        }
        return new Response(JSON.stringify({ products: [] }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/products/new"]}>
          <Routes>
            <Route path="/products/new" element={<ProductFormPage />} />
            <Route path="/products/:id" element={<div>Required Product Created</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const select = (await screen.findByLabelText("Custom field Organic")) as HTMLSelectElement;
    expect(select.required).toBe(true);
    expect(screen.getByRole("option", { name: "Select Yes or No" })).toHaveValue("");

    fireEvent.change(screen.getByLabelText("Product Name"), { target: { value: "Berries" } });
    fireEvent.submit(container.querySelector("form")!);
    expect(await screen.findByText("Organic is required.")).toBeInTheDocument();
    expect(savedBodies).toHaveLength(0);

    fireEvent.change(select, { target: { value: "true" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Required Product Created")).toBeInTheDocument();
    expect(savedBodies[0]).toMatchObject({
      name: "Berries",
      custom_fields: { organic: true },
    });
  });

  it("allows editing a product with an untouched populated sensitive required field", async () => {
    const patchBodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/categories") {
          return new Response(JSON.stringify({ categories: [{ id: 1, name: "Electronics", parent_id: null, hierarchy_name: "Electronics" }] }), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations: [{ id: 1, name: "Office", parent_id: null, is_freezer: false, hierarchy_name: "Office" }] }), { status: 200 });
        }
        if (url === "/api/categories/1/fields") {
          return new Response(
            JSON.stringify({
              fields: [
                { id: 1, category_id: 1, key: "serial_number", name: "Serial Number", scope: "product", field_type: "text", required: true, sensitive: true, sort_order: 0, inherited: false },
              ],
            }),
            { status: 200 }
          );
        }
        if (url === "/api/products/7" && (!init?.method || init.method === "GET")) {
          return new Response(
            JSON.stringify({
              product: {
                id: 7,
                name: "Router",
                category_id: 1,
                default_location_id: 1,
                use_average_for_due_date: false,
                use_item_names: false,
                label_print_mode: "none",
                manually_added_to_shopping_list: false,
                custom_fields: {},
                sensitive_fields_set: ["serial_number"],
              },
            }),
            { status: 200 }
          );
        }
        if (url === "/api/products/7" && init?.method === "PATCH") {
          const body = JSON.parse(String(init.body));
          patchBodies.push(body);
          return new Response(JSON.stringify({ product: { id: 7, ...body } }), { status: 200 });
        }
        return new Response(JSON.stringify({ products: [] }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/products/7/edit"]}>
          <Routes>
            <Route path="/products/:id/edit" element={<ProductFormPage />} />
            <Route path="/products/:id" element={<div>Product Updated</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(await screen.findByText("••••")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Clear Serial Number" })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Product Name"), { target: { value: "Router Pro" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Product Updated")).toBeInTheDocument();
    expect(patchBodies[0]).toMatchObject({ name: "Router Pro" });
  });

  it("auto-fills Default Location from category effective default on new product until manually overridden", async () => {
    const categories = [
      {
        id: 1,
        name: "Dairy & Eggs",
        parent_id: null,
        hierarchy_name: "Dairy & Eggs",
        default_location_id: 2,
        default_location_name: "Refrigerator",
        effective_default_location_id: 2,
        effective_default_location_name: "Refrigerator",
        default_location_inherited: false,
      },
      {
        id: 2,
        name: "Frozen Foods",
        parent_id: null,
        hierarchy_name: "Frozen Foods",
        default_location_id: 3,
        default_location_name: "Freezer",
        effective_default_location_id: 3,
        effective_default_location_name: "Freezer",
        default_location_inherited: false,
      },
      {
        id: 3,
        name: "Produce",
        parent_id: null,
        hierarchy_name: "Produce",
        default_location_id: 2,
        default_location_name: "Refrigerator",
        effective_default_location_id: 2,
        effective_default_location_name: "Refrigerator",
        default_location_inherited: false,
      },
    ];
    const locations = [
      { id: 1, name: "Pantry", parent_id: null, is_freezer: false, hierarchy_name: "Pantry" },
      { id: 2, name: "Refrigerator", parent_id: null, is_freezer: false, hierarchy_name: "Refrigerator" },
      { id: 3, name: "Freezer", parent_id: null, is_freezer: true, hierarchy_name: "Freezer" },
      { id: 4, name: "Garage Freezer", parent_id: null, is_freezer: true, hierarchy_name: "Garage Freezer" },
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/categories") {
          return new Response(JSON.stringify({ categories }), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations }), { status: 200 });
        }
        if (url.startsWith("/api/categories/")) {
          return new Response(JSON.stringify({ fields: [] }), { status: 200 });
        }
        return new Response(JSON.stringify({ products: [] }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/products/new"]}>
          <Routes>
            <Route path="/products/new" element={<ProductFormPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Default Location" })).toHaveTextContent("Refrigerator");
    });

    // Switch category to Frozen Foods -> Default Location follows to Freezer.
    fireEvent.click(screen.getByRole("button", { name: "Category" }));
    fireEvent.click(within(screen.getByTestId("hierarchy-portal-menu")).getByRole("button", { name: "Frozen Foods" }));
    expect(screen.getByRole("button", { name: "Default Location" })).toHaveTextContent("Freezer");

    // Manually override Default Location to Garage Freezer.
    fireEvent.click(screen.getByRole("button", { name: "Default Location" }));
    fireEvent.click(within(screen.getByTestId("hierarchy-portal-menu")).getByRole("button", { name: "Garage Freezer" }));
    expect(screen.getByRole("button", { name: "Default Location" })).toHaveTextContent("Garage Freezer");

    // Switch category again -> manual override is preserved.
    fireEvent.click(screen.getByRole("button", { name: "Category" }));
    fireEvent.click(within(screen.getByTestId("hierarchy-portal-menu")).getByRole("button", { name: "Produce" }));
    expect(screen.getByRole("button", { name: "Default Location" })).toHaveTextContent("Garage Freezer");
  });

  it("does not overwrite stored Default Location when changing category in edit mode", async () => {
    const categories = [
      { id: 1, name: "Pantry", parent_id: null, hierarchy_name: "Pantry", default_location_id: 1, default_location_name: "Pantry", effective_default_location_id: 1, effective_default_location_name: "Pantry" },
      { id: 2, name: "Dairy & Eggs", parent_id: null, hierarchy_name: "Dairy & Eggs", default_location_id: 2, default_location_name: "Refrigerator", effective_default_location_id: 2, effective_default_location_name: "Refrigerator" },
    ];
    const locations = [
      { id: 1, name: "Pantry", parent_id: null, is_freezer: false, hierarchy_name: "Pantry" },
      { id: 2, name: "Refrigerator", parent_id: null, is_freezer: false, hierarchy_name: "Refrigerator" },
      { id: 3, name: "Garage Storage", parent_id: null, is_freezer: false, hierarchy_name: "Garage Storage" },
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/categories") return new Response(JSON.stringify({ categories }), { status: 200 });
        if (url === "/api/locations") return new Response(JSON.stringify({ locations }), { status: 200 });
        if (url.startsWith("/api/categories/")) return new Response(JSON.stringify({ fields: [] }), { status: 200 });
        if (url === "/api/products/12") {
          return new Response(
            JSON.stringify({
              product: {
                id: 12,
                name: "Bulk Oats",
                category_id: 1,
                default_location_id: 3,
                use_average_for_due_date: false,
                use_item_names: false,
                label_print_mode: "none",
                manually_added_to_shopping_list: false,
                custom_fields: {},
              },
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ products: [] }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/products/12/edit"]}>
          <Routes>
            <Route path="/products/:id/edit" element={<ProductFormPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Default Location" })).toHaveTextContent("Garage Storage");
    });

    fireEvent.click(screen.getByRole("button", { name: "Category" }));
    fireEvent.click(within(screen.getByTestId("hierarchy-portal-menu")).getByRole("button", { name: "Dairy & Eggs" }));
    expect(screen.getByRole("button", { name: "Default Location" })).toHaveTextContent("Garage Storage");
  });

  it("initializes new product Label Print Mode from household default while preserving manual edits and existing product values", async () => {
    let savedBody: Record<string, unknown> | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({
              initialized: true,
              oidc_enabled: false,
              oidc_force: false,
              printers_enabled: true,
              default_label_print_mode: "none",
              user: null,
            }),
            { status: 200 }
          );
        }
        if (url === "/api/categories") {
          return new Response(JSON.stringify({ categories: [{ id: 1, name: "Dairy", parent_id: null, hierarchy_name: "Dairy" }] }), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations: [{ id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" }] }), { status: 200 });
        }
        if (url === "/api/products" && init?.method === "POST") {
          savedBody = JSON.parse(String(init.body));
          return new Response(JSON.stringify({ product: { id: 50, ...savedBody } }), { status: 201 });
        }
        if (url === "/api/products/7") {
          return new Response(
            JSON.stringify({
              product: {
                id: 7,
                name: "Milk, Whole",
                category_id: 1,
                default_location_id: 1,
                use_average_for_due_date: false,
                label_print_mode: "per_item",
                manually_added_to_shopping_list: false,
              },
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { unmount } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/products/new"]}>
          <Routes>
            <Route path="/products/new" element={<ProductFormPage />} />
            <Route path="/products/:id" element={<div>Detail</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const labelSelect = await screen.findByLabelText("Label Print Mode");
    await waitFor(() => expect(labelSelect).toHaveValue("none"));

    // User override is preserved on submit.
    fireEvent.change(labelSelect, { target: { value: "single" } });
    fireEvent.change(screen.getByLabelText("Product Name"), { target: { value: "Oats, Rolled" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(savedBody).not.toBeNull());
    expect(savedBody).toMatchObject({ label_print_mode: "single" });

    // Edit page preserves the existing product's stored label_print_mode.
    unmount();
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/products/7/edit"]}>
          <Routes>
            <Route path="/products/:id/edit" element={<ProductFormPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );
    const editLabelSelect = await screen.findByLabelText("Label Print Mode");
    await waitFor(() => expect(editLabelSelect).toHaveValue("per_item"));
  });

  it("groups Minimum Stock and partial stock into Stock & Replenishment card and gates Replenish lead days", async () => {
    let savedBody: Record<string, unknown> | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({ initialized: true, oidc_enabled: false, oidc_force: false, printers_enabled: true, user: null }),
            { status: 200 }
          );
        }
        if (url === "/api/categories") {
          return new Response(JSON.stringify({ categories: [{ id: 1, name: "Staples", parent_id: null, hierarchy_name: "Staples" }] }), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations: [{ id: 1, name: "Pantry", parent_id: null, is_freezer: false, hierarchy_name: "Pantry" }] }), { status: 200 });
        }
        if (url === "/api/products" && init?.method === "POST") {
          savedBody = JSON.parse(String(init.body));
          return new Response(JSON.stringify({ product: { id: 99, ...savedBody } }), { status: 201 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/products/new"]}>
          <Routes>
            <Route path="/products/new" element={<ProductFormPage />} />
            <Route path="/products/:id" element={<div>Detail</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const nameInput = await screen.findByLabelText("Product Name");
    const card = screen.getByTestId("stock-replenishment-card");
    expect(within(card).getByRole("heading", { name: "Stock & Replenishment" })).toBeInTheDocument();
    const trackCheckbox = within(card).getByLabelText("Track partial stock");
    expect(trackCheckbox).not.toBeChecked();
    expect(within(card).getByLabelText(/Minimum Stock/i)).toBeInTheDocument();
    expect(within(card).getByText("Shopping List threshold")).toBeInTheDocument();
    expect(within(card).queryByLabelText(/Replenish lead days/i)).not.toBeInTheDocument();

    // Label Print Mode renders outside the Stock & Replenishment card.
    const labelSelect = await screen.findByLabelText("Label Print Mode");
    expect(card.contains(labelSelect)).toBe(false);

    // Turning on tracking without minimum_value shows description and disables Replenish lead days.
    fireEvent.click(trackCheckbox);
    expect(within(card).getByText("Estimate remaining % and depletion date on opened items.")).toBeInTheDocument();
    const leadInput = await within(card).findByLabelText(/Replenish lead days/i);
    expect(leadInput).toBeDisabled();
    expect(within(card).getByText(/Set Minimum Stock to 1 or more/i)).toBeInTheDocument();

    // Setting minimum_value to 1 enables it and shows the lead days hint.
    const minInput = within(card).getByLabelText(/^Minimum Stock/i);
    fireEvent.change(minInput, { target: { value: "1" } });
    expect(leadInput).not.toBeDisabled();
    expect(within(card).getByText("Days before est. empty to add")).toBeInTheDocument();
    fireEvent.change(leadInput, { target: { value: "7" } });

    // Clearing minimum_value disables it again and submits null if left empty.
    fireEvent.change(minInput, { target: { value: "" } });
    expect(leadInput).toBeDisabled();
    fireEvent.change(minInput, { target: { value: "1" } });
    expect(leadInput).not.toBeDisabled();
    fireEvent.change(leadInput, { target: { value: "7" } });

    fireEvent.change(nameInput, { target: { value: "Flour" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(savedBody).not.toBeNull());
    expect(savedBody).toMatchObject({
      track_partial_stock: true,
      minimum_value: 1,
      replenish_lead_days: 7,
    });
  });

  it("creates a variable-measurement product with unit-only default and clears previously entered value on toggle ON", async () => {
    const savedBodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({ initialized: true, oidc_enabled: false, oidc_force: false, printers_enabled: false, user: null }),
            { status: 200 }
          );
        }
        if (url === "/api/categories") {
          return new Response(JSON.stringify({ categories: [{ id: 1, name: "Bulk", parent_id: null, hierarchy_name: "Bulk" }] }), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations: [{ id: 1, name: "Pantry", parent_id: null, is_freezer: false, hierarchy_name: "Pantry" }] }), { status: 200 });
        }
        if (url === "/api/products" && init?.method === "POST") {
          const body = JSON.parse(String(init.body)) as Record<string, unknown>;
          savedBodies.push(body);
          return new Response(JSON.stringify({ product: { id: 120, ...body } }), { status: 201 });
        }
        return new Response(JSON.stringify({ products: [] }), { status: 200 });
      })
    );

    // 1. Create unit-only variable product (weight / kg)
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { unmount } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/products/new"]}>
          <Routes>
            <Route path="/products/new" element={<ProductFormPage />} />
            <Route path="/products/:id" element={<div>Created</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    fireEvent.change(await screen.findByLabelText("Product Name"), { target: { value: "Bulk Flour" } });
    fireEvent.click(screen.getByLabelText(/Variable measurement per item/i));
    fireEvent.click(screen.getByRole("button", { name: /Measurement \(Optional\)/i }));
    fireEvent.change(screen.getByLabelText("Product measurement type"), { target: { value: "weight" } });
    fireEvent.change(screen.getByLabelText("Product measurement unit"), { target: { value: "kg" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(savedBodies).toHaveLength(1));
    expect(savedBodies[0]).toMatchObject({
      name: "Bulk Flour",
      use_item_measurements: true,
      weight_value: null,
      weight_unit: "kg",
    });
    unmount();

    // 2. Enter fixed 500 g, then toggle Variable measurement per item ON -> clears hidden value
    const qc2 = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc2}>
        <MemoryRouter initialEntries={["/products/new"]}>
          <Routes>
            <Route path="/products/new" element={<ProductFormPage />} />
            <Route path="/products/:id" element={<div>Created</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    fireEvent.change(await screen.findByLabelText("Product Name"), { target: { value: "Bulk Oats" } });
    fireEvent.click(screen.getByRole("button", { name: /Measurement \(Optional\)/i }));
    fireEvent.change(screen.getByLabelText("Product measurement type"), { target: { value: "weight" } });
    fireEvent.change(screen.getByLabelText("Product measurement value"), { target: { value: "500" } });
    fireEvent.change(screen.getByLabelText("Product measurement unit"), { target: { value: "g" } });
    fireEvent.click(screen.getByLabelText(/Variable measurement per item/i));
    expect(screen.queryByLabelText("Product measurement value")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(savedBodies).toHaveLength(2));
    expect(savedBodies[1]).toMatchObject({
      name: "Bulk Oats",
      use_item_measurements: true,
      weight_value: null,
      weight_unit: "g",
    });
  });
});
