import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ShoppingListItem, Location } from "../../api";
import { ShoppingPutAwayModal } from "./ShoppingPutAwayModal";

const ITEM: ShoppingListItem = {
  id: 3,
  name: "Milk",
  category_id: 1,
  category_name: "Dairy",
  default_location_id: 11,
  default_location_name: "Fridge",
  default_due_days: 5,
  calculated_due_days: 7,
  default_due_days_on_open: null,
  default_due_days_on_freeze: 30,
  default_due_days_on_thaw: null,
  use_average_for_due_date: false,
  label_print_mode: "single",
  minimum_value: null,
  manually_added_to_shopping_list: true,
  volume_value: null,
  volume_unit: null,
  weight_value: null,
  weight_unit: null,
  length_value: null,
  length_unit: null,
  in_stock_count: 2,
  next_due_on_date: null,
  next_location_name: "Fridge",
  on_shopping_list: true,
  low_stock: false,
  low_stock_amount: null,
  due_soon: false,
  overdue: false,
  reason: "manual",
  needed_quantity: 0,
  pending_quantity: 3,
  pending_purchased_on_date: "2026-11-29",
  checked: true,
};

const LOCATIONS: Location[] = [
  { id: 10, name: "Pantry", parent_id: null, hierarchy_name: "Pantry", is_freezer: false },
  { id: 11, name: "Fridge", parent_id: null, hierarchy_name: "Fridge", is_freezer: false },
  { id: 12, name: "Freezer", parent_id: null, hierarchy_name: "Freezer", is_freezer: true },
];

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function mockModalFetch(options: {
  printersEnabled?: boolean;
  putAwayStatus?: number;
  putAwayResponse?: unknown;
} = {}) {
  const calls: Array<{ url: string; method: string; body: unknown }> = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method || "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, method, body });
    if (url === "/api/auth/status") {
      return jsonResponse({
        initialized: true,
        printers_enabled: options.printersEnabled ?? false,
        user: { id: 1, email: "a@b.c", role: "member" },
      });
    }
    if (url === "/api/locations" && method === "POST") {
      return jsonResponse({
        location: {
          id: 13,
          name: body.name,
          parent_id: body.parent_id ?? null,
          hierarchy_name: body.name,
          is_freezer: Boolean(body.is_freezer),
        },
      });
    }
    if (url === "/api/shopping-list/3/put-away" && method === "POST") {
      if (options.putAwayStatus && options.putAwayStatus !== 200) {
        return jsonResponse({ error: "no pending quantity to put away" }, options.putAwayStatus);
      }
      return jsonResponse(
        options.putAwayResponse ?? {
          items: [{ id: 900 }],
          print_warnings: [],
          pdf_urls: [],
          remaining_pending_quantity: 0,
        }
      );
    }
    return jsonResponse({});
  });
  return { fetchMock, calls };
}

function renderModal(
  item: ShoppingListItem = ITEM,
  options: {
    printersEnabled?: boolean;
    putAwayStatus?: number;
    putAwayResponse?: unknown;
  } = {}
) {
  const { fetchMock, calls } = mockModalFetch(options);
  vi.stubGlobal("fetch", fetchMock);
  const onSaved = vi.fn();
  const onConflict = vi.fn();
  const onClose = vi.fn();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const rendered = render(
    <QueryClientProvider client={qc}>
      <ShoppingPutAwayModal
        item={item}
        locations={LOCATIONS}
        onClose={onClose}
        onSaved={onSaved}
        onConflict={onConflict}
      />
    </QueryClientProvider>
  );
  return { ...rendered, onSaved, onConflict, onClose, calls };
}

describe("ShoppingPutAwayModal", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("starts from the pending quantity, purchase date, default location, and computed due date", async () => {
    renderModal();

    expect(await screen.findByRole("dialog", { name: "Put away Milk" })).toBeInTheDocument();
    expect(screen.getByDisplayValue("3")).toBeInTheDocument();
    expect(screen.getByLabelText("Purchased Date")).toHaveValue("2026-11-29");
    expect(screen.getByLabelText("Due Date")).toHaveValue("2026-12-06");
    expect(screen.getByRole("button", { name: "Put-away location" })).toHaveTextContent("Fridge");
    expect(screen.queryByText("Label Mode")).not.toBeInTheDocument();
  });

  it("recomputes due dates for freezer locations until the user edits them", async () => {
    renderModal();

    fireEvent.click(screen.getByRole("button", { name: "Put-away location" }));
    fireEvent.click(screen.getByText("Freezer"));
    expect(screen.getByLabelText("Due Date")).toHaveValue("2026-12-29");
    expect(screen.getByText(/Going to the freezer/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Purchased Date"), {
      target: { value: "2026-12-01" },
    });
    expect(screen.getByLabelText("Due Date")).toHaveValue("2026-12-31");

    fireEvent.change(screen.getByLabelText("Due Date"), {
      target: { value: "2027-01-15" },
    });
    fireEvent.change(screen.getByLabelText("Purchased Date"), {
      target: { value: "2026-12-02" },
    });
    expect(screen.getByLabelText("Due Date")).toHaveValue("2027-01-15");
  });

  it("submits a partial quantity while still sending the product label mode with printers disabled", async () => {
    const { onSaved, calls } = renderModal(ITEM, { printersEnabled: false });

    expect(screen.queryByText("Label Mode")).not.toBeInTheDocument();
    fireEvent.change(screen.getByDisplayValue("3"), { target: { value: "2" } });
    fireEvent.change(
      screen.getByPlaceholderText("e.g., Opened, split into containers"),
      { target: { value: "freezer bag" } }
    );
    fireEvent.click(screen.getByRole("button", { name: "Put away" }));

    await waitFor(() => {
      const call = calls.find(
        (candidate) =>
          candidate.url === "/api/shopping-list/3/put-away" && candidate.method === "POST"
      );
      expect(call).toBeDefined();
      expect(call!.body).toEqual(
        expect.objectContaining({
          quantity: 2,
          location_id: 11,
          purchased_on_date: "2026-11-29",
          due_on_date: "2026-12-06",
          notes: "freezer bag",
          label_print_mode: "single",
        })
      );
    });
    expect(onSaved).toHaveBeenCalledWith(
      expect.objectContaining({ remaining_pending_quantity: 0 })
    );
  });

  it("calls onConflict on 409 and keeps other errors inline", async () => {
    const conflict = renderModal(ITEM, { putAwayStatus: 409 });
    fireEvent.click(screen.getByRole("button", { name: "Put away" }));
    await waitFor(() => expect(conflict.onConflict).toHaveBeenCalledTimes(1));
    expect(conflict.onSaved).not.toHaveBeenCalled();
    conflict.unmount();

    const failing = renderModal(ITEM, { putAwayStatus: 500 });
    fireEvent.click(screen.getByRole("button", { name: "Put away" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("no pending quantity to put away");
    expect(screen.getByRole("dialog", { name: "Put away Milk" })).toBeInTheDocument();
    expect(failing.onSaved).not.toHaveBeenCalled();
  });

  it("handles a null default location without crashing or sending a location ID", async () => {
    const item = { ...ITEM, default_location_id: null } as unknown as ShoppingListItem;
    const { calls } = renderModal(item);

    expect(screen.getByRole("button", { name: "Put-away location" })).toHaveTextContent(
      "Select location"
    );
    fireEvent.click(screen.getByRole("button", { name: "Put away" }));

    await waitFor(() => {
      const call = calls.find(
        (candidate) =>
          candidate.url === "/api/shopping-list/3/put-away" && candidate.method === "POST"
      );
      expect(call).toBeDefined();
      expect(call!.body).not.toHaveProperty("location_id");
    });
  });

  it("closes on Escape when not saving", async () => {
    const { onClose } = renderModal();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
