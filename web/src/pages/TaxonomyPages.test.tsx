import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CategoriesPage, LocationsPage, LocationDetailPage } from "./TaxonomyPages";
import { ScannerControlContext } from "../components/Layout";
import type { Category, Location } from "../api";

function renderWithProviders(ui: React.ReactElement, initialEntries: string[] = ["/"]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}


function openRowMenu(name: string) {
  fireEvent.click(screen.getByRole("button", { name: `Actions for ${name}` }));
}

function chooseMenuItem(label: string) {
  fireEvent.click(screen.getByRole("menuitem", { name: label }));
}

describe("CategoriesPage inline editing", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("edits a category name and parent, excludes self/descendants from parent picker, and cancels cleanly", async () => {
    let categories: Category[] = [
      { id: 1, name: "Food", parent_id: null, hierarchy_name: "Food" },
      { id: 2, name: "Dairy", parent_id: 1, hierarchy_name: "Food > Dairy" },
      { id: 3, name: "Cheese", parent_id: 2, hierarchy_name: "Food > Dairy > Cheese" },
      { id: 4, name: "Beverages", parent_id: null, hierarchy_name: "Beverages" },
    ];
    const patchPayloads: Array<{ url: string; body: unknown }> = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/categories" && (!init?.method || init.method === "GET")) {
          return new Response(JSON.stringify({ categories }), { status: 200 });
        }
        if (url.startsWith("/api/categories/") && init?.method === "PATCH") {
          const id = Number(url.split("/").pop());
          const body = JSON.parse(String(init.body)) as { name: string; parent_id: number | null };
          patchPayloads.push({ url, body });
          categories = categories.map((c) =>
            c.id === id ? { ...c, name: body.name, parent_id: body.parent_id } : c
          );
          return new Response(JSON.stringify({ category: categories.find((c) => c.id === id) }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    renderWithProviders(<CategoriesPage />);
    expect(await screen.findByText("Food")).toBeInTheDocument();

    // Open edit on Food -> parent picker must exclude Food, Dairy, and Cheese (only Top-level & Beverages available)
    openRowMenu("Food");
    chooseMenuItem("Edit");
    fireEvent.click(screen.getByRole("button", { name: "Edit parent category" }));
    const menu = screen.getByTestId("hierarchy-portal-menu");
    expect(menu).toHaveTextContent("Top-level");
    expect(menu).toHaveTextContent("Beverages");
    expect(menu).not.toHaveTextContent("Food");
    expect(menu).not.toHaveTextContent("Dairy");
    expect(menu).not.toHaveTextContent("Cheese");

    // Cancel closes edit mode without sending PATCH
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(patchPayloads).toHaveLength(0);
    expect(screen.queryByLabelText("Edit category name")).not.toBeInTheDocument();

    // Edit Cheese: rename to "Soda" and move under Beverages
    openRowMenu("Cheese");
    chooseMenuItem("Edit");
    fireEvent.change(screen.getByLabelText("Edit category name"), { target: { value: "Soda" } });
    fireEvent.click(screen.getByRole("button", { name: "Edit parent category" }));
    fireEvent.click(screen.getByTestId("hierarchy-portal-menu").querySelectorAll("button")[1]); // Beverages
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(patchPayloads).toEqual([{ url: "/api/categories/3", body: { name: "Soda", parent_id: 4 } }]);
    });
    expect(await screen.findByText("Soda")).toBeInTheDocument();
  });

  it("displays API validation error inline when saving a category fails", async () => {
    const categories: Category[] = [{ id: 1, name: "Food", parent_id: null, hierarchy_name: "Food" }];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/categories" && (!init?.method || init.method === "GET")) {
          return new Response(JSON.stringify({ categories }), { status: 200 });
        }
        if (url === "/api/categories/1" && init?.method === "PATCH") {
          return new Response(JSON.stringify({ error: "name is required" }), { status: 422 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    renderWithProviders(<CategoriesPage />);
    expect(await screen.findByText("Food")).toBeInTheDocument();

    openRowMenu("Food");
    chooseMenuItem("Edit");
    fireEvent.change(screen.getByLabelText("Edit category name"), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("name is required");
    expect(screen.getByLabelText("Edit category name")).toBeInTheDocument();
  });
});

describe("LocationsPage and LocationDetailPage inline editing", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("edits a location name, parent (including clearing to Top-level), and freezer flag on LocationsPage", async () => {
    let locations: Location[] = [
      { id: 1, name: "Kitchen", parent_id: null, is_freezer: false, hierarchy_name: "Kitchen" },
      { id: 2, name: "Fridge", parent_id: 1, is_freezer: false, hierarchy_name: "Kitchen > Fridge" },
      { id: 3, name: "Top Shelf", parent_id: 2, is_freezer: false, hierarchy_name: "Kitchen > Fridge > Top Shelf" },
      { id: 4, name: "Garage", parent_id: null, is_freezer: false, hierarchy_name: "Garage" },
    ];
    const patchPayloads: Array<{ url: string; body: unknown }> = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/locations" && (!init?.method || init.method === "GET")) {
          return new Response(JSON.stringify({ locations }), { status: 200 });
        }
        if (url.startsWith("/api/locations/") && init?.method === "PATCH") {
          const id = Number(url.split("/").pop());
          const body = JSON.parse(String(init.body)) as {
            name: string;
            parent_id: number | null;
            is_freezer: boolean;
          };
          patchPayloads.push({ url, body });
          locations = locations.map((l) =>
            l.id === id
              ? { ...l, name: body.name, parent_id: body.parent_id, is_freezer: body.is_freezer }
              : l
          );
          return new Response(JSON.stringify({ location: locations.find((l) => l.id === id) }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    renderWithProviders(<LocationsPage />);
    expect(await screen.findByText("Kitchen")).toBeInTheDocument();

    // Edit Kitchen -> verify self and descendants (Fridge, Top Shelf) are excluded from parent picker
    openRowMenu("Kitchen");
    chooseMenuItem("Edit");
    fireEvent.click(screen.getByRole("button", { name: "Edit parent location" }));
    const menu = screen.getByTestId("hierarchy-portal-menu");
    expect(menu).toHaveTextContent("Top-level");
    expect(menu).toHaveTextContent("Garage");
    expect(menu).not.toHaveTextContent("Kitchen");
    expect(menu).not.toHaveTextContent("Fridge");
    expect(menu).not.toHaveTextContent("Top Shelf");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    // Edit Fridge -> rename to "Chest Freezer", promote to Top-level, and toggle Freezer on
    openRowMenu("Fridge");
    chooseMenuItem("Edit");
    fireEvent.change(screen.getByLabelText("Edit location name"), { target: { value: "Chest Freezer" } });
    fireEvent.click(screen.getByRole("button", { name: "Edit parent location" }));
    fireEvent.click(screen.getByTestId("hierarchy-portal-menu").querySelectorAll("button")[0]); // Top-level
    fireEvent.click(screen.getByLabelText("Edit freezer flag"));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(patchPayloads).toEqual([
        {
          url: "/api/locations/2",
          body: { name: "Chest Freezer", parent_id: null, is_freezer: true },
        },
      ]);
    });
    expect(await screen.findByText("Chest Freezer")).toBeInTheDocument();
  });

  it("edits a location from LocationDetailPage and refreshes header metadata", async () => {
    let location: Location = {
      id: 2,
      name: "Fridge",
      parent_id: 1,
      is_freezer: false,
      hierarchy_name: "Kitchen > Fridge",
    };
    const locations: Location[] = [
      { id: 1, name: "Kitchen", parent_id: null, is_freezer: false, hierarchy_name: "Kitchen" },
      location,
      { id: 3, name: "Garage", parent_id: null, is_freezer: false, hierarchy_name: "Garage" },
    ];
    const patchPayloads: Array<{ url: string; body: unknown }> = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/locations/2" && (!init?.method || init.method === "GET")) {
          return new Response(JSON.stringify({ location, items: [] }), { status: 200 });
        }
        if (url === "/api/locations" && (!init?.method || init.method === "GET")) {
          return new Response(JSON.stringify({ locations }), { status: 200 });
        }
        if (url === "/api/locations/2" && init?.method === "PATCH") {
          const body = JSON.parse(String(init.body)) as {
            name: string;
            parent_id: number | null;
            is_freezer: boolean;
          };
          patchPayloads.push({ url, body });
          location = {
            ...location,
            name: body.name,
            parent_id: body.parent_id,
            is_freezer: body.is_freezer,
            hierarchy_name: body.parent_id === 3 ? `Garage > ${body.name}` : body.name,
          };
          return new Response(JSON.stringify({ location }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    renderWithProviders(
      <Routes>
        <Route path="/locations/:id" element={<LocationDetailPage />} />
      </Routes>,
      ["/locations/2"]
    );

    expect(await screen.findByText("Kitchen > Fridge")).toBeInTheDocument();
    expect(screen.queryByText("Freezer location")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Edit location name"), { target: { value: "Deep Freeze" } });
    fireEvent.click(screen.getByRole("button", { name: "Edit parent location" }));
    fireEvent.click(screen.getByTestId("hierarchy-portal-menu").querySelectorAll("button")[1]); // Garage (sorted: Garage, Kitchen)
    fireEvent.click(screen.getByLabelText("Edit freezer flag"));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(patchPayloads).toEqual([
        {
          url: "/api/locations/2",
          body: { name: "Deep Freeze", parent_id: 3, is_freezer: true },
        },
      ]);
    });
    expect(await screen.findByText("Garage > Deep Freeze")).toBeInTheDocument();
    expect(screen.getByText("Freezer location")).toBeInTheDocument();
  });

  it("renders Audit as the sole solid indigo primary CTA on LocationDetailPage with neutral Edit and Print buttons", async () => {
    const locations: Location[] = [
      { id: 1, name: "Kitchen", parent_id: null, is_freezer: false, hierarchy_name: "Kitchen" },
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({ initialized: true, oidc_enabled: false, oidc_force: false, printers_enabled: true, user: { id: 1, email: "a@b.c", role: "member" } }),
            { status: 200 }
          );
        }
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations }), { status: 200 });
        }
        if (url === "/api/locations/1") {
          return new Response(JSON.stringify({ location: locations[0], items: [] }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    renderWithProviders(
      <Routes>
        <Route path="/locations/:id" element={<LocationDetailPage />} />
      </Routes>,
      ["/locations/1"]
    );
    expect(await screen.findByRole("heading", { name: "Kitchen" })).toBeInTheDocument();
    const auditBtn = screen.getByRole("button", { name: "Audit" });
    expect(auditBtn).toHaveClass("bg-indigo-600", "text-white");
    const editBtn = screen.getByRole("button", { name: /Edit/ });
    expect(editBtn).not.toHaveClass("bg-indigo-600");
    expect(editBtn).toHaveClass("border");
    const printBtn = screen.getByRole("button", { name: /Print Location Label/i });
    expect(printBtn).not.toHaveClass("bg-indigo-600");
    expect(printBtn).toHaveClass("border");
    // Categories rows keep Fields inline and group Edit/Delete in the row menu.
  });

  it("groups category row Edit and destructive Delete in the row ActionMenu while keeping Fields inline", async () => {
    const categories: Category[] = [
      { id: 1, name: "Food", parent_id: null, hierarchy_name: "Food" },
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/categories" && (!init?.method || init.method === "GET")) {
          return new Response(JSON.stringify({ categories }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    renderWithProviders(<CategoriesPage />);
    expect(await screen.findByText("Food")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Manage custom fields for Food" })).toBeInTheDocument();
    openRowMenu("Food");
    expect(screen.getByRole("menuitem", { name: "Edit" })).toHaveClass("text-slate-800");
    expect(screen.getByRole("menuitem", { name: "Delete" })).toHaveClass("text-rose-700");
    // One divider separating Manage from Destructive.
    expect(document.querySelectorAll('[role="menu"] .border-t')).toHaveLength(1);
  });

  it("shows location print buttons only when printers are enabled", async () => {
    const locations: Location[] = [
      { id: 1, name: "Kitchen", parent_id: null, is_freezer: false, hierarchy_name: "Kitchen" },
    ];
    let printersEnabled = false;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({ initialized: true, oidc_enabled: false, oidc_force: false, printers_enabled: printersEnabled, user: { id: 1, email: "a@b.c", role: "member" } }),
            { status: 200 }
          );
        }
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations }), { status: 200 });
        }
        if (url === "/api/locations/1") {
          return new Response(JSON.stringify({ location: locations[0], items: [] }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    // 1. Printers disabled -> omit print buttons on LocationsPage and LocationDetailPage
    const { unmount: unmountList1 } = renderWithProviders(<LocationsPage />);
    expect(await screen.findByText("Kitchen")).toBeInTheDocument();
    openRowMenu("Kitchen");
    expect(screen.queryByRole("menuitem", { name: "Print Label" })).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Edit" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Delete" })).toBeInTheDocument();
    unmountList1();

    const { unmount: unmountDetail1 } = renderWithProviders(
      <Routes>
        <Route path="/locations/:id" element={<LocationDetailPage />} />
      </Routes>,
      ["/locations/1"]
    );
    expect(await screen.findByRole("heading", { name: "Kitchen" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Print Location Label/i })).not.toBeInTheDocument();
    unmountDetail1();

    // 2. Printers enabled -> show print buttons on both views
    printersEnabled = true;
    const { unmount: unmountList2 } = renderWithProviders(<LocationsPage />);
    expect(await screen.findByText("Kitchen")).toBeInTheDocument();
    openRowMenu("Kitchen");
    expect(screen.getByRole("menuitem", { name: "Print Label" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("menuitem", { name: "Print Label" }));
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith(
        "/api/locations/1/print-label",
        expect.objectContaining({ method: "POST" })
      )
    );
    unmountList2();

    renderWithProviders(
      <Routes>
        <Route path="/locations/:id" element={<LocationDetailPage />} />
      </Routes>,
      ["/locations/1"]
    );
    expect(await screen.findByRole("button", { name: /Print Location Label/i })).toBeInTheDocument();
  });

  it("offers 1-click starter load buttons on empty Categories and Locations pages", async () => {
    let categories: Category[] = [];
    let locations: Location[] = [];
    const payloads: unknown[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/categories") {
          return new Response(JSON.stringify({ categories }), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations }), { status: 200 });
        }
        if (url === "/api/onboarding/starter-taxonomy" && init?.method === "POST") {
          const body = JSON.parse(String(init.body)) as { categories?: boolean; locations?: boolean };
          payloads.push(body);
          if (body.categories) {
            categories = [{ id: 1, name: "Groceries", parent_id: null, hierarchy_name: "Groceries" }];
          }
          if (body.locations) {
            locations = [{ id: 1, name: "Kitchen", parent_id: null, is_freezer: false, hierarchy_name: "Kitchen" }];
          }
          return new Response(JSON.stringify({ categories_created: 1, locations_created: 1, categories, locations }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    const { unmount } = renderWithProviders(<CategoriesPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Load Starter Categories/i }));
    expect(await screen.findByText("Groceries")).toBeInTheDocument();
    unmount();

    renderWithProviders(<LocationsPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Load Starter Locations/i }));
    expect(await screen.findByText("Kitchen")).toBeInTheDocument();

    expect(payloads).toEqual([
      { categories: true, locations: false },
      { categories: false, locations: true },
    ]);
  });

  it("renders freezer snowflake icons in the primary brand color on LocationsPage", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/locations") {
          return new Response(
            JSON.stringify({
              locations: [{ id: 1, name: "Deep Freeze", parent_id: null, is_freezer: true, hierarchy_name: "Deep Freeze" }],
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ printers_enabled: false }), { status: 200 });
      })
    );

    const { container } = renderWithProviders(<LocationsPage />);
    expect(await screen.findByText("Deep Freeze")).toBeInTheDocument();
    const snowflake = container.querySelector("svg.lucide-snowflake");
    expect(snowflake).not.toBeNull();
    expect(snowflake?.getAttribute("class")).toContain("text-slate-400");
    expect(snowflake?.getAttribute("class")).toContain("dark:text-slate-500");
    expect(snowflake?.getAttribute("class")).not.toContain("text-sky-400");
  });
});

describe("Location audit freshness", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

  const locations: Location[] = [
    { id: 1, name: "Kitchen", parent_id: null, is_freezer: false, hierarchy_name: "Kitchen", item_count: 0, last_audited_at: null },
    { id: 2, name: "Pantry", parent_id: null, is_freezer: false, hierarchy_name: "Pantry", item_count: 8, last_audited_at: daysAgo(105) },
    { id: 3, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge", item_count: 4, last_audited_at: daysAgo(5) },
  ];

  function mockLocations(auditIntervalDays: number) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations }), { status: 200 });
        }
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({ printers_enabled: false, audit_interval_days: auditIntervalDays }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );
  }

  it("shows freshness and overdue badges only on populated locations, plus an overdue callout", async () => {
    mockLocations(90);
    const openScanner = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ScannerControlContext.Provider value={{ openScanner }}>
          <MemoryRouter>
            <LocationsPage />
          </MemoryRouter>
        </ScannerControlContext.Provider>
      </QueryClientProvider>
    );

    expect(await screen.findByText("Pantry")).toBeInTheDocument();
    expect(screen.getByText("Audited 105d ago")).toBeInTheDocument();
    expect(screen.getByText("Audited 5d ago")).toBeInTheDocument();
    expect(screen.getByText("1 populated location is due for an audit.")).toBeInTheDocument();
    // Kitchen is empty and never audited, so it shows neither a status nor a badge.
    expect(screen.queryByText("Never audited")).not.toBeInTheDocument();
    expect(screen.getAllByText("Overdue for audit")).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "Audit Pantry" }));
    expect(openScanner).toHaveBeenCalledWith("inventory", { defaultLocationId: 2 });
  });

  it("hides overdue badges and the callout when audit reminders are disabled", async () => {
    mockLocations(0);
    renderWithProviders(<LocationsPage />);

    expect(await screen.findByText("Pantry")).toBeInTheDocument();
    expect(screen.getByText("Audited 105d ago")).toBeInTheDocument();
    expect(screen.queryByText("Overdue for audit")).not.toBeInTheDocument();
    expect(screen.queryByText(/due for an audit/)).not.toBeInTheDocument();
  });

  it("offers a direct Audit action on the location detail view", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/locations/2") {
          return new Response(
            JSON.stringify({ location: locations[1], items: [] }),
            { status: 200 }
          );
        }
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations }), { status: 200 });
        }
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({ printers_enabled: false, audit_interval_days: 90 }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );
    const openScanner = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ScannerControlContext.Provider value={{ openScanner }}>
          <MemoryRouter initialEntries={["/locations/2"]}>
            <Routes>
              <Route path="/locations/:id" element={<LocationDetailPage />} />
            </Routes>
          </MemoryRouter>
        </ScannerControlContext.Provider>
      </QueryClientProvider>
    );

    expect(await screen.findByText("Pantry")).toBeInTheDocument();
    expect(screen.getByText("Audited 105d ago")).toBeInTheDocument();
    expect(screen.getByText("Overdue for audit")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Audit" }));
    expect(openScanner).toHaveBeenCalledWith("inventory", { defaultLocationId: 2 });
  });

  it("displays item.name alongside product_name on /locations/:id", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/auth/status") {
          return new Response(JSON.stringify({ initialized: true, oidc_enabled: false, oidc_force: false, printers_enabled: false, user: { id: 1, email: "a@b.c", role: "admin" } }), { status: 200 });
        }
        if (url === "/api/locations/2") {
          return new Response(
            JSON.stringify({
              location: { id: 2, name: "Freezer", parent_id: null, is_freezer: true, hierarchy_name: "Freezer", item_count: 1 },
              items: [
                {
                  id: 301,
                  product_id: 91,
                  product_name: "Leftovers",
                  name: "Chicken Tortilla Soup",
                  variant_id: null,
                  variant_name: "",
                  location_id: 2,
                  location_name: "Freezer",
                  purchased_on_date: "2026-11-20",
                  opened_on_date: null,
                  due_on_date: "2026-12-02",
                  consumed_on_date: null,
                  notes: null,
                },
              ],
            }),
            { status: 200 }
          );
        }
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations: [] }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/locations/2"]}>
          <Routes>
            <Route path="/locations/:id" element={<LocationDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(await screen.findByText("Leftovers")).toBeInTheDocument();
    expect(screen.getByText("— Chicken Tortilla Soup")).toBeInTheDocument();
  });
});

describe("CategoriesPage custom field management", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("displays inherited fields read-only and supports add, edit, reorder, and delete with confirmation", async () => {
    let directFields = [
      {
        id: 10,
        category_id: 2,
        category_name: "Food > Gift Cards",
        key: "card_number",
        name: "Card Number",
        scope: "item" as const,
        field_type: "text" as const,
        required: false,
        sensitive: true,
        sort_order: 0,
        inherited: false,
      },
      {
        id: 11,
        category_id: 2,
        category_name: "Food > Gift Cards",
        key: "issuer",
        name: "Issuer",
        scope: "product" as const,
        field_type: "text" as const,
        required: false,
        sensitive: false,
        sort_order: 1,
        inherited: false,
      },
    ];
    const calls: Array<{ method: string; url: string; body?: unknown }> = [];
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        const method = init?.method || "GET";
        const body = init?.body ? JSON.parse(String(init.body)) : undefined;
        calls.push({ method, url, body });

        if (url === "/api/categories") {
          return new Response(
            JSON.stringify({
              categories: [
                { id: 1, name: "Food", parent_id: null, hierarchy_name: "Food" },
                { id: 2, name: "Gift Cards", parent_id: 1, hierarchy_name: "Food > Gift Cards" },
              ],
            }),
            { status: 200 }
          );
        }
        if (url === "/api/categories/2/fields" && method === "GET") {
          return new Response(
            JSON.stringify({
              fields: [
                {
                  id: 1,
                  category_id: 1,
                  category_name: "Food",
                  key: "calories",
                  name: "Calories",
                  scope: "product",
                  field_type: "number",
                  required: false,
                  sensitive: false,
                  sort_order: 0,
                  inherited: true,
                },
                ...directFields,
              ],
            }),
            { status: 200 }
          );
        }
        if (url === "/api/categories/2/fields" && method === "POST") {
          const created = {
            id: 12,
            category_id: 2,
            category_name: "Food > Gift Cards",
            key: "pin",
            name: body.name,
            scope: body.scope,
            field_type: body.field_type,
            required: Boolean(body.required),
            sensitive: body.sensitive,
            sort_order: 2,
            inherited: false,
          };
          directFields = [...directFields, created];
          return new Response(JSON.stringify({ field: created }), { status: 201 });
        }
        if (url.startsWith("/api/categories/2/fields/") && method === "PATCH") {
          const fid = Number(url.split("/").pop());
          directFields = directFields.map((f) => (f.id === fid ? { ...f, ...body } : f));
          return new Response(JSON.stringify({ field: directFields.find((f) => f.id === fid) }), { status: 200 });
        }
        if (url.startsWith("/api/categories/2/fields/") && method === "DELETE") {
          const fid = Number(url.split("/").pop());
          directFields = directFields.filter((f) => f.id !== fid);
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    renderWithProviders(<CategoriesPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Manage custom fields for Gift Cards" }));

    // Inherited field is rendered read-only (no edit/delete buttons for it).
    expect(await screen.findByTestId("inherited-field-calories")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete field Calories" })).not.toBeInTheDocument();
    expect(screen.getByTestId("direct-field-card_number")).toBeInTheDocument();

    // Default placeholder uses Serial Number and boolean option is labeled Yes/No.
    const nameInput = screen.getByLabelText("New custom field name") as HTMLInputElement;
    expect(nameInput.placeholder).toBe("Field name (e.g. Serial Number)");
    const typeSelect = screen.getByLabelText("New custom field type") as HTMLSelectElement;
    expect(screen.getByRole("option", { name: "Yes/No" })).toHaveValue("boolean");
    expect(typeSelect).toBeInTheDocument();
    const reqCheckbox = screen.getByLabelText("New custom field required") as HTMLInputElement;
    expect(reqCheckbox.checked).toBe(false);

    // Add PIN field (Item, Text, Required, Sensitive).
    fireEvent.change(nameInput, { target: { value: "PIN" } });
    fireEvent.change(screen.getByLabelText("New custom field scope"), { target: { value: "item" } });
    fireEvent.change(typeSelect, { target: { value: "text" } });
    fireEvent.click(reqCheckbox);
    fireEvent.click(screen.getByLabelText("New custom field sensitive"));
    fireEvent.click(screen.getByRole("button", { name: "Add Field" }));

    const pinRow = await screen.findByTestId("direct-field-pin");
    expect(pinRow).toBeInTheDocument();
    expect(pinRow).toHaveTextContent("Required");
    expect(
      calls.some(
        (c) =>
          c.method === "POST" &&
          c.url === "/api/categories/2/fields" &&
          (c.body as { required?: boolean })?.required === true
      )
    ).toBe(true);

    // Edit field name and toggle required.
    fireEvent.click(screen.getByRole("button", { name: "Edit field Issuer" }));
    fireEvent.change(screen.getByLabelText("Edit field name Issuer"), { target: { value: "Merchant" } });
    fireEvent.click(screen.getByLabelText("Edit required for Issuer"));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(
        calls.some(
          (c) =>
            c.method === "PATCH" &&
            c.url === "/api/categories/2/fields/11" &&
            (c.body as { required?: boolean })?.required === true
        )
      ).toBe(true)
    );

    // Reorder field up.
    fireEvent.click(await screen.findByRole("button", { name: "Move PIN up" }));
    await waitFor(() =>
      expect(calls.some((c) => c.method === "PATCH" && c.url === "/api/categories/2/fields/12")).toBe(true)
    );

    // Delete cancel does NOT send DELETE; confirm DOES send DELETE.
    fireEvent.click(screen.getByRole("button", { name: "Delete field PIN" }));
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Delete field PIN" }));
    expect(confirmSpy).toHaveBeenCalledTimes(2);
    await waitFor(() =>
      expect(calls.some((c) => c.method === "DELETE" && c.url === "/api/categories/2/fields/12")).toBe(true)
    );
    await waitFor(() => expect(screen.queryByTestId("direct-field-pin")).not.toBeInTheDocument());
  });

  it("adds an Image custom field and displays the Image type label", async () => {
    let postBody: Record<string, unknown> | null = null;
    let fields: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        const method = init?.method || "GET";
        if (url === "/api/categories") {
          return new Response(
            JSON.stringify({
              categories: [{ id: 1, name: "Food", parent_id: null, hierarchy_name: "Food" }],
            }),
            { status: 200 }
          );
        }
        if (url === "/api/categories/1/fields" && method === "GET") {
          return new Response(JSON.stringify({ fields }), { status: 200 });
        }
        if (url === "/api/categories/1/fields" && method === "POST") {
          postBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
          const created = {
            id: 20,
            category_id: 1,
            category_name: "Food",
            key: "cooking_instructions",
            name: postBody.name,
            scope: postBody.scope,
            field_type: postBody.field_type,
            required: false,
            sensitive: false,
            sort_order: 0,
            inherited: false,
          };
          fields = [created];
          return new Response(JSON.stringify({ field: created }), { status: 201 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    renderWithProviders(<CategoriesPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Manage custom fields for Food" }));

    const typeSelect = await screen.findByLabelText("New custom field type");
    expect(screen.getByRole("option", { name: "Image" })).toHaveValue("image");
    fireEvent.change(screen.getByLabelText("New custom field name"), {
      target: { value: "Cooking Instructions" },
    });
    fireEvent.change(typeSelect, { target: { value: "image" } });
    fireEvent.click(screen.getByRole("button", { name: "Add Field" }));

    await waitFor(() =>
      expect(screen.getByTestId("direct-field-cooking_instructions")).toHaveTextContent("Image")
    );
    expect(postBody).toMatchObject({
      name: "Cooking Instructions",
      scope: "product",
      field_type: "image",
    });
  });
});
