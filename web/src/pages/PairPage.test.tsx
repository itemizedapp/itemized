import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PairPage } from "./PairPage";
import { AppRoutes } from "../App";
import { HelpProvider } from "../components/HelpContext";
import { ThemeProvider } from "../components/ThemeContext";
import { User } from "../api";

const USER: User = {
  id: 1,
  email: "alice@example.com",
  display_name: "Alice",
  role: "admin",
  created_at: "2026-12-05T00:00:00Z",
  updated_at: "2026-12-05T00:00:00Z",
};

function renderPair(initialEntry: string, demoMode = false) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/pair" element={<PairPage user={USER} demoMode={demoMode} />} />
          <Route path="/pair/:code" element={<PairPage user={USER} demoMode={demoMode} />} />
          <Route path="/" element={<div>Inventory Home</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe("PairPage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("displays pairing metadata and approves connection", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/auth/pairing/ABCD-1234" && (!init?.method || init.method === "GET")) {
        return new Response(
          JSON.stringify({
            user_code: "ABCD-1234",
            client_name: "Home Assistant",
            status: "pending",
            expires_at: "2026-12-05T20:00:00Z",
          }),
          { status: 200 }
        );
      }
      if (url === "/api/auth/pairing/ABCD-1234/approve" && init?.method === "POST") {
        return new Response(JSON.stringify({ user_code: "ABCD-1234", status: "approved" }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: "unexpected" }), { status: 500 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderPair("/pair/ABCD-1234");

    expect(await screen.findByTestId("pairing-user-code")).toHaveTextContent("ABCD-1234");
    expect(screen.getByText(/Home Assistant/)).toBeInTheDocument();
    expect(screen.getByText(/Alice/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Approve" }));

    expect(await screen.findByText(/Connection approved/i)).toBeInTheDocument();
    expect(screen.getByText(/Return to your client/i)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/auth/pairing/ABCD-1234/approve",
      expect.objectContaining({ method: "POST" })
    );
  });

  it("denies pairing request cleanly", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/auth/pairing/WXYZ-5678") {
        return new Response(
          JSON.stringify({
            user_code: "WXYZ-5678",
            client_name: "Home Assistant",
            status: "pending",
            expires_at: "2026-12-05T20:00:00Z",
          }),
          { status: 200 }
        );
      }
      if (url === "/api/auth/pairing/WXYZ-5678/deny" && init?.method === "POST") {
        return new Response(JSON.stringify({ user_code: "WXYZ-5678", status: "denied" }), { status: 200 });
      }
      return new Response("{}", { status: 500 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderPair("/pair/WXYZ-5678");
    expect(await screen.findByTestId("pairing-user-code")).toHaveTextContent("WXYZ-5678");
    fireEvent.click(screen.getByRole("button", { name: "Deny" }));

    expect(await screen.findByText(/Pairing request denied/i)).toBeInTheDocument();
    expect(screen.getByText(/No token was issued/i)).toBeInTheDocument();
  });

  it("handles missing/expired pairing codes and manual /pair entry", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "/api/auth/pairing/DEAD-BEEF") {
        return new Response(JSON.stringify({ error: "pairing request not found or expired" }), { status: 404 });
      }
      if (url === "/api/auth/pairing/GOOD-CODE") {
        return new Response(
          JSON.stringify({
            user_code: "GOOD-CODE",
            client_name: "CLI",
            status: "pending",
            expires_at: "2026-12-05T20:00:00Z",
          }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderPair("/pair/DEAD-BEEF");
    expect(await screen.findByText(/Pairing code not found or expired/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: /enter another code/i }));
    const input = await screen.findByLabelText(/Pairing code/i);
    fireEvent.change(input, { target: { value: "good-code" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    expect(await screen.findByTestId("pairing-user-code")).toHaveTextContent("GOOD-CODE");
  });

  it("preserves /pair/:code across local-mode sign-in", async () => {
    let signedIn = false;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/auth/status") {
        return new Response(
          JSON.stringify({
            initialized: true,
            auth_mode: "local",
            oidc_enabled: false,
            oidc_force: false,
            pairing_enabled: true,
            user: signedIn ? USER : null,
          }),
          { status: 200 }
        );
      }
      if (url === "/api/auth/login" && init?.method === "POST") {
        signedIn = true;
        return new Response(JSON.stringify({ user: USER }), { status: 200 });
      }
      if (url === "/api/auth/pairing/ABCD-1234") {
        return new Response(
          JSON.stringify({
            user_code: "ABCD-1234",
            client_name: "Home Assistant",
            status: "pending",
            expires_at: "2026-12-05T20:00:00Z",
          }),
          { status: 200 }
        );
      }
      if (url === "/api/locations") return new Response(JSON.stringify({ locations: [] }), { status: 200 });
      if (url === "/api/categories") return new Response(JSON.stringify({ categories: [] }), { status: 200 });
      return new Response(JSON.stringify({ status_counts: {} }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ThemeProvider>
          <MemoryRouter initialEntries={["/pair/ABCD-1234"]}>
            <HelpProvider>
              <AppRoutes />
            </HelpProvider>
          </MemoryRouter>
        </ThemeProvider>
      </QueryClientProvider>
    );

    const emailInput = await screen.findByLabelText(/Email address/i);
    const passwordInput = screen.getByLabelText(/Password/i);
    fireEvent.change(emailInput, { target: { value: "alice@example.com" } });
    fireEvent.change(passwordInput, { target: { value: "secret1234" } });
    fireEvent.click(screen.getByRole("button", { name: /Sign in/i }));

    await waitFor(() => {
      expect(screen.getByTestId("pairing-user-code")).toHaveTextContent("ABCD-1234");
    });
  });

  it("resets decision state across sequential pairing codes", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/auth/pairing/CODE-1111") {
        return new Response(
          JSON.stringify({
            user_code: "CODE-1111",
            client_name: "Home Assistant",
            status: "pending",
            expires_at: "2026-12-05T20:00:00Z",
          }),
          { status: 200 }
        );
      }
      if (url === "/api/auth/pairing/CODE-1111/deny" && init?.method === "POST") {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url === "/api/auth/pairing/CODE-2222") {
        return new Response(
          JSON.stringify({
            user_code: "CODE-2222",
            client_name: "CLI",
            status: "pending",
            expires_at: "2026-12-05T20:00:00Z",
          }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    function PairNavButton() {
      const navigate = useNavigate();
      return (
        <button type="button" onClick={() => navigate("/pair")}>
          Navigate to /pair
        </button>
      );
    }

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/pair/CODE-1111"]}>
          <PairNavButton />
          <Routes>
            <Route path="/pair" element={<PairPage user={USER} />} />
            <Route path="/pair/:code" element={<PairPage user={USER} />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(await screen.findByTestId("pairing-user-code")).toHaveTextContent("CODE-1111");

    fireEvent.click(screen.getByRole("button", { name: "Deny" }));
    expect(await screen.findByText(/Pairing request denied/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Navigate to /pair" }));
    const input = await screen.findByLabelText(/Pairing code/i);
    fireEvent.change(input, { target: { value: "code-2222" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    expect(await screen.findByTestId("pairing-user-code")).toHaveTextContent("CODE-2222");
    expect(screen.queryByText(/Pairing request denied/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Approve" })).toBeInTheDocument();
  });

  it("shows invalid code feedback after manual code entry", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 404 }));
    vi.stubGlobal("fetch", fetchMock);

    renderPair("/pair");
    const input = await screen.findByLabelText(/Pairing code/i);
    fireEvent.change(input, { target: { value: "BAD-CODE" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    expect(await screen.findByText(/Pairing code not found or expired/i)).toBeInTheDocument();
  });
});
