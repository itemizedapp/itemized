import { describe, it, expect, vi, beforeEach } from "vitest";

vi.hoisted(() => {
  const meta = document.createElement("meta");
  meta.setAttribute("name", "itemized-base-path");
  meta.setAttribute("content", "/itemized");
  document.head.appendChild(meta);
});

import { render, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { HelpProvider } from "../HelpContext";
import { LabelPrintingPanel } from "./LabelPrintingPanel";

describe("LabelPrintingPanel preview base path", () => {
  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => "blob:mock-preview");
    URL.revokeObjectURL = vi.fn();
  });

  it("requests the label preview under the deployment prefix", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        calls.push(url);
        if (url === "/itemized/api/printers") {
          return new Response(JSON.stringify({ printers: [] }), { status: 200 });
        }
        if (url === "/itemized/api/label-templates") {
          return new Response(JSON.stringify({ templates: [] }), { status: 200 });
        }
        return new Response(new Blob(["png"]), {
          status: 200,
          headers: { "Content-Type": "image/png" },
        });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <HelpProvider>
          <LabelPrintingPanel onFlash={vi.fn()} onError={vi.fn()} />
        </HelpProvider>
      </QueryClientProvider>
    );

    await waitFor(() => expect(calls).toContain("/itemized/api/label-templates/preview"), {
      timeout: 3000,
    });
  });
});
