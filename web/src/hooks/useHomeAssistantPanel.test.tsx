import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { BrowserRouter, MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { ThemeProvider, resolveTheme, useTheme } from "../components/ThemeContext";
import { useHomeAssistantPanel, sanitizeHomeAssistantPath } from "./useHomeAssistantPanel";

function Harness({ active }: { active: boolean }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { resolvedTheme, preference, setPreference, setExternalDark } = useTheme();
  useHomeAssistantPanel(active, setExternalDark);
  return (
    <div>
      <div data-testid="path">{`${location.pathname}${location.search}`}</div>
      <div data-testid="theme">{`${preference}:${resolvedTheme}`}</div>
      <button type="button" onClick={() => setPreference("light")}>
        Force Light
      </button>
      <button type="button" onClick={() => navigate("/pair/82XG-ANSQ")}>
        Submit Code
      </button>
    </div>
  );
}

describe("useHomeAssistantPanel", () => {
  const originalParent = window.parent;

  afterEach(() => {
    Object.defineProperty(window, "parent", { configurable: true, value: originalParent });
    window.history.replaceState(null, "", "/");
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  function installParent() {
    const parent = { postMessage: vi.fn() };
    Object.defineProperty(window, "parent", { configurable: true, value: parent });
    return parent;
  }

  it("sanitizes only single-slash in-app paths", () => {
    expect(sanitizeHomeAssistantPath("/go/i/42")).toBe("/go/i/42");
    expect(sanitizeHomeAssistantPath("/pair/ABCD-1234")).toBe("/pair/ABCD-1234");
    for (const bad of ["//evil.example", "https://evil.example", "/a\\b", "/a\u0000b", "", 42]) {
      expect(sanitizeHomeAssistantPath(bad)).toBeNull();
    }
  });

  it("subscribes, navigates on trusted parent messages (including /pair/:code), and unsubscribes", () => {
    const parent = installParent();
    const { unmount } = render(
      <ThemeProvider>
        <MemoryRouter initialEntries={["/"]}>
          <Harness active />
        </MemoryRouter>
      </ThemeProvider>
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

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { type: "home-assistant/properties", route: { prefix: "/app/slug", path: "/pair/ABCD-1234" } },
          origin: window.location.origin,
          source: parent as unknown as Window,
        })
      );
    });
    expect(screen.getByTestId("path")).toHaveTextContent("/pair/ABCD-1234");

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
          data: { type: "home-assistant/properties", route: { path: "/products/1" }, darkMode: true },
          origin: "https://evil.example",
          source: parent as unknown as Window,
        })
      );
    });
    expect(screen.getByTestId("path")).toHaveTextContent("/pair/ABCD-1234");
    expect(screen.getByTestId("theme")).toHaveTextContent("system:light");

    unmount();
    expect(parent.postMessage).toHaveBeenCalledWith(
      { type: "home-assistant/unsubscribe-properties" },
      window.location.origin
    );
  });

  it("synchronizes system theme from HA darkMode and themes.darkMode while respecting explicit preferences", () => {
    const parent = installParent();
    render(
      <ThemeProvider>
        <MemoryRouter initialEntries={["/"]}>
          <Harness active />
        </MemoryRouter>
      </ThemeProvider>
    );

    expect(screen.getByTestId("theme")).toHaveTextContent("system:light");

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { type: "home-assistant/properties", darkMode: true },
          origin: window.location.origin,
          source: parent as unknown as Window,
        })
      );
    });
    expect(screen.getByTestId("theme")).toHaveTextContent("system:dark");

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { type: "home-assistant/properties", themes: { darkMode: false } },
          origin: window.location.origin,
          source: parent as unknown as Window,
        })
      );
    });
    expect(screen.getByTestId("theme")).toHaveTextContent("system:light");

    // Explicit preference overrides HA dark mode.
    act(() => {
      screen.getByRole("button", { name: "Force Light" }).click();
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { type: "home-assistant/properties", themes: { darkMode: true } },
          origin: window.location.origin,
          source: parent as unknown as Window,
        })
      );
    });
    expect(screen.getByTestId("theme")).toHaveTextContent("light:light");

    // Fallback when externalDark is null follows systemDark.
    expect(resolveTheme("system", true, null)).toBe("dark");
    expect(resolveTheme("system", false, null)).toBe("light");
  });

  it("does nothing when not embedded", () => {
    const parent = installParent();
    render(
      <ThemeProvider>
        <MemoryRouter initialEntries={["/"]}>
          <Harness active={false} />
        </MemoryRouter>
      </ThemeProvider>
    );
    expect(parent.postMessage).not.toHaveBeenCalled();
  });

  it("keeps one subscription across BrowserRouter in-app navigation and ignores repeated or omitted host routes", () => {
    const parent = installParent();
    window.history.replaceState(null, "", "/pair");

    render(
      <ThemeProvider>
        <BrowserRouter>
          <Harness active />
        </BrowserRouter>
      </ThemeProvider>
    );

    expect(parent.postMessage).toHaveBeenCalledTimes(1);
    expect(parent.postMessage).toHaveBeenCalledWith(
      { type: "home-assistant/subscribe-properties" },
      window.location.origin
    );

    const dispatchProps = (data: Record<string, unknown>) => {
      act(() => {
        window.dispatchEvent(
          new MessageEvent("message", {
            data: { type: "home-assistant/properties", ...data },
            origin: window.location.origin,
            source: parent as unknown as Window,
          })
        );
      });
    };

    // Host sends initial route /pair.
    dispatchProps({ route: { path: "/pair" } });
    expect(screen.getByTestId("path")).toHaveTextContent("/pair");

    // In-app navigation under BrowserRouter updates navigate reference, but must NOT re-subscribe.
    act(() => {
      screen.getByRole("button", { name: "Submit Code" }).click();
    });
    expect(screen.getByTestId("path")).toHaveTextContent("/pair/82XG-ANSQ");
    expect(parent.postMessage).toHaveBeenCalledTimes(1);

    // Repeated host route /pair (e.g. alongside theme broadcast) must NOT snap back.
    dispatchProps({ darkMode: true, route: { path: "/pair" } });
    expect(screen.getByTestId("theme")).toHaveTextContent("system:dark");
    expect(screen.getByTestId("path")).toHaveTextContent("/pair/82XG-ANSQ");

    // Omitting route in a later message must NOT clear lastHostRouteRef.
    dispatchProps({ darkMode: false });
    expect(screen.getByTestId("theme")).toHaveTextContent("system:light");
    dispatchProps({ route: { path: "/pair" } });
    expect(screen.getByTestId("path")).toHaveTextContent("/pair/82XG-ANSQ");

    // A genuinely new host deep link still navigates in-app.
    dispatchProps({ route: { path: "/go/i/42" } });
    expect(screen.getByTestId("path")).toHaveTextContent("/go/i/42");

    // Navigate back in-app, then clear host route with "" so a subsequent /pair navigates again.
    act(() => {
      screen.getByRole("button", { name: "Submit Code" }).click();
    });
    expect(screen.getByTestId("path")).toHaveTextContent("/pair/82XG-ANSQ");

    dispatchProps({ route: { path: "" } });
    expect(screen.getByTestId("path")).toHaveTextContent("/pair/82XG-ANSQ");

    dispatchProps({ route: { path: "/pair" } });
    expect(screen.getByTestId("path")).toHaveTextContent("/pair");
  });
});
