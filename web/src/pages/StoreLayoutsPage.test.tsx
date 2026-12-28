import React from "react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { StoreLayoutsPage } from "./StoreLayoutsPage";
import { Category, StoreLayout } from "../api";

const mockCategories: Category[] = [
  { id: 1, name: "Dairy", parent_id: null, hierarchy_name: "Dairy" },
  { id: 2, name: "Bakery", parent_id: null, hierarchy_name: "Bakery" },
];

const mockLayouts: StoreLayout[] = [
  {
    id: 1,
    name: "Costco",
    categories: [
      { category_id: 1, sort_order: 1, excluded: false },
      { category_id: 2, sort_order: 2, excluded: true },
    ],
    created_at: "",
    updated_at: "",
  },
];

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function renderStoreLayoutsPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/shopping/stores"]}>
        <Routes>
          <Route path="/shopping/stores" element={<StoreLayoutsPage />} />
          <Route path="/shopping" element={<div data-testid="shopping-route">Shopping Page</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe("StoreLayoutsPage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    window.localStorage.clear();
  });

  it("lists layouts with summaries, links back to /shopping, and supports creating, editing, and deleting", async () => {
    let layouts = [...mockLayouts];
    let createdPayload: Record<string, unknown> | null = null;
    let deletedIds: number[] = [];

    window.localStorage.setItem("itemized.shoppingStoreLayoutId", "1");

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/store-layouts" && (!init?.method || init.method === "GET")) {
          return jsonResponse({ store_layouts: layouts });
        }
        if (url === "/api/categories") {
          return jsonResponse({ categories: mockCategories });
        }
        if (url === "/api/store-layouts" && init?.method === "POST") {
          createdPayload = JSON.parse(String(init.body)) as Record<string, unknown>;
          const created: StoreLayout = {
            id: 2,
            name: String(createdPayload.name),
            categories: [],
            created_at: "",
            updated_at: "",
          };
          layouts = [...layouts, created];
          return jsonResponse({ store_layout: created }, 201);
        }
        if (url === "/api/store-layouts/1" && init?.method === "DELETE") {
          deletedIds.push(1);
          layouts = layouts.filter((l) => l.id !== 1);
          return jsonResponse({});
        }
        return jsonResponse({});
      })
    );

    renderStoreLayoutsPage();

    expect(await screen.findByText("Costco")).toBeInTheDocument();
    expect(screen.getByText("1 aisle category · 1 excluded")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to Shopping" })).toHaveAttribute("href", "/shopping");

    // Inline Edit/Delete buttons are not repeated on cards; actions live in the shared ActionMenu.
    expect(screen.queryByRole("button", { name: "Edit Costco" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete Costco" })).not.toBeInTheDocument();

    // Edit opens StoreLayoutEditorModal pre-populated from the card ActionMenu.
    fireEvent.click(screen.getByRole("button", { name: "Actions for Costco" }));
    const cardMenu = screen.getByRole("menu", { name: "Actions for Costco" });
    expect(within(cardMenu).getByRole("menuitem", { name: "Edit" })).toHaveClass("text-slate-800");
    expect(within(cardMenu).getByRole("menuitem", { name: "Delete" })).toHaveClass("text-rose-700");
    expect(cardMenu.querySelectorAll(".border-t")).toHaveLength(1);
    fireEvent.click(within(cardMenu).getByRole("menuitem", { name: "Edit" }));
    const editDialogs = await screen.findAllByRole("dialog", { name: "Edit Store" });
    expect(editDialogs).toHaveLength(1);
    const editDialog = editDialogs[0];
    const editSheet = editDialog.firstElementChild!;
    expect(editSheet.className).toContain("pb-[env(safe-area-inset-bottom)]");
    expect(editSheet.className).toContain("sm:pb-0");
    expect(editSheet.className).toContain("rounded-t-2xl");
    expect(editSheet.className).toContain("sm:rounded-2xl");
    expect(editSheet.className).toContain("max-h-[92dvh]");
    expect(within(editDialog).getByDisplayValue("Costco")).toBeInTheDocument();
    fireEvent.click(within(editDialog).getByRole("button", { name: "Close" }));

    // New Store creates a store
    fireEvent.click(screen.getByRole("button", { name: /New Store/i }));
    const createDialog = (await screen.findAllByRole("dialog", { name: "New Store" }))[0];
    fireEvent.change(within(createDialog).getByPlaceholderText(/Costco/i), {
      target: { value: "Trader Joe's" },
    });
    fireEvent.click(within(createDialog).getByRole("button", { name: "Create Store" }));

    await waitFor(() => expect(createdPayload).not.toBeNull());
    expect(await screen.findByText("Trader Joe's")).toBeInTheDocument();

    // Delete Costco prompts for confirmation and clears localStorage selection
    fireEvent.click(screen.getByRole("button", { name: "Actions for Costco" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    const confirmDialog = await screen.findByRole("dialog", { name: "Delete Store" });
    fireEvent.click(within(confirmDialog).getByRole("button", { name: "Delete Store" }));

    await waitFor(() => expect(deletedIds).toEqual([1]));
    await waitFor(() => expect(screen.queryByText("Costco")).not.toBeInTheDocument());
    expect(window.localStorage.getItem("itemized.shoppingStoreLayoutId")).toBeNull();
  });

  it("supports drag-and-drop reordering, Escape/pointercancel abort, and Up/Down buttons in StoreLayoutEditorModal", async () => {
    const categories: Category[] = [
      { id: 1, name: "Dairy", parent_id: null, hierarchy_name: "Dairy" },
      { id: 2, name: "Bakery", parent_id: null, hierarchy_name: "Bakery" },
      { id: 3, name: "Produce", parent_id: null, hierarchy_name: "Produce" },
    ];
    const layout: StoreLayout = {
      id: 7,
      name: "Market",
      categories: [
        { category_id: 1, sort_order: 1, excluded: false },
        { category_id: 2, sort_order: 2, excluded: false },
        { category_id: 3, sort_order: 3, excluded: false },
      ],
      created_at: "",
      updated_at: "",
    };

    let patchPayload: { name: string; categories: Array<{ category_id: number; sort_order: number; excluded: boolean }> } | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/store-layouts" && (!init?.method || init.method === "GET")) {
          return jsonResponse({ store_layouts: [layout] });
        }
        if (url === "/api/categories") {
          return jsonResponse({ categories });
        }
        if (url === "/api/store-layouts/7" && init?.method === "PATCH") {
          patchPayload = JSON.parse(String(init.body));
          return jsonResponse({ store_layout: { ...layout, ...patchPayload } });
        }
        return jsonResponse({});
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
      const rows = dialog.querySelectorAll<HTMLElement>("[data-testid^='store-layout-category-row-']");
      rows.forEach((row, idx) => {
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

    const getOrder = (dialog: HTMLElement) =>
      Array.from(dialog.querySelectorAll<HTMLElement>("[data-testid^='store-layout-category-row-']")).map((el) =>
        el.getAttribute("data-testid")
      );

    renderStoreLayoutsPage();
    expect(await screen.findByText("Market")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Actions for Market" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
    const editDialog = (await screen.findAllByRole("dialog", { name: "Edit Store" }))[0];
    mockRects(editDialog);

    expect(getOrder(editDialog)).toEqual([
      "store-layout-category-row-1",
      "store-layout-category-row-2",
      "store-layout-category-row-3",
    ]);

    // Escape aborts drag without reordering or closing modal
    fireEvent(within(editDialog).getByRole("button", { name: "Drag to reorder Dairy" }), makePointer("pointerdown", 120));
    act(() => {
      window.dispatchEvent(makePointer("pointermove", 215));
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
    expect(screen.getAllByRole("dialog", { name: "Edit Store" }).length).toBeGreaterThan(0);
    expect(getOrder(editDialog)).toEqual([
      "store-layout-category-row-1",
      "store-layout-category-row-2",
      "store-layout-category-row-3",
    ]);

    // pointercancel aborts drag without reordering
    fireEvent(within(editDialog).getByRole("button", { name: "Drag to reorder Dairy" }), makePointer("pointerdown", 120));
    act(() => {
      window.dispatchEvent(makePointer("pointermove", 215));
      window.dispatchEvent(makePointer("pointercancel", 215));
    });
    expect(getOrder(editDialog)).toEqual([
      "store-layout-category-row-1",
      "store-layout-category-row-2",
      "store-layout-category-row-3",
    ]);

    // Drag Dairy (index 0) past Produce (index 2) -> [Bakery, Produce, Dairy]
    fireEvent(within(editDialog).getByRole("button", { name: "Drag to reorder Dairy" }), makePointer("pointerdown", 120));
    act(() => {
      window.dispatchEvent(makePointer("pointermove", 215));
      window.dispatchEvent(makePointer("pointerup", 215));
    });
    expect(getOrder(editDialog)).toEqual([
      "store-layout-category-row-2",
      "store-layout-category-row-3",
      "store-layout-category-row-1",
    ]);

    // Up button still works: move Dairy up one -> [Bakery, Dairy, Produce]
    fireEvent.click(within(editDialog).getByRole("button", { name: "Move Dairy up" }));
    expect(getOrder(editDialog)).toEqual([
      "store-layout-category-row-2",
      "store-layout-category-row-1",
      "store-layout-category-row-3",
    ]);

    // Save Store persists new sort_order sequence
    fireEvent.click(within(editDialog).getByRole("button", { name: "Save Store" }));
    await waitFor(() => expect(patchPayload).not.toBeNull());
    expect(patchPayload!.categories.map((c) => [c.category_id, c.sort_order])).toEqual([
      [2, 1],
      [1, 2],
      [3, 3],
    ]);
  });

  it("cancels store deletion on Escape and shows inline role=alert error when DELETE fails", async () => {
    let deleteAttempts = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/store-layouts" && (!init?.method || init.method === "GET")) {
          return jsonResponse({ store_layouts: mockLayouts });
        }
        if (url === "/api/categories") {
          return jsonResponse({ categories: mockCategories });
        }
        if (url === "/api/store-layouts/1" && init?.method === "DELETE") {
          deleteAttempts += 1;
          return jsonResponse({ error: "Store is locked" }, 409);
        }
        return jsonResponse({});
      })
    );

    renderStoreLayoutsPage();
    expect(await screen.findByText("Costco")).toBeInTheDocument();

    // Open Delete Store confirmation and cancel via Escape
    fireEvent.click(screen.getByRole("button", { name: "Actions for Costco" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(await screen.findByRole("dialog", { name: "Delete Store" })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Delete Store" })).not.toBeInTheDocument()
    );
    expect(deleteAttempts).toBe(0);

    // Re-open, confirm, and verify modal stays open with inline error on failure
    fireEvent.click(screen.getByRole("button", { name: "Actions for Costco" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    const confirmDialog = await screen.findByRole("dialog", { name: "Delete Store" });
    fireEvent.click(within(confirmDialog).getByRole("button", { name: "Delete Store" }));

    expect(await within(confirmDialog).findByRole("alert")).toHaveTextContent("Store is locked");
    expect(deleteAttempts).toBe(1);
    expect(screen.getByRole("dialog", { name: "Delete Store" })).toBeInTheDocument();
  });

  it("dims parent prefixes on active nested category rows and keeps excluded rows uniformly muted", async () => {
    const nestedCategories = [
      { id: 10, name: "Food", parent_id: null, hierarchy_name: "Food", created_at: "", updated_at: "" },
      { id: 11, name: "Dairy", parent_id: 10, hierarchy_name: "Food > Dairy", created_at: "", updated_at: "" },
      { id: 12, name: "Home", parent_id: null, hierarchy_name: "Home", created_at: "", updated_at: "" },
      { id: 13, name: "Cleaning", parent_id: 12, hierarchy_name: "Home > Cleaning", created_at: "", updated_at: "" },
    ];
    const layout: StoreLayout = {
      id: 9,
      name: "Nested Store",
      categories: [
        { category_id: 10, sort_order: 1, excluded: false },
        { category_id: 11, sort_order: 2, excluded: false },
        { category_id: 12, sort_order: 3, excluded: true },
        { category_id: 13, sort_order: 4, excluded: false },
      ],
      created_at: "",
      updated_at: "",
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/store-layouts") return jsonResponse({ store_layouts: [layout] });
        if (url === "/api/categories") return jsonResponse({ categories: nestedCategories });
        return jsonResponse({});
      })
    );

    renderStoreLayoutsPage();
    expect(await screen.findByText("Nested Store")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Actions for Nested Store" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
    const editDialog = await screen.findByRole("dialog", { name: "Edit Store" });

    const activeRow = within(editDialog).getByTestId("store-layout-category-row-11");
    expect(activeRow).toHaveTextContent("Food > Dairy");
    expect(activeRow.querySelector("span.opacity-60")?.textContent).toBe("Food > ");

    // Inherited-excluded child row stays uniformly muted with no dimmed parent span
    const excludedRow = within(editDialog).getByTestId("store-layout-category-row-13");
    expect(excludedRow).toHaveTextContent("Home > Cleaning");
    expect(excludedRow.querySelector("span.opacity-60")).toBeNull();
  });
});
