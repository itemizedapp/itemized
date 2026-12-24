import React, { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MobileDockContext } from "./Layout";
import { ProductsBulkBar, ProductsBulkBarProps } from "./ProductsBulkBar";

function renderProductsBulkBar(overrides: Partial<ProductsBulkBarProps> = {}) {
  const props: ProductsBulkBarProps = {
    selectedCount: 2,
    totalVisibleCount: 4,
    allSelected: false,
    inStockSelectedCount: 2,
    unopenedSelectedCount: 2,
    hasMultiStockSelected: true,
    removableManualCount: 0,
    addableToListCount: 2,
    llmEnabled: false,
    busyAction: null,
    onClearSelection: vi.fn(),
    onToggleSelectAll: vi.fn(),
    onOpen: vi.fn(),
    onConsume: vi.fn(),
    onConsumeAll: vi.fn(),
    onMarkSpoiled: vi.fn(),
    onMarkBought: vi.fn(),
    onAddToList: vi.fn(),
    onRemoveFromList: vi.fn(),
    onMerge: vi.fn(),
    onReclassify: vi.fn(),
    onDelete: vi.fn(),
    ...overrides,
  };

  const Host: React.FC = () => {
    const [dock, setDock] = useState<React.ReactNode | null>(null);
    return (
      <MobileDockContext.Provider value={{ setMobileDock: setDock }}>
        <ProductsBulkBar {...props} />
        <div data-testid="dock-slot">{dock}</div>
      </MobileDockContext.Provider>
    );
  };

  return { ...render(<Host />), props };
}

describe("ProductsBulkBar", () => {
  it("renders grouped overflow with plain dividers, PackageMinus Consume All, Add to List copy, and neutral icons", () => {
    const { props } = renderProductsBulkBar({ llmEnabled: true, removableManualCount: 1 });

    const bar = screen.getByTestId("products-bulk-bar");
    fireEvent.click(bar.querySelector('button[aria-haspopup="menu"]')!);
    const menu = screen.getByTestId("bulk-more-menu");
    expect(menu).toHaveClass("w-48");
    // 4 non-empty groups (Stock | Shopping | Catalog | Destructive) -> 3 dividers
    expect(menu.querySelectorAll(".border-t")).toHaveLength(3);

    const desktopOpen = within(menu).getByRole("menuitem", { name: "Open" });
    const desktopConsumeAll = within(menu).getByRole("menuitem", { name: "Consume All" });
    const desktopMarkSpoiled = within(menu).getByRole("menuitem", { name: "Mark Spoiled" });
    expect(desktopOpen.nextElementSibling).toBe(desktopConsumeAll);
    expect(desktopOpen.querySelector("svg")).toHaveClass("text-slate-500");
    expect(desktopOpen.querySelector("svg")).toHaveClass("lucide-package-open");
    expect(desktopConsumeAll.nextElementSibling).toBe(desktopMarkSpoiled);
    expect(desktopConsumeAll.querySelector("svg")).toHaveClass("text-slate-500");
    expect(desktopConsumeAll.querySelector("svg")).toHaveClass("lucide-package-minus");
    expect(within(menu).getByRole("menuitem", { name: "Delete Product" })).toHaveClass("text-rose-700");

    fireEvent.click(desktopOpen);
    expect(props.onOpen).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("bulk-more-menu")).not.toBeInTheDocument();

    fireEvent.click(bar.querySelector('button[aria-haspopup="menu"]')!);
    fireEvent.click(within(screen.getByTestId("bulk-more-menu")).getByRole("menuitem", { name: "Consume All" }));
    expect(props.onConsumeAll).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("bulk-more-menu")).not.toBeInTheDocument();

    const dock = screen.getByTestId("products-mobile-bulk-dock");
    fireEvent.click(dock.querySelector('button[aria-label="More bulk actions"]')!);
    const sheet = screen.getByTestId("bulk-mobile-sheet");
    expect(sheet).toHaveTextContent("Actions for 2 selected products");

    const mobileOpen = within(sheet).getByRole("button", { name: "Open" });
    const mobileConsumeAll = within(sheet).getByRole("button", { name: "Consume All" });
    const mobileMarkSpoiled = within(sheet).getByRole("button", { name: "Mark Spoiled" });
    expect(mobileOpen.nextElementSibling).toBe(mobileConsumeAll);
    expect(mobileConsumeAll.nextElementSibling).toBe(mobileMarkSpoiled);

    fireEvent.click(mobileOpen);
    expect(props.onOpen).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId("bulk-mobile-sheet")).not.toBeInTheDocument();

    fireEvent.click(dock.querySelector('button[aria-label="More bulk actions"]')!);
    fireEvent.click(within(screen.getByTestId("bulk-mobile-sheet")).getByRole("button", { name: "Consume All" }));
    expect(props.onConsumeAll).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId("bulk-mobile-sheet")).not.toBeInTheDocument();
  });

  it("uses Add to List consistently in overflow when Add to List is not promoted", () => {
    renderProductsBulkBar({ inStockSelectedCount: 0, addableToListCount: 1, removableManualCount: 0 });
    const bar = screen.getByTestId("products-bulk-bar");
    expect(within(bar).getByRole("button", { name: "Add to List" })).toBeInTheDocument();
    expect(within(bar).getByRole("button", { name: "Add to Cart" })).toBeInTheDocument();
  });

  it("hides Consume All when no selected product has more than 1 unit in stock", () => {
    renderProductsBulkBar({ inStockSelectedCount: 2, hasMultiStockSelected: false });

    const bar = screen.getByTestId("products-bulk-bar");
    fireEvent.click(bar.querySelector('button[aria-haspopup="menu"]')!);
    expect(screen.getByTestId("bulk-more-menu")).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Consume All" })).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Mark Spoiled" })).toBeInTheDocument();

    const dock = screen.getByTestId("products-mobile-bulk-dock");
    fireEvent.click(dock.querySelector('button[aria-label="More bulk actions"]')!);
    expect(screen.getByTestId("bulk-mobile-sheet")).toBeInTheDocument();
    expect(within(screen.getByTestId("bulk-mobile-sheet")).queryByRole("button", { name: "Consume All" })).not.toBeInTheDocument();
  });

  it("hides Consume All in desktop More menu and mobile sheet when no selected products are in stock", () => {
    renderProductsBulkBar({ inStockSelectedCount: 0, hasMultiStockSelected: false });

    const bar = screen.getByTestId("products-bulk-bar");
    fireEvent.click(bar.querySelector('button[aria-haspopup="menu"]')!);
    expect(screen.getByTestId("bulk-more-menu")).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Consume All" })).not.toBeInTheDocument();

    const dock = screen.getByTestId("products-mobile-bulk-dock");
    fireEvent.click(dock.querySelector('button[aria-label="More bulk actions"]')!);
    expect(screen.getByTestId("bulk-mobile-sheet")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Consume All" })).not.toBeInTheDocument();
  });

  it("shows Consuming all... and disables Consume All when busyAction is consume_all", () => {
    const Host: React.FC<{ busyAction: ProductsBulkBarProps["busyAction"] }> = ({ busyAction }) => {
      const [dock, setDock] = useState<React.ReactNode | null>(null);
      return (
        <MobileDockContext.Provider value={{ setMobileDock: setDock }}>
          <ProductsBulkBar
            selectedCount={2}
            totalVisibleCount={4}
            allSelected={false}
            inStockSelectedCount={2}
            unopenedSelectedCount={2}
            hasMultiStockSelected={true}
            removableManualCount={0}
            addableToListCount={2}
            llmEnabled={false}
            busyAction={busyAction}
            onClearSelection={vi.fn()}
            onToggleSelectAll={vi.fn()}
            onOpen={vi.fn()}
            onConsume={vi.fn()}
            onConsumeAll={vi.fn()}
            onMarkSpoiled={vi.fn()}
            onMarkBought={vi.fn()}
            onAddToList={vi.fn()}
            onRemoveFromList={vi.fn()}
            onMerge={vi.fn()}
            onReclassify={vi.fn()}
            onDelete={vi.fn()}
          />
          <div data-testid="dock-slot">{dock}</div>
        </MobileDockContext.Provider>
      );
    };

    const { rerender } = render(<Host busyAction={null} />);
    const bar = screen.getByTestId("products-bulk-bar");
    fireEvent.click(bar.querySelector('button[aria-haspopup="menu"]')!);
    const dock = screen.getByTestId("products-mobile-bulk-dock");
    fireEvent.click(dock.querySelector('button[aria-label="More bulk actions"]')!);

    rerender(<Host busyAction="consume_all" />);
    expect(screen.getByRole("menuitem", { name: "Consuming all..." })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Consuming all..." })).toBeDisabled();

    rerender(<Host busyAction="open" />);
    expect(screen.getByRole("menuitem", { name: "Opening..." })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Opening..." })).toBeDisabled();
  });

  it("hides Open in desktop More menu and mobile sheet when unopenedSelectedCount is 0", () => {
    renderProductsBulkBar({ inStockSelectedCount: 2, unopenedSelectedCount: 0, hasMultiStockSelected: true });

    const bar = screen.getByTestId("products-bulk-bar");
    fireEvent.click(bar.querySelector('button[aria-haspopup="menu"]')!);
    expect(screen.queryByRole("menuitem", { name: "Open" })).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Consume All" })).toBeInTheDocument();

    const dock = screen.getByTestId("products-mobile-bulk-dock");
    fireEvent.click(dock.querySelector('button[aria-label="More bulk actions"]')!);
    expect(within(screen.getByTestId("bulk-mobile-sheet")).queryByRole("button", { name: "Open" })).not.toBeInTheDocument();
  });
});
