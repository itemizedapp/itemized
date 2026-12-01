import { describe, it, expect, vi, beforeEach } from "vitest";

vi.hoisted(() => {
  const meta = document.createElement("meta");
  meta.setAttribute("name", "itemized-base-path");
  meta.setAttribute("content", "/itemized");
  document.head.appendChild(meta);
  window.history.replaceState({}, "", "/itemized/go/i/42");
});

import { render, screen, waitFor } from "@testing-library/react";
import App from "./App";

describe("App router basename", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/itemized/api/auth/status") {
          return new Response(
            JSON.stringify({
              initialized: true,
              oidc_enabled: true,
              oidc_force: false,
              user: null,
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );
  });

  it("matches a deep /itemized route and keeps OIDC next logical", async () => {
    render(<App />);

    const link = await waitFor(() => screen.getByRole("link", { name: /Sign in with OIDC/i }));
    expect(link).toHaveAttribute(
      "href",
      "/itemized/api/auth/oidc/login?next=%2Fgo%2Fi%2F42"
    );
  });
});
