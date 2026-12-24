import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { applyReceipt, ReceiptMatchResult, matchReceipt, ShoppingCartItem, ShoppingState, StoreLayout } from "../../api";
import { ReceiptMatchModal } from "./ReceiptMatchModal";

vi.mock("../../api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../api")>();
  return {
    ...actual,
    matchReceipt: vi.fn(),
    applyReceipt: vi.fn(),
  };
});

vi.mock("../../utils/imageResize", () => ({
  downscaleImage: vi.fn(async (file: File) => file),
}));

const matchReceiptMock = vi.mocked(matchReceipt);
const applyReceiptMock = vi.mocked(applyReceipt);

const STORES: StoreLayout[] = [
  { id: 7, name: "Costco", categories: [], created_at: "2026-01-01", updated_at: "2026-01-01" },
];

function cartItem(overrides: Partial<ShoppingCartItem>): ShoppingCartItem {
  return {
    id: 1,
    product_id: 1,
    product_name: "Item",
    category_name: "Pantry",
    variant_id: null,
    variant_name: "",
    store_id: null,
    store_name: "",
    item_price_cents: null,
    default_location_id: 1,
    default_location_name: "Pantry",
    default_location_is_freezer: false,
    default_due_days: null,
    calculated_due_days: null,
    default_due_days_on_freeze: null,
    quantity: 1,
    purchased_on_date: null,
    due_on_date: null,
    effective_due_on_date: null,
    going_to_freezer: false,
    notes: null,
    label_print_mode: "none",
    details_confirmed: true,
    added_by_user_id: null,
    created_at: "2026-01-01",
    updated_at: "2026-01-01",
    ...overrides,
  };
}

const CART_ITEMS = [
  cartItem({ id: 101, product_id: 11, product_name: "Milk, Whole", quantity: 2 }),
  cartItem({ id: 102, product_id: 12, product_name: "Bananas", quantity: 1 }),
];

const MATCH_RESULT: ReceiptMatchResult = {
  matched_store_id: 7,
  store_name: "Costco",
  receipt_date: "2026-08-01",
  lines: [
    {
      cart_item_id: 101,
      confidence: 0.9,
      description: "2pct MILK",
      quantity: 2,
      total_price_cents: 898,
      item_price_cents: 449,
    },
    {
      cart_item_id: null,
      confidence: 0.3,
      description: "BANANAS",
      quantity: 1,
      total_price_cents: 129,
      item_price_cents: null,
    },
  ],
  unmatched_line_indices: [1],
};

const EMPTY_SHOPPING: ShoppingState = {
  store_layout: null,
  groups: [],
  dismissed_items: [],
  cart_items: [],
  put_away_items: [],
  counts: { to_buy: 0, in_cart: 0, needs_details: 0, put_away: 0 },
};

function renderModal(
  onApplied = vi.fn(),
  onClose = vi.fn(),
  cartItems: ShoppingCartItem[] = CART_ITEMS
) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <ReceiptMatchModal
        stores={STORES}
        cartItems={cartItems}
        currencyCode="USD"
        onApplied={onApplied}
        onClose={onClose}
      />
    </QueryClientProvider>
  );
  return { onApplied, onClose };
}

async function analyze() {
  const input = screen.getByLabelText("Receipt photos") as HTMLInputElement;
  fireEvent.change(input, {
    target: { files: [new File(["photo"], "receipt.jpg", { type: "image/jpeg" })] },
  });
  await screen.findByText("1/4 photos");
  fireEvent.click(screen.getByRole("button", { name: "Analyze Receipt" }));
  await screen.findByRole("heading", { name: "Review Receipt" });
}

describe("ReceiptMatchModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    matchReceiptMock.mockResolvedValue(MATCH_RESULT);
    applyReceiptMock.mockResolvedValue({ shopping: EMPTY_SHOPPING });
  });

  it("matches receipt photos, pre-selects matches, reassigns unmatched lines, and applies reviewed prices", async () => {
    const { onApplied, onClose } = renderModal();

    const sheet = screen.getByRole("dialog", { name: "Match Receipt" }).firstElementChild!;
    expect(sheet.className).toContain("pb-[env(safe-area-inset-bottom)]");
    expect(sheet.className).toContain("sm:pb-0");
    expect(screen.getByRole("heading", { name: "Match Receipt" })).toBeInTheDocument();
    expect(
      within(screen.getByRole("heading", { name: "Match Receipt" })).getByText("Beta")
    ).toBeInTheDocument();
    await analyze();
    expect(
      within(screen.getByRole("heading", { name: "Review Receipt" })).getByText("Beta")
    ).toBeInTheDocument();

    expect(screen.getAllByText("Costco").length).toBeGreaterThan(0);
    expect(screen.getByLabelText("Store")).toHaveValue("7");
    const milkInclude = screen.getByLabelText("Include Milk, Whole") as HTMLInputElement;
    expect(milkInclude.checked).toBe(true);
    expect(screen.getByText("90% match")).toBeInTheDocument();
    expect(screen.getByLabelText("Price for Milk, Whole")).toHaveValue("4.49");

    // Unmatched line can be assigned to the second cart item, which pre-selects its total price.
    fireEvent.click(screen.getByRole("button", { name: /Unmatched Receipt Lines \(1\)/ }));
    fireEvent.change(screen.getByLabelText("Assign Line 2: BANANAS"), {
      target: { value: "102" },
    });
    expect((screen.getByLabelText("Include Bananas") as HTMLInputElement).checked).toBe(true);
    expect(screen.getByLabelText("Price for Bananas")).toHaveValue("1.29");
    const bananaRow = screen.getByTestId("receipt-row-102");
    expect(within(bananaRow).getByRole("button", { name: "Total" })).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByRole("button", { name: "Apply Prices" }));

    await waitFor(() => {
      expect(applyReceiptMock).toHaveBeenCalledTimes(1);
    });
    expect(applyReceiptMock).toHaveBeenCalledWith({
      store_id: 7,
      updates: [
        { cart_item_id: 101, item_price_cents: 449 },
        { cart_item_id: 102, item_price_cents: 129 },
      ],
    });
    expect(onApplied).toHaveBeenCalledWith(EMPTY_SHOPPING);
    expect(onClose).toHaveBeenCalled();
  });

  it("defaults quantity-absent receipt lines to Total and divides by cart quantity on apply", async () => {
    const lemon = cartItem({
      id: 103,
      product_id: 13,
      product_name: "Juice, Lemon",
      quantity: 2,
    });
    matchReceiptMock.mockResolvedValueOnce({
      matched_store_id: 7,
      store_name: "Costco",
      receipt_date: "2026-08-01",
      lines: [
        {
          cart_item_id: 103,
          confidence: 0.97,
          description: "571542 LEMON JUICE",
          quantity: null,
          total_price_cents: 999,
          item_price_cents: null,
        },
      ],
      unmatched_line_indices: [],
    });
    renderModal(vi.fn(), vi.fn(), [lemon]);
    await analyze();

    expect(screen.getByLabelText("Price for Juice, Lemon")).toHaveValue("9.99");
    const row = screen.getByTestId("receipt-row-103");
    expect(within(row).getByRole("button", { name: "Total" })).toHaveAttribute("aria-pressed", "true");
    expect(within(row).getByRole("button", { name: "Each" })).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(screen.getByRole("button", { name: "Apply Prices" }));
    await waitFor(() => {
      expect(applyReceiptMock).toHaveBeenCalledWith({
        store_id: 7,
        updates: [{ cart_item_id: 103, item_price_cents: 500 }],
      });
    });
  });

  it("supports editing arithmetic prices and excluding rows from the apply batch", async () => {
    renderModal();
    await analyze();

    fireEvent.change(screen.getByLabelText("Price for Milk, Whole"), {
      target: { value: "8.98 / 2" },
    });
    fireEvent.blur(screen.getByLabelText("Price for Milk, Whole"));
    expect(screen.getByLabelText("Price for Milk, Whole")).toHaveValue("4.49");

    fireEvent.click(screen.getByLabelText("Include Milk, Whole"));
    fireEvent.click(screen.getByRole("button", { name: "Apply Prices" }));

    await waitFor(() => {
      expect(applyReceiptMock).toHaveBeenCalledWith({ store_id: 7, updates: [] });
    });
  });

  it("shows a sanitized error when matching fails", async () => {
    matchReceiptMock.mockRejectedValueOnce(new Error("receipt matching failed"));
    renderModal();

    const input = screen.getByLabelText("Receipt photos") as HTMLInputElement;
    fireEvent.change(input, {
      target: { files: [new File(["photo"], "receipt.jpg", { type: "image/jpeg" })] },
    });
    await screen.findByText("1/4 photos");
    fireEvent.click(screen.getByRole("button", { name: "Analyze Receipt" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("receipt matching failed");
    const sheet = screen.getByRole("dialog", { name: "Match Receipt" }).firstElementChild!;
    expect(sheet.className).toContain("pb-[env(safe-area-inset-bottom)]");
    expect(sheet.className).toContain("sm:pb-0");
    expect(screen.getByRole("heading", { name: "Match Receipt" })).toBeInTheDocument();
  });

  it("displays discount indicators for matched and unmatched discounted receipt lines", async () => {
    const coffee = cartItem({
      id: 201,
      product_id: 21,
      product_name: "Coffee, KS House",
      quantity: 1,
    });
    const lemon = cartItem({
      id: 202,
      product_id: 22,
      product_name: "Juice, Lemon",
      quantity: 2,
    });
    const eggnog = cartItem({
      id: 203,
      product_id: 23,
      product_name: "Eggnog, Organic",
      quantity: 1,
    });
    matchReceiptMock.mockResolvedValueOnce({
      matched_store_id: 7,
      store_name: "Costco",
      receipt_date: "2026-12-16",
      lines: [
        {
          cart_item_id: 201,
          confidence: 0.96,
          description: "1726089 KS HOUSE",
          quantity: null,
          total_price_cents: 1299,
          item_price_cents: null,
          discount_cents: 500,
        },
        {
          cart_item_id: 202,
          confidence: 0.94,
          description: "2x LEMON JUICE 4.99 9.98",
          quantity: 2,
          total_price_cents: 898,
          item_price_cents: 449,
          discount_cents: 100,
        },
        {
          cart_item_id: null,
          confidence: 0.35,
          description: "1067610 ORG EGGNOG",
          quantity: null,
          total_price_cents: 549,
          item_price_cents: null,
          discount_cents: 250,
        },
      ],
      unmatched_line_indices: [2],
    });

    renderModal(vi.fn(), vi.fn(), [coffee, lemon, eggnog]);
    await analyze();

    // Quantity-absent Costco line defaults to Total mode with net price 12.99 and discount callout.
    expect(screen.getByLabelText("Price for Coffee, KS House")).toHaveValue("12.99");
    const coffeeRow = screen.getByTestId("receipt-row-201");
    expect(within(coffeeRow).getByRole("button", { name: "Total" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("receipt-discount-201")).toHaveTextContent("Includes -$5.00 discount");

    // Multi-quantity discounted line defaults to Each mode with net item price 4.49.
    expect(screen.getByLabelText("Price for Juice, Lemon")).toHaveValue("4.49");
    const lemonRow = screen.getByTestId("receipt-row-202");
    expect(within(lemonRow).getByRole("button", { name: "Each" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("receipt-discount-202")).toHaveTextContent("Includes -$1.00 discount");

    // Unmatched discounted line displays (-$2.50 discount) and shows Includes -$2.50 discount once assigned.
    fireEvent.click(screen.getByRole("button", { name: /Unmatched Receipt Lines \(1\)/ }));
    expect(screen.getByText(/Line 3: 1067610 ORG EGGNOG · 5\.49 \(-\$2\.50 discount\)/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Assign Line 3: 1067610 ORG EGGNOG"), {
      target: { value: "203" },
    });
    expect(screen.getByLabelText("Price for Eggnog, Organic")).toHaveValue("5.49");
    expect(screen.getByTestId("receipt-discount-203")).toHaveTextContent("Includes -$2.50 discount");

    fireEvent.click(screen.getByRole("button", { name: "Apply Prices" }));
    await waitFor(() => {
      expect(applyReceiptMock).toHaveBeenCalledWith({
        store_id: 7,
        updates: [
          { cart_item_id: 201, item_price_cents: 1299 },
          { cart_item_id: 202, item_price_cents: 449 },
          { cart_item_id: 203, item_price_cents: 549 },
        ],
      });
    });
  });
});
