import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { QuickSearchContent, QuickSearchModal } from "./QuickSearch";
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

    // Empty modal renders only Close Quick Search
    expect(screen.getAllByRole("button")).toHaveLength(1);
    const initialBtn = screen.getByRole("button", { name: "Close Quick Search" });
    expect(initialBtn).toHaveAttribute("title", "Close Quick Search");
    expect(screen.queryByRole("button", { name: "Clear search" })).not.toBeInTheDocument();

    // Non-empty text shows only Clear search in the same fixed slot
    fireEvent.change(input, { target: { value: "milk" } });
    expect(screen.getAllByRole("button")).toHaveLength(1);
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

    // Whitespace-only input also renders only Clear search and clears first
    onClose.mockClear();
    fireEvent.change(input, { target: { value: "   " } });
    expect(screen.getAllByRole("button")).toHaveLength(1);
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
});
