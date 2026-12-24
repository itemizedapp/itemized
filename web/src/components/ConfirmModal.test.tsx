import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ConfirmModal } from "./ConfirmModal";

describe("ConfirmModal", () => {
  it("renders destructive rose styling by default and dismisses via Cancel, backdrop, and Escape", () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();

    render(
      <ConfirmModal
        title="Delete Item"
        description="Delete this item?"
        confirmLabel="Delete Item"
        busy={false}
        onCancel={onCancel}
        onConfirm={onConfirm}
      />
    );

    const dialog = screen.getByRole("dialog", { name: "Delete Item" });
    expect(dialog).toHaveClass("z-50");

    const confirmBtn = screen.getByRole("button", { name: "Delete Item" });
    expect(confirmBtn).toHaveClass("bg-rose-600");

    fireEvent.click(confirmBtn);
    expect(onConfirm).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(1);

    fireEvent.mouseDown(dialog);
    fireEvent.click(dialog);
    expect(onCancel).toHaveBeenCalledTimes(2);

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(3);
  });

  it("supports primary indigo styling, custom cancelLabel, zIndexClassName, and busyLabel", () => {
    const { rerender } = render(
      <ConfirmModal
        title="Consume All Items"
        description="Consume all 3 items?"
        confirmLabel="Consume All"
        cancelLabel="Keep"
        variant="primary"
        zIndexClassName="z-[60]"
        busy={false}
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
      />
    );

    expect(screen.getByRole("dialog", { name: "Consume All Items" })).toHaveClass("z-[60]");
    expect(screen.getByRole("button", { name: "Consume All" })).toHaveClass("bg-indigo-600");
    expect(screen.getByRole("button", { name: "Keep" })).toBeInTheDocument();

    rerender(
      <ConfirmModal
        title="Consume All Items"
        description="Consume all 3 items?"
        confirmLabel="Consume All"
        variant="primary"
        busy={true}
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
      />
    );
    expect(screen.getByRole("button", { name: "Working..." })).toBeDisabled();

    rerender(
      <ConfirmModal
        title="Consume All Items"
        description="Consume all 3 items?"
        confirmLabel="Consume All"
        busyLabel="Consuming..."
        variant="primary"
        busy={true}
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
      />
    );
    expect(screen.getByRole("button", { name: "Consuming..." })).toBeDisabled();
  });

  it("blocks Cancel, backdrop, and Escape dismissal while busy and uses Deleting... default", () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();

    render(
      <ConfirmModal
        title="Delete Product"
        description="Delete this product?"
        confirmLabel="Delete Product"
        busy={true}
        onCancel={onCancel}
        onConfirm={onConfirm}
      />
    );

    const dialog = screen.getByRole("dialog", { name: "Delete Product" });
    const cancelBtn = screen.getByRole("button", { name: "Cancel" });
    const confirmBtn = screen.getByRole("button", { name: "Deleting..." });

    expect(cancelBtn).toBeDisabled();
    expect(confirmBtn).toBeDisabled();

    fireEvent.click(cancelBtn);
    fireEvent.mouseDown(dialog);
    fireEvent.click(dialog);
    fireEvent.keyDown(document, { key: "Escape" });

    expect(onCancel).not.toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("renders inline role=alert error banner when error is provided", () => {
    render(
      <ConfirmModal
        title="Delete Store"
        description="Delete Costco?"
        confirmLabel="Delete Store"
        busy={false}
        error="Database locked"
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
      />
    );

    expect(screen.getByRole("alert")).toHaveTextContent("Database locked");
  });
});
