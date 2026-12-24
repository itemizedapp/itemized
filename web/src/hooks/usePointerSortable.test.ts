import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { arrayMove, usePointerSortable } from "./usePointerSortable";

function createPointerEvent(
  type: string,
  opts: { clientY?: number; pointerId?: number; button?: number; pointerType?: string } = {}
): Event {
  const ev = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(ev, {
    clientY: { value: opts.clientY ?? 0 },
    pointerId: { value: opts.pointerId ?? 1 },
    button: { value: opts.button ?? 0 },
    pointerType: { value: opts.pointerType ?? "mouse" },
  });
  return ev;
}

function mockRowRects(container: HTMLElement, rowHeight = 40, topOffset = 100) {
  Object.defineProperty(container, "scrollHeight", { configurable: true, value: 400 });
  Object.defineProperty(container, "clientHeight", { configurable: true, value: 160 });
  container.style.overflowY = "auto";
  vi.spyOn(container, "getBoundingClientRect").mockReturnValue({
    top: topOffset,
    bottom: topOffset + 160,
    left: 0,
    right: 300,
    width: 300,
    height: 160,
    x: 0,
    y: topOffset,
    toJSON: () => ({}),
  });

  const rows = container.querySelectorAll<HTMLElement>("[data-testid^='row-']");
  rows.forEach((row, idx) => {
    const top = topOffset + idx * rowHeight;
    vi.spyOn(row, "getBoundingClientRect").mockReturnValue({
      top,
      bottom: top + rowHeight,
      left: 0,
      right: 300,
      width: 300,
      height: rowHeight,
      x: 0,
      y: top,
      toJSON: () => ({}),
    });
  });
}

interface HarnessProps {
  items: string[];
  disabled?: boolean;
  onReorder: (from: number, to: number) => void;
}

const Harness: React.FC<HarnessProps> = ({ items, disabled, onReorder }) => {
  const sortable = usePointerSortable({ itemCount: items.length, disabled, onReorder });
  return React.createElement(
    "div",
    { "data-testid": "scroller", style: { overflowY: "auto" } },
    items.map((label, idx) =>
      React.createElement(
        "div",
        {
          key: label,
          ref: sortable.setItemRef(idx),
          "data-testid": `row-${idx}`,
          "data-active": sortable.activeIndex === idx ? "true" : "false",
          "data-indicator": sortable.getRowIndicator(idx),
        },
        React.createElement("button", sortable.getHandleProps(idx, `Drag ${label}`), "::"),
        React.createElement("span", null, label)
      )
    )
  );
};

describe("arrayMove", () => {
  it("moves items forward and backward without mutating input", () => {
    const src = ["a", "b", "c", "d"];
    expect(arrayMove(src, 0, 3)).toEqual(["b", "c", "d", "a"]);
    expect(arrayMove(src, 3, 0)).toEqual(["d", "a", "b", "c"]);
    expect(arrayMove(src, 1, 1)).toEqual(["a", "b", "c", "d"]);
    expect(src).toEqual(["a", "b", "c", "d"]);
  });
});

describe("usePointerSortable", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("ignores movements below activation threshold", () => {
    const onReorder = vi.fn();
    render(React.createElement(Harness, { items: ["A", "B", "C", "D"], onReorder }));
    mockRowRects(screen.getByTestId("scroller"));

    const handle = screen.getByRole("button", { name: "Drag A" });
    fireEvent(handle, createPointerEvent("pointerdown", { clientY: 120 }));
    act(() => {
      window.dispatchEvent(createPointerEvent("pointermove", { clientY: 122 }));
    });
    expect(screen.getByTestId("row-0")).toHaveAttribute("data-active", "false");
    act(() => {
      window.dispatchEvent(createPointerEvent("pointerup", { clientY: 122 }));
    });
    expect(onReorder).not.toHaveBeenCalled();
  });

  it("reorders forward and backward across multiple positions with indicators", () => {
    const onReorder = vi.fn();
    render(React.createElement(Harness, { items: ["A", "B", "C", "D"], onReorder }));
    mockRowRects(screen.getByTestId("scroller"));

    // Forward: row 0 (100..140) -> below row 3 midpoint (240) => dropIndex=4, targetIndex=3
    fireEvent(screen.getByRole("button", { name: "Drag A" }), createPointerEvent("pointerdown", { clientY: 120 }));
    act(() => {
      window.dispatchEvent(createPointerEvent("pointermove", { clientY: 255 }));
    });
    expect(screen.getByTestId("row-0")).toHaveAttribute("data-active", "true");
    expect(screen.getByTestId("row-3")).toHaveAttribute("data-indicator", "after");
    act(() => {
      window.dispatchEvent(createPointerEvent("pointerup", { clientY: 255 }));
    });
    expect(onReorder).toHaveBeenLastCalledWith(0, 3);

    // Backward: row 3 (220..260) -> above row 0 midpoint (120) => dropIndex=0, targetIndex=0
    fireEvent(screen.getByRole("button", { name: "Drag D" }), createPointerEvent("pointerdown", { clientY: 240 }));
    act(() => {
      window.dispatchEvent(createPointerEvent("pointermove", { clientY: 105 }));
    });
    expect(screen.getByTestId("row-3")).toHaveAttribute("data-active", "true");
    expect(screen.getByTestId("row-0")).toHaveAttribute("data-indicator", "before");
    act(() => {
      window.dispatchEvent(createPointerEvent("pointerup", { clientY: 105 }));
    });
    expect(onReorder).toHaveBeenLastCalledWith(3, 0);
  });

  it("does not call onReorder when dropped back on original slot", () => {
    const onReorder = vi.fn();
    render(React.createElement(Harness, { items: ["A", "B", "C"], onReorder }));
    mockRowRects(screen.getByTestId("scroller"));

    fireEvent(screen.getByRole("button", { name: "Drag B" }), createPointerEvent("pointerdown", { clientY: 150 }));
    act(() => {
      window.dispatchEvent(createPointerEvent("pointermove", { clientY: 170 }));
    });
    expect(screen.getByTestId("row-1")).toHaveAttribute("data-indicator", "none");
    act(() => {
      window.dispatchEvent(createPointerEvent("pointerup", { clientY: 170 }));
    });
    expect(onReorder).not.toHaveBeenCalled();
  });

  it("aborts cleanly on Escape (stopping propagation) and pointercancel", () => {
    const onReorder = vi.fn();
    const docEscapeSpy = vi.fn();
    document.addEventListener("keydown", docEscapeSpy);

    try {
      render(React.createElement(Harness, { items: ["A", "B", "C"], onReorder }));
      mockRowRects(screen.getByTestId("scroller"));

      // Escape
      fireEvent(screen.getByRole("button", { name: "Drag A" }), createPointerEvent("pointerdown", { clientY: 120 }));
      act(() => {
        window.dispatchEvent(createPointerEvent("pointermove", { clientY: 220 }));
      });
      expect(screen.getByTestId("row-0")).toHaveAttribute("data-active", "true");
      act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      });
      expect(screen.getByTestId("row-0")).toHaveAttribute("data-active", "false");
      expect(onReorder).not.toHaveBeenCalled();
      expect(docEscapeSpy).not.toHaveBeenCalled();

      // pointercancel
      fireEvent(screen.getByRole("button", { name: "Drag A" }), createPointerEvent("pointerdown", { clientY: 120 }));
      act(() => {
        window.dispatchEvent(createPointerEvent("pointermove", { clientY: 220 }));
      });
      expect(screen.getByTestId("row-0")).toHaveAttribute("data-active", "true");
      act(() => {
        window.dispatchEvent(createPointerEvent("pointercancel", { pointerId: 1 }));
      });
      expect(screen.getByTestId("row-0")).toHaveAttribute("data-active", "false");
      expect(onReorder).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener("keydown", docEscapeSpy);
    }
  });

  it("disables handles and prevents drag when disabled is true", () => {
    const onReorder = vi.fn();
    render(React.createElement(Harness, { items: ["A", "B", "C"], disabled: true, onReorder }));
    mockRowRects(screen.getByTestId("scroller"));

    const handle = screen.getByRole("button", { name: "Drag A" });
    expect(handle).toBeDisabled();
    fireEvent(handle, createPointerEvent("pointerdown", { clientY: 120 }));
    act(() => {
      window.dispatchEvent(createPointerEvent("pointermove", { clientY: 220 }));
      window.dispatchEvent(createPointerEvent("pointerup", { clientY: 220 }));
    });
    expect(onReorder).not.toHaveBeenCalled();
  });

  it("auto-scrolls nearest scrollable ancestor near bottom and top edges", () => {
    const rafCallbacks: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});

    const onReorder = vi.fn();
    render(React.createElement(Harness, { items: ["A", "B", "C", "D"], onReorder }));
    const scroller = screen.getByTestId("scroller");
    mockRowRects(scroller);
    scroller.scrollTop = 20;

    // Near bottom edge (bottom = 260, edge = 48 -> clientY = 250)
    fireEvent(screen.getByRole("button", { name: "Drag A" }), createPointerEvent("pointerdown", { clientY: 120 }));
    act(() => {
      window.dispatchEvent(createPointerEvent("pointermove", { clientY: 250 }));
      const cb = rafCallbacks.shift();
      cb?.(16);
    });
    expect(scroller.scrollTop).toBeGreaterThan(20);

    // Near top edge (top = 100, edge = 48 -> clientY = 105)
    const afterDown = scroller.scrollTop;
    act(() => {
      window.dispatchEvent(createPointerEvent("pointermove", { clientY: 105 }));
      const cb = rafCallbacks.shift();
      cb?.(32);
    });
    expect(scroller.scrollTop).toBeLessThan(afterDown);

    act(() => {
      window.dispatchEvent(createPointerEvent("pointercancel", { pointerId: 1 }));
    });
  });
});
