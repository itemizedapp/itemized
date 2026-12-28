import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AppRoutes } from "./App";
import { HelpProvider } from "./components/HelpContext";
import { AuthStatus } from "./api";

const LocationEcho = () => {
  const loc = useLocation();
  return <div data-testid="current-path">{loc.pathname}</div>;
};

const testUser = {
  id: 1,
  email: "alice@example.com",
  role: "member" as const,
  oidc_issuer: "https://idp.example.com",
  oidc_subject: "sub-123",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

describe("AppRoutes logout behavior", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("clears non-auth queries, resets route to /, and immediately shows the login screen on logout", async () => {
    let loggedIn = true;
    const logoutCalls: string[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === "/api/auth/status") {
          const body: AuthStatus = {
            initialized: true,
            oidc_enabled: true,
            oidc_force: false,
            user: loggedIn ? testUser : null,
          };
          return new Response(JSON.stringify(body), { status: 200 });
        }
        if (url === "/api/auth/logout" && init?.method === "POST") {
          logoutCalls.push(url);
          loggedIn = false;
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations: [] }), { status: 200 });
        }
        if (url === "/api/categories") {
          return new Response(JSON.stringify({ categories: [] }), { status: 200 });
        }
        return new Response(JSON.stringify({ status_counts: {}, products: [] }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/settings"]}>
          <HelpProvider>
            <LocationEcho />
            <AppRoutes />
          </HelpProvider>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const logoutBtn = await waitFor(() => screen.getByRole("button", { name: "Logout" }));
    expect(screen.getByTestId("current-path").textContent).toBe("/settings");

    // Ensure non-auth queries have been populated in the cache before logout.
    await waitFor(() => {
      expect(qc.getQueryData(["locations"])).toBeDefined();
    });

    fireEvent.click(logoutBtn);

    await waitFor(() => {
      expect(screen.getByRole("link", { name: /Sign in with OIDC/i })).toBeInTheDocument();
      expect(screen.getByTestId("current-path").textContent).toBe("/");
    });

    expect(logoutCalls).toEqual(["/api/auth/logout"]);
    expect(screen.getByLabelText(/Email address/i)).toBeInTheDocument();
    expect(qc.getQueryData(["locations"])).toBeUndefined();
    expect(qc.getQueryData(["categories"])).toBeUndefined();
  });

  it("immediately transitions to Force OIDC redirect on logout when oidc_force is active", async () => {
    let loggedIn = true;
    const redirect = vi.fn();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === "/api/auth/status") {
          const body: AuthStatus = {
            initialized: true,
            oidc_enabled: true,
            oidc_force: true,
            user: loggedIn ? testUser : null,
          };
          return new Response(JSON.stringify(body), { status: 200 });
        }
        if (url === "/api/auth/logout" && init?.method === "POST") {
          loggedIn = false;
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations: [] }), { status: 200 });
        }
        if (url === "/api/categories") {
          return new Response(JSON.stringify({ categories: [] }), { status: 200 });
        }
        return new Response(JSON.stringify({ status_counts: {}, products: [] }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/settings"]}>
          <HelpProvider>
            <LocationEcho />
            <AppRoutes onOidcRedirect={redirect} />
          </HelpProvider>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const logoutBtn = await waitFor(() => screen.getByRole("button", { name: "Logout" }));
    fireEvent.click(logoutBtn);

    await waitFor(() => {
      expect(redirect).toHaveBeenCalledWith("/api/auth/oidc/login");
      expect(screen.getByTestId("current-path").textContent).toBe("/");
    });

    expect(screen.getByText(/Redirecting to your identity provider/i)).toBeInTheDocument();
  });

  it("returns from local login to OAuth consent with the original query", async () => {
    let loggedIn = false;
    const search = "?client_id=ito_client_123&state=a%20b&code_challenge=abc";
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/auth/status") {
        return new Response(JSON.stringify({
          initialized: true, oidc_enabled: false, oidc_force: false, user: loggedIn ? testUser : null,
        }), { status: 200 });
      }
      if (url === "/api/auth/login" && init?.method === "POST") {
        loggedIn = true;
        return new Response(JSON.stringify({ user: testUser }), { status: 200 });
      }
      if (url === `/api/oauth/consent${search}`) {
        return new Response(JSON.stringify({
          client_name: "Claude", redirect_host: "client.example.com", user_email: testUser.email, loopback: false,
        }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[`/oauth/consent${search}`]}>
          <HelpProvider><AppRoutes /></HelpProvider>
        </MemoryRouter>
      </QueryClientProvider>
    );

    fireEvent.change(await screen.findByLabelText(/Email address/i), { target: { value: testUser.email } });
    fireEvent.change(screen.getByLabelText(/Password/i), { target: { value: "password123" } });
    fireEvent.click(screen.getByRole("button", { name: /Sign In/i }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Authorize MCP access" })).toBeInTheDocument());
    await waitFor(() => expect(screen.getByText("Claude")).toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledWith(`/api/oauth/consent${search}`, expect.any(Object));
  });

  it("redirects legacy /shopping/:id routes to /shopping with title Shopping", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/auth/status") {
          const body: AuthStatus = {
            initialized: true,
            oidc_enabled: false,
            oidc_force: false,
            user: testUser,
          };
          return new Response(JSON.stringify(body), { status: 200 });
        }
        if (url === "/api/shopping") {
          return new Response(
            JSON.stringify({
              shopping: {
                store_layout: null,
                groups: [],
                dismissed_items: [],
                cart_items: [],
                put_away_items: [],
                counts: { to_buy: 0, in_cart: 0, needs_details: 0, put_away: 0 },
              },
            }),
            { status: 200 }
          );
        }
        if (url === "/api/store-layouts") return new Response(JSON.stringify({ store_layouts: [] }), { status: 200 });
        if (url === "/api/locations") return new Response(JSON.stringify({ locations: [] }), { status: 200 });
        if (url === "/api/categories") return new Response(JSON.stringify({ categories: [] }), { status: 200 });
        return new Response(JSON.stringify({ status_counts: {}, products: [] }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/shopping/42"]}>
          <HelpProvider>
            <LocationEcho />
            <AppRoutes />
          </HelpProvider>
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId("current-path").textContent).toBe("/shopping");
    });
    expect(screen.getByRole("heading", { name: "Shopping" })).toBeInTheDocument();
  });
});
