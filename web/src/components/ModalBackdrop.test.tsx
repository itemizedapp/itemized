import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ModalBackdrop, ModalSheet } from "./ModalBackdrop";

describe("ModalBackdrop", () => {
  it("closes when clicking directly on the backdrop", () => {
    const onClose = vi.fn();
    render(
      <ModalBackdrop onClose={onClose} ariaLabel="Example Modal">
        <div>
          <p>Dialog body</p>
        </div>
      </ModalBackdrop>
    );

    const dialog = screen.getByRole("dialog", { name: "Example Modal" });
    expect(dialog).toHaveAttribute("aria-modal", "true");

    fireEvent.mouseDown(dialog);
    fireEvent.click(dialog);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes on synthetic backdrop click without a preceding mousedown", () => {
    const onClose = vi.fn();
    render(
      <ModalBackdrop onClose={onClose} ariaLabel="Synthetic Modal">
        <div>
          <p>Dialog body</p>
        </div>
      </ModalBackdrop>
    );

    const dialog = screen.getByRole("dialog", { name: "Synthetic Modal" });
    fireEvent.click(dialog);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("does not close when clicking inside the dialog panel", () => {
    const onClose = vi.fn();
    render(
      <ModalBackdrop onClose={onClose} ariaLabel="Example Modal">
        <div>
          <button type="button">Inside Action</button>
        </div>
      </ModalBackdrop>
    );

    const insideBtn = screen.getByRole("button", { name: "Inside Action" });
    fireEvent.mouseDown(insideBtn);
    fireEvent.click(insideBtn);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("does not close when a pointer drag starts inside the dialog and releases on the backdrop", () => {
    const onClose = vi.fn();
    render(
      <ModalBackdrop onClose={onClose} ariaLabel="Drag Modal">
        <div>
          <input aria-label="Text field" defaultValue="hello" />
        </div>
      </ModalBackdrop>
    );

    const dialog = screen.getByRole("dialog", { name: "Drag Modal" });
    const input = screen.getByLabelText("Text field");

    // Simulate dragging from inside the input and releasing on the backdrop
    fireEvent.mouseDown(input);
    fireEvent.mouseUp(dialog);
    fireEvent.click(dialog);
    expect(onClose).not.toHaveBeenCalled();

    // A subsequent fresh click on the backdrop should still close
    fireEvent.mouseDown(dialog);
    fireEvent.click(dialog);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("ModalSheet", () => {
  it("renders default flex-column bottom-sheet layout with safe-area padding", () => {
    const onClose = vi.fn();
    render(
      <ModalSheet onClose={onClose} ariaLabel="Default Sheet" testId="default-sheet">
        <p>Sheet content</p>
      </ModalSheet>
    );

    const dialog = screen.getByRole("dialog", { name: "Default Sheet" });
    expect(dialog.className).toContain("items-end");
    expect(dialog.className).toContain("sm:items-center");
    expect(dialog.className).toContain("sm:p-4");

    const panel = screen.getByTestId("default-sheet");
    expect(panel.tagName).toBe("DIV");
    expect(panel.className).toContain("pb-[env(safe-area-inset-bottom)]");
    expect(panel.className).toContain("sm:pb-0");
    expect(panel.className).toContain("rounded-t-2xl");
    expect(panel.className).toContain("sm:rounded-2xl");
    expect(panel.className).toContain("max-h-[92dvh]");
    expect(panel.className).toContain("max-w-2xl");
    expect(panel.className).toContain("dark:bg-slate-950");

    fireEvent.mouseDown(panel);
    fireEvent.click(panel);
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.mouseDown(dialog);
    fireEvent.click(dialog);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("supports padded compact sheets with calc safe-area padding", () => {
    render(
      <ModalSheet onClose={vi.fn()} ariaLabel="Padded Sheet" padded testId="padded-sheet">
        <p>Compact content</p>
      </ModalSheet>
    );

    const panel = screen.getByTestId("padded-sheet");
    expect(panel.className).toContain("p-5");
    expect(panel.className).toContain("pb-[calc(1.25rem+env(safe-area-inset-bottom))]");
    expect(panel.className).toContain("sm:pb-5");
    expect(panel.className).not.toContain("max-h-[92dvh]");
  });

  it("supports custom surface, maxHeight={false}, maxWidthClassName, and panelClassName", () => {
    render(
      <ModalSheet
        onClose={vi.fn()}
        ariaLabel="Custom Sheet"
        surface="slate-900"
        maxWidthClassName="max-w-md"
        maxHeight={false}
        panelClassName="space-y-4"
        testId="custom-sheet"
      >
        <p>Custom content</p>
      </ModalSheet>
    );

    const panel = screen.getByTestId("custom-sheet");
    expect(panel.className).toContain("dark:bg-slate-900");
    expect(panel.className).toContain("max-w-md");
    expect(panel.className).toContain("space-y-4");
    expect(panel.className).not.toContain("max-h-[92dvh]");
  });

  it("renders a form element when onSubmit is provided", () => {
    const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault());
    render(
      <ModalSheet onClose={vi.fn()} ariaLabel="Form Sheet" testId="form-sheet" onSubmit={onSubmit}>
        <button type="submit">Save</button>
      </ModalSheet>
    );

    const panel = screen.getByTestId("form-sheet");
    expect(panel.tagName).toBe("FORM");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});
