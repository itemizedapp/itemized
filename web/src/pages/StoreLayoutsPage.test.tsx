import React from "react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
    const editDialog = (await screen.findAllByRole("dialog", { name: "Edit Store" }))[0];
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
});
