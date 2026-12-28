import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { OAuthClientsPanel } from "./OAuthClientsPanel";

function renderPanel(admin = false) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <OAuthClientsPanel admin={admin} onFlash={vi.fn()} onError={vi.fn()} />
    </QueryClientProvider>
  );
}

describe("OAuthClientsPanel", () => {
  it("offers redirect presets and reveals the created secret once", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/oauth/clients" && init?.method === "POST") {
        return new Response(JSON.stringify({
          client: { id: "ito_client_123", user_id: 1, name: "Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"], created_at: "2026-01-01T00:00:00Z" },
          secret: "ito_secret_once",
        }), { status: 201 });
      }
      return new Response(JSON.stringify({ clients: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: "claude.ai" }));
    expect(screen.getByLabelText("OAuth redirect URIs")).toHaveValue("https://claude.ai/api/mcp/auth_callback");
    fireEvent.click(screen.getByRole("button", { name: "Home Assistant" }));
    expect(screen.getByLabelText("OAuth redirect URIs")).toHaveValue("https://my.home-assistant.io/redirect/oauth");
    fireEvent.change(screen.getByLabelText("Claude Code callback port"), { target: { value: "4444" } });
    fireEvent.click(screen.getByRole("button", { name: "Claude Code" }));
    expect(screen.getByLabelText("OAuth redirect URIs")).toHaveValue("http://localhost:4444/callback");

    fireEvent.change(screen.getByLabelText("OAuth client name"), { target: { value: "Claude" } });
    fireEvent.click(screen.getByRole("button", { name: "claude.ai" }));
    fireEvent.click(screen.getByRole("button", { name: "Create client" }));
    await waitFor(() => expect(screen.getByDisplayValue("ito_secret_once")).toBeInTheDocument());
    expect(screen.getByTestId("oauth-client-secret")).toBeInTheDocument();
    expect(screen.getByDisplayValue("ito_client_123")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("/api/oauth/clients", expect.objectContaining({ method: "POST" }));
  });

  it("shows all users' clients to an admin without a create form", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ clients: [{
      id: "ito_client_123", user_id: 2, name: "Member client", user_email: "member@example.com", redirect_uris: [], created_at: "2026-01-01T00:00:00Z",
    }] }), { status: 200 })));
    renderPanel(true);
    await waitFor(() => expect(screen.getByText("member@example.com")).toBeInTheDocument());
    expect(screen.getByTestId("admin-oauth-clients")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create client" })).not.toBeInTheDocument();
  });
});
