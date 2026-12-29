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
    onMarkSpoiled: vi.fn(),
    onEdit: vi.fn(),
    onOpen: vi.fn(),
    onReprintLabels: vi.fn(),
    onDelete: vi.fn(),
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

  it("renders desktop floating bar with Consume, Edit, and grouped More menu actions (Open above Mark Spoiled)", () => {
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
    expect(menu).toHaveClass("w-48");
    // 1 divider after Select all + 2 dividers between 3 non-empty groups (Stock | Labels | Destructive) = 3
    expect(menu.querySelectorAll(".border-t")).toHaveLength(3);
    expect(screen.getByRole("menuitem", { name: "Select all (4)" })).toBeInTheDocument();

    const openBtn = screen.getByRole("menuitem", { name: "Open" });
    const spoilBtn = screen.getByRole("menuitem", { name: "Mark Spoiled" });
    expect(openBtn.nextElementSibling).toBe(spoilBtn);
    expect(openBtn.querySelector("svg")).toHaveClass("text-slate-500");
    expect(spoilBtn.querySelector("svg")).toHaveClass("text-slate-500");

    fireEvent.click(spoilBtn);
    expect(props.onMarkSpoiled).toHaveBeenCalledTimes(1);

    fireEvent.click(bar.querySelector('button[aria-haspopup="menu"]')!);
    fireEvent.click(screen.getByRole("menuitem", { name: "Open" }));
    expect(props.onOpen).toHaveBeenCalledTimes(1);
  });

  it("hides Open when all selected items are opened while retaining Mark Spoiled without printers or extra dividers", () => {
    renderBulkBar({ hasUnopenedSelected: false, printersEnabled: false });
    const bar = screen.getByTestId("items-bulk-bar");
    const more = bar.querySelector('button[aria-haspopup="menu"]');
    expect(more).not.toBeNull();
    fireEvent.click(more!);
    const menu = screen.getByTestId("items-bulk-more-menu");
    expect(screen.getByRole("menuitem", { name: "Mark Spoiled" })).toBeInTheDocument();
    expect(menu).not.toHaveTextContent("Open");
    // 1 divider after Select all + 1 divider between Mark Spoiled and Delete Item = 2
    expect(menu.querySelectorAll(".border-t")).toHaveLength(2);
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

    fireEvent.click(screen.getByRole("button", { name: "Mark Spoiled" }));
    expect(props.onMarkSpoiled).toHaveBeenCalledTimes(1);

    fireEvent.click(dock.querySelector('button[aria-label="More bulk actions"]')!);
    fireEvent.click(screen.getByRole("button", { name: "Reprint Labels" }));
    expect(props.onReprintLabels).toHaveBeenCalledTimes(1);
  });

  it("renders divider-separated Delete Item in desktop More menu and mobile sheet", () => {
    const { props } = renderBulkBar();
    const bar = screen.getByTestId("items-bulk-bar");
    fireEvent.click(bar.querySelector('button[aria-haspopup="menu"]')!);
    const menu = screen.getByTestId("items-bulk-more-menu");
    const desktopDeleteBtn = screen.getByRole("menuitem", { name: "Delete Item" });
    expect(desktopDeleteBtn).toHaveClass("text-rose-700");
    expect(desktopDeleteBtn.previousElementSibling).toHaveClass("border-t");
    fireEvent.click(desktopDeleteBtn);
    expect(props.onDelete).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("items-bulk-more-menu")).not.toBeInTheDocument();

    const dock = screen.getByTestId("items-mobile-bulk-dock");
    fireEvent.click(dock.querySelector('button[aria-label="More bulk actions"]')!);
    const sheet = screen.getByTestId("items-bulk-mobile-sheet");
    expect(sheet).toBeInTheDocument();
    const mobileDeleteBtn = screen.getByRole("button", { name: "Delete Item" });
    expect(mobileDeleteBtn).toHaveClass("text-rose-700");
    expect(mobileDeleteBtn.previousElementSibling).toHaveClass("border-t");
    fireEvent.click(mobileDeleteBtn);
    expect(props.onDelete).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId("items-bulk-mobile-sheet")).not.toBeInTheDocument();
  });

  it("shows Deleting... and disables Delete Item when busyAction is delete", () => {
    const onDelete = vi.fn();
    const Host: React.FC<{ busyAction: ItemsBulkBarProps["busyAction"] }> = ({ busyAction }) => {
      const [dock, setDock] = useState<React.ReactNode | null>(null);
      return (
        <MobileDockContext.Provider value={{ setMobileDock: setDock }}>
          <ItemsBulkBar
            selectedCount={2}
            totalCount={4}
            allSelected={false}
            hasUnopenedSelected={true}
            printersEnabled={true}
            busyAction={busyAction}
            onClearSelection={vi.fn()}
            onToggleSelectAll={vi.fn()}
            onConsume={vi.fn()}
            onMarkSpoiled={vi.fn()}
            onEdit={vi.fn()}
            onOpen={vi.fn()}
            onReprintLabels={vi.fn()}
            onDelete={onDelete}
          />
          <div data-testid="dock-slot">{dock}</div>
        </MobileDockContext.Provider>
      );
    };

    const { rerender } = render(<Host busyAction={null} />);
    const bar = screen.getByTestId("items-bulk-bar");
    fireEvent.click(bar.querySelector('button[aria-haspopup="menu"]')!);
    const dock = screen.getByTestId("items-mobile-bulk-dock");
    fireEvent.click(dock.querySelector('button[aria-label="More bulk actions"]')!);

    rerender(<Host busyAction="delete" />);
    const menuDelete = screen.getByRole("menuitem", { name: "Deleting..." });
    expect(menuDelete).toBeDisabled();
    const sheetDelete = screen.getByRole("button", { name: "Deleting..." });
    expect(sheetDelete).toBeDisabled();
  });
});
