import { describe, it, expect, vi, beforeEach } from "vitest";

vi.hoisted(() => {
  const meta = document.createElement("meta");
  meta.setAttribute("name", "itemized-base-path");
  meta.setAttribute("content", "/itemized");
  document.head.appendChild(meta);
});

import { apiFetch, openPDFForPrint } from "./api";

describe("api base-path integration", () => {
  const calls: string[] = [];

  beforeEach(() => {
    calls.length = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        calls.push(String(input));
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      })
    );
    URL.createObjectURL = vi.fn(() => "blob:mock-pdf");
    URL.revokeObjectURL = vi.fn();
  });

  it("prefixes logical API paths exactly once and leaves root-relative paths unchanged", async () => {
    await apiFetch("/api/products");
    await apiFetch("/itemized/api/products");
    await apiFetch("/itemizedevil/api/products");

    expect(calls).toEqual([
      "/itemized/api/products",
      "/itemized/api/products",
      "/itemized/itemizedevil/api/products",
    ]);
  });

  it("prefixes PDF fetches but leaves blob URLs untouched", async () => {
    await openPDFForPrint("/api/labels/item/7/pdf?printer_id=1");
    await openPDFForPrint("blob:https://example.test/123");

    expect(calls).toEqual([
      "/itemized/api/labels/item/7/pdf?printer_id=1",
      "blob:https://example.test/123",
    ]);
  });
});
