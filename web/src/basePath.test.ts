import { describe, expect, it, vi } from "vitest";

type BaseModule = typeof import("./basePath");

async function loadBasePath(base?: string): Promise<BaseModule> {
  document.head.innerHTML =
    base === undefined ? "" : `<meta name="itemized-base-path" content="${base}">`;
  vi.resetModules();
  return import("./basePath");
}

describe("basePath", () => {
  it("defaults to root when the meta tag is missing", async () => {
    const mod = await loadBasePath();
    expect(mod.appBasePath).toBe("/");
    expect(mod.withBase("/api/products")).toBe("/api/products");
    expect(mod.withBase("/")).toBe("/");
    expect(mod.withoutBase("/api/products")).toBe("/api/products");
  });

  it("normalizes static and dynamic prefixes", async () => {
    expect((await loadBasePath("/itemized/")).appBasePath).toBe("/itemized");
    expect((await loadBasePath("/itemized")).appBasePath).toBe("/itemized");
    expect((await loadBasePath("/api/hassio_ingress/token")).appBasePath).toBe(
      "/api/hassio_ingress/token"
    );
    expect((await loadBasePath("itemized")).appBasePath).toBe("/itemized");
    expect((await loadBasePath("//itemized//")).appBasePath).toBe("/itemized");
  });

  it("joins logical paths exactly once under /itemized", async () => {
    const mod = await loadBasePath("/itemized");
    expect(mod.withBase("/api/products")).toBe("/itemized/api/products");
    expect(mod.withBase("/itemized/api/products")).toBe("/itemized/api/products");
    expect(mod.withBase("/itemized")).toBe("/itemized");
    expect(mod.withBase("/itemized/")).toBe("/itemized/");
    expect(mod.withBase("/")).toBe("/itemized/");
    expect(mod.withBase("")).toBe("/itemized/");
    expect(mod.withBase("/itemizedevil/api")).toBe("/itemized/itemizedevil/api");
  });

  it("is idempotent", async () => {
    const mod = await loadBasePath("/itemized");
    const once = mod.withBase("/api/products?status=all");
    expect(mod.withBase(once)).toBe(once);
  });

  it("preserves queries and fragments without duplicating slashes", async () => {
    const mod = await loadBasePath("/itemized");
    expect(mod.withBase("/?status=due_soon")).toBe("/itemized/?status=due_soon");
    expect(mod.withBase("/help/configure/label-printing#section")).toBe(
      "/itemized/help/configure/label-printing#section"
    );
    expect(mod.withBase("/api//products")).toBe("/itemized/api/products");
  });

  it("leaves absolute, blob, and protocol-relative URLs untouched", async () => {
    const mod = await loadBasePath("/itemized");
    for (const value of [
      "http://example.test/a",
      "https://example.test/a",
      "blob:https://example.test/123",
      "//example.test/a",
      "mailto:user@example.test",
    ]) {
      expect(mod.withBase(value)).toBe(value);
    }
  });

  it("strips only a segment-boundary prefix", async () => {
    const mod = await loadBasePath("/itemized");
    expect(mod.withoutBase("/itemized/api/products")).toBe("/api/products");
    expect(mod.withoutBase("/itemized")).toBe("/");
    expect(mod.withoutBase("/itemized/")).toBe("/");
    expect(mod.withoutBase("/itemized?x=1")).toBe("/?x=1");
    expect(mod.withoutBase("/itemizedevil/api")).toBe("/itemizedevil/api");
    expect(mod.withoutBase("/api/products")).toBe("/api/products");
  });

  it("round-trips withBase and withoutBase under dynamic ingress prefixes", async () => {
    const mod = await loadBasePath("/api/hassio_ingress/token");
    expect(mod.withBase("/go/i/42")).toBe("/api/hassio_ingress/token/go/i/42");
    expect(mod.withoutBase("/api/hassio_ingress/token/go/i/42")).toBe("/go/i/42");
    expect(mod.withoutBase("/api/hassio_ingress/tokenish/go/i/42")).toBe(
      "/api/hassio_ingress/tokenish/go/i/42"
    );
  });

  it("rewrites generated Help links and image sources without touching blob URLs", async () => {
    const mod = await loadBasePath("/itemized");
    const html =
      '<a href="/help/configure/label-printing">Label printing</a>' +
      '<img src="/help-assets/scanner.png" alt="Scanner">' +
      '<a href="https://example.test/help/x">External</a>' +
      '<img src="blob:https://example.test/123">' +
      '<a href="//example.test/help/x">Protocol relative</a>';

    expect(mod.withBaseInHTML(html)).toBe(
      '<a href="/itemized/help/configure/label-printing">Label printing</a>' +
        '<img src="/itemized/help-assets/scanner.png" alt="Scanner">' +
        '<a href="https://example.test/help/x">External</a>' +
        '<img src="blob:https://example.test/123">' +
        '<a href="//example.test/help/x">Protocol relative</a>'
    );
  });
});
