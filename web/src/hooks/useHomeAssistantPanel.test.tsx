import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { useHomeAssistantPanel, sanitizeHomeAssistantPath } from "./useHomeAssistantPanel";

function Harness({ active }: { active: boolean }) {
  const location = useLocation();
  useHomeAssistantPanel(active);
  return <div data-testid="path">{`${location.pathname}${location.search}`}</div>;
}

describe("useHomeAssistantPanel", () => {
  const originalParent = window.parent;

  afterEach(() => {
    Object.defineProperty(window, "parent", { configurable: true, value: originalParent });
    vi.restoreAllMocks();
  });

  function installParent() {
    const parent = { postMessage: vi.fn() };
    Object.defineProperty(window, "parent", { configurable: true, value: parent });
    return parent;
  }

  it("sanitizes only single-slash in-app paths", () => {
    expect(sanitizeHomeAssistantPath("/go/i/42")).toBe("/go/i/42");
    for (const bad of ["//evil.example", "https://evil.example", "/a\\b", "/a\u0000b", "", 42]) {
      expect(sanitizeHomeAssistantPath(bad)).toBeNull();
    }
  });

  it("subscribes, navigates on trusted parent messages, and unsubscribes", () => {
    const parent = installParent();
    const { unmount } = render(
      <MemoryRouter initialEntries={["/"]}>
        <Harness active />
      </MemoryRouter>
    );

    expect(parent.postMessage).toHaveBeenCalledWith(
      { type: "home-assistant/subscribe-properties" },
      window.location.origin
    );

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { type: "home-assistant/properties", route: { prefix: "/app/slug", path: "/go/i/42" } },
          origin: window.location.origin,
          source: parent as unknown as Window,
        })
      );
    });
    expect(screen.getByTestId("path")).toHaveTextContent("/go/i/42");

    // Unsafe paths and untrusted senders are ignored.
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { type: "home-assistant/properties", route: { path: "//evil.example" } },
          origin: window.location.origin,
          source: parent as unknown as Window,
        })
      );
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { type: "home-assistant/properties", route: { path: "/products/1" } },
          origin: "https://evil.example",
          source: parent as unknown as Window,
        })
      );
    });
    expect(screen.getByTestId("path")).toHaveTextContent("/go/i/42");

    unmount();
    expect(parent.postMessage).toHaveBeenCalledWith(
      { type: "home-assistant/unsubscribe-properties" },
      window.location.origin
    );
  });

  it("does nothing when not embedded", () => {
    const parent = installParent();
    render(
      <MemoryRouter initialEntries={["/"]}>
        <Harness active={false} />
      </MemoryRouter>
    );
    expect(parent.postMessage).not.toHaveBeenCalled();
  });
});
