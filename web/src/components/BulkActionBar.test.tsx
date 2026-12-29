import React, { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { PackageCheck, PackageX, Trash2 } from "lucide-react";
import { MobileDockContext } from "./Layout";
import { BulkActionBar, BulkActionBarProps } from "./BulkActionBar";

function renderBar(overrides: Partial<BulkActionBarProps> = {}) {
  const props: BulkActionBarProps = {
    selectedCount: 2,
    totalCount: 5,
    allSelected: false,
    entityLabel: { singular: "widget", plural: "widgets" },
    busy: false,
    testIds: {
      desktopBar: "test-bar",
      desktopMoreMenu: "test-more-menu",
      mobileDock: "test-mobile-dock",
      mobileSheet: "test-mobile-sheet",
    },
    primaryActions: [
      {
        key: "consume",
        label: "Consume",
        busyLabel: "Consuming...",
        icon: PackageCheck,
        desktopColorClass: "bg-amber-600",
        mobileColorClass: "bg-amber-600",
        isBusy: false,
        onClick: vi.fn(),
      },
    ],
    overflowGroups: [
      {
        key: "stock",
        items: [
          {
            key: "spoil",
            label: "Mark Spoiled",
            icon: PackageX,
            onClick: vi.fn(),
          },
        ],
      },
      { key: "empty", items: [] },
      {
        key: "destructive",
        items: [
          {
            key: "delete",
            label: "Delete Widget",
            busyLabel: "Deleting...",
            icon: Trash2,
            destructive: true,
            isBusy: false,
            onClick: vi.fn(),
          },
        ],
      },
    ],
    onClearSelection: vi.fn(),
    onToggleSelectAll: vi.fn(),
    ...overrides,
  };

  const Host: React.FC = () => {
    const [dock, setDock] = useState<React.ReactNode | null>(null);
    return (
      <MobileDockContext.Provider value={{ setMobileDock: setDock }}>
        <BulkActionBar {...props} />
        <div data-testid="dock-slot">{dock}</div>
      </MobileDockContext.Provider>
    );
  };

  return { ...render(<Host />), props };
}

describe("BulkActionBar", () => {
  it("renders nothing when selectedCount is 0", () => {
    renderBar({ selectedCount: 0 });
    expect(screen.queryByTestId("test-bar")).not.toBeInTheDocument();
    expect(screen.queryByTestId("test-mobile-dock")).not.toBeInTheDocument();
  });

  it("renders w-48 desktop popover with dividers only between non-empty groups and neutral vs rose icons", () => {
    const { props } = renderBar();
    const bar = screen.getByTestId("test-bar");
    fireEvent.click(bar.querySelector('button[aria-haspopup="menu"]')!);

    const menu = screen.getByTestId("test-more-menu");
    expect(menu).toHaveClass("w-48");
    // 1 divider after Select all + 1 divider between stock and destructive (empty group skipped).
    expect(menu.querySelectorAll(".border-t")).toHaveLength(2);

    const selectAllBtn = within(menu).getByRole("menuitem", { name: "Select all (5)" });
    expect(selectAllBtn.querySelector("svg")).toHaveClass("text-slate-500");
    fireEvent.click(selectAllBtn);
    expect(props.onToggleSelectAll).toHaveBeenCalledTimes(1);

    const spoilBtn = within(menu).getByRole("menuitem", { name: "Mark Spoiled" });
    expect(spoilBtn.querySelector("svg")).toHaveClass("text-slate-500");

    const deleteBtn = within(menu).getByRole("menuitem", { name: "Delete Widget" });
    expect(deleteBtn).toHaveClass("text-rose-700");
    expect(deleteBtn.querySelector("svg")).not.toHaveClass("text-slate-500");

    fireEvent.click(spoilBtn);
    expect(props.overflowGroups[0].items[0].onClick).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("test-more-menu")).not.toBeInTheDocument();
  });

  it("closes desktop popover on outside click and Escape", () => {
    renderBar();
    const bar = screen.getByTestId("test-bar");
    fireEvent.click(bar.querySelector('button[aria-haspopup="menu"]')!);
    expect(screen.getByTestId("test-more-menu")).toBeInTheDocument();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("test-more-menu")).not.toBeInTheDocument();

    fireEvent.click(bar.querySelector('button[aria-haspopup="menu"]')!);
    expect(screen.getByTestId("test-more-menu")).toBeInTheDocument();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByTestId("test-more-menu")).not.toBeInTheDocument();
  });

  it("renders entity-accurate singular/plural mobile sheet titles and closes on Escape", () => {
    const { unmount } = renderBar({ selectedCount: 1 });
    fireEvent.click(screen.getByTestId("test-mobile-dock").querySelector('button[aria-label="More bulk actions"]')!);
    expect(screen.getByTestId("test-mobile-sheet")).toHaveTextContent("Actions for 1 selected widget");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("test-mobile-sheet")).not.toBeInTheDocument();
    unmount();

    renderBar({ selectedCount: 3, allSelected: true });
    fireEvent.click(screen.getByTestId("test-bar").querySelector('button[aria-haspopup="menu"]')!);
    expect(within(screen.getByTestId("test-more-menu")).getByRole("menuitem", { name: "Deselect all" })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });

    fireEvent.click(screen.getByTestId("test-mobile-dock").querySelector('button[aria-label="More bulk actions"]')!);
    const sheet = screen.getByTestId("test-mobile-sheet");
    expect(sheet).toHaveTextContent("Actions for 3 selected widgets");
    // 1 divider after Select all + 1 divider between stock and destructive = 2
    expect(sheet.querySelectorAll(".border-t")).toHaveLength(2);
  });

  it("disables controls and displays busy labels when busy is true", () => {
    renderBar({
      busy: true,
      primaryActions: [
        {
          key: "consume",
          label: "Consume",
          busyLabel: "Consuming...",
          icon: PackageCheck,
          desktopColorClass: "bg-amber-600",
          mobileColorClass: "bg-amber-600",
          isBusy: true,
          onClick: vi.fn(),
        },
      ],
    });
    const bar = screen.getByTestId("test-bar");
    expect(within(bar).getByRole("button", { name: "Consuming..." })).toBeDisabled();
    expect(within(screen.getByTestId("test-mobile-dock")).getByRole("button", { name: "Consuming..." })).toBeDisabled();
  });

  it("flips desktop More popover downward when near top of #main-content, stays upward when space permits, and clamps maxHeight on short viewports", () => {
    const mainEl = document.createElement("div");
    mainEl.id = "main-content";
    document.body.appendChild(mainEl);

    try {
      let containerTop = 64;
      let containerBottom = 800;
      let triggerTop = 140;
      let triggerBottom = 172;
      let menuHeight = 200;

      vi.spyOn(mainEl, "getBoundingClientRect").mockImplementation(() => ({
        top: containerTop,
        bottom: containerBottom,
        left: 0,
        right: 1000,
        width: 1000,
        height: containerBottom - containerTop,
        x: 0,
        y: containerTop,
        toJSON: () => {},
      }));

      const { unmount } = renderBar();
      const bar = screen.getByTestId("test-bar");
      const moreBtn = bar.querySelector('button[aria-haspopup="menu"]') as HTMLButtonElement;
      vi.spyOn(moreBtn, "getBoundingClientRect").mockImplementation(() => ({
        top: triggerTop,
        bottom: triggerBottom,
        left: 800,
        right: 870,
        width: 70,
        height: 32,
        x: 800,
        y: triggerTop,
        toJSON: () => {},
      }));

      // 1. Short list near top header (availableAbove = 76 < 208, availableBelow = 628) -> flips downward.
      const origScrollHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollHeight");
      Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
        configurable: true,
        get() {
          return this.getAttribute?.("data-testid") === "test-more-menu" ? menuHeight : 0;
        },
      });

      try {
        fireEvent.click(moreBtn);
        let menu = screen.getByTestId("test-more-menu");
        expect(menu).toHaveClass("top-full", "mt-2", "overflow-y-auto");
        expect(menu).not.toHaveClass("bottom-full");
        expect(menu.style.maxHeight).toBe("");

        // 2. Normal list near bottom (availableAbove = 600 >= 208) -> stays upward.
        fireEvent.click(moreBtn);
        triggerTop = 664;
        triggerBottom = 696;
        fireEvent.click(moreBtn);
        menu = screen.getByTestId("test-more-menu");
        expect(menu).toHaveClass("bottom-full", "mb-2", "overflow-y-auto");
        expect(menu).not.toHaveClass("top-full");
        expect(menu.style.maxHeight).toBe("");

        // 3. Very short viewport where neither side fits 208px -> clamps maxHeight.
        fireEvent.click(moreBtn);
        containerTop = 64;
        containerBottom = 260;
        triggerTop = 100;
        triggerBottom = 132;
        menuHeight = 200;
        fireEvent.click(moreBtn);
        menu = screen.getByTestId("test-more-menu");
        expect(menu).toHaveClass("top-full", "mt-2", "overflow-y-auto");
        expect(menu.style.maxHeight).toBe("120px");
      } finally {
        if (origScrollHeight) {
          Object.defineProperty(HTMLElement.prototype, "scrollHeight", origScrollHeight);
        } else {
          delete (HTMLElement.prototype as { scrollHeight?: number }).scrollHeight;
        }
        unmount();
      }
    } finally {
      mainEl.remove();
      vi.restoreAllMocks();
    }
  });
});
