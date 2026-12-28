import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QrActionPage } from "./QrActionPage";
import type { Item, Location, Product } from "../api";

const sampleProduct = { id: 10, name: "Milk, Whole" } as Product;
const mergedProduct = { id: 4, name: "Whole Milk" } as Product;
const sampleLocation: Location = {
  id: 3,
  name: "Freezer",
  parent_id: null,
  is_freezer: true,
  hierarchy_name: "Freezer",
};

function makeItem(overrides: Partial<Item> = {}): Item {
  return {
    id: 42,
    product_id: 10,
    product_name: "Milk, Whole",
    variant_id: 1,
    variant_name: "1 Gallon",
    location_id: 2,
    location_name: "Fridge",
    purchased_on_date: "2026-11-20",
    opened_on_date: null,
    due_on_date: "2026-12-01",
    consumed_on_date: null,
    notes: null,
    ...overrides,
  };
}

const LocationEcho: React.FC<{ label: string }> = ({ label }) => {
  const location = useLocation();
  return (
    <div data-testid="redirect-target">
      {label}:{location.pathname}
      {location.search}
    </div>
  );
};

function renderQrRoute(initialEntry: string) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/go/:kind/:id" element={<QrActionPage />} />
          <Route path="/" element={<div>Inventory Home</div>} />
          <Route path="/products/:id" element={<LocationEcho label="product" />} />
          <Route path="/locations/:id" element={<LocationEcho label="location" />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

function jsonResp(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("QrActionPage redirect resolver", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows invalid QR link error state for unrecognized kind without calling API", async () => {
    renderQrRoute("/go/x/123");
    expect(await screen.findByText("Invalid QR link")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Back to Inventory/i })).toHaveAttribute("href", "/");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows not-found states for unknown item, product, and location QR links", async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(jsonResp({ kind: "unknown", input: "missing" }))
    );

    const { unmount: unmountItem } = renderQrRoute("/go/i/999");
    expect(await screen.findByText("Item not found")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Back to Inventory/i })).toHaveAttribute("href", "/");
    unmountItem();

    const { unmount: unmountProd } = renderQrRoute("/go/p/999");
    expect(await screen.findByText("Product not found")).toBeInTheDocument();
    unmountProd();

    renderQrRoute("/go/l/999");
    expect(await screen.findByText("Location not found")).toBeInTheDocument();
  });

  it("shows an error fallback when /api/scan/resolve fails", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResp({ error: "Server unavailable" }, 500)));

    renderQrRoute("/go/i/42");
    expect(await screen.findByText("Item not found")).toBeInTheDocument();
    expect(screen.getByText("Server unavailable")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Back to Inventory/i })).toHaveAttribute("href", "/");
  });

  it("redirects in-stock integer and legacy UUID item QR links to /products/:productId?item=:itemId", async () => {
    const uuid = "11111111-2222-3333-4444-555555555555";
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url === "/api/scan/resolve") {
        const body = JSON.parse(String(init?.body || "{}"));
        if (body.input === "/go/i/42" || body.input === `/go/i/${uuid}`) {
          return Promise.resolve(jsonResp({ kind: "item", item: makeItem(), product: sampleProduct }));
        }
      }
      return Promise.reject(new Error(`unexpected fetch ${url}`));
    });

    const { unmount } = renderQrRoute("/go/i/42");
    expect(await screen.findByTestId("redirect-target")).toHaveTextContent("product:/products/10?item=42");
    unmount();

    renderQrRoute(`/go/i/${uuid}`);
    expect(await screen.findByTestId("redirect-target")).toHaveTextContent("product:/products/10?item=42");
  });

  it("redirects already-consumed item QR links with notice=item_already_consumed", async () => {
    fetchMock.mockResolvedValue(
      jsonResp({
        kind: "item",
        item: makeItem({ consumed_on_date: "2026-11-20" }),
        product: sampleProduct,
      })
    );

    renderQrRoute("/go/i/42");
    expect(await screen.findByTestId("redirect-target")).toHaveTextContent(
      "product:/products/10?item=42&notice=item_already_consumed"
    );
  });

  it("redirects merged product QR links directly to the surviving product page", async () => {
    fetchMock.mockResolvedValue(
      jsonResp({ kind: "product", product: mergedProduct, items: [] })
    );

    renderQrRoute("/go/p/12");
    expect(await screen.findByTestId("redirect-target")).toHaveTextContent("product:/products/4");
  });

  it("redirects location QR links directly to /locations/:locationId", async () => {
    fetchMock.mockResolvedValue(
      jsonResp({ kind: "location", location: sampleLocation, items: [] })
    );

    renderQrRoute("/go/l/3");
    expect(await screen.findByTestId("redirect-target")).toHaveTextContent("location:/locations/3");
  });
});
