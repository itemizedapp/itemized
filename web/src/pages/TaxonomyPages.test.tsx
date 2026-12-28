import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, fireEvent, waitFor, within } from "@testing-library/react";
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

describe("CategoriesPage modal management & filtering", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("creates categories via modal with Save & Add Another retaining parent, clearing name, and refocusing", async () => {
    let categories: Category[] = [
      { id: 1, name: "Food", parent_id: null, hierarchy_name: "Food" },
    ];
    let nextId = 2;
    const postPayloads: Array<{ name: string; parent_id: number | null; default_location_id: number | null }> = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/categories" && (!init?.method || init.method === "GET")) {
          return new Response(JSON.stringify({ categories }), { status: 200 });
        }
        if (url === "/api/categories" && init?.method === "POST") {
          const body = JSON.parse(String(init.body)) as {
            name: string;
            parent_id: number | null;
            default_location_id: number | null;
          };
          postPayloads.push(body);
          const created: Category = {
            id: nextId++,
            name: body.name,
            parent_id: body.parent_id,
            hierarchy_name: body.parent_id === 1 ? `Food > ${body.name}` : body.name,
          };
          categories = [...categories, created];
          return new Response(JSON.stringify({ category: created }), { status: 201 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    renderWithProviders(<CategoriesPage />);
    expect(await screen.findByText("Food")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "New Category" }));
    const dialog = screen.getByRole("dialog", { name: "New Category" });
    expect(dialog).toBeInTheDocument();
    expect(dialog.firstElementChild!.className).toContain("pb-[env(safe-area-inset-bottom)]");
    expect(dialog.firstElementChild!.className).toContain("sm:pb-0");

    // Select Food as parent
    fireEvent.click(within(dialog).getByRole("button", { name: "Parent category" }));
    fireEvent.click(screen.getByTestId("hierarchy-portal-menu").querySelectorAll("button")[1]); // Food

    const nameInput = within(dialog).getByLabelText("Category name") as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: "Dairy" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save & Add Another" }));

    expect(await within(dialog).findByRole("status")).toHaveTextContent('Added "Dairy".');
    expect(nameInput.value).toBe("");
    // Parent stays Food
    expect(within(dialog).getByRole("button", { name: "Parent category" })).toHaveTextContent("Food");

    // Add a second sibling and close with Create
    fireEvent.change(nameInput, { target: { value: "Produce" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "New Category" })).not.toBeInTheDocument();
    });
    expect(postPayloads).toEqual([
      { name: "Dairy", parent_id: 1, default_location_id: null },
      { name: "Produce", parent_id: 1, default_location_id: null },
    ]);
    expect(await screen.findByText("Dairy")).toBeInTheDocument();
    expect(screen.getByText("Produce")).toBeInTheDocument();
  });

  it("opens Category Create modal pre-filled with parent when clicking inline + on a row", async () => {
    const categories: Category[] = [
      { id: 1, name: "Food", parent_id: null, hierarchy_name: "Food" },
      { id: 2, name: "Dairy", parent_id: 1, hierarchy_name: "Food > Dairy" },
    ];
    let postBody: unknown = null;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/categories" && (!init?.method || init.method === "GET")) {
          return new Response(JSON.stringify({ categories }), { status: 200 });
        }
        if (url === "/api/categories" && init?.method === "POST") {
          postBody = JSON.parse(String(init.body));
          return new Response(
            JSON.stringify({ category: { id: 3, name: "Cheese", parent_id: 2, hierarchy_name: "Food > Dairy > Cheese" } }),
            { status: 201 }
          );
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    renderWithProviders(<CategoriesPage />);
    expect(await screen.findByText("Dairy")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Add subcategory under Dairy" }));
    const dialog = screen.getByRole("dialog", { name: "New Category" });
    expect(within(dialog).getByRole("button", { name: "Parent category" })).toHaveTextContent("Food > Dairy");

    fireEvent.change(within(dialog).getByLabelText("Category name"), { target: { value: "Cheese" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create" }));

    await waitFor(() => {
      expect(postBody).toEqual({ name: "Cheese", parent_id: 2, default_location_id: null });
    });
  });

  it("filters category tree while preserving muted ancestor rows and offers empty-filter reset", async () => {
    const categories: Category[] = [
      { id: 1, name: "Food", parent_id: null, hierarchy_name: "Food" },
      { id: 2, name: "Dairy", parent_id: 1, hierarchy_name: "Food > Dairy" },
      { id: 3, name: "Cheese", parent_id: 2, hierarchy_name: "Food > Dairy > Cheese" },
      { id: 4, name: "Beverages", parent_id: null, hierarchy_name: "Beverages" },
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/categories") {
          return new Response(JSON.stringify({ categories }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    renderWithProviders(<CategoriesPage />);
    expect(await screen.findByText("Beverages")).toBeInTheDocument();

    const filterInput = screen.getByLabelText("Filter categories");
    fireEvent.change(filterInput, { target: { value: "cheese" } });

    expect(screen.getByText("Food")).toHaveClass("text-slate-400");
    expect(screen.getByText("Dairy")).toHaveClass("text-slate-400");
    expect(screen.getByText("Cheese")).toHaveClass("text-slate-900");
    expect(screen.queryByText("Beverages")).not.toBeInTheDocument();

    // Non-matching query shows empty-filter state and clear button
    fireEvent.change(filterInput, { target: { value: "zzzzzz" } });
    expect(screen.getByText(/No categories match/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear filter" }));
    expect(screen.getByText("Beverages")).toBeInTheDocument();
  });

  it("edits a category name and parent via modal, excludes self/descendants, and dismisses cleanly on Cancel/Escape", async () => {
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

    // Open edit on Food -> parent picker must exclude Food, Dairy, and Cheese
    openRowMenu("Food");
    chooseMenuItem("Edit");
    const editDialog = screen.getByRole("dialog", { name: "Edit Category" });
    fireEvent.click(within(editDialog).getByRole("button", { name: "Edit parent category" }));
    const menu = screen.getByTestId("hierarchy-portal-menu");
    expect(menu).toHaveTextContent("Top-level");
    expect(menu).toHaveTextContent("Beverages");
    expect(menu).not.toHaveTextContent("Food");
    expect(menu).not.toHaveTextContent("Dairy");
    expect(menu).not.toHaveTextContent("Cheese");

    // First Escape closes the HierarchySelect portal, leaving Edit Category modal open
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("hierarchy-portal-menu")).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Edit Category" })).toBeInTheDocument();

    // Second Escape closes the modal cleanly
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Edit Category" })).not.toBeInTheDocument();
    expect(patchPayloads).toHaveLength(0);

    // Cancel closes edit mode without sending PATCH
    openRowMenu("Food");
    chooseMenuItem("Edit");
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
      expect(patchPayloads).toEqual([{ url: "/api/categories/3", body: { name: "Soda", parent_id: 4, default_location_id: null } }]);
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

    expect(await screen.findByRole("alert")).toHaveTextContent("Category name is required.");

    fireEvent.change(screen.getByLabelText("Edit category name"), { target: { value: "Pantry" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("name is required");
    expect(screen.getByLabelText("Edit category name")).toBeInTheDocument();
  });

  it("confirms deletion via modal and displays 409 conflict error inside the dialog", async () => {
    let categories: Category[] = [
      { id: 1, name: "Food", parent_id: null, hierarchy_name: "Food" },
      { id: 2, name: "Empty", parent_id: null, hierarchy_name: "Empty" },
    ];
    const deletes: string[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/categories" && (!init?.method || init.method === "GET")) {
          return new Response(JSON.stringify({ categories }), { status: 200 });
        }
        if (url === "/api/categories/1" && init?.method === "DELETE") {
          deletes.push(url);
          return new Response(JSON.stringify({ error: "category is in use by products" }), { status: 409 });
        }
        if (url === "/api/categories/2" && init?.method === "DELETE") {
          deletes.push(url);
          categories = categories.filter((c) => c.id !== 2);
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    renderWithProviders(<CategoriesPage />);
    expect(await screen.findByText("Food")).toBeInTheDocument();

    // Cancel sends no DELETE
    openRowMenu("Food");
    chooseMenuItem("Delete");
    const dialog1 = screen.getByRole("dialog", { name: "Delete Category" });
    expect(dialog1).toHaveTextContent("Food");
    fireEvent.click(within(dialog1).getByRole("button", { name: "Cancel" }));
    expect(deletes).toHaveLength(0);

    // 409 Conflict stays open and shows error inside modal
    openRowMenu("Food");
    chooseMenuItem("Delete");
    const dialog2 = screen.getByRole("dialog", { name: "Delete Category" });
    fireEvent.click(within(dialog2).getByRole("button", { name: "Delete Category" }));
    expect(await within(dialog2).findByRole("alert")).toHaveTextContent("category is in use by products");
    expect(dialog2).toBeInTheDocument();
    fireEvent.click(within(dialog2).getByRole("button", { name: "Cancel" }));

    // Successful delete closes modal and removes row
    openRowMenu("Empty");
    chooseMenuItem("Delete");
    const dialog3 = screen.getByRole("dialog", { name: "Delete Category" });
    fireEvent.click(within(dialog3).getByRole("button", { name: "Delete Category" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Delete Category" })).not.toBeInTheDocument());
    expect(screen.queryByText("Empty")).not.toBeInTheDocument();
  });

  it("groups category row Edit, Custom Fields, and destructive Delete in the row ActionMenu without an inline Fields button", async () => {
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
    expect(screen.queryByRole("button", { name: "Manage custom fields for Food" })).not.toBeInTheDocument();
    openRowMenu("Food");
    expect(screen.getByRole("menuitem", { name: "Edit" })).toHaveClass("text-slate-800");
    expect(screen.getByRole("menuitem", { name: "Custom Fields" })).toHaveClass("text-slate-800");
    expect(screen.getByRole("menuitem", { name: "Delete" })).toHaveClass("text-rose-700");
    expect(document.querySelectorAll('[role="menu"] .border-t')).toHaveLength(1);
  });
});

describe("LocationsPage and LocationDetailPage modal management & refresh", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("creates locations via Save & Add Another retaining parent and freezer flag", async () => {
    let locations: Location[] = [
      { id: 1, name: "Chest Freezer", parent_id: null, is_freezer: true, hierarchy_name: "Chest Freezer" },
    ];
    let nextId = 2;
    const postPayloads: Array<{ name: string; parent_id: number | null; is_freezer: boolean }> = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/locations" && (!init?.method || init.method === "GET")) {
          return new Response(JSON.stringify({ locations }), { status: 200 });
        }
        if (url === "/api/locations" && init?.method === "POST") {
          const body = JSON.parse(String(init.body)) as {
            name: string;
            parent_id: number | null;
            is_freezer: boolean;
          };
          postPayloads.push(body);
          const created: Location = {
            id: nextId++,
            name: body.name,
            parent_id: body.parent_id,
            is_freezer: body.is_freezer,
            hierarchy_name: body.parent_id === 1 ? `Chest Freezer > ${body.name}` : body.name,
          };
          locations = [...locations, created];
          return new Response(JSON.stringify({ location: created }), { status: 201 });
        }
        return new Response(JSON.stringify({ printers_enabled: false }), { status: 200 });
      })
    );

    renderWithProviders(<LocationsPage />);
    expect(await screen.findByText("Chest Freezer")).toBeInTheDocument();

    // Clicking + on a freezer location pre-selects parent and pre-checks Freezer
    fireEvent.click(screen.getByRole("button", { name: "Add sub-location under Chest Freezer" }));
    const dialog = screen.getByRole("dialog", { name: "New Location" });
    expect(dialog.firstElementChild!.className).toContain("pb-[env(safe-area-inset-bottom)]");
    expect(dialog.firstElementChild!.className).toContain("sm:pb-0");
    expect(within(dialog).getByRole("button", { name: "Parent location" })).toHaveTextContent("Chest Freezer");
    const freezerCheckbox = within(dialog).getByLabelText("Freezer location") as HTMLInputElement;
    expect(freezerCheckbox.checked).toBe(true);

    const nameInput = within(dialog).getByLabelText("Location name") as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: "Left Basket" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save & Add Another" }));

    expect(await within(dialog).findByRole("status")).toHaveTextContent('Added "Left Basket".');
    expect(nameInput.value).toBe("");
    expect(within(dialog).getByRole("button", { name: "Parent location" })).toHaveTextContent("Chest Freezer");
    expect(freezerCheckbox.checked).toBe(true);

    fireEvent.change(nameInput, { target: { value: "Right Basket" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create" }));

    await waitFor(() => expect(screen.queryByRole("dialog", { name: "New Location" })).not.toBeInTheDocument());
    expect(postPayloads).toEqual([
      { name: "Left Basket", parent_id: 1, is_freezer: true },
      { name: "Right Basket", parent_id: 1, is_freezer: true },
    ]);
    expect(await screen.findByText("Left Basket")).toBeInTheDocument();
    expect(screen.getByText("Right Basket")).toBeInTheDocument();
  });

  it("filters location tree while preserving ancestor context", async () => {
    const locations: Location[] = [
      { id: 1, name: "Kitchen", parent_id: null, is_freezer: false, hierarchy_name: "Kitchen" },
      { id: 2, name: "Fridge", parent_id: 1, is_freezer: false, hierarchy_name: "Kitchen > Fridge" },
      { id: 3, name: "Crisper", parent_id: 2, is_freezer: false, hierarchy_name: "Kitchen > Fridge > Crisper" },
      { id: 4, name: "Garage", parent_id: null, is_freezer: false, hierarchy_name: "Garage" },
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations }), { status: 200 });
        }
        return new Response(JSON.stringify({ printers_enabled: false }), { status: 200 });
      })
    );

    renderWithProviders(<LocationsPage />);
    expect(await screen.findByText("Garage")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Filter locations"), { target: { value: "crisper" } });
    expect(screen.getByRole("link", { name: "Kitchen" })).toHaveClass("text-slate-400");
    expect(screen.getByRole("link", { name: "Fridge" })).toHaveClass("text-slate-400");
    expect(screen.getByRole("link", { name: "Crisper" })).toHaveClass("text-slate-900");
    expect(screen.queryByText("Garage")).not.toBeInTheDocument();
  });

  it("edits a location name, parent (including clearing to Top-level), and freezer flag via modal on LocationsPage", async () => {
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

    // Edit Kitchen -> verify self and descendants are excluded from parent picker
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

  it("confirms deletion on LocationsPage and displays 409 error inside the modal", async () => {
    const locations: Location[] = [
      { id: 1, name: "Pantry", parent_id: null, is_freezer: false, hierarchy_name: "Pantry" },
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/locations" && (!init?.method || init.method === "GET")) {
          return new Response(JSON.stringify({ locations }), { status: 200 });
        }
        if (url === "/api/locations/1" && init?.method === "DELETE") {
          return new Response(JSON.stringify({ error: "location is in use by products" }), { status: 409 });
        }
        return new Response(JSON.stringify({ printers_enabled: false }), { status: 200 });
      })
    );

    renderWithProviders(<LocationsPage />);
    expect(await screen.findByText("Pantry")).toBeInTheDocument();

    openRowMenu("Pantry");
    chooseMenuItem("Delete");
    const dialog = screen.getByRole("dialog", { name: "Delete Location" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete Location" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("location is in use by products");
    expect(dialog).toBeInTheDocument();
  });

  it("edits a location via modal from LocationDetailPage and refreshes header metadata", async () => {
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

    expect(await screen.findByRole("heading", { name: "Fridge" })).toBeInTheDocument();
    expect(screen.getByText("Kitchen")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to Locations" })).toHaveAttribute("href", "/locations");
    expect(screen.queryByText("Freezer location")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const dialog = screen.getByRole("dialog", { name: "Edit Location" });
    fireEvent.change(within(dialog).getByLabelText("Edit location name"), { target: { value: "Deep Freeze" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Edit parent location" }));
    fireEvent.click(screen.getByTestId("hierarchy-portal-menu").querySelectorAll("button")[1]); // Garage
    fireEvent.click(within(dialog).getByLabelText("Edit freezer flag"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(patchPayloads).toEqual([
        {
          url: "/api/locations/2",
          body: { name: "Deep Freeze", parent_id: 3, is_freezer: true },
        },
      ]);
    });
    expect(await screen.findByRole("heading", { name: "Deep Freeze" })).toBeInTheDocument();
    expect(screen.getByText("Garage")).toBeInTheDocument();
    expect(screen.getByText("Freezer location")).toBeInTheDocument();
  });

  it("renders Audit as primary CTA, Edit as neutral secondary, and ActionMenu with Add Sub-location, Print Label, and Delete Location on LocationDetailPage", async () => {
    let location: Location = {
      id: 1,
      name: "Kitchen",
      parent_id: null,
      is_freezer: true,
      hierarchy_name: "Kitchen",
    };
    const locations: Location[] = [
      location,
      { id: 2, name: "Pantry", parent_id: 1, is_freezer: false, hierarchy_name: "Kitchen > Pantry", item_count: 3 },
      { id: 3, name: "Fridge", parent_id: 1, is_freezer: false, hierarchy_name: "Kitchen > Fridge", item_count: 1 },
    ];
    let printersEnabled = true;
    let allowDelete = false;
    let postBody: unknown = null;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({ initialized: true, oidc_enabled: false, oidc_force: false, printers_enabled: printersEnabled, user: { id: 1, email: "a@b.c", role: "member" } }),
            { status: 200 }
          );
        }
        if (url === "/api/locations" && (!init?.method || init.method === "GET")) {
          return new Response(JSON.stringify({ locations }), { status: 200 });
        }
        if (url === "/api/locations" && init?.method === "POST") {
          postBody = JSON.parse(String(init.body));
          return new Response(
            JSON.stringify({ location: { id: 4, name: "Door Bin", parent_id: 1, is_freezer: true, hierarchy_name: "Kitchen > Door Bin" } }),
            { status: 201 }
          );
        }
        if (url === "/api/locations/1" && (!init?.method || init.method === "GET")) {
          return new Response(JSON.stringify({ location, items: [] }), { status: 200 });
        }
        if (url === "/api/locations/1/print-label" && init?.method === "POST") {
          return new Response(JSON.stringify({ pdf_urls: [] }), { status: 200 });
        }
        if (url === "/api/locations/1" && init?.method === "DELETE") {
          if (!allowDelete) {
            return new Response(JSON.stringify({ error: "location is in use" }), { status: 409 });
          }
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    renderWithProviders(
      <Routes>
        <Route path="/locations" element={<div>Locations List View</div>} />
        <Route path="/locations/:id" element={<LocationDetailPage />} />
      </Routes>,
      ["/locations/1"]
    );

    expect(await screen.findByRole("heading", { name: "Kitchen" })).toBeInTheDocument();
    const auditBtn = screen.getByRole("button", { name: "Audit" });
    expect(auditBtn).toHaveClass("bg-indigo-600", "text-white");
    const editBtn = screen.getByRole("button", { name: "Edit" });
    expect(editBtn).not.toHaveClass("bg-indigo-600");
    expect(editBtn).toHaveClass("border");

    // Sub-locations card renders direct children with links and counts
    expect(screen.getByRole("heading", { name: "Sub-locations (2)" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Fridge/ })).toHaveAttribute("href", "/locations/3");
    expect(screen.getByText("1 item")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Pantry/ })).toHaveAttribute("href", "/locations/2");
    expect(screen.getByText("3 items")).toBeInTheDocument();

    // + Add Sub-location pre-fills parent and freezer flag
    fireEvent.click(screen.getByRole("button", { name: "Add Sub-location" }));
    const addDialog = screen.getByRole("dialog", { name: "New Location" });
    expect(within(addDialog).getByRole("button", { name: "Parent location" })).toHaveTextContent("Kitchen");
    expect((within(addDialog).getByLabelText("Freezer location") as HTMLInputElement).checked).toBe(true);
    fireEvent.change(within(addDialog).getByLabelText("Location name"), { target: { value: "Door Bin" } });
    fireEvent.click(within(addDialog).getByRole("button", { name: "Create" }));
    await waitFor(() => expect(postBody).toEqual({ name: "Door Bin", parent_id: 1, is_freezer: true }));

    // ActionMenu shows Add Sub-location, Print Label, and destructive Delete Location
    fireEvent.click(screen.getByRole("button", { name: "Location actions" }));
    expect(screen.getByRole("menuitem", { name: "Add Sub-location" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Print Label" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Delete Location" })).toHaveClass("text-rose-700");

    // Print Label triggers API call
    fireEvent.click(screen.getByRole("menuitem", { name: "Print Label" }));
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith(
        "/api/locations/1/print-label",
        expect.objectContaining({ method: "POST" })
      )
    );
    expect(await screen.findByText("Location label sent to printer.")).toBeInTheDocument();

    // Delete Location shows 409 error in modal, then redirects on success
    fireEvent.click(screen.getByRole("button", { name: "Location actions" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete Location" }));
    const delDialog = screen.getByRole("dialog", { name: "Delete Location" });
    fireEvent.click(within(delDialog).getByRole("button", { name: "Delete Location" }));
    expect(await within(delDialog).findByRole("alert")).toHaveTextContent("location is in use");

    allowDelete = true;
    fireEvent.click(within(delDialog).getByRole("button", { name: "Delete Location" }));
    expect(await screen.findByText("Locations List View")).toBeInTheDocument();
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

    // 1. Printers disabled -> omit Print Label on LocationsPage and LocationDetailPage menus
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
    fireEvent.click(screen.getByRole("button", { name: "Location actions" }));
    expect(screen.queryByRole("menuitem", { name: "Print Label" })).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Add Sub-location" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Delete Location" })).toBeInTheDocument();
    unmountDetail1();

    // 2. Printers enabled -> show Print Label on both views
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
    expect(await screen.findByRole("heading", { name: "Kitchen" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Location actions" }));
    expect(screen.getByRole("menuitem", { name: "Print Label" })).toBeInTheDocument();
  });

  it("offers 1-click starter load buttons and New buttons on empty Categories and Locations pages", async () => {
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
    expect(await screen.findByRole("button", { name: /Load Starter Categories/i })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /New Category/i }).length).toBeGreaterThanOrEqual(2);
    fireEvent.click(screen.getByRole("button", { name: /Load Starter Categories/i }));
    expect(await screen.findByText("Groceries")).toBeInTheDocument();
    unmount();

    renderWithProviders(<LocationsPage />);
    expect(await screen.findByRole("button", { name: /Load Starter Locations/i })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /New Location/i }).length).toBeGreaterThanOrEqual(2);
    fireEvent.click(screen.getByRole("button", { name: /Load Starter Locations/i }));
    expect(await screen.findByText("Kitchen")).toBeInTheDocument();

    expect(payloads).toEqual([
      { categories: true, locations: false },
      { categories: false, locations: true },
    ]);
  });

  it("renders freezer snowflake icons in neutral slate color on LocationsPage", async () => {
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

describe("CategoriesPage custom field management modal", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("opens custom fields in a modal, displays inherited fields read-only, supports add/edit/reorder/delete, and closes cleanly", async () => {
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
    let failNextDelete = true;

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
        if (url === "/api/categories/2/fields/reorder" && method === "PUT") {
          const ids = (body as { field_ids: number[] }).field_ids;
          directFields = ids.map((id, idx) => ({
            ...directFields.find((f) => f.id === id)!,
            sort_order: idx,
          }));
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
        if (url.startsWith("/api/categories/2/fields/") && method === "PATCH") {
          const fid = Number(url.split("/").pop());
          directFields = directFields.map((f) => (f.id === fid ? { ...f, ...body } : f));
          return new Response(JSON.stringify({ field: directFields.find((f) => f.id === fid) }), { status: 200 });
        }
        if (url.startsWith("/api/categories/2/fields/") && method === "DELETE") {
          if (failNextDelete) {
            failNextDelete = false;
            return new Response(JSON.stringify({ error: "Field delete conflict" }), { status: 409 });
          }
          const fid = Number(url.split("/").pop());
          directFields = directFields.filter((f) => f.id !== fid);
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    renderWithProviders(<CategoriesPage />);
    expect(await screen.findByText("Gift Cards")).toBeInTheDocument();
    openRowMenu("Gift Cards");
    chooseMenuItem("Custom Fields");

    const dialog = await screen.findByRole("dialog", { name: "Custom fields for Gift Cards" });
    expect(dialog).toBeInTheDocument();
    expect(dialog.firstElementChild!.className).toContain("pb-[env(safe-area-inset-bottom)]");
    expect(dialog.firstElementChild!.className).toContain("sm:pb-0");

    // Inherited field is rendered read-only (no edit/delete buttons for it).
    expect(await within(dialog).findByTestId("inherited-field-calories")).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Delete field Calories" })).not.toBeInTheDocument();
    expect(within(dialog).getByTestId("direct-field-card_number")).toBeInTheDocument();

    // Default placeholder uses Serial Number and boolean option is labeled Yes/No.
    const nameInput = within(dialog).getByLabelText("New custom field name") as HTMLInputElement;
    expect(nameInput.placeholder).toBe("Field name (e.g. Serial Number)");
    const typeSelect = within(dialog).getByLabelText("New custom field type") as HTMLSelectElement;
    expect(within(dialog).getByRole("option", { name: "Yes/No" })).toHaveValue("boolean");
    expect(typeSelect).toBeInTheDocument();
    const reqCheckbox = within(dialog).getByLabelText("New custom field required") as HTMLInputElement;
    expect(reqCheckbox.checked).toBe(false);

    // Add PIN field (Item, Text, Required, Sensitive).
    fireEvent.change(nameInput, { target: { value: "PIN" } });
    fireEvent.change(within(dialog).getByLabelText("New custom field scope"), { target: { value: "item" } });
    fireEvent.change(typeSelect, { target: { value: "text" } });
    fireEvent.click(reqCheckbox);
    fireEvent.click(within(dialog).getByLabelText("New custom field sensitive"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Add Field" }));

    const pinRow = await within(dialog).findByTestId("direct-field-pin");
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
    fireEvent.click(within(dialog).getByRole("button", { name: "Edit field Issuer" }));
    fireEvent.change(within(dialog).getByLabelText("Edit field name Issuer"), { target: { value: "Merchant" } });
    fireEvent.click(within(dialog).getByLabelText("Edit required for Issuer"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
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

    // Reorder field up via atomic PUT endpoint.
    fireEvent.click(await within(dialog).findByRole("button", { name: "Move PIN up" }));
    await waitFor(() =>
      expect(
        calls.some(
          (c) =>
            c.method === "PUT" &&
            c.url === "/api/categories/2/fields/reorder" &&
            JSON.stringify((c.body as { field_ids?: number[] })?.field_ids) === JSON.stringify([10, 12, 11])
        )
      ).toBe(true)
    );

    // Delete cancel and Escape close only ConfirmModal while keeping Custom Fields modal open.
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete field PIN" }));
    const cancelDialog = await screen.findByRole("dialog", { name: "Delete Custom Field" });
    expect(cancelDialog).toHaveClass("z-[60]");
    fireEvent.click(within(cancelDialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog", { name: "Delete Custom Field" })).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Custom fields for Gift Cards" })).toBeInTheDocument();
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);

    fireEvent.click(within(dialog).getByRole("button", { name: "Delete field PIN" }));
    expect(await screen.findByRole("dialog", { name: "Delete Custom Field" })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Delete Custom Field" })).not.toBeInTheDocument()
    );
    expect(screen.getByRole("dialog", { name: "Custom fields for Gift Cards" })).toBeInTheDocument();
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);

    // Failed DELETE shows inline role=alert error inside ConfirmModal; retry succeeds.
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete field PIN" }));
    const confirmDialog = await screen.findByRole("dialog", { name: "Delete Custom Field" });
    fireEvent.click(within(confirmDialog).getByRole("button", { name: "Delete Field" }));
    expect(await within(confirmDialog).findByRole("alert")).toHaveTextContent("Field delete conflict");
    expect(screen.getByRole("dialog", { name: "Delete Custom Field" })).toBeInTheDocument();

    fireEvent.click(within(confirmDialog).getByRole("button", { name: "Delete Field" }));
    await waitFor(() =>
      expect(calls.filter((c) => c.method === "DELETE" && c.url === "/api/categories/2/fields/12")).toHaveLength(2)
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Delete Custom Field" })).not.toBeInTheDocument()
    );
    await waitFor(() => expect(within(dialog).queryByTestId("direct-field-pin")).not.toBeInTheDocument());

    // Done closes the modal cleanly
    fireEvent.click(within(dialog).getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog", { name: "Custom fields for Gift Cards" })).not.toBeInTheDocument();
  });

  it("adds an Image custom field inside the modal and displays the Image type label", async () => {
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
    expect(await screen.findByText("Food")).toBeInTheDocument();
    openRowMenu("Food");
    chooseMenuItem("Custom Fields");

    const dialog = await screen.findByRole("dialog", { name: "Custom fields for Food" });
    const typeSelect = await within(dialog).findByLabelText("New custom field type");
    expect(within(dialog).getByRole("option", { name: "Image" })).toHaveValue("image");
    fireEvent.change(within(dialog).getByLabelText("New custom field name"), {
      target: { value: "Cooking Instructions" },
    });
    fireEvent.change(typeSelect, { target: { value: "image" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add Field" }));

    await waitFor(() =>
      expect(within(dialog).getByTestId("direct-field-cooking_instructions")).toHaveTextContent("Image")
    );
    expect(postBody).toMatchObject({
      name: "Cooking Instructions",
      scope: "product",
      field_type: "image",
    });
  });

  it("supports drag-and-drop reordering, optimistic rollback, inline edit lock, and non-draggable inherited fields", async () => {
    const inherited = {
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
    };
    let directFields = [
      { id: 10, category_id: 2, category_name: "Food > Gift Cards", key: "alpha", name: "Alpha", scope: "product", field_type: "text", required: false, sensitive: false, sort_order: 0, inherited: false },
      { id: 11, category_id: 2, category_name: "Food > Gift Cards", key: "beta", name: "Beta", scope: "product", field_type: "text", required: false, sensitive: false, sort_order: 1, inherited: false },
      { id: 12, category_id: 2, category_name: "Food > Gift Cards", key: "gamma", name: "Gamma", scope: "product", field_type: "text", required: false, sensitive: false, sort_order: 2, inherited: false },
    ];
    let shouldFailReorder = false;
    let getCount = 0;
    const reorderPayloads: number[][] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        const method = init?.method || "GET";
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
          getCount++;
          return new Response(JSON.stringify({ fields: [inherited, ...directFields] }), { status: 200 });
        }
        if (url === "/api/categories/2/fields/reorder" && method === "PUT") {
          const ids = (JSON.parse(String(init?.body)) as { field_ids: number[] }).field_ids;
          reorderPayloads.push(ids);
          if (shouldFailReorder) {
            return new Response(JSON.stringify({ error: "Field list changed concurrently" }), { status: 422 });
          }
          directFields = ids.map((id, idx) => ({
            ...directFields.find((f) => f.id === id)!,
            sort_order: idx,
          }));
          return new Response(JSON.stringify({ fields: [inherited, ...directFields] }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    const makePointer = (type: string, clientY: number) => {
      const ev = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperties(ev, {
        clientY: { value: clientY },
        pointerId: { value: 1 },
        button: { value: 0 },
        pointerType: { value: "mouse" },
      });
      return ev;
    };

    const mockRects = (dialog: HTMLElement) => {
      dialog.querySelectorAll<HTMLElement>("[data-testid^='direct-field-']").forEach((row, idx) => {
        vi.spyOn(row, "getBoundingClientRect").mockReturnValue({
          top: 100 + idx * 40,
          bottom: 140 + idx * 40,
          left: 0,
          right: 400,
          width: 400,
          height: 40,
          x: 0,
          y: 100 + idx * 40,
          toJSON: () => ({}),
        });
      });
    };

    const getDirectOrder = (dialog: HTMLElement) =>
      Array.from(dialog.querySelectorAll<HTMLElement>("[data-testid^='direct-field-']")).map((el) =>
        el.getAttribute("data-testid")
      );

    renderWithProviders(<CategoriesPage />);
    expect(await screen.findByText("Gift Cards")).toBeInTheDocument();
    openRowMenu("Gift Cards");
    chooseMenuItem("Custom Fields");

    const dialog = await screen.findByRole("dialog", { name: "Custom fields for Gift Cards" });
    expect(await within(dialog).findByTestId("inherited-field-calories")).toBeInTheDocument();

    // Inherited fields have no drag handle.
    expect(within(dialog).queryByRole("button", { name: "Drag to reorder Calories" })).not.toBeInTheDocument();

    // Inline edit disables all direct field drag handles until Cancel.
    fireEvent.click(within(dialog).getByRole("button", { name: "Edit field Alpha" }));
    expect(within(dialog).getByRole("button", { name: "Drag to reorder Beta" })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "Drag to reorder Gamma" })).toBeDisabled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(within(dialog).getByRole("button", { name: "Drag to reorder Beta" })).not.toBeDisabled();

    // Successful drag of Gamma (index 2) to top (index 0) sends atomic PUT [12, 10, 11].
    mockRects(dialog);
    fireEvent(within(dialog).getByRole("button", { name: "Drag to reorder Gamma" }), makePointer("pointerdown", 200));
    act(() => {
      window.dispatchEvent(makePointer("pointermove", 105));
      window.dispatchEvent(makePointer("pointerup", 105));
    });
    await waitFor(() => expect(reorderPayloads).toEqual([[12, 10, 11]]));
    await waitFor(() =>
      expect(getDirectOrder(dialog)).toEqual([
        "direct-field-gamma",
        "direct-field-alpha",
        "direct-field-beta",
      ])
    );

    // Failed reorder rolls back optimistic order, shows inline role="alert", and refetches.
    shouldFailReorder = true;
    const getsBefore = getCount;
    mockRects(dialog);
    fireEvent(within(dialog).getByRole("button", { name: "Drag to reorder Gamma" }), makePointer("pointerdown", 120));
    act(() => {
      window.dispatchEvent(makePointer("pointermove", 215));
      window.dispatchEvent(makePointer("pointerup", 215));
    });
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Field list changed concurrently");
    await waitFor(() => expect(getCount).toBeGreaterThan(getsBefore));
    expect(getDirectOrder(dialog)).toEqual([
      "direct-field-gamma",
      "direct-field-alpha",
      "direct-field-beta",
    ]);
  });

  it("displays direct default locations only on rows, previews live inheritance in modal, and resets default location on Save & Add Another", async () => {
    const locations: Location[] = [
      { id: 10, name: "Kitchen", parent_id: null, is_freezer: false, hierarchy_name: "Kitchen" },
      { id: 11, name: "Pantry", parent_id: 10, is_freezer: false, hierarchy_name: "Kitchen > Pantry" },
      { id: 12, name: "Refrigerator", parent_id: 10, is_freezer: false, hierarchy_name: "Kitchen > Refrigerator" },
    ];
    let categories: Category[] = [
      {
        id: 1,
        name: "Groceries",
        parent_id: null,
        hierarchy_name: "Groceries",
        default_location_id: 11,
        default_location_name: "Kitchen > Pantry",
        effective_default_location_id: 11,
        effective_default_location_name: "Kitchen > Pantry",
        default_location_inherited: false,
      },
      {
        id: 2,
        name: "Baking Essentials",
        parent_id: 1,
        hierarchy_name: "Groceries > Baking Essentials",
        default_location_id: null,
        effective_default_location_id: 11,
        effective_default_location_name: "Kitchen > Pantry",
        default_location_inherited: true,
        default_location_source_category_id: 1,
        default_location_source_category_name: "Groceries",
      },
      {
        id: 3,
        name: "Misc",
        parent_id: null,
        hierarchy_name: "Misc",
        default_location_id: null,
        effective_default_location_id: null,
        default_location_inherited: false,
      },
    ];
    const postPayloads: Array<Record<string, unknown>> = [];
    const patchPayloads: Array<Record<string, unknown>> = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations }), { status: 200 });
        }
        if (url === "/api/categories" && (!init?.method || init.method === "GET")) {
          return new Response(JSON.stringify({ categories }), { status: 200 });
        }
        if (url === "/api/categories" && init?.method === "POST") {
          const body = JSON.parse(String(init.body));
          postPayloads.push(body);
          const created: Category = {
            id: 100 + postPayloads.length,
            name: body.name,
            parent_id: body.parent_id,
            hierarchy_name: body.parent_id === 1 ? `Groceries > ${body.name}` : body.name,
            default_location_id: body.default_location_id,
          };
          categories = [...categories, created];
          return new Response(JSON.stringify({ category: created }), { status: 201 });
        }
        if (url.startsWith("/api/categories/") && init?.method === "PATCH") {
          const body = JSON.parse(String(init.body));
          patchPayloads.push(body);
          return new Response(JSON.stringify({ category: { ...categories[0], ...body } }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    renderWithProviders(<CategoriesPage />);
    expect(await screen.findByText("Groceries")).toBeInTheDocument();

    // Direct-only label appears on Groceries, not on inheriting Baking Essentials or Misc.
    const defaultLocBadge = screen.getByTestId("category-default-location-1");
    expect(defaultLocBadge).toHaveTextContent("Kitchen > Pantry");
    expect(defaultLocBadge.querySelector("span.opacity-60")?.textContent).toBe("Kitchen > ");
    expect(screen.queryByTestId("category-default-location-2")).not.toBeInTheDocument();
    expect(screen.queryByTestId("category-default-location-3")).not.toBeInTheDocument();

    // Open New Category modal and verify live inheritance preview updates with Parent.
    fireEvent.click(screen.getByRole("button", { name: "New Category" }));
    const dialog = screen.getByRole("dialog", { name: "New Category" });
    expect(within(dialog).getByRole("button", { name: "Default location" })).toHaveTextContent("None");

    fireEvent.click(within(dialog).getByRole("button", { name: "Parent category" }));
    fireEvent.click(within(screen.getByTestId("hierarchy-portal-menu")).getByRole("button", { name: /^Groceries$/ }));
    fireEvent.click(within(screen.getByTestId("hierarchy-portal-menu")).getByRole("button", { name: /Select.*Groceries/i }));
    expect(within(dialog).getByRole("button", { name: "Default location" })).toHaveTextContent(
      "Inherit from Groceries (Kitchen > Pantry)"
    );

    // Switch to Misc (no default) -> preview returns to None.
    fireEvent.click(within(dialog).getByRole("button", { name: "Parent category" }));
    fireEvent.click(within(screen.getByTestId("hierarchy-portal-menu")).getByRole("button", { name: /^Misc$/ }));
    expect(within(dialog).getByRole("button", { name: "Default location" })).toHaveTextContent("None");

    // Switch back to Groceries, pick Kitchen > Refrigerator, and Save & Add Another.
    fireEvent.click(within(dialog).getByRole("button", { name: "Parent category" }));
    fireEvent.click(within(screen.getByTestId("hierarchy-portal-menu")).getByRole("button", { name: /^Groceries$/ }));
    fireEvent.click(within(screen.getByTestId("hierarchy-portal-menu")).getByRole("button", { name: /Select.*Groceries/i }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Default location" }));
    fireEvent.click(within(screen.getByTestId("hierarchy-portal-menu")).getByRole("button", { name: /^Kitchen$/ }));
    fireEvent.click(within(screen.getByTestId("hierarchy-portal-menu")).getByRole("button", { name: /Refrigerator/ }));

    fireEvent.change(within(dialog).getByLabelText("Category name"), { target: { value: "Dairy & Eggs" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save & Add Another" }));

    expect(await within(dialog).findByRole("status")).toHaveTextContent('Added "Dairy & Eggs".');
    // Parent kept as Groceries; Default Location reset to inherit label.
    expect(within(dialog).getByRole("button", { name: "Parent category" })).toHaveTextContent("Groceries");
    expect(within(dialog).getByRole("button", { name: "Default location" })).toHaveTextContent(
      "Inherit from Groceries (Kitchen > Pantry)"
    );

    fireEvent.change(within(dialog).getByLabelText("Category name"), { target: { value: "Cereal" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "New Category" })).not.toBeInTheDocument();
    });
    expect(postPayloads).toEqual([
      { name: "Dairy & Eggs", parent_id: 1, default_location_id: 12 },
      { name: "Cereal", parent_id: 1, default_location_id: null },
    ]);

    // Clearing default location on edit sends default_location_id: null.
    openRowMenu("Groceries");
    chooseMenuItem("Edit");
    const editDialog = screen.getByRole("dialog", { name: "Edit Category" });
    fireEvent.click(within(editDialog).getByRole("button", { name: "Edit default location" }));
    fireEvent.click(within(screen.getByTestId("hierarchy-portal-menu")).getByRole("button", { name: "None" }));
    fireEvent.click(within(editDialog).getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(patchPayloads).toEqual([{ name: "Groceries", parent_id: null, default_location_id: null }]);
    });
  });
});
