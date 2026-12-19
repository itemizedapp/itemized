import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { Eye, Pencil, Trash2 } from "lucide-react";
import { ActionMenu, ActionMenuGroup } from "./ActionMenu";

function makeGroups(overrides: { onClick?: () => void } = {}): ActionMenuGroup[] {
  const onClick = overrides.onClick ?? vi.fn();
  return [
    {
      key: "manage",
      items: [
        { key: "edit", label: "Edit", icon: Pencil, onClick },
        { key: "view", label: "View", icon: Eye, onClick },
      ],
    },
    { key: "empty", items: [] },
    {
      key: "destructive",
      items: [{ key: "delete", label: "Delete", icon: Trash2, destructive: true, onClick }],
    },
  ];
}

describe("ActionMenu", () => {
  it("renders grouped dividers only between non-empty groups with neutral and destructive styling", () => {
    const onClick = vi.fn();
    render(
      <ActionMenu
        triggerAriaLabel="Item actions"
        sheetTitle="Item actions"
        groups={makeGroups({ onClick })}
        menuTestId="action-menu"
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Item actions" }));
    const menu = screen.getByTestId("action-menu");
    expect(menu).toHaveClass("w-48");
    expect(menu.querySelectorAll(".border-t")).toHaveLength(1);

    const edit = within(menu).getByRole("menuitem", { name: "Edit" });
    expect(edit.querySelector("svg")).toHaveClass("text-slate-500");
    const del = within(menu).getByRole("menuitem", { name: "Delete" });
    expect(del).toHaveClass("text-rose-700");
    expect(del.querySelector("svg")).not.toHaveClass("text-slate-500");

    fireEvent.click(edit);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("action-menu")).not.toBeInTheDocument();
  });

  it("omits dividers when only one group is non-empty or all groups are empty", () => {
    const { rerender } = render(
      <ActionMenu
        triggerAriaLabel="Actions"
        sheetTitle="Actions"
        groups={[{ key: "only", items: [{ key: "edit", label: "Edit", icon: Pencil, onClick: vi.fn() }] }]}
        menuTestId="action-menu"
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Actions" }));
    expect(screen.getByTestId("action-menu").querySelectorAll(".border-t")).toHaveLength(0);

    rerender(
      <ActionMenu
        triggerAriaLabel="Actions"
        sheetTitle="Actions"
        groups={[{ key: "empty", items: [] }]}
        menuTestId="action-menu"
      />
    );
    expect(screen.queryByRole("button", { name: "Actions" })).not.toBeInTheDocument();
  });

  it("dismisses desktop menu on Escape and outside click, and mobile sheet on backdrop/Escape", () => {
    render(
      <ActionMenu
        triggerAriaLabel="Item actions"
        sheetTitle="Item actions"
        groups={makeGroups()}
        menuTestId="action-menu"
        sheetTestId="action-sheet"
      />
    );
    const trigger = screen.getByRole("button", { name: "Item actions" });

    fireEvent.click(trigger);
    expect(screen.getByTestId("action-menu")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("action-menu")).not.toBeInTheDocument();

    fireEvent.click(trigger);
    expect(screen.getByTestId("action-menu")).toBeInTheDocument();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByTestId("action-menu")).not.toBeInTheDocument();

    // Mobile sheet renders with title header and closes via backdrop or Escape.
    fireEvent.click(trigger);
    const sheet = screen.getByTestId("action-sheet");
    expect(sheet).toHaveAttribute("role", "dialog");
    expect(sheet).toHaveTextContent("Item actions");
    expect(within(sheet).getByRole("button", { name: "Close actions" })).toBeInTheDocument();
    fireEvent.click(sheet.parentElement!);
    expect(screen.queryByTestId("action-sheet")).not.toBeInTheDocument();

    fireEvent.click(trigger);
    expect(screen.getByTestId("action-sheet")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("action-sheet")).not.toBeInTheDocument();
  });

  it("renders mobile sheet actions with the shared group dividers and closes when choosing one", () => {
    const onClick = vi.fn();
    render(
      <ActionMenu
        triggerAriaLabel="Item actions"
        sheetTitle="Item actions"
        groups={makeGroups({ onClick })}
        sheetTestId="action-sheet"
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Item actions" }));
    const sheet = screen.getByTestId("action-sheet");
    // One divider between Manage and Destructive inside the sheet.
    expect(sheet.querySelectorAll(".border-t")).toHaveLength(1);
    expect(within(sheet).getByRole("button", { name: "Edit" }).querySelector("svg")).toHaveClass("text-slate-500");
    expect(within(sheet).getByRole("button", { name: "Delete" })).toHaveClass("text-rose-700");
    fireEvent.click(within(sheet).getByRole("button", { name: "Edit" }));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("action-sheet")).not.toBeInTheDocument();
  });

  it("adaptively places the desktop popover inside available #main-content space and clamps horizontally", () => {
    const mainEl = document.createElement("div");
    mainEl.id = "main-content";
    document.body.appendChild(mainEl);

    const origScrollHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollHeight");
    try {
      let containerTop = 64;
      let containerBottom = 800;
      let triggerTop = 740;
      let triggerBottom = 772;
      let triggerLeft = 980;
      let triggerRight = 1020;
      const menuHeight = 140;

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
      Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
        configurable: true,
        get() {
          return this.getAttribute?.("role") === "menu" ? menuHeight : 0;
        },
      });

      const { unmount } = render(
        <ActionMenu
          triggerAriaLabel="Item actions"
          sheetTitle="Item actions"
          groups={makeGroups()}
          menuTestId="action-menu"
        />
      );
      const trigger = screen.getByRole("button", { name: "Item actions" });
      vi.spyOn(trigger, "getBoundingClientRect").mockImplementation(() => ({
        top: triggerTop,
        bottom: triggerBottom,
        left: triggerLeft,
        right: triggerRight,
        width: triggerRight - triggerLeft,
        height: triggerBottom - triggerTop,
        x: triggerLeft,
        y: triggerTop,
        toJSON: () => {},
      }));

      // Space below is insufficient, space above fits -> opens upward, right-aligned clamped.
      fireEvent.click(trigger);
      let menu = screen.getByTestId("action-menu");
      expect(menu).toHaveAttribute("data-placement", "up");
      expect(menu.style.bottom).not.toBe("");
      expect(parseInt(menu.style.left, 10)).toBeGreaterThanOrEqual(8);
      expect(parseInt(menu.style.left, 10)).toBeLessThanOrEqual(window.innerWidth - 192 - 8);

      // Move trigger near top -> flips downward when space below fits.
      triggerTop = 100;
      triggerBottom = 132;
      triggerLeft = 200;
      triggerRight = 240;
      fireEvent.click(trigger);
      fireEvent.click(trigger);
      menu = screen.getByTestId("action-menu");
      expect(menu).toHaveAttribute("data-placement", "down");
      expect(menu.style.top).not.toBe("");
      expect(parseInt(menu.style.left, 10)).toBe(48);

      // Very short viewport clamps maxHeight.
      containerTop = 64;
      containerBottom = 220;
      triggerTop = 100;
      triggerBottom = 132;
      fireEvent.click(trigger);
      fireEvent.click(trigger);
      menu = screen.getByTestId("action-menu");
      expect(menu.style.maxHeight).toBe("120px");
      unmount();
    } finally {
      if (origScrollHeight) {
        Object.defineProperty(HTMLElement.prototype, "scrollHeight", origScrollHeight);
      } else {
        delete (HTMLElement.prototype as { scrollHeight?: number }).scrollHeight;
      }
      mainEl.remove();
      vi.restoreAllMocks();
    }
  });
});
