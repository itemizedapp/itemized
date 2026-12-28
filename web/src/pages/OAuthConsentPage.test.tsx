import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { OAuthConsentPage } from "./OAuthConsentPage";

describe("OAuthConsentPage", () => {
  it("shows client details and preserves the complete query on approve and deny", async () => {
    const search = "?client_id=ito_client_123&redirect_uri=https%3A%2F%2Fclient.example.com%2Fcallback&state=a%20b&code_challenge=abc";
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      client_name: "Claude", redirect_host: "localhost:4444", user_email: "alice@example.com", loopback: true,
    }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[`/oauth/consent${search}`]}>
          <OAuthConsentPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => expect(screen.getByText("Claude")).toBeInTheDocument());
    expect(screen.getByText("localhost:4444")).toBeInTheDocument();
    expect(screen.getByText("alice@example.com")).toBeInTheDocument();
    expect(screen.getByText(/loopback redirect/i)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(`/api/oauth/consent${search}`, expect.any(Object));
    const forms = container.querySelectorAll("form");
    expect(forms).toHaveLength(2);
    expect(forms[0].getAttribute("action")).toBe(`/oauth/deny${search}`);
    expect(forms[1].getAttribute("action")).toBe(`/oauth/approve${search}`);
    expect(forms[0].getAttribute("method")).toBe("POST");
    expect(forms[1].getAttribute("method")).toBe("POST");
  });
});
