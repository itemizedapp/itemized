import React, { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MobileDockContext } from "./Layout";
import { ItemsBulkBar, ItemsBulkBarProps } from "./ItemsBulkBar";

function renderBulkBar(overrides: Partial<ItemsBulkBarProps> = {}) {
  const props: ItemsBulkBarProps = {
    selectedCount: 2,
    totalCount: 4,
    allSelected: false,
    hasUnopenedSelected: true,
    printersEnabled: true,
    busyAction: null,
    onClearSelection: vi.fn(),
    onToggleSelectAll: vi.fn(),
    onConsume: vi.fn(),
    onEdit: vi.fn(),
    onOpen: vi.fn(),
    onReprintLabels: vi.fn(),
    ...overrides,
  };

  const Host: React.FC = () => {
    const [dock, setDock] = useState<React.ReactNode | null>(null);
    return (
      <MobileDockContext.Provider value={{ setMobileDock: setDock }}>
        <ItemsBulkBar {...props} />
        <div data-testid="dock-slot">{dock}</div>
      </MobileDockContext.Provider>
    );
  };

  return { ...render(<Host />), props };
}

describe("ItemsBulkBar", () => {
  it("renders nothing and leaves mobile dock empty when nothing is selected", () => {
    renderBulkBar({ selectedCount: 0 });
    expect(screen.queryByTestId("items-bulk-bar")).not.toBeInTheDocument();
    expect(screen.queryByTestId("items-mobile-bulk-dock")).not.toBeInTheDocument();
  });

  it("renders desktop floating bar with Consume, Edit, and More menu actions", () => {
    const { props } = renderBulkBar();
    const bar = screen.getByTestId("items-bulk-bar");
    expect(bar).toBeInTheDocument();
    expect(bar).toHaveTextContent("2 selected:");

    fireEvent.click(bar.querySelector('button:has(svg)')!); // Clear button
    expect(props.onClearSelection).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getAllByRole("button", { name: "Consume" })[0]);
    expect(props.onConsume).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]);
    expect(props.onEdit).toHaveBeenCalledTimes(1);

    fireEvent.click(bar.querySelector('button[aria-haspopup="menu"]')!);
    const menu = screen.getByTestId("items-bulk-more-menu");
    expect(menu).toBeInTheDocument();
    fireEvent.click(menu.querySelector("button:nth-child(1)")!);
    expect(props.onOpen).toHaveBeenCalledTimes(1);
  });

  it("hides Open when all selected items are opened and hides desktop More when printers are disabled", () => {
    renderBulkBar({ hasUnopenedSelected: false, printersEnabled: false });
    const bar = screen.getByTestId("items-bulk-bar");
    expect(bar.querySelector('button[aria-haspopup="menu"]')).toBeNull();
  });

  it("renders mobile dock takeover and upward More sheet with Select all", () => {
    const { props } = renderBulkBar();
    const dock = screen.getByTestId("items-mobile-bulk-dock");
    expect(dock).toHaveTextContent("Clear (2)");
    expect(dock).toHaveTextContent("Consume");
    expect(dock).toHaveTextContent("Edit");

    fireEvent.click(dock.querySelector('button[aria-label="More bulk actions"]')!);
    const sheet = screen.getByTestId("items-bulk-mobile-sheet");
    expect(sheet).toHaveTextContent("Actions for 2 selected items");

    fireEvent.click(screen.getByRole("button", { name: "Select all (4)" }));
    expect(props.onToggleSelectAll).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Reprint Labels" }));
    expect(props.onReprintLabels).toHaveBeenCalledTimes(1);
  });
});
