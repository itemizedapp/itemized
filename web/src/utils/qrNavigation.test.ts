import { describe, it, expect } from "vitest";
import type { Item, Location, Product, ScanResolution } from "../api";
import {
  isBareUuid,
  parseItemizedQrTarget,
  qrPathFromScanResolution,
} from "./qrNavigation";

describe("qrNavigation", () => {
  describe("parseItemizedQrTarget", () => {
    it("extracts kind, token, and normalized path from URLs on any hostname or subpath", () => {
      expect(parseItemizedQrTarget("https://my.itemizedapp.com/go/i/42")).toEqual({
        kind: "i",
        token: "42",
        path: "/go/i/42",
      });

      expect(parseItemizedQrTarget("https://example.com/itemized/go/p/12")).toEqual({
        kind: "p",
        token: "12",
        path: "/go/p/12",
      });

      expect(parseItemizedQrTarget("/api/hassio_ingress/tok123/go/l/3")).toEqual({
        kind: "l",
        token: "3",
        path: "/go/l/3",
      });

      expect(parseItemizedQrTarget("  /go/i/42  ")).toEqual({
        kind: "i",
        token: "42",
        path: "/go/i/42",
      });
    });

    it("supports legacy UUID tokens, uppercase segments, and query/hash suffixes", () => {
      const uuid = "AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE";
      expect(parseItemizedQrTarget(`https://itemized.local/GO/I/${uuid}?foo=bar`)).toEqual({
        kind: "i",
        token: uuid,
        path: `/go/i/${uuid}`,
      });

      expect(parseItemizedQrTarget("https://itemized.local/go/p/99#details")).toEqual({
        kind: "p",
        token: "99",
        path: "/go/p/99",
      });

      expect(parseItemizedQrTarget("https://itemized.local/go/l/7/extra")).toEqual({
        kind: "l",
        token: "7",
        path: "/go/l/7",
      });
    });

    it("returns null for invalid paths, unsupported kinds, and plain text", () => {
      expect(parseItemizedQrTarget("")).toBeNull();
      expect(parseItemizedQrTarget("   ")).toBeNull();
      expect(parseItemizedQrTarget("go/i/42")).toBeNull();
      expect(parseItemizedQrTarget("/go/x/1")).toBeNull();
      expect(parseItemizedQrTarget("/go/i/")).toBeNull();
      expect(parseItemizedQrTarget("milk")).toBeNull();
      expect(parseItemizedQrTarget("012345678905")).toBeNull();
      expect(parseItemizedQrTarget("https://example.com/products/42")).toBeNull();
    });
  });

  describe("isBareUuid", () => {
    it("matches canonical UUID strings regardless of case or surrounding whitespace", () => {
      expect(isBareUuid("123e4567-e89b-12d3-a456-426614174000")).toBe(true);
      expect(isBareUuid("  123E4567-E89B-12D3-A456-426614174000\n")).toBe(true);
    });

    it("rejects URLs, partial UUIDs, and regular search queries", () => {
      expect(isBareUuid("")).toBe(false);
      expect(isBareUuid("https://example.com/go/i/123e4567-e89b-12d3-a456-426614174000")).toBe(false);
      expect(isBareUuid("123e4567-e89b-12d3-a456")).toBe(false);
      expect(isBareUuid("123e4567-e89b-12d3-a456-42661417400g")).toBe(false);
      expect(isBareUuid("012345678905")).toBe(false);
      expect(isBareUuid("whole milk")).toBe(false);
    });
  });

  describe("qrPathFromScanResolution", () => {
    const product = { id: 10 } as Product;
    const item = { id: 42, product_id: 10, consumed_on_date: null } as Item;
    const consumedItem = { id: 42, product_id: 10, consumed_on_date: "2026-11-20" } as Item;
    const location = { id: 3 } as Location;

    it("maps item, product, and location resolutions directly to detail pages", () => {
      expect(qrPathFromScanResolution({ kind: "item", item, product })).toBe("/products/10?item=42");
      expect(qrPathFromScanResolution({ kind: "item", item: consumedItem, product })).toBe(
        "/products/10?item=42&notice=item_already_consumed"
      );
      expect(qrPathFromScanResolution({ kind: "product", product, items: [] })).toBe("/products/10");
      expect(qrPathFromScanResolution({ kind: "location", location, items: [] })).toBe("/locations/3");
    });

    it("returns null for barcode and unknown resolutions", () => {
      const barcodeRes: ScanResolution = {
        kind: "barcode",
        barcode: { id: 1, variant_id: 2, barcode: "012345678905", default_quantity: 1 },
        variant_id: 2,
        variant_name: "1 lb",
        product,
        items: [],
      };
      expect(qrPathFromScanResolution(barcodeRes)).toBeNull();
      expect(qrPathFromScanResolution({ kind: "unknown", input: "missing" })).toBeNull();
    });
  });
});
