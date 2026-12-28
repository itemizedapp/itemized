import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NotificationsCard, sha256Hex } from "./NotificationsCard";

const DEFAULT_PREFS = {
  expiration_enabled: false,
  expiration_digest_time: "08:30",
  expiration_days: [0, 1, 2, 3, 4, 5, 6],
  shopping_list_enabled: false,
  shopping_list_digest_time: "08:30",
  shopping_list_days: [0, 1, 2, 3, 4, 5, 6],
  timezone: "UTC",
};

function renderCard(props: { demoMode?: boolean; onFlash?: (m: string) => void; onError?: (m: string) => void } = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <NotificationsCard
        demoMode={props.demoMode}
        onFlash={props.onFlash || vi.fn()}
        onError={props.onError || vi.fn()}
      />
    </QueryClientProvider>
  );
}

describe("NotificationsCard", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
    Object.defineProperty(navigator, "userAgent", {
      value: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      configurable: true,
    });
  });

  it("shows demo mode notice and disables controls when demoMode is true", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    renderCard({ demoMode: true });

    expect(screen.getByText("Disabled in demo mode")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Enable on This Device/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Send Test Notification/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Save Digest Preferences/i })).toBeDisabled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows HTTPS guidance on insecure origins", () => {
    Object.defineProperty(window, "isSecureContext", { value: false, configurable: true });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/notifications/config") {
          return new Response(JSON.stringify({ enabled: true, vapid_public_key: "pub", timezone: "UTC" }), { status: 200 });
        }
        if (url === "/api/notifications/preferences") {
          return new Response(JSON.stringify(DEFAULT_PREFS), { status: 200 });
        }
        return new Response(JSON.stringify({ targets: [] }), { status: 200 });
      })
    );

    renderCard();

    expect(screen.getByText(/HTTPS is required by browsers/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Enable on This Device/i })).toBeDisabled();
  });

  it("shows iOS Add to Home Screen guidance when in iOS Safari outside standalone mode", () => {
    Object.defineProperty(navigator, "userAgent", {
      value: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1",
      configurable: true,
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ targets: [], ...DEFAULT_PREFS }), { status: 200 }))
    );

    renderCard();

    expect(screen.getByText(/Add to Home Screen/i)).toBeInTheDocument();
  });

  it("renders Monday-Sunday weekday controls and saves independent digest schedules", async () => {
    const onFlash = vi.fn();
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/notifications/config") {
        return new Response(JSON.stringify({ enabled: true, vapid_public_key: "pub", timezone: "America/New_York" }), {
          status: 200,
        });
      }
      if (url === "/api/notifications/preferences" && (!init?.method || init.method === "GET")) {
        return new Response(
          JSON.stringify({
            ...DEFAULT_PREFS,
            timezone: "America/New_York",
          }),
          { status: 200 }
        );
      }
      if (url === "/api/notifications/preferences" && init?.method === "PATCH") {
        return new Response(
          JSON.stringify({
            expiration_enabled: true,
            expiration_digest_time: "08:00",
            expiration_days: [1, 2, 3, 4, 5],
            shopping_list_enabled: true,
            shopping_list_digest_time: "17:30",
            shopping_list_days: [5, 6],
            timezone: "America/New_York",
          }),
          { status: 200 }
        );
      }
      if (url === "/api/notifications/targets") {
        return new Response(
          JSON.stringify({
            targets: [{ id: 1, channel: "web_push", label: "iPhone", created_at: "2026-11-28T00:00:00Z", last_used_at: null, last_error: null }],
          }),
          { status: 200 }
        );
      }
      if (url === "/api/notifications/test" && init?.method === "POST") {
        return new Response(JSON.stringify({ sent: 1, failed: 0, pruned: 0 }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderCard({ onFlash });

    await waitFor(() => {
      expect(screen.getByText("iPhone")).toBeInTheDocument();
      expect(screen.getByText(/Server timezone: America\/New_York/i)).toBeInTheDocument();
    });

    const expDaysGroup = screen.getByRole("group", { name: /Expiring items days/i });
    const expDayButtons = within(expDaysGroup).getAllByRole("button");
    expect(expDayButtons.map((b) => b.getAttribute("aria-label"))).toEqual([
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
      "Sunday",
    ]);

    const shopDaysGroup = screen.getByRole("group", { name: /Shopping list days/i });

    // Enable expiration Mon-Fri at 08:00
    fireEvent.click(screen.getByLabelText(/Expiring & Overdue Items/i));
    fireEvent.click(within(expDaysGroup).getByRole("button", { name: "Saturday" }));
    fireEvent.click(within(expDaysGroup).getByRole("button", { name: "Sunday" }));
    fireEvent.change(screen.getByLabelText(/Expiring items send time/i), { target: { value: "08:00" } });

    // Enable shopping list Fri-Sat at 17:30
    fireEvent.click(screen.getByLabelText(/Shopping List \/ Low Stock/i));
    for (const day of ["Monday", "Tuesday", "Wednesday", "Thursday", "Sunday"]) {
      fireEvent.click(within(shopDaysGroup).getByRole("button", { name: day }));
    }
    fireEvent.change(screen.getByLabelText(/Shopping list send time/i), { target: { value: "17:30" } });

    fireEvent.click(screen.getByRole("button", { name: /Save Digest Preferences/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/notifications/preferences",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({
            expiration_enabled: true,
            expiration_digest_time: "08:00",
            expiration_days: [1, 2, 3, 4, 5],
            shopping_list_enabled: true,
            shopping_list_digest_time: "17:30",
            shopping_list_days: [5, 6],
          }),
        })
      );
      expect(onFlash).toHaveBeenCalledWith("Notification preferences saved.");
    });

    fireEvent.click(screen.getByRole("button", { name: /Send Test Notification/i }));
    await waitFor(() => {
      expect(onFlash).toHaveBeenCalledWith("Test notification sent to 1 device.");
    });
  });

  it("disables digest when unchecking all days and restores days appropriately on re-enable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/notifications/config") {
          return new Response(JSON.stringify({ enabled: true, vapid_public_key: "pub", timezone: "UTC" }), { status: 200 });
        }
        if (url === "/api/notifications/preferences") {
          return new Response(
            JSON.stringify({
              ...DEFAULT_PREFS,
              shopping_list_enabled: true,
              shopping_list_days: [5, 6],
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ targets: [] }), { status: 200 });
      })
    );

    renderCard();

    const shopCheckbox = await screen.findByLabelText(/Shopping List \/ Low Stock/i);
    const shopDaysGroup = screen.getByRole("group", { name: /Shopping list days/i });

    await waitFor(() => {
      expect(shopCheckbox).toBeChecked();
      expect(within(shopDaysGroup).getByRole("button", { name: "Friday" })).toHaveAttribute("aria-pressed", "true");
      expect(within(shopDaysGroup).getByRole("button", { name: "Monday" })).toHaveAttribute("aria-pressed", "false");
    });

    // Disabling via checkbox preserves prior custom days on re-enable.
    fireEvent.click(shopCheckbox);
    expect(shopCheckbox).not.toBeChecked();
    expect(within(shopDaysGroup).getByRole("button", { name: "Friday" })).toHaveAttribute("aria-pressed", "true");
    expect(within(shopDaysGroup).getByRole("button", { name: "Saturday" })).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(shopCheckbox);
    expect(shopCheckbox).toBeChecked();
    expect(within(shopDaysGroup).getByRole("button", { name: "Friday" })).toHaveAttribute("aria-pressed", "true");
    expect(within(shopDaysGroup).getByRole("button", { name: "Saturday" })).toHaveAttribute("aria-pressed", "true");
    expect(within(shopDaysGroup).getByRole("button", { name: "Monday" })).toHaveAttribute("aria-pressed", "false");

    // Unchecking the last remaining days disables the checkbox; re-checking restores all 7 days.
    fireEvent.click(within(shopDaysGroup).getByRole("button", { name: "Friday" }));
    expect(shopCheckbox).toBeChecked();
    fireEvent.click(within(shopDaysGroup).getByRole("button", { name: "Saturday" }));
    expect(shopCheckbox).not.toBeChecked();

    fireEvent.click(shopCheckbox);
    expect(shopCheckbox).toBeChecked();
    for (const btn of within(shopDaysGroup).getAllByRole("button")) {
      expect(btn).toHaveAttribute("aria-pressed", "true");
    }
  });

  it("shows a warning when a digest is enabled with no enrolled devices and hides it otherwise", async () => {
    let targets: Array<Record<string, unknown>> = [];
    let targetsResolved = false;
    let prefsResolved = false;
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "/api/notifications/config") {
        return new Response(JSON.stringify({ enabled: true, vapid_public_key: "pub", timezone: "UTC" }), { status: 200 });
      }
      if (url === "/api/notifications/preferences") {
        prefsResolved = true;
        return new Response(JSON.stringify(DEFAULT_PREFS), { status: 200 });
      }
      if (url === "/api/notifications/targets") {
        targetsResolved = true;
        return new Response(JSON.stringify({ targets }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const { unmount } = renderCard();

    // Targets and preferences resolved empty, both digests off -> no warning.
    await waitFor(() => {
      expect(targetsResolved).toBe(true);
      expect(prefsResolved).toBe(true);
      expect(screen.getByText(/Server timezone: UTC/i)).toBeInTheDocument();
    });
    // Flush state update from useEffect([prefs]).
    await waitFor(() => {
      expect(screen.queryByTestId("no-devices-warning")).not.toBeInTheDocument();
    });

    // Turn on one digest with zero enrolled devices -> warning appears.
    const expCheckbox = screen.getByLabelText(/Expiring & Overdue Items/i);
    fireEvent.click(expCheckbox);
    expect(await screen.findByRole("alert")).toHaveTextContent(/no push notifications will be sent/i);

    // Turn it back off -> warning disappears.
    fireEvent.click(expCheckbox);
    expect(screen.queryByTestId("no-devices-warning")).not.toBeInTheDocument();
    unmount();

    // With an enrolled device -> no warning even when digest is enabled.
    targets = [
      {
        id: 1,
        channel: "web_push",
        label: "Phone",
        created_at: "2026-11-28T00:00:00Z",
        last_used_at: null,
        last_error: null,
      },
    ];
    renderCard();
    await waitFor(() => {
      expect(screen.getByText("Phone")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByLabelText(/Expiring & Overdue Items/i));
    expect(screen.queryByTestId("no-devices-warning")).not.toBeInTheDocument();
  });

  it("hides no-devices warning in demoMode", () => {
    vi.stubGlobal("fetch", vi.fn());
    renderCard({ demoMode: true });
    expect(screen.queryByTestId("no-devices-warning")).not.toBeInTheDocument();
  });

  it("hides Enable on This Device when this device is already enrolled and restores it after removal", async () => {
    const endpoint = "https://web.push.apple.com/sub/this-device";
    const endpointHash = await sha256Hex(endpoint);
    expect(endpointHash).toHaveLength(64);

    Object.defineProperty(window, "PushManager", { value: function PushManager() {}, configurable: true });
    Object.defineProperty(window, "Notification", { value: { permission: "granted", requestPermission: vi.fn() }, configurable: true });
    Object.defineProperty(navigator, "serviceWorker", {
      value: {
        getRegistration: vi.fn(async () => ({
          pushManager: {
            getSubscription: vi.fn(async () => ({ endpoint })),
          },
        })),
      },
      configurable: true,
    });

    let targets = [
      {
        id: 7,
        channel: "web_push",
        label: "iPhone",
        dedupe_key: endpointHash,
        created_at: "2026-11-28T00:00:00Z",
        last_used_at: null,
        last_error: null,
      },
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/notifications/config") {
          return new Response(JSON.stringify({ enabled: true, vapid_public_key: "pub", timezone: "UTC" }), { status: 200 });
        }
        if (url === "/api/notifications/preferences") {
          return new Response(JSON.stringify(DEFAULT_PREFS), { status: 200 });
        }
        if (url === "/api/notifications/targets") {
          return new Response(JSON.stringify({ targets }), { status: 200 });
        }
        if (url === "/api/notifications/targets/7" && init?.method === "DELETE") {
          targets = [];
          return new Response(null, { status: 204 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    renderCard();

    await waitFor(() => {
      expect(screen.getByText("iPhone")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Enable on This Device/i })).not.toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: /Send Test Notification/i })).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: /Remove/i }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Enable on This Device/i })).toBeInTheDocument();
    });
  });

  it("keeps Enable on This Device visible when only another device is enrolled", async () => {
    Object.defineProperty(window, "PushManager", { value: function PushManager() {}, configurable: true });
    Object.defineProperty(window, "Notification", { value: { permission: "granted", requestPermission: vi.fn() }, configurable: true });
    Object.defineProperty(navigator, "serviceWorker", {
      value: {
        getRegistration: vi.fn(async () => ({
          pushManager: {
            getSubscription: vi.fn(async () => ({ endpoint: "https://web.push.apple.com/sub/local-unenrolled" })),
          },
        })),
      },
      configurable: true,
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/notifications/config") {
          return new Response(JSON.stringify({ enabled: true, vapid_public_key: "pub", timezone: "UTC" }), { status: 200 });
        }
        if (url === "/api/notifications/preferences") {
          return new Response(JSON.stringify(DEFAULT_PREFS), { status: 200 });
        }
        if (url === "/api/notifications/targets") {
          return new Response(
            JSON.stringify({
              targets: [
                {
                  id: 9,
                  channel: "web_push",
                  label: "Other Device",
                  dedupe_key: "0".repeat(64),
                  created_at: "2026-11-28T00:00:00Z",
                  last_used_at: null,
                  last_error: null,
                },
              ],
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    renderCard();

    await waitFor(() => {
      expect(screen.getByText("Other Device")).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: /Enable on This Device/i })).toBeInTheDocument();
  });
});
