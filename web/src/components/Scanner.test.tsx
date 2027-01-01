import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, act, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const { prepareZXingModuleMock, readBarcodesMock } = vi.hoisted(() => ({
  prepareZXingModuleMock: vi.fn(),
  readBarcodesMock: vi.fn(),
}));

vi.mock("zxing-wasm/reader", () => ({
  prepareZXingModule: prepareZXingModuleMock,
  readBarcodes: readBarcodesMock,
}));

vi.mock("zxing-wasm/reader/zxing_reader.wasm?url", () => ({
  default: "/assets/zxing_reader-test.wasm",
}));

import { BarcodeScanner } from "./BarcodeScanner";
import { BarcodeScanModal } from "./BarcodeScanModal";
import { SCAN_MODE_STORAGE_KEY, ScannerDrawer } from "./ScannerDrawer";
import { SCANNER_CAMERA_DEFAULT_STORAGE_KEY } from "../utils/scannerPreferences";

describe("BarcodeScanner and ScannerDrawer", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    prepareZXingModuleMock.mockReset();
    prepareZXingModuleMock.mockResolvedValue({});
    readBarcodesMock.mockReset();
    readBarcodesMock.mockResolvedValue([]);
  });

  it("uses the simplified default placeholder and supports custom placeholder overrides", () => {
    const { rerender } = render(<BarcodeScanner onScan={vi.fn()} />);

    const input = screen.getByLabelText("Barcode or search input");
    expect(input).toHaveAttribute("placeholder", "Scan barcode or type to search...");

    rerender(<BarcodeScanner onScan={vi.fn()} placeholder="Scan or enter barcode..." />);
    expect(input).toHaveAttribute("placeholder", "Scan or enter barcode...");
  });

  it("emits scanned value from manual/HID input and debounces duplicates", () => {
    const onScan = vi.fn();
    render(<BarcodeScanner onScan={onScan} />);

    const input = screen.getByLabelText("Barcode or search input");
    fireEvent.change(input, { target: { value: "https://my.itemizedapp.com/go/i/42" } });
    fireEvent.submit(input.closest("form")!);

    expect(onScan).toHaveBeenCalledTimes(1);
    expect(onScan).toHaveBeenCalledWith("https://my.itemizedapp.com/go/i/42");
  });

  it("supports a controlled cameraEnabled prop while keeping the uncontrolled fallback", () => {
    const onCameraEnabledChange = vi.fn();
    const { rerender, unmount } = render(
      <BarcodeScanner
        onScan={vi.fn()}
        defaultCameraEnabled={false}
        cameraEnabled={true}
        onCameraEnabledChange={onCameraEnabledChange}
      />
    );

    // autoFocus stays tied to defaultCameraEnabled, not the live controlled value.
    expect(screen.getByLabelText("Barcode or search input")).toHaveFocus();
    expect(screen.getByRole("button", { name: "Stop camera" })).toBeInTheDocument();

    // Controlled clicks only notify the parent; the prop drives the viewfinder.
    fireEvent.click(screen.getByRole("button", { name: "Stop camera" }));
    expect(onCameraEnabledChange).toHaveBeenLastCalledWith(false);
    expect(screen.getByRole("button", { name: "Stop camera" })).toBeInTheDocument();

    rerender(
      <BarcodeScanner
        onScan={vi.fn()}
        defaultCameraEnabled={false}
        cameraEnabled={false}
        onCameraEnabledChange={onCameraEnabledChange}
      />
    );
    expect(screen.getByRole("button", { name: "Start camera" })).toBeInTheDocument();

    // Uncontrolled callers still toggle their own internal state on mount.
    unmount();
    render(<BarcodeScanner onScan={vi.fn()} defaultCameraEnabled={true} />);
    expect(screen.getByRole("button", { name: "Stop camera" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Stop camera" }));
    expect(screen.getByRole("button", { name: "Start camera" })).toBeInTheDocument();
  });

  it("switches modes without unmounting scanner and runs Consume + Undo toast", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/scan/resolve") {
        return new Response(
          JSON.stringify({
            kind: "item",
            item: { id: 10, product_id: 1, product_name: "Milk, Whole", consumed_on_date: null },
            product: { id: 1, name: "Milk, Whole" },
          }),
          { status: 200 }
        );
      }
      if (url === "/api/items/10/consume") {
        return new Response(
          JSON.stringify({
            item: { id: 10, product_id: 1, product_name: "Milk, Whole", consumed_on_date: "2026-11-21" },
            previous: { id: 10, product_id: 1, product_name: "Milk, Whole", consumed_on_date: null },
          }),
          { status: 200 }
        );
      }
      if (url === "/api/items/10" && init?.method === "PATCH") {
        return new Response(JSON.stringify({ item: { id: 10, consumed_on_date: null } }), { status: 200 });
      }
      return new Response("{}", { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          onClose={() => {}}
          categories={[{ id: 1, name: "Dairy", parent_id: null, hierarchy_name: "Dairy" }]}
          locations={[{ id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" }]}
        />
      </QueryClientProvider>
    );

    // Switch mode to Consume
    fireEvent.click(screen.getByRole("button", { name: "Consume" }));

    const input = screen.getByLabelText("Barcode or search input");
    fireEvent.change(input, { target: { value: "https://my.itemizedapp.com/go/i/10" } });
    fireEvent.submit(input.closest("form")!);

    // Verify Undo toast appears and clicking Undo issues PATCH
    await waitFor(() => expect(screen.getByText(/Consumed Milk, Whole/)).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /Undo/i }));
    await waitFor(() => expect(screen.getByText("Action undone.")).toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/items/10",
      expect.objectContaining({ method: "PATCH" })
    );
  });

  it("marks scanned items spoiled with the Consume disposition toggle and resets to Used on reopen", async () => {
    const consumeBodies: unknown[] = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/scan/resolve") {
        return new Response(
          JSON.stringify({
            kind: "item",
            item: { id: 10, product_id: 1, product_name: "Milk, Whole", consumed_on_date: null },
            product: { id: 1, name: "Milk, Whole" },
          }),
          { status: 200 }
        );
      }
      if (url === "/api/items/10/consume") {
        consumeBodies.push(init?.body ? JSON.parse(String(init.body)) : null);
        return new Response(
          JSON.stringify({
            item: { id: 10, product_id: 1, product_name: "Milk, Whole", consumed_on_date: "2026-11-21", consumed_reason: "spoiled" },
            previous: { id: 10, product_id: 1, product_name: "Milk, Whole", consumed_on_date: null },
          }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient();
    const renderDrawer = (open: boolean) => (
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={open}
          initialMode="consume"
          onClose={() => {}}
          categories={[{ id: 1, name: "Dairy", parent_id: null, hierarchy_name: "Dairy" }]}
          locations={[{ id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" }]}
        />
      </QueryClientProvider>
    );
    const { rerender } = render(renderDrawer(true));

    fireEvent.click(screen.getByRole("radio", { name: "Spoiled" }));
    expect(screen.getByRole("radio", { name: "Spoiled" })).toHaveAttribute("aria-checked", "true");

    const input = screen.getByLabelText("Barcode or search input");
    fireEvent.change(input, { target: { value: "https://my.itemizedapp.com/go/i/10" } });
    fireEvent.submit(input.closest("form")!);

    await waitFor(() => expect(screen.getByText(/Marked spoiled Milk, Whole/)).toBeInTheDocument());
    expect(consumeBodies).toEqual([{ reason: "spoiled" }]);

    // Closing and reopening the scanner resets the transient disposition.
    rerender(renderDrawer(false));
    rerender(renderDrawer(true));
    expect(screen.getByRole("radio", { name: "Used" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "Spoiled" })).toHaveAttribute("aria-checked", "false");
  });

  it("pairs barcode and pack quantity on the same row in Purchase and captures scan into targeted field", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "/api/scan/resolve") {
        return new Response(JSON.stringify({ kind: "unknown", barcode: "049000028904" }), { status: 200 });
      }
      if (url === "/api/upc/lookup") {
        return new Response(JSON.stringify({ found: false }), { status: 200 });
      }
      return new Response(JSON.stringify({ products: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          onClose={() => {}}
          categories={[{ id: 1, name: "Beverages", parent_id: null, hierarchy_name: "Beverages" }]}
          locations={[{ id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" }]}
        />
      </QueryClientProvider>
    );

    // Trigger unknown barcode scan in Purchase to open Confirm & Add + Variant & Barcode Details
    const mainInput = screen.getByLabelText("Barcode or search input");
    fireEvent.change(mainInput, { target: { value: "049000028904" } });
    fireEvent.submit(mainInput.closest("form")!);

    await waitFor(() => expect(screen.getByTestId("primary-barcode-row")).toBeInTheDocument());
    expect(screen.getByTestId("second-barcode-row")).toBeInTheDocument();

    // Arm scan-to-fill on second barcode and scan a new code -> fills second barcode without calling /api/scan/resolve again
    const callsBefore = fetchMock.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Scan second barcode" }));
    fireEvent.change(mainInput, { target: { value: "049000099999" } });
    fireEvent.submit(mainInput.closest("form")!);

    const secondInput = screen.getByLabelText("Second barcode") as HTMLInputElement;
    expect(secondInput.value).toBe("049000099999");
    expect(fetchMock.mock.calls.length).toBe(callsBefore);
  });

  it("shows OpenFoodFacts and LLM classification loading indicators, pre-fills variant name and measurements, and submits them", async () => {
    let resolveUpc!: (resp: Response) => void;
    let resolveClassify!: (resp: Response) => void;
    let purchaseBody: Record<string, unknown> | null = null;

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/scan/resolve") {
        return new Response(JSON.stringify({ kind: "unknown", barcode: "012000001291" }), { status: 200 });
      }
      if (url === "/api/upc/lookup") {
        return new Promise<Response>((resolve) => {
          resolveUpc = resolve;
        });
      }
      if (url === "/api/upc/classify") {
        return new Promise<Response>((resolve) => {
          resolveClassify = resolve;
        });
      }
      if (url === "/api/workflows/purchase") {
        purchaseBody = JSON.parse(String(init?.body || "{}"));
        return new Response(
          JSON.stringify({ product: { id: 9, name: "Soda, Cola" }, items: [{ id: 1 }] }),
          { status: 201 }
        );
      }
      return new Response(JSON.stringify({ products: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          onClose={() => {}}
          categories={[{ id: 1, name: "Beverages", parent_id: null, hierarchy_name: "Beverages" }]}
          locations={[{ id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" }]}
        />
      </QueryClientProvider>
    );

    const mainInput = screen.getByLabelText("Barcode or search input");
    fireEvent.change(mainInput, { target: { value: "012000001291" } });
    fireEvent.submit(mainInput.closest("form")!);

    // Phase 1: OpenFoodFacts loading indicator appears
    await waitFor(() =>
      expect(screen.getByText("Looking up barcode in Open Facts...")).toBeInTheDocument()
    );

    // Resolve OpenFoodFacts -> banner + Variant name pre-fill + Phase 2 LLM indicator
    resolveUpc(
      new Response(
        JSON.stringify({ found: true, result: { title: "Pepsi Cola", measurement: "67.63 fl oz" } }),
        { status: 200 }
      )
    );

    await waitFor(() =>
      expect(screen.getByText("OpenFoodFacts: Pepsi Cola (67.63 fl oz)")).toBeInTheDocument()
    );
    expect(screen.getByText("Classifying product...")).toBeInTheDocument();
    expect((screen.getByLabelText("Variant name") as HTMLInputElement).value).toBe("Pepsi Cola");

    // Resolve LLM classifier -> indicator clears, measurements pre-populated
    resolveClassify(
      new Response(
        JSON.stringify({
          enabled: true,
          classification: {
            product_name: "Soda, Cola",
            product_value: 67.63,
            product_unit_type: "volume",
            product_unit: "fl_oz",
            category_id: 1,
          },
        }),
        { status: 200 }
      )
    );

    await waitFor(() => expect(screen.queryByText("Classifying product...")).not.toBeInTheDocument());
    expect(screen.getAllByText("67.63 fl_oz").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole("button", { name: "New product category" })).toHaveTextContent("Beverages");
    expect(screen.getByRole("button", { name: "Purchase location" })).toHaveTextContent("Select location");
    expect(screen.getByRole("button", { name: /Confirm & Add/i })).toBeDisabled();

    // Select a location before submitting
    fireEvent.click(screen.getByRole("button", { name: "Purchase location" }));
    fireEvent.click(screen.getByRole("button", { name: "Fridge" }));
    expect(screen.getByRole("button", { name: /Confirm & Add/i })).not.toBeDisabled();

    // Submit form and verify product + variant measurements are sent
    fireEvent.click(screen.getByRole("button", { name: /Confirm & Add/i }));
    await waitFor(() => expect(purchaseBody).not.toBeNull());
    expect(purchaseBody).toMatchObject({
      variant_name: "Pepsi Cola",
      variant_volume_value: 67.63,
      variant_volume_unit: "fl_oz",
      new_product: {
        name: "Soda, Cola",
        volume_value: 67.63,
        volume_unit: "fl_oz",
      },
    });
  });

  it("auto-starts camera by default on mobile devices and keeps it hidden by default on desktop", () => {
    const qc = new QueryClient();

    // Mobile viewport -> camera enabled by default
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("max-width: 767px"),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));

    const { unmount } = render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          onClose={() => {}}
          categories={[]}
          locations={[]}
        />
      </QueryClientProvider>
    );
    expect(screen.getByRole("button", { name: "Stop camera" })).toBeInTheDocument();
    unmount();

    // Desktop viewport -> camera hidden by default
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));

    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          onClose={() => {}}
          categories={[]}
          locations={[]}
        />
      </QueryClientProvider>
    );
    expect(screen.getByRole("button", { name: "Start camera" })).toBeInTheDocument();
  });

  it("pauses the Purchase camera on a known scan and resumes after submission", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("max-width: 767px"),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/scan/resolve") {
        return new Response(
          JSON.stringify({
            kind: "barcode",
            variant_id: 10,
            variant_name: "11 oz Bag",
            barcode: { id: 1, variant_id: 10, barcode: "028400156363", default_quantity: 1 },
            product: {
              id: 3,
              name: "Tortilla Chips, Nacho Cheese",
              default_location_id: 1,
              label_print_mode: "none",
              use_average_for_due_date: true,
              default_due_days: null,
              calculated_due_days: null,
            },
          }),
          { status: 200 }
        );
      }
      if (url === "/api/workflows/purchase" && init?.method === "POST") {
        return new Response(JSON.stringify({ items: [{ id: 99 }], print_warnings: [] }), { status: 201 });
      }
      return new Response(JSON.stringify({ products: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          onClose={() => {}}
          categories={[]}
          locations={[{ id: 1, name: "Pantry", parent_id: null, is_freezer: false, hierarchy_name: "Pantry" }]}
        />
      </QueryClientProvider>
    );

    expect(screen.getByRole("button", { name: "Stop camera" })).toBeInTheDocument();

    const input = screen.getByLabelText("Barcode or search input");
    fireEvent.change(input, { target: { value: "028400156363" } });
    fireEvent.submit(input.closest("form")!);

    await screen.findByText(/Confirm & Add:/);
    expect(screen.getByRole("button", { name: "Start camera" })).toBeInTheDocument();

    // Validation/submit stays paused until the POST succeeds.
    fireEvent.click(screen.getByRole("button", { name: /Confirm & Add/i }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/workflows/purchase",
        expect.objectContaining({ method: "POST" })
      )
    );
    await waitFor(() => expect(screen.getByRole("button", { name: "Stop camera" })).toBeInTheDocument());
  });

  it("pauses the Purchase camera before unknown retail barcode lookup", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("max-width: 767px"),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));

    const fetchMock = vi.fn(async (url: string) => {
      if (url === "/api/scan/resolve") {
        return new Response(JSON.stringify({ kind: "unknown", barcode: "049000028904" }), { status: 200 });
      }
      if (url === "/api/upc/lookup") {
        return new Response(JSON.stringify({ found: false }), { status: 200 });
      }
      return new Response(JSON.stringify({ products: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          onClose={() => {}}
          categories={[{ id: 1, name: "Dairy", parent_id: null, hierarchy_name: "Dairy" }]}
          locations={[{ id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" }]}
        />
      </QueryClientProvider>
    );

    expect(screen.getByRole("button", { name: "Stop camera" })).toBeInTheDocument();

    const input = screen.getByLabelText("Barcode or search input");
    fireEvent.change(input, { target: { value: "049000028904" } });
    fireEvent.submit(input.closest("form")!);

    await screen.findByPlaceholderText("Product name");
    expect(screen.getByRole("button", { name: "Start camera" })).toBeInTheDocument();
  });

  it("restores an auto-paused Purchase camera when switching to Consume", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("max-width: 767px"),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));

    const fetchMock = vi.fn(async (url: string) => {
      if (url === "/api/scan/resolve") {
        return new Response(
          JSON.stringify({
            kind: "barcode",
            variant_id: 10,
            variant_name: "11 oz Bag",
            barcode: { id: 1, variant_id: 10, barcode: "028400156363", default_quantity: 1 },
            product: {
              id: 3,
              name: "Tortilla Chips, Nacho Cheese",
              default_location_id: 1,
              label_print_mode: "none",
              use_average_for_due_date: true,
              default_due_days: null,
              calculated_due_days: null,
            },
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ products: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          onClose={() => {}}
          categories={[]}
          locations={[{ id: 1, name: "Pantry", parent_id: null, is_freezer: false, hierarchy_name: "Pantry" }]}
        />
      </QueryClientProvider>
    );

    const input = screen.getByLabelText("Barcode or search input");
    fireEvent.change(input, { target: { value: "028400156363" } });
    fireEvent.submit(input.closest("form")!);

    await screen.findByText(/Confirm & Add:/);
    expect(screen.getByRole("button", { name: "Start camera" })).toBeInTheDocument();

    // Switching away restores the camera that this Purchase form auto-paused.
    fireEvent.click(screen.getByRole("button", { name: "Consume" }));
    expect(screen.getByRole("button", { name: "Stop camera" })).toBeInTheDocument();
  });

  it("pre-fills Purchase Due Date from calculated_due_days when scanning a known barcode", async () => {
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      media: "",
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/scan/resolve") {
          return new Response(
            JSON.stringify({
              kind: "barcode",
              variant_id: 10,
              variant_name: "11 oz Bag",
              barcode: { id: 1, variant_id: 10, barcode: "028400156363", default_quantity: 1 },
              product: {
                id: 3,
                name: "Tortilla Chips, Nacho Cheese",
                default_location_id: 1,
                label_print_mode: "none",
                use_average_for_due_date: true,
                default_due_days: null,
                calculated_due_days: 34,
              },
            }),
            { status: 200 }
          );
        }
        return new Response("{}", { status: 200 });
      })
    );

    const expected = new Date();
    expected.setDate(expected.getDate() + 34);
    const wantDate = `${expected.getFullYear()}-${String(expected.getMonth() + 1).padStart(2, "0")}-${String(expected.getDate()).padStart(2, "0")}`;

    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          onClose={() => {}}
          categories={[]}
          locations={[{ id: 1, name: "Pantry", parent_id: null, is_freezer: false, hierarchy_name: "Pantry" }]}
        />
      </QueryClientProvider>
    );

    const mainInput = screen.getByLabelText("Barcode or search input");
    fireEvent.change(mainInput, { target: { value: "028400156363" } });
    fireEvent.submit(mainInput.closest("form")!);

    await waitFor(() =>
      expect(screen.getByText("Confirm & Add: Tortilla Chips, Nacho Cheese")).toBeInTheDocument()
    );
    const dueInput = screen.getByLabelText("Due Date") as HTMLInputElement;
    expect(dueInput.value).toBe(wantDate);
  });

  it("shows HTTPS reverse-proxy guidance when camera API is unavailable in an insecure context", async () => {
    const origSecure = Object.getOwnPropertyDescriptor(window, "isSecureContext");
    const origMediaDevices = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
    Object.defineProperty(window, "isSecureContext", { value: false, configurable: true });
    Object.defineProperty(navigator, "mediaDevices", { value: undefined, configurable: true });

    try {
      render(<BarcodeScanner onScan={vi.fn()} defaultCameraEnabled={true} />);
      await waitFor(() =>
        expect(
          screen.getByText(
            "Camera requires HTTPS. Access itemized over HTTPS (e.g., via a reverse proxy) to use live barcode scanning."
          )
        ).toBeInTheDocument()
      );
    } finally {
      if (origSecure) Object.defineProperty(window, "isSecureContext", origSecure);
      if (origMediaDevices) Object.defineProperty(navigator, "mediaDevices", origMediaDevices);
    }
  });

  it("shows browser-unavailable error when camera API is unavailable in a secure context", async () => {
    const origSecure = Object.getOwnPropertyDescriptor(window, "isSecureContext");
    const origMediaDevices = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
    Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
    Object.defineProperty(navigator, "mediaDevices", { value: undefined, configurable: true });

    try {
      render(<BarcodeScanner onScan={vi.fn()} defaultCameraEnabled={true} />);
      await waitFor(() =>
        expect(screen.getByText("Camera API unavailable in this browser.")).toBeInTheDocument()
      );
    } finally {
      if (origSecure) Object.defineProperty(window, "isSecureContext", origSecure);
      if (origMediaDevices) Object.defineProperty(navigator, "mediaDevices", origMediaDevices);
    }
  });

  it("requests rear camera by default, enumerates devices after permission, and cycles cameras", async () => {
    const origSecure = Object.getOwnPropertyDescriptor(window, "isSecureContext");
    const origMediaDevices = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
    const callOrder: string[] = [];

    const makeStream = (deviceId: string) =>
      ({
        getVideoTracks: () => [
          {
            getSettings: () => ({ deviceId }),
            getCapabilities: () => ({}),
            stop: vi.fn(),
          },
        ],
        getTracks: () => [{ stop: vi.fn() }],
      }) as unknown as MediaStream;

    const getUserMedia = vi.fn(async (constraints: MediaStreamConstraints) => {
      callOrder.push("getUserMedia");
      const video = constraints.video as MediaTrackConstraints;
      const requestedId =
        typeof video.deviceId === "object" && video.deviceId && "exact" in video.deviceId
          ? String(video.deviceId.exact)
          : "cam-rear";
      return makeStream(requestedId);
    });

    const enumerateDevices = vi.fn(async () => {
      callOrder.push("enumerateDevices");
      return [
        { kind: "videoinput", deviceId: "cam-front", label: "Front Camera" },
        { kind: "videoinput", deviceId: "cam-rear", label: "Back Camera" },
      ] as MediaDeviceInfo[];
    });

    Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
    Object.defineProperty(navigator, "mediaDevices", {
      value: { getUserMedia, enumerateDevices },
      configurable: true,
    });
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});

    try {
      render(<BarcodeScanner onScan={vi.fn()} defaultCameraEnabled={true} />);

      await waitFor(() => expect(screen.getByRole("button", { name: "Switch camera" })).toBeInTheDocument());
      expect(getUserMedia).toHaveBeenCalledWith({
        video: {
          facingMode: "environment",
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      });
      expect(callOrder.slice(0, 2)).toEqual(["getUserMedia", "enumerateDevices"]);

      fireEvent.click(screen.getByRole("button", { name: "Switch camera" }));
      await waitFor(() =>
        expect(getUserMedia).toHaveBeenLastCalledWith({
          video: {
            deviceId: { exact: "cam-front" },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
        })
      );
    } finally {
      if (origSecure) Object.defineProperty(window, "isSecureContext", origSecure);
      if (origMediaDevices) Object.defineProperty(navigator, "mediaDevices", origMediaDevices);
    }
  });

  it("decodes UPC and QR codes via self-hosted zxing-wasm on already-playing video without BarcodeDetector and recovers from transient errors", async () => {
    const origSecure = Object.getOwnPropertyDescriptor(window, "isSecureContext");
    const origMediaDevices = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
    const origBarcodeDetector = Object.getOwnPropertyDescriptor(window, "BarcodeDetector");

    const stream = {
      getVideoTracks: () => [
        {
          getSettings: () => ({ deviceId: "cam-rear" }),
          getCapabilities: () => ({}),
          stop: vi.fn(),
        },
      ],
      getTracks: () => [{ stop: vi.fn() }],
    } as unknown as MediaStream;

    Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
    Object.defineProperty(window, "BarcodeDetector", { value: undefined, configurable: true });
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        getUserMedia: vi.fn().mockResolvedValue(stream),
        enumerateDevices: vi.fn().mockResolvedValue([]),
      },
      configurable: true,
    });
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});

    const drawImage = vi.fn();
    const getImageData = vi.fn((_x: number, _y: number, width: number, height: number) => ({
      data: new Uint8ClampedArray(width * height * 4),
      width,
      height,
    }));
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      drawImage,
      getImageData,
    } as unknown as CanvasRenderingContext2D);

    let attempt = 0;
    readBarcodesMock.mockImplementation(async () => {
      attempt += 1;
      if (attempt === 1) {
        throw new Error("transient frame error");
      }
      if (attempt === 2) {
        return [{ text: "049000028904" }];
      }
      return [{ text: "https://itemized.example.com/go/i/42" }];
    });

    const onScan = vi.fn();

    try {
      const { container } = render(<BarcodeScanner onScan={onScan} defaultCameraEnabled={true} />);
      const video = container.querySelector("video")!;
      Object.defineProperty(video, "readyState", { value: 4, configurable: true });
      Object.defineProperty(video, "videoWidth", { value: 1280, configurable: true });
      Object.defineProperty(video, "videoHeight", { value: 720, configurable: true });

      await waitFor(() => expect(onScan).toHaveBeenCalledWith("049000028904"), { timeout: 2000 });
      await waitFor(
        () => expect(onScan).toHaveBeenCalledWith("https://itemized.example.com/go/i/42"),
        { timeout: 2000 }
      );
      expect(prepareZXingModuleMock).toHaveBeenCalledWith(
        expect.objectContaining({
          fireImmediately: true,
          overrides: expect.objectContaining({ locateFile: expect.any(Function) }),
        })
      );
      const locateFile = prepareZXingModuleMock.mock.calls[0][0].overrides.locateFile as () => string;
      expect(locateFile()).toBe("/assets/zxing_reader-test.wasm");
      // 1280x720 scaled down to max 1024px long edge -> 1024x576
      expect(drawImage).toHaveBeenCalledWith(video, 0, 0, 1024, 576);
      expect(readBarcodesMock.mock.calls.length).toBeGreaterThanOrEqual(3);
    } finally {
      if (origSecure) Object.defineProperty(window, "isSecureContext", origSecure);
      if (origMediaDevices) Object.defineProperty(navigator, "mediaDevices", origMediaDevices);
      if (origBarcodeDetector) {
        Object.defineProperty(window, "BarcodeDetector", origBarcodeDetector);
      } else {
        delete (window as unknown as Record<string, unknown>).BarcodeDetector;
      }
    }
  });

  it("surfaces decoder initialization failures in the camera error banner", async () => {
    const origSecure = Object.getOwnPropertyDescriptor(window, "isSecureContext");
    const origMediaDevices = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
    const origBarcodeDetector = Object.getOwnPropertyDescriptor(window, "BarcodeDetector");

    const stream = {
      getVideoTracks: () => [
        {
          getSettings: () => ({ deviceId: "cam-rear" }),
          getCapabilities: () => ({}),
          stop: vi.fn(),
        },
      ],
      getTracks: () => [{ stop: vi.fn() }],
    } as unknown as MediaStream;

    Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
    Object.defineProperty(window, "BarcodeDetector", { value: undefined, configurable: true });
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        getUserMedia: vi.fn().mockResolvedValue(stream),
        enumerateDevices: vi.fn().mockResolvedValue([]),
      },
      configurable: true,
    });
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    prepareZXingModuleMock.mockRejectedValueOnce(new Error("failed to fetch wasm"));

    try {
      render(<BarcodeScanner onScan={vi.fn()} defaultCameraEnabled={true} />);
      await waitFor(() =>
        expect(
          screen.getByText("Barcode decoder failed to initialize: failed to fetch wasm")
        ).toBeInTheDocument()
      );
    } finally {
      if (origSecure) Object.defineProperty(window, "isSecureContext", origSecure);
      if (origMediaDevices) Object.defineProperty(navigator, "mediaDevices", origMediaDevices);
      if (origBarcodeDetector) {
        Object.defineProperty(window, "BarcodeDetector", origBarcodeDetector);
      } else {
        delete (window as unknown as Record<string, unknown>).BarcodeDetector;
      }
    }
  });

  it("closes ScannerDrawer when clicking the backdrop but stays open on inside clicks", () => {
    const onClose = vi.fn();
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          onClose={onClose}
          categories={[]}
          locations={[]}
        />
      </QueryClientProvider>
    );

    const dialog = screen.getByRole("dialog", { name: "Scanner" });
    const heading = screen.getByRole("heading", { name: "Scan" });

    fireEvent.mouseDown(heading);
    fireEvent.click(heading);
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.mouseDown(dialog);
    fireEvent.click(dialog);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("constrains Purchase form grid cells and Due Date input to prevent iOS column overlap", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "/api/auth/status") {
        return new Response(
          JSON.stringify({ initialized: true, oidc_enabled: false, oidc_force: false, printers_enabled: true, user: { id: 1, email: "a@b.c", role: "admin" } }),
          { status: 200 }
        );
      }
      if (url === "/api/scan/resolve") {
        return new Response(JSON.stringify({ kind: "unknown", barcode: "7272" }), { status: 200 });
      }
      if (url === "/api/upc/lookup") {
        return new Response(JSON.stringify({ found: false }), { status: 200 });
      }
      return new Response(JSON.stringify({ products: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          onClose={() => {}}
          categories={[{ id: 1, name: "Drinks", parent_id: null, hierarchy_name: "Drinks" }]}
          locations={[{ id: 1, name: "Refrigerator", parent_id: null, is_freezer: false, hierarchy_name: "Refrigerator" }]}
        />
      </QueryClientProvider>
    );

    const mainInput = screen.getByLabelText("Barcode or search input");
    fireEvent.change(mainInput, { target: { value: "7272" } });
    fireEvent.submit(mainInput.closest("form")!);

    const dueDateInput = await screen.findByLabelText("Due Date");
    const qtyInput = screen.getByLabelText("Quantity");
    const labelModeSelect = await screen.findByLabelText("Label Mode");
    const locationBtn = screen.getByRole("button", { name: "Purchase location" });

    // Verify Due Date input is constrained against iOS WebKit intrinsic-width overflow
    expect(dueDateInput).toHaveClass("block", "h-10", "w-full", "min-w-0", "max-w-full", "appearance-none");
    expect(qtyInput).toHaveClass("h-10", "w-full", "min-w-0", "max-w-full");
    expect(labelModeSelect).toHaveClass("h-10", "w-full", "min-w-0", "max-w-full");
    expect(locationBtn).toHaveClass("h-10", "w-full", "min-w-0");

    // Verify all four grid cells include min-w-0 so CSS Grid tracks cannot overflow
    const grid = dueDateInput.closest(".grid");
    expect(grid).not.toBeNull();
    expect(grid!.children.length).toBe(4);
    for (const cell of Array.from(grid!.children)) {
      expect(cell).toHaveClass("min-w-0");
    }
  });

  it("omits Purchase Label Mode when no printers are configured while preserving label_print_mode on submit", async () => {
    const purchasePayloads: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/auth/status") {
        return new Response(
          JSON.stringify({ initialized: true, oidc_enabled: false, oidc_force: false, printers_enabled: false, user: { id: 1, email: "a@b.c", role: "member" } }),
          { status: 200 }
        );
      }
      if (url === "/api/scan/resolve") {
        return new Response(
          JSON.stringify({
            kind: "product",
            product: {
              id: 7,
              name: "Milk, Whole",
              category_id: 1,
              category_name: "Drinks",
              default_location_id: 1,
              default_location_name: "Refrigerator",
              default_due_days: 7,
              default_due_days_on_open: null,
              default_due_days_on_freeze: null,
              default_due_days_on_thaw: null,
              use_average_for_due_date: false,
              label_print_mode: "single",
              minimum_value: null,
              manually_added_to_shopping_list: false,
              volume_value: null,
              volume_unit: null,
              weight_value: null,
              weight_unit: null,
              length_value: null,
              length_unit: null,
              count_value: null,
              count_unit: null,
              in_stock_count: 1,
              next_due_on_date: null,
              on_shopping_list: false,
              low_stock: false,
              low_stock_amount: null,
              due_soon: false,
              overdue: false,
            },
            items: [],
          }),
          { status: 200 }
        );
      }
      if (url === "/api/workflows/purchase" && init?.method === "POST") {
        purchasePayloads.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ items: [{ id: 99 }], print_warnings: [] }), { status: 201 });
      }
      return new Response(JSON.stringify({ products: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          onClose={() => {}}
          categories={[{ id: 1, name: "Drinks", parent_id: null, hierarchy_name: "Drinks" }]}
          locations={[{ id: 1, name: "Refrigerator", parent_id: null, is_freezer: false, hierarchy_name: "Refrigerator" }]}
        />
      </QueryClientProvider>
    );

    const mainInput = screen.getByLabelText("Barcode or search input");
    fireEvent.change(mainInput, { target: { value: "https://itemized.local/go/p/7" } });
    fireEvent.submit(mainInput.closest("form")!);

    const dueDateInput = await screen.findByLabelText("Due Date");
    expect(screen.queryByLabelText("Label Mode")).not.toBeInTheDocument();

    const grid = dueDateInput.closest(".grid");
    expect(grid).not.toBeNull();
    expect(grid!.children.length).toBe(3);
    expect(grid).toHaveClass("sm:grid-cols-3");

    fireEvent.click(screen.getByRole("button", { name: /Confirm & Add/i }));
    await waitFor(() => expect(purchasePayloads).toHaveLength(1));
    expect(purchasePayloads[0].label_print_mode).toBe("single");
  });

  it("resets transient workflow state when closed and reopened while retaining the selected mode", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "/api/scan/resolve") {
        return new Response(JSON.stringify({ kind: "unknown", barcode: "049000028904" }), { status: 200 });
      }
      if (url === "/api/upc/lookup") {
        return new Response(JSON.stringify({ found: false }), { status: 200 });
      }
      return new Response(JSON.stringify({ products: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient();
    const categories = [{ id: 1, name: "Dairy", parent_id: null, hierarchy_name: "Dairy" }];
    const locations = [{ id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" }];

    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer open={true} onClose={() => {}} categories={categories} locations={locations} />
      </QueryClientProvider>
    );

    // Enter Purchase state: scan unknown barcode and type a product name
    const mainInput = screen.getByLabelText("Barcode or search input");
    fireEvent.change(mainInput, { target: { value: "049000028904" } });
    fireEvent.submit(mainInput.closest("form")!);

    const nameInput = (await screen.findByPlaceholderText("Product name")) as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: "Oat Milk" } });
    expect(nameInput.value).toBe("Oat Milk");

    // Close and reopen in Purchase mode -> Purchase form and UPC banner are completely cleared
    rerender(
      <QueryClientProvider client={qc}>
        <ScannerDrawer open={false} onClose={() => {}} categories={categories} locations={locations} />
      </QueryClientProvider>
    );
    rerender(
      <QueryClientProvider client={qc}>
        <ScannerDrawer open={true} onClose={() => {}} categories={categories} locations={locations} />
      </QueryClientProvider>
    );

    expect(screen.queryByPlaceholderText("Product name")).not.toBeInTheDocument();
    expect(screen.queryByText(/Barcode not found in Open Facts databases/)).not.toBeInTheDocument();

    // Switch to Transfer, pick a destination, close, and reopen -> mode stays Transfer, destination resets
    fireEvent.click(screen.getByRole("button", { name: "Transfer" }));
    fireEvent.click(screen.getByRole("button", { name: "Destination location" }));
    fireEvent.click(screen.getByRole("button", { name: "Fridge" }));
    expect(screen.getByRole("button", { name: "Destination location" })).toHaveTextContent("Fridge");

    rerender(
      <QueryClientProvider client={qc}>
        <ScannerDrawer open={false} onClose={() => {}} categories={categories} locations={locations} />
      </QueryClientProvider>
    );
    rerender(
      <QueryClientProvider client={qc}>
        <ScannerDrawer open={true} onClose={() => {}} categories={categories} locations={locations} />
      </QueryClientProvider>
    );

    // Still in Transfer mode, but destination is reset to empty placeholder
    expect(screen.getByRole("button", { name: "Transfer" }).className).toContain("border-indigo-600");
    expect(screen.getByRole("button", { name: "Destination location" })).toHaveTextContent("-- Choose destination --");
  });

  it("discards in-flight UPC lookup responses when closed before completion and reopened", async () => {
    let resolveUpc!: (resp: Response) => void;
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "/api/scan/resolve") {
        return new Response(JSON.stringify({ kind: "unknown", barcode: "012000001291" }), { status: 200 });
      }
      if (url === "/api/upc/lookup") {
        return new Promise<Response>((resolve) => {
          resolveUpc = resolve;
        });
      }
      return new Response(JSON.stringify({ products: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient();
    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer open={true} onClose={() => {}} categories={[]} locations={[]} />
      </QueryClientProvider>
    );

    const mainInput = screen.getByLabelText("Barcode or search input");
    fireEvent.change(mainInput, { target: { value: "012000001291" } });
    fireEvent.submit(mainInput.closest("form")!);

    await waitFor(() =>
      expect(screen.getByText("Looking up barcode in Open Facts...")).toBeInTheDocument()
    );

    // Close modal before lookup resolves, then reopen
    rerender(
      <QueryClientProvider client={qc}>
        <ScannerDrawer open={false} onClose={() => {}} categories={[]} locations={[]} />
      </QueryClientProvider>
    );
    rerender(
      <QueryClientProvider client={qc}>
        <ScannerDrawer open={true} onClose={() => {}} categories={[]} locations={[]} />
      </QueryClientProvider>
    );

    // Resolve the stale lookup from the closed session
    resolveUpc(
      new Response(
        JSON.stringify({ found: true, result: { title: "Stale Soda", measurement: "12 fl oz" } }),
        { status: 200 }
      )
    );
    await new Promise((r) => setTimeout(r, 20));

    expect(screen.queryByText(/Stale Soda/)).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText("Product name")).not.toBeInTheDocument();
  });

  it("persists chosen scan mode in localStorage across remounts and falls back to Purchase on invalid or unavailable storage", () => {
    const qc = new QueryClient();

    // Invalid stored value falls back to Purchase (emerald underline tab; inactive tabs muted slate)
    window.localStorage.setItem(SCAN_MODE_STORAGE_KEY, "invalid-mode");
    const { unmount } = render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer open={true} onClose={() => {}} categories={[]} locations={[]} />
      </QueryClientProvider>
    );
    expect(screen.getByRole("button", { name: "Purchase" }).className).toContain("border-emerald-600");
    expect(screen.getByRole("button", { name: "Consume" }).className).not.toContain("border-amber-600");

    // Switch to Consume -> amber underline tab and persisted to localStorage
    fireEvent.click(screen.getByRole("button", { name: "Consume" }));
    expect(window.localStorage.getItem(SCAN_MODE_STORAGE_KEY)).toBe("consume");
    unmount();

    // Fresh mount (simulating browser reload) opens directly in Consume (amber underline)
    const remounted = render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer open={true} onClose={() => {}} categories={[]} locations={[]} />
      </QueryClientProvider>
    );
    expect(screen.getByRole("button", { name: "Consume" }).className).toContain("border-amber-600");
    remounted.unmount();

    // Storage methods throwing fall back safely to Purchase without crashing on mode switch
    const originalLocalStorage = Object.getOwnPropertyDescriptor(window, "localStorage");
    try {
      Object.defineProperty(window, "localStorage", {
        configurable: true,
        writable: true,
        value: {
          getItem: () => {
            throw new Error("SecurityError");
          },
          setItem: () => {
            throw new Error("QuotaExceededError");
          },
          removeItem: () => {},
          clear: () => {},
          key: () => null,
          length: 0,
        } as Storage,
      });

      const throwingMethodsRender = render(
        <QueryClientProvider client={qc}>
          <ScannerDrawer open={true} onClose={() => {}} categories={[]} locations={[]} />
        </QueryClientProvider>
      );
      expect(screen.getByRole("button", { name: "Purchase" }).className).toContain("border-emerald-600");
      fireEvent.click(screen.getByRole("button", { name: "Consume" }));
      expect(screen.getByRole("button", { name: "Consume" }).className).toContain("border-amber-600");
      fireEvent.click(screen.getByRole("radio", { name: "Open" }));
      expect(screen.getByRole("radio", { name: "Open" })).toHaveAttribute("aria-checked", "true");
      throwingMethodsRender.unmount();

      // Accessing window.localStorage itself throwing (e.g. restricted private browsing) also falls back safely
      Object.defineProperty(window, "localStorage", {
        configurable: true,
        get() {
          throw new Error("SecurityError");
        },
      });

      render(
        <QueryClientProvider client={qc}>
          <ScannerDrawer open={true} onClose={() => {}} categories={[]} locations={[]} />
        </QueryClientProvider>
      );
      expect(screen.getByRole("button", { name: "Purchase" }).className).toContain("border-emerald-600");
      fireEvent.click(screen.getByRole("button", { name: "Consume" }));
      expect(screen.getByRole("button", { name: "Consume" }).className).toContain("border-amber-600");
      fireEvent.click(screen.getByRole("radio", { name: "Open" }));
      expect(screen.getByRole("radio", { name: "Open" })).toHaveAttribute("aria-checked", "true");
    } finally {
      if (originalLocalStorage) {
        Object.defineProperty(window, "localStorage", originalLocalStorage);
      }
    }
  });

  it("keeps idle Purchase mode compact like Consume and Open while allowing Transfer and Inventory controls", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "/api/scan/resolve") {
        return new Response(JSON.stringify({ kind: "unknown", barcode: "milk" }), { status: 200 });
      }
      if (url.startsWith("/api/products")) {
        return new Response(
          JSON.stringify({
            products: [
              {
                id: 1,
                name: "Milk, Whole",
                category_id: 1,
                category_name: "Dairy",
                default_location_id: 1,
                label_print_mode: "per_item",
                use_average_for_due_date: true,
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          onClose={() => {}}
          categories={[{ id: 1, name: "Dairy", parent_id: null, hierarchy_name: "Dairy" }]}
          locations={[{ id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" }]}
        />
      </QueryClientProvider>
    );

    const body = screen.getByTestId("scanner-body");

    // Idle Purchase renders destination radiogroup + BarcodeScanner (no empty sibling wrapper)
    expect(body.children.length).toBe(2);

    // Idle Consume (across all sub-actions) matches idle Purchase's compact two-child body
    fireEvent.click(screen.getByRole("button", { name: "Consume" }));
    expect(body.children.length).toBe(2);

    fireEvent.click(screen.getByRole("radio", { name: "Spoiled" }));
    expect(body.children.length).toBe(2);

    fireEvent.click(screen.getByRole("radio", { name: "Open" }));
    expect(body.children.length).toBe(2);

    // Transfer and Audit render BarcodeScanner + their default location picker controls
    fireEvent.click(screen.getByRole("button", { name: "Transfer" }));
    expect(body.children.length).toBe(2);
    expect(screen.getByText(/Destination Location/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Audit" }));
    expect(body.children.length).toBe(2);
    expect(screen.getByText(/Location to Audit/i)).toBeInTheDocument();

    // Switching back to Purchase stays compact until Purchase content becomes active
    fireEvent.click(screen.getByRole("button", { name: "Purchase" }));
    expect(body.children.length).toBe(2);

    const input = screen.getByLabelText("Barcode or search input");
    fireEvent.change(input, { target: { value: "milk" } });
    fireEvent.submit(input.closest("form")!);

    await waitFor(() => expect(screen.getByText("Matching Products")).toBeInTheDocument());
    expect(body.children.length).toBe(3);
  });

  it("triggers clean bar check icon swap and center-reticle fallback across camera-on and camera-off scans and clears automatically", async () => {
    vi.useFakeTimers();
    try {
      const onScan = vi.fn();
      const { rerender } = render(
        <BarcodeScanner onScan={onScan} defaultCameraEnabled={true} />
      );

      expect(screen.getByTestId("scan-reticle")).toHaveAttribute("data-reticle-active", "false");
      expect(screen.getByTestId("scanner-bar-search-icon")).toBeInTheDocument();

      const input = screen.getByLabelText("Barcode or search input");
      fireEvent.change(input, { target: { value: "https://itemized.local/go/i/1" } });
      fireEvent.submit(input.closest("form")!);

      // Camera on: no outer form green ring, input swaps search icon to check, reticle snaps active
      expect(screen.getByTestId("scanner-bar")).toHaveAttribute("data-scan-feedback", "true");
      expect(screen.getByTestId("scanner-bar").className).not.toContain("ring-2");
      expect(screen.getByTestId("scanner-bar-check-icon")).toBeInTheDocument();
      expect(input.className).not.toContain("border-emerald-500");
      expect(screen.getByTestId("scan-reticle")).toHaveAttribute("data-reticle-active", "true");
      expect(screen.getByTestId("scan-lockon-overlay")).toHaveAttribute("data-lockon-mode", "reticle");
      expect(screen.getByTestId("scan-lockon-check")).toBeInTheDocument();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(450);
      });

      expect(screen.getByTestId("scanner-bar")).toHaveAttribute("data-scan-feedback", "false");
      expect(screen.getByTestId("scanner-bar-search-icon")).toBeInTheDocument();
      expect(screen.queryByTestId("scan-lockon-overlay")).not.toBeInTheDocument();

      // Camera off: single subtle emerald border on input alongside check icon swap
      rerender(<BarcodeScanner onScan={onScan} cameraEnabled={false} />);
      fireEvent.change(input, { target: { value: "https://itemized.local/go/i/2" } });
      fireEvent.submit(input.closest("form")!);

      expect(screen.getByTestId("scanner-bar-check-icon")).toBeInTheDocument();
      expect(input.className).toContain("border-emerald-500");
      expect(screen.getByTestId("scanner-bar").className).not.toContain("ring-2");

      await act(async () => {
        await vi.advanceTimersByTimeAsync(450);
      });
      expect(input.className).not.toContain("border-emerald-500");
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows an already-consumed message with item name and skips consume API when rescanning a consumed item", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "/api/scan/resolve") {
        return new Response(
          JSON.stringify({
            kind: "item",
            item: {
              id: 22,
              product_id: 1,
              product_name: "Milk, Whole",
              consumed_on_date: "2026-11-20",
            },
            product: { id: 1, name: "Milk, Whole" },
          }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="consume"
          onClose={() => {}}
          categories={[]}
          locations={[]}
        />
      </QueryClientProvider>
    );

    const input = screen.getByLabelText("Barcode or search input");
    fireEvent.change(input, { target: { value: "https://itemized.local/go/i/22" } });
    fireEvent.submit(input.closest("form")!);

    await waitFor(() =>
      expect(screen.getByText(/Milk, Whole was already consumed/i)).toBeInTheDocument()
    );
    expect(screen.queryByRole("button", { name: /Undo/i })).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith(
      "/api/items/22/consume",
      expect.anything()
    );
  });

  it("stages items, product selections, and variant-filtered UPC selections in Transfer mode and completes via location QR or picker", async () => {
    const bulkCalls: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/scan/resolve") {
        const body = JSON.parse(String(init?.body || "{}"));
        const inp = String(body.input || "");
        if (inp === "https://itemized.local/go/l/2") {
          return new Response(
            JSON.stringify({
              kind: "location",
              location: { id: 2, name: "Freezer", parent_id: null, is_freezer: true, hierarchy_name: "Freezer" },
              items: [],
            }),
            { status: 200 }
          );
        }
        if (inp === "https://itemized.local/go/i/101") {
          return new Response(
            JSON.stringify({
              kind: "item",
              item: {
                id: 101,
                product_id: 10,
                product_name: "Chicken Breast",
                variant_id: null,
                variant_name: "",
                location_id: 1,
                location_name: "Fridge",
                due_on_date: "2026-11-28",
                consumed_on_date: null,
              },
              product: { id: 10, name: "Chicken Breast" },
            }),
            { status: 200 }
          );
        }
        if (inp === "https://itemized.local/go/i/199") {
          return new Response(
            JSON.stringify({
              kind: "item",
              item: {
                id: 199,
                product_id: 10,
                product_name: "Old Soup",
                variant_id: null,
                variant_name: "",
                location_id: 1,
                location_name: "Fridge",
                due_on_date: null,
                consumed_on_date: "2026-11-10",
              },
              product: { id: 10, name: "Old Soup" },
            }),
            { status: 200 }
          );
        }
        if (inp === "https://itemized.local/go/p/20") {
          return new Response(
            JSON.stringify({
              kind: "product",
              product: { id: 20, name: "Pasta Sauce" },
              items: [
                {
                  id: 201,
                  product_id: 20,
                  product_name: "Pasta Sauce",
                  variant_id: 30,
                  variant_name: "Marinara 24oz",
                  location_id: 1,
                  location_name: "Pantry",
                  due_on_date: "2026-12-01",
                  consumed_on_date: null,
                },
                {
                  id: 202,
                  product_id: 20,
                  product_name: "Pasta Sauce",
                  variant_id: 31,
                  variant_name: "Alfredo 15oz",
                  location_id: 1,
                  location_name: "Pantry",
                  due_on_date: "2026-12-15",
                  consumed_on_date: null,
                },
              ],
            }),
            { status: 200 }
          );
        }
        if (inp === "012345678905") {
          return new Response(
            JSON.stringify({
              kind: "barcode",
              barcode: { id: 1, variant_id: 40, barcode: "012345678905", default_quantity: 1 },
              variant_id: 40,
              variant_name: "12 oz Can",
              product: { id: 30, name: "Soda" },
              items: [
                {
                  id: 301,
                  product_id: 30,
                  product_name: "Soda",
                  variant_id: 40,
                  variant_name: "12 oz Can",
                  location_id: 1,
                  location_name: "Pantry",
                  due_on_date: "2027-01-01",
                  consumed_on_date: null,
                },
                {
                  id: 302,
                  product_id: 30,
                  product_name: "Soda",
                  variant_id: 41,
                  variant_name: "2 Liter Bottle",
                  location_id: 1,
                  location_name: "Pantry",
                  due_on_date: "2027-01-05",
                  consumed_on_date: null,
                },
              ],
            }),
            { status: 200 }
          );
        }
      }
      if (url === "/api/items/bulk") {
        bulkCalls.push(JSON.parse(String(init?.body || "{}")));
        return new Response(JSON.stringify({ processed: 2, print_warnings: [] }), { status: 200 });
      }
      return new Response("{}", { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="transfer"
          onClose={() => {}}
          categories={[]}
          locations={[
            { id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" },
            { id: 2, name: "Freezer", parent_id: null, is_freezer: true, hierarchy_name: "Freezer" },
          ]}
        />
      </QueryClientProvider>
    );

    const input = screen.getByLabelText("Barcode or search input");
    const scan = (val: string) => {
      fireEvent.change(input, { target: { value: val } });
      fireEvent.submit(input.closest("form")!);
    };

    // 1. Scanning location QR with empty list prompts to scan items first
    scan("https://itemized.local/go/l/2");
    await waitFor(() =>
      expect(screen.getByText(/Scan one or more items to transfer first/i)).toBeInTheDocument()
    );
    expect(bulkCalls.length).toBe(0);

    // 2. Scanning an already-consumed item shows notice with product name and does not stage it
    scan("https://itemized.local/go/i/199");
    await waitFor(() =>
      expect(screen.getByText(/Old Soup was already consumed/i)).toBeInTheDocument()
    );
    expect(screen.queryByTestId("transfer-staged-list")).not.toBeInTheDocument();

    // 3. Scanning an in-stock item QR stages it directly
    scan("https://itemized.local/go/i/101");
    await waitFor(() => expect(screen.getByTestId("transfer-staged-list")).toBeInTheDocument());
    expect(screen.getByText("Items to Transfer (1)")).toBeInTheDocument();

    // 4. Scanning a product QR lists all in-stock items of that product for multi-select staging
    scan("https://itemized.local/go/p/20");
    await waitFor(() => expect(screen.getByText("Select items of Pasta Sauce")).toBeInTheDocument());
    expect(screen.getByText("(Marinara 24oz)")).toBeInTheDocument();
    expect(screen.getByText("(Alfredo 15oz)")).toBeInTheDocument();
    // Select the second item too so both are added
    const checkboxes = screen.getAllByRole("checkbox");
    fireEvent.click(checkboxes[1]);
    fireEvent.click(screen.getByRole("button", { name: /Add to Transfer List \(2\)/i }));
    await waitFor(() => expect(screen.getByText("Items to Transfer (3)")).toBeInTheDocument());

    // 5. Remove one staged item (#202)
    fireEvent.click(screen.getByRole("button", { name: "Remove Pasta Sauce #202" }));
    expect(screen.getByText("Items to Transfer (2)")).toBeInTheDocument();

    // 6. Scanning destination location QR completes transfer of remaining staged items (#101, #201)
    scan("https://itemized.local/go/l/2");
    await waitFor(() =>
      expect(screen.getByText(/Transferred 2 item\(s\) to Freezer/i)).toBeInTheDocument()
    );
    expect(bulkCalls[0]).toEqual({
      action: "transfer",
      item_ids: [101, 201],
      location_id: 2,
    });
    expect(screen.getByText("Items to Transfer (0)")).toBeInTheDocument();

    // 7. Scanning a UPC lists ONLY items matching that variant (12 oz Can, not 2 Liter Bottle)
    scan("012345678905");
    await waitFor(() => expect(screen.getByText("Select items of Soda (12 oz Can)")).toBeInTheDocument());
    expect(screen.getByText("(12 oz Can)")).toBeInTheDocument();
    expect(screen.queryByText("(2 Liter Bottle)")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Add to Transfer List \(1\)/i }));
    await waitFor(() => expect(screen.getByText("Items to Transfer (1)")).toBeInTheDocument());

    // 8. Complete transfer by selecting destination in HierarchySelect and clicking Complete Transfer
    fireEvent.click(screen.getByRole("button", { name: "Destination location" }));
    fireEvent.click(screen.getByRole("button", { name: "Freezer" }));
    fireEvent.click(screen.getByRole("button", { name: /Complete Transfer \(1\)/i }));
    await waitFor(() =>
      expect(screen.getByText(/Transferred 1 item\(s\) to Freezer/i)).toBeInTheDocument()
    );
    expect(bulkCalls[1]).toEqual({
      action: "transfer",
      item_ids: [301],
      location_id: 2,
    });
  });

  it("supports product-name search with clickable Matching Products in Consume and Open modes", async () => {
    const bulkCalls: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/scan/resolve") {
        const body = JSON.parse(String(init?.body || "{}"));
        return new Response(JSON.stringify({ kind: "unknown", barcode: body.input }), { status: 200 });
      }
      if (url === "/api/products?status=in_stock&q=Bagel") {
        return new Response(
          JSON.stringify({
            products: [
              { id: 1, name: "Bagel", category_name: "Groceries > Baked Goods" },
              { id: 2, name: "Bagel, Pretzel", category_name: "Groceries > Baked Goods" },
            ],
          }),
          { status: 200 }
        );
      }
      if (url === "/api/products/2") {
        return new Response(
          JSON.stringify({
            product: { id: 2, name: "Bagel, Pretzel" },
            variants: [],
            items: [
              {
                id: 501,
                product_id: 2,
                product_name: "Bagel, Pretzel",
                location_name: "Pantry",
                due_on_date: "2026-12-01",
                consumed_on_date: null,
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url === "/api/products?status=in_stock&q=Milk") {
        return new Response(
          JSON.stringify({
            products: [{ id: 3, name: "Milk, Whole", category_name: "Groceries > Dairy" }],
          }),
          { status: 200 }
        );
      }
      if (url === "/api/products/3") {
        return new Response(
          JSON.stringify({
            product: { id: 3, name: "Milk, Whole" },
            variants: [],
            items: [
              {
                id: 601,
                product_id: 3,
                product_name: "Milk, Whole",
                location_name: "Fridge",
                due_on_date: "2026-12-05",
                consumed_on_date: null,
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url === "/api/products?status=in_stock&q=NothingHere") {
        return new Response(JSON.stringify({ products: [] }), { status: 200 });
      }
      if (url === "/api/items/bulk") {
        bulkCalls.push(JSON.parse(String(init?.body || "{}")));
        return new Response(JSON.stringify({ processed: 1 }), { status: 200 });
      }
      return new Response("{}", { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="consume"
          onClose={() => {}}
          categories={[]}
          locations={[]}
        />
      </QueryClientProvider>
    );

    const input = screen.getByLabelText("Barcode or search input");
    const search = (val: string) => {
      fireEvent.change(input, { target: { value: val } });
      fireEvent.submit(input.closest("form")!);
    };

    // Multi-match in Consume shows clickable Matching Products list
    search("Bagel");
    await waitFor(() => expect(screen.getByText("Matching Products")).toBeInTheDocument());
    const bagelHitBtn = screen.getByRole("button", { name: /Bagel\s+Groceries > Baked Goods/i });
    expect(bagelHitBtn).toBeInTheDocument();
    expect(bagelHitBtn.querySelector("span.opacity-60")?.textContent).toBe("Groceries > ");
    const pretzelBtn = screen.getByRole("button", { name: /Bagel, Pretzel/i });
    fireEvent.click(pretzelBtn);

    // Selecting a product clears Matching Products and loads its in-stock items
    await waitFor(() => expect(screen.getByText("Select items of Bagel, Pretzel")).toBeInTheDocument());
    expect(screen.queryByText("Matching Products")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Apply consume \(1\)/i }));
    await waitFor(() => expect(screen.getByText("Updated 1 item(s).")).toBeInTheDocument());
    expect(bulkCalls[0]).toEqual({ action: "consume", item_ids: [501], location_id: undefined, reason: "used" });

    // Switch to Open sub-action: single match auto-loads items directly
    fireEvent.click(screen.getByRole("radio", { name: "Open" }));
    search("Milk");
    await waitFor(() => expect(screen.getByText("Select items of Milk, Whole")).toBeInTheDocument());
    expect(screen.queryByText("Matching Products")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Apply open \(1\)/i })).toBeInTheDocument();

    // Zero matches displays status message without product creation form
    search("NothingHere");
    await waitFor(() =>
      expect(screen.getByText('No in-stock products matching "NothingHere".')).toBeInTheDocument()
    );
    expect(screen.queryByText(/Create Product/i)).not.toBeInTheDocument();
  });

  it("supports product-name search in Transfer mode while keeping numeric unknown barcode errors", async () => {
    const productSearchUrls: string[] = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/scan/resolve") {
        const body = JSON.parse(String(init?.body || "{}"));
        return new Response(JSON.stringify({ kind: "unknown", barcode: body.input }), { status: 200 });
      }
      if (url.startsWith("/api/products?")) {
        productSearchUrls.push(url);
      }
      if (url === "/api/products?status=in_stock&q=Bagel") {
        return new Response(
          JSON.stringify({
            products: [
              { id: 1, name: "Bagel", category_name: "Groceries > Baked Goods" },
              { id: 2, name: "Bagel, Pretzel", category_name: "Groceries > Baked Goods" },
            ],
          }),
          { status: 200 }
        );
      }
      if (url === "/api/products/1") {
        return new Response(
          JSON.stringify({
            product: { id: 1, name: "Bagel" },
            variants: [],
            items: [
              {
                id: 701,
                product_id: 1,
                product_name: "Bagel",
                location_name: "Pantry",
                due_on_date: "2026-12-02",
                consumed_on_date: null,
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url === "/api/products?status=in_stock&q=Butter") {
        return new Response(
          JSON.stringify({
            products: [{ id: 4, name: "Butter, Salted", category_name: "Groceries > Dairy" }],
          }),
          { status: 200 }
        );
      }
      if (url === "/api/products/4") {
        return new Response(
          JSON.stringify({
            product: { id: 4, name: "Butter, Salted" },
            variants: [],
            items: [
              {
                id: 801,
                product_id: 4,
                product_name: "Butter, Salted",
                location_name: "Fridge",
                due_on_date: "2026-12-10",
                consumed_on_date: null,
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url === "/api/products?status=in_stock&q=NoMatch") {
        return new Response(JSON.stringify({ products: [] }), { status: 200 });
      }
      return new Response("{}", { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="transfer"
          onClose={() => {}}
          categories={[]}
          locations={[
            { id: 1, name: "Pantry", parent_id: null, is_freezer: false, hierarchy_name: "Pantry" },
            { id: 2, name: "Freezer", parent_id: null, is_freezer: true, hierarchy_name: "Freezer" },
          ]}
        />
      </QueryClientProvider>
    );

    const input = screen.getByLabelText("Barcode or search input");
    const search = (val: string) => {
      fireEvent.change(input, { target: { value: val } });
      fireEvent.submit(input.closest("form")!);
    };

    // Multi-match search in Transfer shows clickable Matching Products list and stages chosen item
    search("Bagel");
    await waitFor(() => expect(screen.getByText("Matching Products")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /^Bagel\s+Groceries > Baked Goods$/i }));
    await waitFor(() => expect(screen.getByText("Select items of Bagel")).toBeInTheDocument());
    expect(screen.queryByText("Matching Products")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Add to Transfer List \(1\)/i }));
    await waitFor(() => expect(screen.getByText("Items to Transfer (1)")).toBeInTheDocument());

    // Single-match search in Transfer directly loads items for staging
    search("Butter");
    await waitFor(() => expect(screen.getByText("Select items of Butter, Salted")).toBeInTheDocument());
    expect(screen.queryByText("Matching Products")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Add to Transfer List \(1\)/i }));
    await waitFor(() => expect(screen.getByText("Items to Transfer (2)")).toBeInTheDocument());

    // Zero-match search shows status message
    search("NoMatch");
    await waitFor(() =>
      expect(screen.getByText('No in-stock products matching "NoMatch".')).toBeInTheDocument()
    );

    // Numeric unknown barcode keeps unrecognized barcode error without product text search
    const searchCountBeforeBarcode = productSearchUrls.length;
    search("999999999999");
    await waitFor(() => expect(screen.getByText("Unrecognized barcode or QR code.")).toBeInTheDocument());
    expect(productSearchUrls.length).toBe(searchCountBeforeBarcode);
  });

  it("uses matched product directly in Purchase mode without lookup/classification and cancels in-flight unknown lookup", async () => {
    let resolveUpc!: (resp: Response) => void;
    let resolveClassify!: (resp: Response) => void;
    let lookupCalls = 0;
    let classifyCalls = 0;

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/scan/resolve") {
        const body = JSON.parse(String(init?.body || "{}"));
        if (body.input === "048121277079" || body.input === "0048121277079") {
          return new Response(
            JSON.stringify({
              kind: "barcode",
              barcode: { id: 1080, variant_id: 1090, barcode: "048121277079", default_quantity: 2 },
              variant_id: 1090,
              variant_name: "THOMAS' Plain Bagels",
              product: {
                id: 95,
                name: "Bagel",
                category_id: 1,
                category_name: "Bakery",
                default_location_id: 1,
                default_location_name: "Pantry",
                default_due_days: 10,
                calculated_due_days: null,
                use_average_for_due_date: false,
                label_print_mode: "per_item",
              },
              items: [],
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ kind: "unknown", barcode: body.input }), { status: 200 });
      }
      if (url === "/api/upc/lookup") {
        lookupCalls += 1;
        return new Promise<Response>((resolve) => {
          resolveUpc = resolve;
        });
      }
      if (url === "/api/upc/classify") {
        classifyCalls += 1;
        return new Promise<Response>((resolve) => {
          resolveClassify = resolve;
        });
      }
      return new Response(JSON.stringify({ products: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          onClose={() => {}}
          categories={[{ id: 1, name: "Bakery", parent_id: null, hierarchy_name: "Bakery" }]}
          locations={[{ id: 1, name: "Pantry", parent_id: null, is_freezer: false, hierarchy_name: "Pantry" }]}
        />
      </QueryClientProvider>
    );

    const input = screen.getByLabelText("Barcode or search input");
    const submitCode = (code: string) => {
      fireEvent.change(input, { target: { value: code } });
      fireEvent.submit(input.closest("form")!);
    };

    // 1. Direct scan of a known barcode skips OpenFoodFacts lookup and LLM classification
    submitCode("048121277079");
    await waitFor(() => expect(screen.getByText("Confirm & Add: Bagel")).toBeInTheDocument());
    expect(screen.getByText("Matched Bagel (THOMAS' Plain Bagels)")).toBeInTheDocument();
    expect(lookupCalls).toBe(0);
    expect(classifyCalls).toBe(0);
    expect(screen.queryByText("Looking up barcode in Open Facts...")).not.toBeInTheDocument();
    expect(screen.queryByText("Classifying product...")).not.toBeInTheDocument();

    // 2. Start an unknown barcode lookup + classification, then scan a known barcode before it completes
    submitCode("999888777666");
    await waitFor(() =>
      expect(screen.getByText("Looking up barcode in Open Facts...")).toBeInTheDocument()
    );
    resolveUpc(
      new Response(
        JSON.stringify({ found: true, result: { title: "Unknown Mystery Snack", measurement: "8 oz" } }),
        { status: 200 }
      )
    );
    await waitFor(() => expect(screen.getByText("Classifying product...")).toBeInTheDocument());

    // Now scan the known barcode (using its 13-digit EAN-13 form) while classification is in flight
    submitCode("0048121277079");
    await waitFor(() => expect(screen.getByText("Confirm & Add: Bagel")).toBeInTheDocument());
    expect(screen.queryByText("Classifying product...")).not.toBeInTheDocument();
    expect(screen.queryByText(/OpenFoodFacts: Unknown Mystery Snack/)).not.toBeInTheDocument();

    // Late classification response from the earlier scan is discarded and does not flip UI back
    resolveClassify(
      new Response(
        JSON.stringify({
          enabled: true,
          classification: { product_name: "Mystery Snack", category_id: 1 },
        }),
        { status: 200 }
      )
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByText("Confirm & Add: Bagel")).toBeInTheDocument();
    expect(screen.queryByText("Create Product & Add Items")).not.toBeInTheDocument();
  });

  it("debounces equivalent 12-digit UPC-A and 13-digit leading-zero EAN-13 scans within 1500ms", () => {
    const onScan = vi.fn();
    render(<BarcodeScanner onScan={onScan} />);

    const input = screen.getByLabelText("Barcode or search input");
    fireEvent.change(input, { target: { value: "048121277079" } });
    fireEvent.submit(input.closest("form")!);

    // Equivalent 13-digit EAN-13 within debounce window is ignored
    fireEvent.change(input, { target: { value: "0048121277079" } });
    fireEvent.submit(input.closest("form")!);

    expect(onScan).toHaveBeenCalledTimes(1);
    expect(onScan).toHaveBeenCalledWith("048121277079");

    // Different barcode is not debounced
    fireEvent.change(input, { target: { value: "048121277080" } });
    fireEvent.submit(input.closest("form")!);
    expect(onScan).toHaveBeenCalledTimes(2);
    expect(onScan).toHaveBeenLastCalledWith("048121277080");
  });

  it("auto-selects LLM-matched existing product on unknown barcode and supports Create new instead", async () => {
    const matchedProd = {
      id: 42,
      name: "Mustard, Dijon",
      category_id: 1,
      category_name: "Condiments",
      default_location_id: 1,
      default_location_name: "Fridge",
      default_due_days: 90,
      use_average_for_due_date: false,
      label_print_mode: "per_item",
      in_stock_count: 1,
    };

    let classifyBody: Record<string, unknown> | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/scan/resolve") {
          return new Response(JSON.stringify({ kind: "unknown", barcode: "011122233344" }), { status: 200 });
        }
        if (url === "/api/upc/lookup") {
          return new Response(
            JSON.stringify({
              found: true,
              result: {
                barcode: "011122233344",
                title: "Burman's Dijon Mustard",
                description: "Organic Dijon Mustard",
                measurement: "12 oz",
              },
            }),
            { status: 200 }
          );
        }
        if (url === "/api/upc/classify") {
          classifyBody = JSON.parse(String(init?.body || "{}"));
          return new Response(
            JSON.stringify({
              enabled: true,
              classification: {
                product_name: "Mustard, Dijon",
                matched_product_id: 42,
                product_value: 12,
                product_unit_type: "weight",
                product_unit: "oz",
                category_id: 1,
              },
              matched_product: matchedProd,
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ products: [] }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          onClose={() => {}}
          categories={[{ id: 1, name: "Condiments", parent_id: null, hierarchy_name: "Condiments" }]}
          locations={[{ id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" }]}
        />
      </QueryClientProvider>
    );

    const input = screen.getByLabelText("Barcode or search input");
    fireEvent.change(input, { target: { value: "011122233344" } });
    fireEvent.submit(input.closest("form")!);

    // Should auto-select the matched existing product and show the banner
    await waitFor(() => expect(screen.getByTestId("llm-matched-product-banner")).toBeInTheDocument());
    expect(screen.getByText("Confirm & Add: Mustard, Dijon")).toBeInTheDocument();
    expect(classifyBody).toMatchObject({
      title: "Burman's Dijon Mustard",
      description: "Organic Dijon Mustard",
      quantity: "12 oz",
    });

    // Clicking "Create new product instead" switches to Create New with LLM suggestion pre-filled
    fireEvent.click(screen.getByRole("button", { name: "Create new product instead" }));
    expect(screen.getByText("Create Product & Add Items")).toBeInTheDocument();
    expect((screen.getByPlaceholderText("Product name") as HTMLInputElement).value).toBe("Mustard, Dijon");
    expect((screen.getByLabelText("Variant name") as HTMLInputElement).value).toBe("Burman's Dijon Mustard");
  });

  it("shows live similar existing products when typing a new product name in Purchase mode", async () => {
    const existingApple = {
      id: 77,
      name: "Apples, Gala",
      category_id: 1,
      category_name: "Produce",
      default_location_id: 1,
      default_location_name: "Fridge",
      default_due_days: 14,
      use_average_for_due_date: false,
      label_print_mode: "per_item",
      in_stock_count: 2,
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/scan/resolve") {
          return new Response(JSON.stringify({ kind: "unknown", barcode: "055566677788" }), { status: 200 });
        }
        if (url === "/api/upc/lookup") {
          return new Response(JSON.stringify({ found: false }), { status: 200 });
        }
        if (url.startsWith("/api/products?status=all&q=")) {
          return new Response(JSON.stringify({ products: [existingApple] }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          onClose={() => {}}
          categories={[{ id: 1, name: "Produce", parent_id: null, hierarchy_name: "Produce" }]}
          locations={[{ id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" }]}
        />
      </QueryClientProvider>
    );

    const input = screen.getByLabelText("Barcode or search input");
    fireEvent.change(input, { target: { value: "055566677788" } });
    fireEvent.submit(input.closest("form")!);

    const nameInput = await screen.findByPlaceholderText("Product name");
    fireEvent.change(nameInput, { target: { value: "Apples, Ga" } });

    const similarBox = await screen.findByTestId("scanner-similar-products");
    expect(similarBox).toHaveTextContent("Apples, Gala");

    // Clicking the similar product switches directly to Confirm & Add
    fireEvent.click(screen.getByRole("button", { name: /Apples, Gala/i }));
    expect(screen.getByText("Confirm & Add: Apples, Gala")).toBeInTheDocument();
  });

  it("leaves Category and Location unselected for new products without defaults and blocks submission until both are selected", async () => {
    let purchaseCalls = 0;
    let purchaseBody: Record<string, unknown> | null = null;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/scan/resolve") {
          return new Response(JSON.stringify({ kind: "unknown", barcode: "099988877766" }), { status: 200 });
        }
        if (url === "/api/upc/lookup") {
          return new Response(JSON.stringify({ found: false }), { status: 200 });
        }
        if (url === "/api/workflows/purchase") {
          purchaseCalls += 1;
          purchaseBody = JSON.parse(String(init?.body || "{}"));
          return new Response(
            JSON.stringify({ product: { id: 10, name: "New Snack" }, items: [{ id: 1 }] }),
            { status: 201 }
          );
        }
        return new Response(JSON.stringify({ products: [] }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          onClose={() => {}}
          categories={[
            { id: 1, name: "Beverages", parent_id: null, hierarchy_name: "Beverages" },
            { id: 2, name: "Snacks", parent_id: null, hierarchy_name: "Snacks" },
          ]}
          locations={[
            { id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" },
            { id: 2, name: "Pantry", parent_id: null, is_freezer: false, hierarchy_name: "Pantry" },
          ]}
        />
      </QueryClientProvider>
    );

    const input = screen.getByLabelText("Barcode or search input");
    fireEvent.change(input, { target: { value: "099988877766" } });
    fireEvent.submit(input.closest("form")!);

    const nameInput = await screen.findByPlaceholderText("Product name");
    fireEvent.change(nameInput, { target: { value: "New Snack" } });

    const catBtn = screen.getByRole("button", { name: "New product category" });
    const locBtn = screen.getByRole("button", { name: "Purchase location" });
    const submitBtn = screen.getByRole("button", { name: /Confirm & Add/i });

    expect(catBtn).toHaveTextContent("Select category");
    expect(locBtn).toHaveTextContent("Select location");
    expect(submitBtn).toBeDisabled();

    // Programmatic submit while both are unselected shows validation error and does not call API
    fireEvent.submit(document.getElementById("scanner-purchase-form")!);
    expect(screen.getByText("Please select a category and location.")).toBeInTheDocument();
    expect(purchaseCalls).toBe(0);

    // Selecting only category still blocks submission
    fireEvent.click(catBtn);
    fireEvent.click(screen.getByRole("button", { name: "Snacks" }));
    expect(submitBtn).toBeDisabled();
    fireEvent.submit(document.getElementById("scanner-purchase-form")!);
    expect(screen.getByText("Please select a location.")).toBeInTheDocument();
    expect(purchaseCalls).toBe(0);

    // Selecting location enables submission and submits chosen IDs
    fireEvent.click(locBtn);
    fireEvent.click(screen.getByRole("button", { name: "Pantry" }));
    expect(submitBtn).not.toBeDisabled();
    fireEvent.click(submitBtn);

    await waitFor(() => expect(purchaseCalls).toBe(1));
    expect(purchaseBody).toMatchObject({
      location_id: 2,
      new_product: {
        name: "New Snack",
        category_id: 2,
        default_location_id: 2,
      },
    });
  });

  it("preserves user-selected category when in-flight LLM classification resolves with a different category", async () => {
    let resolveClassify!: (resp: Response) => void;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/scan/resolve") {
          return new Response(JSON.stringify({ kind: "unknown", barcode: "044455566677" }), { status: 200 });
        }
        if (url === "/api/upc/lookup") {
          return new Response(
            JSON.stringify({ found: true, result: { title: "Sparkling Water", measurement: "12 fl oz" } }),
            { status: 200 }
          );
        }
        if (url === "/api/upc/classify") {
          return new Promise<Response>((resolve) => {
            resolveClassify = resolve;
          });
        }
        return new Response(JSON.stringify({ products: [] }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          onClose={() => {}}
          categories={[
            { id: 1, name: "Beverages", parent_id: null, hierarchy_name: "Beverages" },
            { id: 2, name: "Pantry Goods", parent_id: null, hierarchy_name: "Pantry Goods" },
          ]}
          locations={[
            { id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" },
          ]}
        />
      </QueryClientProvider>
    );

    const input = screen.getByLabelText("Barcode or search input");
    fireEvent.change(input, { target: { value: "044455566677" } });
    fireEvent.submit(input.closest("form")!);

    await waitFor(() => expect(screen.getByText("Classifying product...")).toBeInTheDocument());

    // User manually picks Pantry Goods while classification is still in flight
    fireEvent.click(screen.getByRole("button", { name: "New product category" }));
    fireEvent.click(screen.getByRole("button", { name: "Pantry Goods" }));
    expect(screen.getByRole("button", { name: "New product category" })).toHaveTextContent("Pantry Goods");

    // Classification resolves with Beverages (id: 1) -> must not overwrite user's choice
    resolveClassify(
      new Response(
        JSON.stringify({
          enabled: true,
          classification: {
            product_name: "Water, Sparkling",
            category_id: 1,
          },
        }),
        { status: 200 }
      )
    );

    await waitFor(() => expect(screen.queryByText("Classifying product...")).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "New product category" })).toHaveTextContent("Pantry Goods");
    expect(screen.getByRole("button", { name: "Purchase location" })).toHaveTextContent("Select location");
  });

  it("clears matched product location on Create new product instead while keeping LLM category", async () => {
    const matchedProd = {
      id: 42,
      name: "Mustard, Dijon",
      category_id: 2,
      category_name: "Condiments",
      default_location_id: 1,
      default_location_name: "Fridge",
      default_due_days: 90,
      use_average_for_due_date: false,
      label_print_mode: "per_item",
      in_stock_count: 1,
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/scan/resolve") {
          return new Response(JSON.stringify({ kind: "unknown", barcode: "011122233399" }), { status: 200 });
        }
        if (url === "/api/upc/lookup") {
          return new Response(
            JSON.stringify({ found: true, result: { title: "Artisan Mustard", measurement: "8 oz" } }),
            { status: 200 }
          );
        }
        if (url === "/api/upc/classify") {
          return new Response(
            JSON.stringify({
              enabled: true,
              classification: {
                product_name: "Mustard, Whole Grain",
                matched_product_id: 42,
                category_id: 2,
              },
              matched_product: matchedProd,
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ products: [] }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          onClose={() => {}}
          categories={[
            { id: 1, name: "Baking", parent_id: null, hierarchy_name: "Baking" },
            { id: 2, name: "Condiments", parent_id: null, hierarchy_name: "Condiments" },
          ]}
          locations={[
            { id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" },
            { id: 2, name: "Pantry", parent_id: null, is_freezer: false, hierarchy_name: "Pantry" },
          ]}
        />
      </QueryClientProvider>
    );

    const input = screen.getByLabelText("Barcode or search input");
    fireEvent.change(input, { target: { value: "011122233399" } });
    fireEvent.submit(input.closest("form")!);

    await waitFor(() => expect(screen.getByTestId("llm-matched-product-banner")).toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Purchase location" })).toHaveTextContent("Fridge");

    // Switching to Create new product instead keeps LLM category but clears location and blocks submit
    fireEvent.click(screen.getByRole("button", { name: "Create new product instead" }));
    expect(screen.getByRole("button", { name: "New product category" })).toHaveTextContent("Condiments");
    expect(screen.getByRole("button", { name: "Purchase location" })).toHaveTextContent("Select location");
    expect(screen.getByRole("button", { name: /Confirm & Add/i })).toBeDisabled();
  });

  it("leaves Category and Location unselected on unmatched text search in Purchase mode", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/scan/resolve") {
          return new Response(JSON.stringify({ kind: "unknown", barcode: "Dragonfruit" }), { status: 200 });
        }
        if (url.startsWith("/api/products?status=all&q=")) {
          return new Response(JSON.stringify({ products: [] }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          onClose={() => {}}
          categories={[
            { id: 1, name: "Produce", parent_id: null, hierarchy_name: "Produce" },
          ]}
          locations={[
            { id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" },
          ]}
        />
      </QueryClientProvider>
    );

    const input = screen.getByLabelText("Barcode or search input");
    fireEvent.change(input, { target: { value: "Dragonfruit" } });
    fireEvent.submit(input.closest("form")!);

    await waitFor(() => expect(screen.getByText("Create Product & Add Items")).toBeInTheDocument());
    expect(screen.getByRole("button", { name: "New product category" })).toHaveTextContent("Select category");
    expect(screen.getByRole("button", { name: "Purchase location" })).toHaveTextContent("Select location");
    expect(screen.getByRole("button", { name: /Confirm & Add/i })).toBeDisabled();
  });

  it("allows creating categories and locations inline inside the Purchase workflow dropdowns", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/scan/resolve") {
        return new Response(JSON.stringify({ kind: "unknown", barcode: "Dragonfruit" }), { status: 200 });
      }
      if (url.startsWith("/api/products?status=all&q=")) {
        return new Response(JSON.stringify({ products: [] }), { status: 200 });
      }
      if (url === "/api/categories" && init?.method === "POST") {
        const body = JSON.parse(String(init.body));
        return new Response(
          JSON.stringify({ category: { id: 10, name: body.name, parent_id: null, hierarchy_name: body.name } }),
          { status: 201 }
        );
      }
      if (url === "/api/locations" && init?.method === "POST") {
        const body = JSON.parse(String(init.body));
        return new Response(
          JSON.stringify({
            location: {
              id: 20,
              name: body.name,
              parent_id: null,
              is_freezer: Boolean(body.is_freezer),
              hierarchy_name: body.name,
            },
          }),
          { status: 201 }
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          onClose={() => {}}
          categories={[]}
          locations={[]}
        />
      </QueryClientProvider>
    );

    const input = screen.getByLabelText("Barcode or search input");
    fireEvent.change(input, { target: { value: "Dragonfruit" } });
    fireEvent.submit(input.closest("form")!);

    await waitFor(() => expect(screen.getByText("Create Product & Add Items")).toBeInTheDocument());

    // Inline create category from empty picker
    fireEvent.click(screen.getByRole("button", { name: "New product category" }));
    fireEvent.change(screen.getByLabelText("Search New product category"), { target: { value: "Produce" } });
    fireEvent.click(screen.getByRole("button", { name: /Create “Produce”/ }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "New product category" })).toHaveTextContent("Produce")
    );

    // Inline create location from empty picker
    fireEvent.click(screen.getByRole("button", { name: "Purchase location" }));
    fireEvent.change(screen.getByLabelText("Search Purchase location"), { target: { value: "Fridge" } });
    fireEvent.click(screen.getByRole("button", { name: /Create “Fridge”/ }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Purchase location" })).toHaveTextContent("Fridge")
    );

    // Confirm & Add becomes enabled now that both category and location are selected
    expect(screen.getByRole("button", { name: /Confirm & Add/i })).not.toBeDisabled();
  });

  it("resets purchase quantity and pack quantities to 1 after submitting a purchase for subsequent new products", async () => {
    const purchasePayloads: Array<Record<string, unknown>> = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/scan/resolve") {
          const body = JSON.parse(String(init?.body || "{}"));
          return new Response(JSON.stringify({ kind: "unknown", barcode: body.input }), { status: 200 });
        }
        if (url === "/api/upc/lookup") {
          return new Response(JSON.stringify({ found: false }), { status: 200 });
        }
        if (url === "/api/workflows/purchase") {
          const body = JSON.parse(String(init?.body || "{}"));
          purchasePayloads.push(body);
          const qty = Number(body.quantity || 1);
          return new Response(
            JSON.stringify({
              product: { id: purchasePayloads.length, name: body.new_product?.name || "Product" },
              items: Array.from({ length: qty }, (_, i) => ({ id: i + 1 })),
            }),
            { status: 201 }
          );
        }
        return new Response(JSON.stringify({ products: [] }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          onClose={() => {}}
          categories={[{ id: 1, name: "Pantry", parent_id: null, hierarchy_name: "Pantry" }]}
          locations={[{ id: 1, name: "Shelf", parent_id: null, is_freezer: false, hierarchy_name: "Shelf" }]}
        />
      </QueryClientProvider>
    );

    const scanInput = screen.getByLabelText("Barcode or search input");

    // 1. Purchase first new product with custom quantity (10) and pack quantities (6, 12)
    fireEvent.change(scanInput, { target: { value: "011122233344" } });
    fireEvent.submit(scanInput.closest("form")!);

    const nameInput = await screen.findByPlaceholderText("Product name");
    fireEvent.change(nameInput, { target: { value: "Widget A" } });
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("Primary pack quantity"), { target: { value: "6" } });
    fireEvent.change(screen.getByLabelText("Second pack quantity"), { target: { value: "12" } });

    fireEvent.click(screen.getByRole("button", { name: "New product category" }));
    fireEvent.click(screen.getByRole("button", { name: "Pantry" }));
    fireEvent.click(screen.getByRole("button", { name: "Purchase location" }));
    fireEvent.click(screen.getByRole("button", { name: "Shelf" }));

    fireEvent.click(screen.getByRole("button", { name: "Confirm & Add (10)" }));
    await waitFor(() => expect(purchasePayloads).toHaveLength(1));
    expect(purchasePayloads[0]).toMatchObject({
      quantity: 10,
      barcode_quantity: 6,
      second_barcode_quantity: 12,
    });

    // 2. Scan a second unknown barcode -> Quantity and pack quantities default to 1
    fireEvent.change(scanInput, { target: { value: "055566677788" } });
    fireEvent.submit(scanInput.closest("form")!);

    await screen.findByPlaceholderText("Product name");
    expect(screen.getByLabelText("Quantity")).toHaveValue("1");
    expect(screen.getByLabelText("Primary pack quantity")).toHaveValue("1");
    expect(screen.getByLabelText("Second pack quantity")).toHaveValue("1");
    expect(screen.getByRole("button", { name: "Confirm & Add (1)" })).toBeInTheDocument();

    // Submit second product with quantity 4, then start an unmatched text search
    fireEvent.change(screen.getByPlaceholderText("Product name"), { target: { value: "Widget B" } });
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "4" } });
    fireEvent.click(screen.getByRole("button", { name: "New product category" }));
    fireEvent.click(screen.getByRole("button", { name: "Pantry" }));
    fireEvent.click(screen.getByRole("button", { name: "Purchase location" }));
    fireEvent.click(screen.getByRole("button", { name: "Shelf" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm & Add (4)" }));
    await waitFor(() => expect(purchasePayloads).toHaveLength(2));

    // 3. Unmatched text search for third new product -> Quantity defaults to 1
    fireEvent.change(scanInput, { target: { value: "Widget C" } });
    fireEvent.submit(scanInput.closest("form")!);

    await screen.findByPlaceholderText("Product name");
    expect(screen.getByLabelText("Quantity")).toHaveValue("1");
    expect(screen.getByRole("button", { name: "Confirm & Add (1)" })).toBeInTheDocument();
  });

  it("resets purchase quantity to 1 when starting a new unknown-barcode or text-search purchase before submitting", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/scan/resolve") {
          const body = JSON.parse(String(init?.body || "{}"));
          return new Response(JSON.stringify({ kind: "unknown", barcode: body.input }), { status: 200 });
        }
        if (url === "/api/upc/lookup") {
          return new Response(JSON.stringify({ found: false }), { status: 200 });
        }
        return new Response(JSON.stringify({ products: [] }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          onClose={() => {}}
          categories={[{ id: 1, name: "Pantry", parent_id: null, hierarchy_name: "Pantry" }]}
          locations={[{ id: 1, name: "Shelf", parent_id: null, is_freezer: false, hierarchy_name: "Shelf" }]}
        />
      </QueryClientProvider>
    );

    const scanInput = screen.getByLabelText("Barcode or search input");

    // Start first unknown barcode and set Quantity to 10 without submitting
    fireEvent.change(scanInput, { target: { value: "012312312312" } });
    fireEvent.submit(scanInput.closest("form")!);
    await screen.findByPlaceholderText("Product name");
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "10" } });
    expect(screen.getByRole("button", { name: "Confirm & Add (10)" })).toBeInTheDocument();

    // Scan a second unknown barcode without submitting -> resets Quantity to 1
    fireEvent.change(scanInput, { target: { value: "098798798798" } });
    fireEvent.submit(scanInput.closest("form")!);
    await waitFor(() => expect(screen.getByLabelText("Primary barcode")).toHaveValue("098798798798"));
    expect(screen.getByLabelText("Quantity")).toHaveValue("1");
    expect(screen.getByRole("button", { name: "Confirm & Add (1)" })).toBeInTheDocument();

    // Edit Quantity to 7 and submit an unmatched text search without submitting -> resets Quantity to 1
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "7" } });
    expect(screen.getByRole("button", { name: "Confirm & Add (7)" })).toBeInTheDocument();

    fireEvent.change(scanInput, { target: { value: "Kumquat" } });
    fireEvent.submit(scanInput.closest("form")!);
    await waitFor(() => expect(screen.getByPlaceholderText("Product name")).toHaveValue("Kumquat"));
    expect(screen.getByLabelText("Quantity")).toHaveValue("1");
    expect(screen.getByRole("button", { name: "Confirm & Add (1)" })).toBeInTheDocument();
  });

  it("allows clearing Purchase quantity without snapping to 0 and evaluates inline math expressions", async () => {
    const purchasePayloads: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/scan/resolve") {
          const body = JSON.parse(String(init?.body || "{}"));
          return new Response(JSON.stringify({ kind: "unknown", barcode: body.input }), { status: 200 });
        }
        if (url === "/api/upc/lookup") {
          return new Response(JSON.stringify({ found: false }), { status: 200 });
        }
        if (url === "/api/workflows/purchase") {
          const body = JSON.parse(String(init?.body || "{}"));
          purchasePayloads.push(body);
          const qty = Number(body.quantity || 1);
          return new Response(
            JSON.stringify({
              product: { id: 99, name: body.new_product?.name || "Item" },
              items: Array.from({ length: qty }, (_, i) => ({ id: i + 1 })),
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ products: [] }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          onClose={() => {}}
          categories={[{ id: 1, name: "Pantry", parent_id: null, hierarchy_name: "Pantry" }]}
          locations={[{ id: 1, name: "Shelf", parent_id: null, is_freezer: false, hierarchy_name: "Shelf" }]}
        />
      </QueryClientProvider>
    );

    const scanInput = screen.getByLabelText("Barcode or search input");
    fireEvent.change(scanInput, { target: { value: "011122233344" } });
    fireEvent.submit(scanInput.closest("form")!);

    const nameInput = await screen.findByPlaceholderText("Product name");
    fireEvent.change(nameInput, { target: { value: "Olive Oil" } });

    const qtyInput = screen.getByLabelText("Quantity");
    const packQtyInput = screen.getByLabelText("Primary pack quantity");

    // Clearing 1 leaves input empty (not "0") and typing "2" yields "2" (not "02")
    fireEvent.change(qtyInput, { target: { value: "" } });
    expect(qtyInput).toHaveValue("");
    fireEvent.change(qtyInput, { target: { value: "2" } });
    expect(qtyInput).toHaveValue("2");
    expect(screen.getByRole("button", { name: "Confirm & Add (2)" })).toBeInTheDocument();

    // Clearing pack quantity and blurring restores 1
    fireEvent.change(packQtyInput, { target: { value: "" } });
    expect(packQtyInput).toHaveValue("");
    fireEvent.blur(packQtyInput);
    expect(packQtyInput).toHaveValue("1");

    // Simple math in Quantity (2*6 -> 12) and Product measurement (500/5 -> 100)
    fireEvent.change(qtyInput, { target: { value: "2*6" } });
    expect(screen.getByRole("button", { name: "Confirm & Add (12)" })).toBeInTheDocument();
    fireEvent.blur(qtyInput);
    expect(qtyInput).toHaveValue("12");

    fireEvent.click(screen.getByRole("button", { name: /Product Measurement/i }));
    fireEvent.change(screen.getByLabelText("Product measurement type"), { target: { value: "volume" } });
    const measValInput = screen.getByLabelText("Product measurement value");
    fireEvent.change(measValInput, { target: { value: "500/5" } });
    fireEvent.blur(measValInput);
    expect(measValInput).toHaveValue("100");

    fireEvent.click(screen.getByRole("button", { name: "New product category" }));
    fireEvent.click(screen.getByRole("button", { name: "Pantry" }));
    fireEvent.click(screen.getByRole("button", { name: "Purchase location" }));
    fireEvent.click(screen.getByRole("button", { name: "Shelf" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm & Add (12)" }));

    await waitFor(() => expect(purchasePayloads).toHaveLength(1));
    expect(purchasePayloads[0]).toMatchObject({
      quantity: 12,
      barcode_quantity: 1,
      new_product: expect.objectContaining({
        name: "Olive Oil",
        volume_value: 100,
        volume_unit: "ml",
      }),
    });
  });

  it("excludes QR codes when allowQrCodes is false across zxing-wasm and native BarcodeDetector without restarting camera on toggle", async () => {
    const origSecure = Object.getOwnPropertyDescriptor(window, "isSecureContext");
    const origMediaDevices = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
    const origBarcodeDetector = Object.getOwnPropertyDescriptor(window, "BarcodeDetector");

    const stream = {
      getVideoTracks: () => [
        {
          getSettings: () => ({ deviceId: "cam-rear" }),
          getCapabilities: () => ({}),
          stop: vi.fn(),
        },
      ],
      getTracks: () => [{ stop: vi.fn() }],
    } as unknown as MediaStream;

    const getUserMedia = vi.fn().mockResolvedValue(stream);
    Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        getUserMedia,
        enumerateDevices: vi.fn().mockResolvedValue([]),
      },
      configurable: true,
    });
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      drawImage: vi.fn(),
      getImageData: vi.fn((_x: number, _y: number, width: number, height: number) => ({
        data: new Uint8ClampedArray(width * height * 4),
        width,
        height,
      })),
    } as unknown as CanvasRenderingContext2D);

    const detectorConfigs: Array<{ formats?: string[] }> = [];
    const detectWithQr = vi.fn().mockResolvedValue([
      { rawValue: "https://itemized.example.com/go/i/99", format: "qr_code" },
    ]);
    // Simulate a quirky browser returning a qr_code hit alongside a upc_a hit even on the 1D detector
    const detect1dOnly = vi.fn().mockResolvedValue([
      { rawValue: "https://promo.example.com/qr", format: "qr_code" },
      { rawValue: "049000028904", format: "upc_a" },
    ]);
    class MockBarcodeDetector {
      static async getSupportedFormats() {
        return ["qr_code", "upc_a", "upc_e", "ean_13", "ean_8", "code_128", "code_39", "itf"];
      }
      formats: string[];
      constructor(opts?: { formats?: string[] }) {
        detectorConfigs.push(opts ?? {});
        this.formats = opts?.formats ?? [];
      }
      detect() {
        return this.formats.includes("qr_code") ? detectWithQr() : detect1dOnly();
      }
    }
    Object.defineProperty(window, "BarcodeDetector", {
      value: MockBarcodeDetector,
      configurable: true,
    });

    readBarcodesMock.mockResolvedValue([]);
    const onScan = vi.fn();

    try {
      const { container, rerender } = render(
        <BarcodeScanner onScan={onScan} defaultCameraEnabled={true} allowQrCodes={false} />
      );
      const video = container.querySelector("video")!;
      Object.defineProperty(video, "readyState", { value: 4, configurable: true });
      Object.defineProperty(video, "videoWidth", { value: 1280, configurable: true });
      Object.defineProperty(video, "videoHeight", { value: 720, configurable: true });

      // 1D detector is used (and quirky qr_code hit is skipped so only upc_a emits)
      await waitFor(() => expect(onScan).toHaveBeenCalledWith("049000028904"), { timeout: 2000 });
      expect(onScan).not.toHaveBeenCalledWith("https://promo.example.com/qr");
      expect(detect1dOnly).toHaveBeenCalled();
      expect(detectWithQr).not.toHaveBeenCalled();
      expect(detectorConfigs).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ formats: expect.arrayContaining(["qr_code", "upc_a"]) }),
          expect.objectContaining({ formats: expect.not.arrayContaining(["qr_code"]) }),
        ])
      );

      // zxing-wasm also excludes QRCode while allowQrCodes is false
      await waitFor(() => expect(readBarcodesMock).toHaveBeenCalled(), { timeout: 2000 });
      const firstWasmOpts = readBarcodesMock.mock.calls[0][1] as { formats?: string[] };
      expect(firstWasmOpts.formats).not.toContain("QRCode");
      expect(firstWasmOpts.formats).toContain("UPCA");

      // Toggle allowQrCodes to true without restarting the camera stream
      readBarcodesMock.mockClear();
      rerender(<BarcodeScanner onScan={onScan} defaultCameraEnabled={true} allowQrCodes={true} />);

      await waitFor(
        () => expect(onScan).toHaveBeenCalledWith("https://itemized.example.com/go/i/99"),
        { timeout: 2000 }
      );
      await waitFor(() => expect(readBarcodesMock).toHaveBeenCalled(), { timeout: 2000 });
      const toggledWasmOpts = readBarcodesMock.mock.calls[0][1] as { formats?: string[] };
      expect(toggledWasmOpts.formats).toContain("QRCode");
      expect(getUserMedia).toHaveBeenCalledTimes(1);
    } finally {
      if (origSecure) Object.defineProperty(window, "isSecureContext", origSecure);
      if (origMediaDevices) Object.defineProperty(navigator, "mediaDevices", origMediaDevices);
      if (origBarcodeDetector) {
        Object.defineProperty(window, "BarcodeDetector", origBarcodeDetector);
      } else {
        delete (window as unknown as Record<string, unknown>).BarcodeDetector;
      }
    }
  });

  it("ignores QR codes in Purchase mode and enables them in Consume, Open, Transfer, and Inventory without restarting camera", async () => {
    const origSecure = Object.getOwnPropertyDescriptor(window, "isSecureContext");
    const origMediaDevices = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
    const origBarcodeDetector = Object.getOwnPropertyDescriptor(window, "BarcodeDetector");

    const stream = {
      getVideoTracks: () => [
        {
          getSettings: () => ({ deviceId: "cam-rear" }),
          getCapabilities: () => ({}),
          stop: vi.fn(),
        },
      ],
      getTracks: () => [{ stop: vi.fn() }],
    } as unknown as MediaStream;

    const getUserMedia = vi.fn().mockResolvedValue(stream);
    Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
    Object.defineProperty(window, "BarcodeDetector", { value: undefined, configurable: true });
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        getUserMedia,
        enumerateDevices: vi.fn().mockResolvedValue([]),
      },
      configurable: true,
    });
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      drawImage: vi.fn(),
      getImageData: vi.fn((_x: number, _y: number, width: number, height: number) => ({
        data: new Uint8ClampedArray(width * height * 4),
        width,
        height,
      })),
    } as unknown as CanvasRenderingContext2D);
    readBarcodesMock.mockResolvedValue([]);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    try {
      const { container } = render(
        <QueryClientProvider client={qc}>
          <ScannerDrawer
            open={true}
            initialMode="purchase"
            onClose={() => {}}
            categories={[{ id: 1, name: "Pantry", parent_id: null, hierarchy_name: "Pantry" }]}
            locations={[{ id: 1, name: "Shelf", parent_id: null, is_freezer: false, hierarchy_name: "Shelf" }]}
          />
        </QueryClientProvider>
      );

      fireEvent.click(screen.getByRole("button", { name: "Start camera" }));
      const video = await waitFor(() => {
        const v = container.querySelector("video");
        expect(v).not.toBeNull();
        return v!;
      });
      Object.defineProperty(video, "readyState", { value: 4, configurable: true });
      Object.defineProperty(video, "videoWidth", { value: 1280, configurable: true });
      Object.defineProperty(video, "videoHeight", { value: 720, configurable: true });

      // Purchase mode: excludes QRCode
      await waitFor(() => expect(readBarcodesMock).toHaveBeenCalled(), { timeout: 2000 });
      expect((readBarcodesMock.mock.calls.at(-1)?.[1] as { formats?: string[] })?.formats).not.toContain("QRCode");

      // Consume (including Spoiled and Open sub-actions), Transfer, and Audit modes: include QRCode
      for (const label of ["Consume", "Transfer", "Audit"]) {
        readBarcodesMock.mockClear();
        fireEvent.click(screen.getByRole("button", { name: label }));
        await waitFor(() => expect(readBarcodesMock).toHaveBeenCalled(), { timeout: 2000 });
        expect((readBarcodesMock.mock.calls.at(-1)?.[1] as { formats?: string[] })?.formats).toContain("QRCode");
      }
      fireEvent.click(screen.getByRole("button", { name: "Consume" }));
      for (const sub of ["Spoiled", "Open"]) {
        readBarcodesMock.mockClear();
        fireEvent.click(screen.getByRole("radio", { name: sub }));
        await waitFor(() => expect(readBarcodesMock).toHaveBeenCalled(), { timeout: 2000 });
        expect((readBarcodesMock.mock.calls.at(-1)?.[1] as { formats?: string[] })?.formats).toContain("QRCode");
      }

      // Switching back to Purchase: excludes QRCode again without restarting camera
      readBarcodesMock.mockClear();
      fireEvent.click(screen.getByRole("button", { name: "Purchase" }));
      await waitFor(() => expect(readBarcodesMock).toHaveBeenCalled(), { timeout: 2000 });
      expect((readBarcodesMock.mock.calls.at(-1)?.[1] as { formats?: string[] })?.formats).not.toContain("QRCode");
      expect(getUserMedia).toHaveBeenCalledTimes(1);
    } finally {
      if (origSecure) Object.defineProperty(window, "isSecureContext", origSecure);
      if (origMediaDevices) Object.defineProperty(navigator, "mediaDevices", origMediaDevices);
      if (origBarcodeDetector) {
        Object.defineProperty(window, "BarcodeDetector", origBarcodeDetector);
      } else {
        delete (window as unknown as Record<string, unknown>).BarcodeDetector;
      }
    }
  });

  it("displays an error without calling /open when scanning an already-opened item in Open mode", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "/api/scan/resolve") {
        return new Response(
          JSON.stringify({
            kind: "item",
            item: {
              id: 77,
              product_id: 1,
              product_name: "Beans, Black",
              consumed_on_date: null,
              opened_on_date: "2026-11-28",
            },
            product: { id: 1, name: "Beans, Black" },
          }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="consume"
          onClose={() => {}}
          categories={[{ id: 1, name: "Pantry", parent_id: null, hierarchy_name: "Pantry" }]}
          locations={[{ id: 1, name: "Shelf", parent_id: null, is_freezer: false, hierarchy_name: "Shelf" }]}
        />
      </QueryClientProvider>
    );
    fireEvent.click(screen.getByRole("radio", { name: "Open" }));

    const input = screen.getByLabelText("Barcode or search input");
    fireEvent.change(input, { target: { value: "https://my.itemizedapp.com/go/i/77" } });
    fireEvent.submit(input.closest("form")!);

    await waitFor(() =>
      expect(screen.getByText(/Beans, Black was already opened \(2026-11-28\)\./)).toBeInTheDocument()
    );
    expect(screen.queryByRole("button", { name: /Undo/i })).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith("/api/items/77/open", expect.anything());
  });

  it("handles already_opened response from API and filters/reports already-opened items for product scans in Open mode", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/scan/resolve") {
        const body = JSON.parse(String(init?.body || "{}")) as { input?: string };
        if (body.input === "https://my.itemizedapp.com/go/i/88") {
          // Simulate race: resolve saw unopened, but /open reports already_opened: true
          return new Response(
            JSON.stringify({
              kind: "item",
              item: { id: 88, product_id: 1, product_name: "Salsa, Fresh", consumed_on_date: null, opened_on_date: null },
              product: { id: 1, name: "Salsa, Fresh" },
            }),
            { status: 200 }
          );
        }
        if (body.input === "https://my.itemizedapp.com/go/p/10") {
          // All in-stock items already opened
          return new Response(
            JSON.stringify({
              kind: "product",
              product: { id: 10, name: "Beans, Black" },
              items: [
                { id: 101, product_id: 10, product_name: "Beans, Black", location_name: "Pantry", opened_on_date: "2026-11-28", due_on_date: "2028-10-28" },
                { id: 102, product_id: 10, product_name: "Beans, Black", location_name: "Pantry", opened_on_date: "2026-11-27", due_on_date: "2028-10-29" },
              ],
            }),
            { status: 200 }
          );
        }
        if (body.input === "https://my.itemizedapp.com/go/p/11") {
          // Mix of opened and unopened items
          return new Response(
            JSON.stringify({
              kind: "product",
              product: { id: 11, name: "Chicken Stock" },
              items: [
                { id: 201, product_id: 11, product_name: "Chicken Stock", variant_name: "Opened Carton", location_name: "Fridge", opened_on_date: "2026-11-25", due_on_date: "2026-11-30" },
                { id: 202, product_id: 11, product_name: "Chicken Stock", variant_name: "Sealed Carton", location_name: "Pantry", opened_on_date: null, due_on_date: "2027-06-01" },
              ],
            }),
            { status: 200 }
          );
        }
      }
      if (url === "/api/items/88/open") {
        return new Response(
          JSON.stringify({
            item: { id: 88, product_id: 1, product_name: "Salsa, Fresh", opened_on_date: "2026-11-26" },
            previous: { id: 88, product_id: 1, product_name: "Salsa, Fresh", opened_on_date: "2026-11-26" },
            already_opened: true,
          }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="consume"
          onClose={() => {}}
          categories={[{ id: 1, name: "Pantry", parent_id: null, hierarchy_name: "Pantry" }]}
          locations={[{ id: 1, name: "Pantry", parent_id: null, is_freezer: false, hierarchy_name: "Pantry" }]}
        />
      </QueryClientProvider>
    );
    fireEvent.click(screen.getByRole("radio", { name: "Open" }));

    const input = screen.getByLabelText("Barcode or search input");

    // 1. Concurrent open fallback
    fireEvent.change(input, { target: { value: "https://my.itemizedapp.com/go/i/88" } });
    fireEvent.submit(input.closest("form")!);
    await waitFor(() =>
      expect(screen.getByText(/Salsa, Fresh was already opened \(2026-11-26\)\./)).toBeInTheDocument()
    );
    expect(screen.queryByRole("button", { name: /Undo/i })).not.toBeInTheDocument();

    // 2. Product scan where all in-stock items are already opened
    fireEvent.change(input, { target: { value: "https://my.itemizedapp.com/go/p/10" } });
    fireEvent.submit(input.closest("form")!);
    await waitFor(() =>
      expect(screen.getByText(/All in-stock items of Beans, Black were already opened\./)).toBeInTheDocument()
    );
    expect(screen.queryByRole("button", { name: /Apply open/i })).not.toBeInTheDocument();

    // 3. Product scan with mixed opened & unopened items -> only unopened item is shown
    fireEvent.change(input, { target: { value: "https://my.itemizedapp.com/go/p/11" } });
    fireEvent.submit(input.closest("form")!);
    await waitFor(() => expect(screen.getByText(/Sealed Carton/)).toBeInTheDocument());
    expect(screen.queryByText(/Opened Carton/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Apply open \(1\)/i })).toBeInTheDocument();
  });

  it("opens returned browser PDF batch URLs after Purchase when label printing is enabled", async () => {
    const batchPdfUrl = "/api/labels/batch/pdf?entity_type=item&ids=10,11&printer_id=1";
    const createObjectURLSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:purchase-pdf");
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/auth/status") {
        return new Response(
          JSON.stringify({ initialized: true, oidc_enabled: false, oidc_force: false, printers_enabled: true, user: { id: 1, email: "a@b.c", role: "admin" } }),
          { status: 200 }
        );
      }
      if (url === "/api/scan/resolve") {
        return new Response(
          JSON.stringify({
            kind: "product",
            product: {
              id: 7,
              name: "Milk, Whole",
              category_id: 1,
              category_name: "Drinks",
              default_location_id: 1,
              default_location_name: "Refrigerator",
              default_due_days: 7,
              label_print_mode: "per_item",
              use_average_for_due_date: false,
            },
            items: [],
          }),
          { status: 200 }
        );
      }
      if (url === "/api/workflows/purchase" && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            items: [{ id: 10 }, { id: 11 }],
            print_warnings: [],
            pdf_urls: [batchPdfUrl],
          }),
          { status: 201 }
        );
      }
      if (url === batchPdfUrl) {
        return new Response("%PDF-1.4\n%%EOF\n", { status: 200, headers: { "Content-Type": "application/pdf" } });
      }
      return new Response(JSON.stringify({ products: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <QueryClientProvider client={qc}>
          <ScannerDrawer
            open={true}
            initialMode="purchase"
            onClose={() => {}}
            categories={[{ id: 1, name: "Drinks", parent_id: null, hierarchy_name: "Drinks" }]}
            locations={[{ id: 1, name: "Refrigerator", parent_id: null, is_freezer: false, hierarchy_name: "Refrigerator" }]}
          />
        </QueryClientProvider>
      );

      const mainInput = screen.getByLabelText("Barcode or search input");
      fireEvent.change(mainInput, { target: { value: "https://itemized.local/go/p/7" } });
      fireEvent.submit(mainInput.closest("form")!);

      await screen.findByLabelText("Due Date");
      fireEvent.click(screen.getByRole("button", { name: /Confirm & Add/i }));

      await waitFor(() =>
        expect(fetchMock).toHaveBeenCalledWith(batchPdfUrl, expect.objectContaining({ credentials: "include" }))
      );
    } finally {
      createObjectURLSpy.mockRestore();
    }
  });

  it("opens returned browser PDF URL after single-item Open scan when due date changes", async () => {
    const openPdfUrl = "/api/labels/item/42/pdf?printer_id=1";
    const createObjectURLSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:open-pdf");
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/scan/resolve") {
        return new Response(
          JSON.stringify({
            kind: "item",
            item: { id: 42, product_id: 1, product_name: "Chicken Broth", opened_on_date: null, consumed_on_date: null },
            product: { id: 1, name: "Chicken Broth" },
          }),
          { status: 200 }
        );
      }
      if (url === "/api/items/42/open" && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            item: { id: 42, product_id: 1, product_name: "Chicken Broth", opened_on_date: "2026-11-28", due_on_date: "2026-12-03" },
            previous: { id: 42, product_id: 1, product_name: "Chicken Broth", opened_on_date: null, due_on_date: "2026-12-28" },
            already_opened: false,
            pdf_urls: [openPdfUrl],
          }),
          { status: 200 }
        );
      }
      if (url === openPdfUrl) {
        return new Response("%PDF-1.4\n%%EOF\n", { status: 200, headers: { "Content-Type": "application/pdf" } });
      }
      return new Response("{}", { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <QueryClientProvider client={qc}>
          <ScannerDrawer
            open={true}
            initialMode="consume"
            onClose={() => {}}
            categories={[{ id: 1, name: "Pantry", parent_id: null, hierarchy_name: "Pantry" }]}
            locations={[{ id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" }]}
          />
        </QueryClientProvider>
      );
      fireEvent.click(screen.getByRole("radio", { name: "Open" }));

      const input = screen.getByLabelText("Barcode or search input");
      fireEvent.change(input, { target: { value: "https://my.itemizedapp.com/go/i/42" } });
      fireEvent.submit(input.closest("form")!);

      await waitFor(() =>
        expect(fetchMock).toHaveBeenCalledWith(openPdfUrl, expect.objectContaining({ credentials: "include" }))
      );
    } finally {
      createObjectURLSpy.mockRestore();
    }
  });

  it("defaults purchase destination from defaultPurchaseDestination and submits cart staging without closing scanner", async () => {
    const onClose = vi.fn();
    let cartPayload: Record<string, unknown> | null = null;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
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
      if (url === "/api/scan/resolve") {
        return new Response(
          JSON.stringify({
            kind: "barcode",
            barcode: { id: 9, barcode: "012345678905", variant_id: 21, default_quantity: 1 },
            variant_id: 21,
            variant_name: "16 oz Box",
            product: {
              id: 5,
              name: "Spaghetti",
              default_location_id: 1,
              default_due_days: 365,
              default_due_days_on_freeze: 730,
              label_print_mode: "per_item",
            },
          }),
          { status: 200 }
        );
      }
      if (url === "/api/products/5/variants") {
        return new Response(JSON.stringify({ variants: [] }), { status: 200 });
      }
      if (url === "/api/shopping/cart" && init?.method === "POST") {
        cartPayload = JSON.parse(String(init.body));
        return new Response(
          JSON.stringify({
            cart_item_id: 77,
            shopping: {
              store_layout: null,
              groups: [],
              dismissed_items: [],
              cart_items: [],
              put_away_items: [],
              counts: { to_buy: 0, in_cart: 1, needs_details: 0, put_away: 0 },
            },
          }),
          { status: 201 }
        );
      }
      return new Response("{}", { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          defaultPurchaseDestination="cart"
          onClose={onClose}
          categories={[{ id: 1, name: "Pantry", parent_id: null, hierarchy_name: "Pantry" }]}
          locations={[{ id: 1, name: "Pantry", parent_id: null, is_freezer: false, hierarchy_name: "Pantry" }]}
        />
      </QueryClientProvider>
    );

    const destGroup = screen.getByRole("radiogroup", { name: "Purchase destination" });
    expect(destGroup).toBeInTheDocument();
    expect(within(destGroup).getAllByRole("radio").map((radio) => radio.textContent?.trim())).toEqual([
      "Put Away Immediately",
      "Add to Cart",
    ]);
    expect(screen.getByRole("radio", { name: "Add to Cart" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "Put Away Immediately" })).toHaveAttribute("aria-checked", "false");

    const input = screen.getByLabelText("Barcode or search input");
    fireEvent.change(input, { target: { value: "012345678905" } });
    fireEvent.submit(input.closest("form")!);

    await screen.findByLabelText(/Going to freezer/i);
    expect(screen.queryByLabelText("Purchase location")).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText(/Going to freezer/i));
    fireEvent.change(screen.getByLabelText(/Notes/i), { target: { value: "Bronze die" } });
    const submitBtn = screen.getByRole("button", { name: /Add to Cart \(1\)/i });
    expect(submitBtn.className).toContain("bg-emerald-600");
    fireEvent.click(submitBtn);

    await waitFor(() => expect(cartPayload).not.toBeNull());
    const submittedPayload = cartPayload!;
    expect(submittedPayload).toMatchObject({
      product_id: 5,
      variant_id: 21,
      quantity: 1,
      going_to_freezer: true,
      notes: "Bronze die",
      details_confirmed: true,
    });
    expect(typeof submittedPayload.purchased_on_date).toBe("string");
    expect(submittedPayload.purchased_on_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(onClose).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByLabelText(/Going to freezer/i)).not.toBeInTheDocument());
  });

  it("defaults purchase destination to Put Away Immediately when defaultPurchaseDestination is omitted", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 200 }))
    );
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          onClose={() => {}}
          categories={[{ id: 1, name: "Pantry", parent_id: null, hierarchy_name: "Pantry" }]}
          locations={[{ id: 1, name: "Pantry", parent_id: null, is_freezer: false, hierarchy_name: "Pantry" }]}
        />
      </QueryClientProvider>
    );

    const destGroup = screen.getByRole("radiogroup", { name: "Purchase destination" });
    expect(within(destGroup).getAllByRole("radio").map((radio) => radio.textContent?.trim())).toEqual([
      "Put Away Immediately",
      "Add to Cart",
    ]);
    expect(screen.getByRole("radio", { name: "Put Away Immediately" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "Add to Cart" })).toHaveAttribute("aria-checked", "false");
  });

  it("shows unreviewed cart match banner and pre-fills unreviewed quantity when staging to cart", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "/api/shopping") {
        return new Response(
          JSON.stringify({
            shopping: {
              store_layout: null,
              groups: [],
              dismissed_items: [],
              cart_items: [
                {
                  id: 301,
                  product_id: 8,
                  product_name: "Greek Yogurt",
                  category_name: "Dairy",
                  variant_id: null,
                  variant_name: "Default",
                  default_location_id: 2,
                  default_location_name: "Fridge",
                  default_location_is_freezer: false,
                  default_due_days: 14,
                  calculated_due_days: null,
                  default_due_days_on_freeze: null,
                  quantity: 3,
                  purchased_on_date: "2026-12-01",
                  due_on_date: null,
                  effective_due_on_date: "2026-12-15",
                  going_to_freezer: false,
                  notes: null,
                  label_print_mode: "per_item",
                  details_confirmed: false,
                  added_by_user_id: null,
                  created_at: "2026-12-01T00:00:00Z",
                  updated_at: "2026-12-01T00:00:00Z",
                },
              ],
              put_away_items: [],
              counts: { to_buy: 0, in_cart: 1, needs_details: 1, put_away: 0 },
            },
          }),
          { status: 200 }
        );
      }
      if (url === "/api/scan/resolve") {
        return new Response(
          JSON.stringify({
            kind: "product",
            product: {
              id: 8,
              name: "Greek Yogurt",
              default_location_id: 2,
              default_due_days: 14,
              label_print_mode: "per_item",
            },
          }),
          { status: 200 }
        );
      }
      if (url === "/api/products/8/variants") {
        return new Response(JSON.stringify({ variants: [] }), { status: 200 });
      }
      return new Response("{}", { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          defaultPurchaseDestination="cart"
          onClose={() => {}}
          categories={[{ id: 1, name: "Dairy", parent_id: null, hierarchy_name: "Dairy" }]}
          locations={[{ id: 2, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" }]}
        />
      </QueryClientProvider>
    );

    await waitFor(() =>
      expect(qc.getQueryData(["shopping"])).toBeTruthy()
    );

    const input = screen.getByLabelText("Barcode or search input");
    fireEvent.change(input, { target: { value: "https://itemized.local/go/p/8" } });
    fireEvent.submit(input.closest("form")!);

    const banner = await screen.findByTestId("unreviewed-cart-match-banner");
    expect(banner).toHaveTextContent(/Greek Yogurt/);
    expect(banner).toHaveTextContent(/3 needing details/);
    expect(screen.getByLabelText(/Quantity/i)).toHaveValue("3");
  });

  it("computes per-unit price_cents when Total price mode is used in direct purchase", async () => {
    const purchasePayloads: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({ initialized: true, printers_enabled: false, currency_code: "USD" }),
            { status: 200 }
          );
        }
        if (url === "/api/store-layouts") {
          return new Response(JSON.stringify({ store_layouts: [] }), { status: 200 });
        }
        if (url === "/api/scan/resolve") {
          return new Response(
            JSON.stringify({
              kind: "product",
              product: {
                id: 8,
                name: "Greek Yogurt",
                default_location_id: 2,
                default_due_days: 14,
                label_print_mode: "per_item",
              },
            }),
            { status: 200 }
          );
        }
        if (url === "/api/products/8/variants") {
          return new Response(JSON.stringify({ variants: [] }), { status: 200 });
        }
        if (url === "/api/workflows/purchase" && init?.method === "POST") {
          purchasePayloads.push(JSON.parse(String(init.body)) as Record<string, unknown>);
          return new Response(
            JSON.stringify({
              product: { id: 8, name: "Greek Yogurt" },
              items: [{ id: 1 }, { id: 2 }, { id: 3 }],
            }),
            { status: 200 }
          );
        }
        return new Response("{}", { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          defaultPurchaseDestination="immediate"
          onClose={() => {}}
          categories={[{ id: 1, name: "Dairy", parent_id: null, hierarchy_name: "Dairy" }]}
          locations={[{ id: 2, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" }]}
        />
      </QueryClientProvider>
    );

    const input = screen.getByLabelText("Barcode or search input");
    fireEvent.change(input, { target: { value: "https://itemized.local/go/p/8" } });
    fireEvent.submit(input.closest("form")!);

    await screen.findByLabelText("Quantity");
    const qtyInput = screen.getByLabelText("Quantity");
    fireEvent.change(qtyInput, { target: { value: "3" } });
    fireEvent.blur(qtyInput);

    fireEvent.click(screen.getByRole("radio", { name: "Total" }));
    fireEvent.change(screen.getByLabelText("Total price"), { target: { value: "9.99" } });
    expect(screen.getByTestId("derived-unit-price")).toHaveTextContent("= $3.33 each (÷ 3)");

    fireEvent.click(screen.getByRole("button", { name: "Confirm & Add (3)" }));
    await waitFor(() => expect(purchasePayloads).toHaveLength(1));
    expect(purchasePayloads[0]).toMatchObject({
      quantity: 3,
      price_cents: 333,
    });
  });

  it.each([
    ["OpenBeautyFacts", "Paul Mitchell Awapuhi Shampoo", "150 ml"],
    ["OpenProductsFacts", "Dish Soap", "1 L"],
    ["OpenPetFoodFacts", "Salmon Kibble", "5 lb"],
  ])("attributes the UPC hint banner to %s", async (source, title, measurement) => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "/api/scan/resolve") {
        return new Response(JSON.stringify({ kind: "unknown", barcode: "012000001291" }), { status: 200 });
      }
      if (url === "/api/upc/lookup") {
        return new Response(
          JSON.stringify({ found: true, result: { title, measurement, source } }),
          { status: 200 }
        );
      }
      if (url === "/api/upc/classify") {
        return new Response(JSON.stringify({ enabled: false, classification: null }), { status: 200 });
      }
      return new Response(JSON.stringify({ products: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer open={true} initialMode="purchase" onClose={() => {}} categories={[]} locations={[]} />
      </QueryClientProvider>
    );

    const mainInput = screen.getByLabelText("Barcode or search input");
    fireEvent.change(mainInput, { target: { value: "012000001291" } });
    fireEvent.submit(mainInput.closest("form")!);

    await waitFor(() =>
      expect(screen.getByText(`${source}: ${title} (${measurement})`)).toBeInTheDocument()
    );
  });

  it("defaults the UPC hint banner to OpenFoodFacts when source is omitted", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "/api/scan/resolve") {
        return new Response(JSON.stringify({ kind: "unknown", barcode: "012000001291" }), { status: 200 });
      }
      if (url === "/api/upc/lookup") {
        return new Response(
          JSON.stringify({ found: true, result: { title: "Pepsi Cola", measurement: "67.63 fl oz" } }),
          { status: 200 }
        );
      }
      if (url === "/api/upc/classify") {
        return new Response(JSON.stringify({ enabled: false, classification: null }), { status: 200 });
      }
      return new Response(JSON.stringify({ products: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer open={true} initialMode="purchase" onClose={() => {}} categories={[]} locations={[]} />
      </QueryClientProvider>
    );

    const mainInput = screen.getByLabelText("Barcode or search input");
    fireEvent.change(mainInput, { target: { value: "012000001291" } });
    fireEvent.submit(mainInput.closest("form")!);

    await waitFor(() =>
      expect(screen.getByText("OpenFoodFacts: Pepsi Cola (67.63 fl oz)")).toBeInTheDocument()
    );
  });

  it("shows the Open Facts not-found message", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "/api/scan/resolve") {
        return new Response(JSON.stringify({ kind: "unknown", barcode: "012000001291" }), { status: 200 });
      }
      if (url === "/api/upc/lookup") {
        return new Response(JSON.stringify({ found: false }), { status: 200 });
      }
      return new Response(JSON.stringify({ products: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer open={true} initialMode="purchase" onClose={() => {}} categories={[]} locations={[]} />
      </QueryClientProvider>
    );

    const mainInput = screen.getByLabelText("Barcode or search input");
    fireEvent.change(mainInput, { target: { value: "012000001291" } });
    fireEvent.submit(mainInput.closest("form")!);

    await waitFor(() =>
      expect(
        screen.getByText("Barcode not found in Open Facts databases. Pick an existing product or create a new one.")
      ).toBeInTheDocument()
    );
  });

  it("renders spatial 4-corner brackets and minimal check badge from BarcodeDetector coordinates and re-triggers cleanly", async () => {
    const origSecure = Object.getOwnPropertyDescriptor(window, "isSecureContext");
    const origMediaDevices = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
    const origBarcodeDetector = Object.getOwnPropertyDescriptor(window, "BarcodeDetector");

    Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
    const stream = { getTracks: () => [{ stop: vi.fn(), getCapabilities: () => ({}), getSettings: () => ({}) }], getVideoTracks: () => [] };
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        getUserMedia: vi.fn().mockResolvedValue(stream),
        enumerateDevices: vi.fn().mockResolvedValue([]),
      },
      configurable: true,
    });
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});

    let scanStep = 0;
    class SpatialBarcodeDetector {
      static async getSupportedFormats() {
        return ["qr_code", "upc_a"];
      }
      detect() {
        scanStep += 1;
        if (scanStep === 1) {
          return Promise.resolve([
            {
              rawValue: "049000028904",
              format: "upc_a",
              cornerPoints: [
                { x: 300, y: 350 },
                { x: 900, y: 350 },
                { x: 900, y: 354 },
                { x: 300, y: 354 },
              ],
            },
          ]);
        }
        return Promise.resolve([
          {
            rawValue: "049000099999",
            format: "upc_a",
            cornerPoints: [
              { x: 200, y: 200 },
              { x: 700, y: 200 },
              { x: 700, y: 205 },
              { x: 200, y: 205 },
            ],
          },
        ]);
      }
    }
    Object.defineProperty(window, "BarcodeDetector", {
      value: SpatialBarcodeDetector,
      configurable: true,
    });

    const onScan = vi.fn();
    try {
      const { container } = render(<BarcodeScanner onScan={onScan} defaultCameraEnabled={true} />);
      const video = container.querySelector("video")!;
      Object.defineProperty(video, "readyState", { value: 4, configurable: true });
      Object.defineProperty(video, "videoWidth", { value: 1280, configurable: true });
      Object.defineProperty(video, "videoHeight", { value: 720, configurable: true });
      Object.defineProperty(video, "clientWidth", { value: 400, configurable: true });
      Object.defineProperty(video, "clientHeight", { value: 208, configurable: true });

      await waitFor(() => expect(onScan).toHaveBeenCalledWith("049000028904"), { timeout: 2000 });
      const overlay1 = screen.getByTestId("scan-lockon-overlay");
      expect(overlay1).toHaveAttribute("data-lockon-mode", "spatial");
      expect(overlay1.querySelectorAll("g.scan-lockon-brackets path")).toHaveLength(4);
      expect(screen.getByTestId("scan-lockon-check")).toBeInTheDocument();

      // Immediate second distinct scan re-triggers without blocking
      await waitFor(() => expect(onScan).toHaveBeenCalledWith("049000099999"), { timeout: 2000 });
      expect(screen.getByTestId("scan-lockon-overlay")).toHaveAttribute("data-lockon-mode", "spatial");
    } finally {
      if (origSecure) Object.defineProperty(window, "isSecureContext", origSecure);
      if (origMediaDevices) Object.defineProperty(navigator, "mediaDevices", origMediaDevices);
      if (origBarcodeDetector) {
        Object.defineProperty(window, "BarcodeDetector", origBarcodeDetector);
      } else {
        delete (window as unknown as Record<string, unknown>).BarcodeDetector;
      }
    }
  });

  it("plays a two-note enveloped chime reusing AudioContext and invokes navigator.vibrate safely", () => {
    const origAudioCtx = Object.getOwnPropertyDescriptor(window, "AudioContext");
    const origVibrate = Object.getOwnPropertyDescriptor(navigator, "vibrate");

    const oscillators: Array<{
      frequency: { setValueAtTime: ReturnType<typeof vi.fn> };
      start: ReturnType<typeof vi.fn>;
      stop: ReturnType<typeof vi.fn>;
      connect: ReturnType<typeof vi.fn>;
      type: string;
    }> = [];
    const gains: Array<{
      gain: { setValueAtTime: ReturnType<typeof vi.fn>; exponentialRampToValueAtTime: ReturnType<typeof vi.fn> };
      connect: ReturnType<typeof vi.fn>;
    }> = [];
    let audioCtxConstructions = 0;

    class MockAudioContext {
      state = "running";
      currentTime = 1.0;
      destination = {};
      constructor() {
        audioCtxConstructions += 1;
      }
      resume = vi.fn().mockResolvedValue(undefined);
      createOscillator = vi.fn(() => {
        const osc = {
          type: "sine",
          frequency: { setValueAtTime: vi.fn() },
          connect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
        };
        oscillators.push(osc);
        return osc;
      });
      createGain = vi.fn(() => {
        const g = {
          gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
          connect: vi.fn(),
        };
        gains.push(g);
        return g;
      });
    }

    const vibrateMock = vi.fn(() => true);
    Object.defineProperty(window, "AudioContext", { value: MockAudioContext, configurable: true });
    Object.defineProperty(navigator, "vibrate", { value: vibrateMock, configurable: true });

    try {
      render(<BarcodeScanner onScan={vi.fn()} />);
      const input = screen.getByLabelText("Barcode or search input");

      fireEvent.change(input, { target: { value: "111111" } });
      fireEvent.submit(input.closest("form")!);

      expect(audioCtxConstructions).toBe(1);
      expect(oscillators).toHaveLength(2);
      expect(oscillators[0].frequency.setValueAtTime).toHaveBeenCalledWith(880, 1.0);
      expect(oscillators[1].frequency.setValueAtTime).toHaveBeenCalledWith(1318.5, 1.05);
      expect(gains[0].gain.exponentialRampToValueAtTime).toHaveBeenCalledTimes(2);
      expect(vibrateMock).toHaveBeenCalledWith(20);

      // Second scan reuses the same AudioContext
      fireEvent.change(input, { target: { value: "222222" } });
      fireEvent.submit(input.closest("form")!);
      expect(audioCtxConstructions).toBe(1);
      expect(oscillators).toHaveLength(4);
    } finally {
      if (origAudioCtx) {
        Object.defineProperty(window, "AudioContext", origAudioCtx);
      } else {
        delete (window as unknown as Record<string, unknown>).AudioContext;
      }
      if (origVibrate) {
        Object.defineProperty(navigator, "vibrate", origVibrate);
      } else {
        delete (navigator as unknown as Record<string, unknown>).vibrate;
      }
    }
  });

  it("holds Purchase camera open for 220ms while locking out duplicate decodes and recovers on resolve error", async () => {
    const origSecure = Object.getOwnPropertyDescriptor(window, "isSecureContext");
    const origMediaDevices = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
    const origBarcodeDetector = Object.getOwnPropertyDescriptor(window, "BarcodeDetector");

    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("max-width: 767px"),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
    const stream = {
      getTracks: () => [{ stop: vi.fn(), getCapabilities: () => ({}), getSettings: () => ({}) }],
      getVideoTracks: () => [],
    };
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        getUserMedia: vi.fn().mockResolvedValue(stream),
        enumerateDevices: vi.fn().mockResolvedValue([]),
      },
      configurable: true,
    });
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});

    let shouldFailResolve = true;
    const resolveCalls: string[] = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/scan/resolve") {
        const body = JSON.parse(String(init?.body || "{}"));
        resolveCalls.push(body.input);
        if (shouldFailResolve) {
          return new Response(JSON.stringify({ error: "Network fail" }), { status: 500 });
        }
        return new Response(
          JSON.stringify({
            kind: "barcode",
            variant_id: 10,
            variant_name: "11 oz Bag",
            barcode: { id: 1, variant_id: 10, barcode: "028400156363", default_quantity: 1 },
            product: {
              id: 3,
              name: "Tortilla Chips",
              default_location_id: 1,
              label_print_mode: "none",
              use_average_for_due_date: true,
              default_due_days: null,
              calculated_due_days: null,
            },
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ products: [], store_layouts: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    let detectedCode = "011111111111";
    class PurchaseBarcodeDetector {
      static async getSupportedFormats() {
        return ["upc_a"];
      }
      detect() {
        return Promise.resolve([{ rawValue: detectedCode, format: "upc_a" }]);
      }
    }
    Object.defineProperty(window, "BarcodeDetector", {
      value: PurchaseBarcodeDetector,
      configurable: true,
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    try {
      const { container } = render(
        <QueryClientProvider client={qc}>
          <ScannerDrawer
            open={true}
            initialMode="purchase"
            onClose={() => {}}
            categories={[]}
            locations={[{ id: 1, name: "Pantry", parent_id: null, is_freezer: false, hierarchy_name: "Pantry" }]}
          />
        </QueryClientProvider>
      );

      await waitFor(() => expect(container.querySelector("video")).toBeInTheDocument());
      const video = container.querySelector("video")!;
      Object.defineProperty(video, "readyState", { value: 4, configurable: true });
      Object.defineProperty(video, "videoWidth", { value: 1280, configurable: true });
      Object.defineProperty(video, "videoHeight", { value: 720, configurable: true });

      // Failed resolve unlocks decoding and keeps camera active
      await waitFor(() => expect(resolveCalls).toContain("011111111111"), { timeout: 2000 });
      await screen.findByText(/Network fail/i);
      expect(screen.getByRole("button", { name: "Stop camera" })).toBeInTheDocument();

      // Now succeed on a new barcode and verify ~220ms hold + decode lockout before collapse
      shouldFailResolve = false;
      detectedCode = "028400156363";
      await waitFor(() => expect(resolveCalls).toContain("028400156363"), { timeout: 2000 });
      await screen.findByText(/Confirm & Add:/);
      // Pause was triggered on video during hold, and camera collapses cleanly after ~220ms
      expect(pauseSpy).toHaveBeenCalled();
      await waitFor(
        () => expect(screen.getByRole("button", { name: "Start camera" })).toBeInTheDocument(),
        { timeout: 1000 }
      );
    } finally {
      if (origSecure) Object.defineProperty(window, "isSecureContext", origSecure);
      if (origMediaDevices) Object.defineProperty(navigator, "mediaDevices", origMediaDevices);
      if (origBarcodeDetector) {
        Object.defineProperty(window, "BarcodeDetector", origBarcodeDetector);
      } else {
        delete (window as unknown as Record<string, unknown>).BarcodeDetector;
      }
    }
  });

  it("holds BarcodeScanModal locked-on frame for ~220ms on camera capture before closing", async () => {
    const origSecure = Object.getOwnPropertyDescriptor(window, "isSecureContext");
    const origMediaDevices = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
    const origBarcodeDetector = Object.getOwnPropertyDescriptor(window, "BarcodeDetector");

    Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
    const stream = {
      getTracks: () => [{ stop: vi.fn(), getCapabilities: () => ({}), getSettings: () => ({}) }],
      getVideoTracks: () => [],
    };
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        getUserMedia: vi.fn().mockResolvedValue(stream),
        enumerateDevices: vi.fn().mockResolvedValue([]),
      },
      configurable: true,
    });
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});

    let frame = 0;
    class ModalBarcodeDetector {
      static async getSupportedFormats() {
        return ["upc_a"];
      }
      detect() {
        frame += 1;
        return Promise.resolve([
          {
            rawValue: frame === 1 ? "049000028904" : "099999999999",
            format: "upc_a",
          },
        ]);
      }
    }
    Object.defineProperty(window, "BarcodeDetector", {
      value: ModalBarcodeDetector,
      configurable: true,
    });

    const onCapture = vi.fn();
    const onClose = vi.fn();
    try {
      const { container } = render(
        <BarcodeScanModal
          open={true}
          defaultCameraEnabled={true}
          onCapture={onCapture}
          onClose={onClose}
        />
      );
      const video = container.querySelector("video")!;
      Object.defineProperty(video, "readyState", { value: 4, configurable: true });
      Object.defineProperty(video, "videoWidth", { value: 1280, configurable: true });
      Object.defineProperty(video, "videoHeight", { value: 720, configurable: true });

      // Lock-on overlay appears first while onClose waits ~220ms
      await waitFor(() => expect(screen.getByTestId("scan-lockon-overlay")).toBeInTheDocument(), {
        timeout: 2000,
      });
      expect(onCapture).not.toHaveBeenCalled();

      await waitFor(() => expect(onCapture).toHaveBeenCalledWith("049000028904"), { timeout: 1000 });
      expect(onCapture).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      if (origSecure) Object.defineProperty(window, "isSecureContext", origSecure);
      if (origMediaDevices) Object.defineProperty(navigator, "mediaDevices", origMediaDevices);
      if (origBarcodeDetector) {
        Object.defineProperty(window, "BarcodeDetector", origBarcodeDetector);
      } else {
        delete (window as unknown as Record<string, unknown>).BarcodeDetector;
      }
    }
  });

  it("pre-selects the target location when opened in Inventory mode from an Audit action", () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          requestedMode="inventory"
          defaultLocationId={2}
          onClose={() => {}}
          categories={[]}
          locations={[
            { id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" },
            { id: 2, name: "Pantry", parent_id: null, is_freezer: false, hierarchy_name: "Kitchen > Pantry" },
          ]}
        />
      </QueryClientProvider>
    );

    expect(screen.getByRole("button", { name: "Audit location" })).toHaveTextContent("Kitchen > Pantry");
  });

  it("does not pre-select a location when no defaultLocationId is supplied", () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          requestedMode="inventory"
          onClose={() => {}}
          categories={[]}
          locations={[{ id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" }]}
        />
      </QueryClientProvider>
    );

    expect(screen.getByRole("button", { name: "Audit location" })).toHaveTextContent("-- Choose location --");
  });

  it("prompts optional Item Name in Put Away Immediately for use_item_names products, hides it in Cart and Create Product, and shows item names in Consume/Transfer", async () => {
    const purchaseBodies: Array<Record<string, unknown>> = [];
    const leftoverProduct = {
      id: 91,
      name: "Leftovers",
      category_id: 1,
      category_name: "Prepared",
      default_location_id: 1,
      default_location_name: "Freezer",
      default_due_days: 7,
      default_due_days_on_open: null,
      default_due_days_on_freeze: null,
      default_due_days_on_thaw: null,
      use_average_for_due_date: false,
      use_item_names: true,
      label_print_mode: "per_item",
      minimum_value: null,
      manually_added_to_shopping_list: false,
      volume_value: null,
      volume_unit: null,
      weight_value: null,
      weight_unit: null,
      length_value: null,
      length_unit: null,
      count_value: null,
      count_unit: null,
      in_stock_count: 2,
      next_due_on_date: "2026-12-01",
      on_shopping_list: false,
      low_stock: false,
      low_stock_amount: null,
      due_soon: false,
      overdue: false,
    };
    const soupItem = {
      id: 501,
      product_id: 91,
      product_name: "Leftovers",
      name: "Chicken Tortilla Soup",
      variant_id: null,
      variant_name: "",
      location_id: 1,
      location_name: "Freezer",
      purchased_on_date: "2026-11-24",
      opened_on_date: null,
      due_on_date: "2026-12-01",
      consumed_on_date: null,
      notes: null,
    };

    const chiliItem = {
      ...soupItem,
      id: 502,
      name: "Beef Chili",
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/status") {
          return new Response(JSON.stringify({ initialized: true, oidc_enabled: false, oidc_force: false, printers_enabled: false, user: { id: 1, email: "a@b.c", role: "admin" } }), { status: 200 });
        }
        if (url === "/api/categories") {
          return new Response(JSON.stringify({ categories: [{ id: 1, name: "Prepared", parent_id: null, hierarchy_name: "Prepared" }] }), { status: 200 });
        }
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations: [{ id: 1, name: "Freezer", parent_id: null, is_freezer: true, hierarchy_name: "Freezer" }] }), { status: 200 });
        }
        if (url === "/api/store-layouts" || url === "/api/stores") {
          return new Response(JSON.stringify({ store_layouts: [], stores: [] }), { status: 200 });
        }
        if (url === "/api/shopping") {
          return new Response(JSON.stringify({ shopping: { cart_items: [], shopping_list: [] } }), { status: 200 });
        }
        if (url.startsWith("/api/products?status=all&q=Leftovers")) {
          return new Response(JSON.stringify({ products: [leftoverProduct] }), { status: 200 });
        }
        if (url.startsWith("/api/products?status=all&q=BrandNewBatch")) {
          return new Response(JSON.stringify({ products: [] }), { status: 200 });
        }
        if (url === "/api/products/91") {
          return new Response(JSON.stringify({ product: leftoverProduct, variants: [], items: [soupItem, chiliItem] }), { status: 200 });
        }
        if (url === "/api/scan/resolve" && init?.method === "POST") {
          const body = JSON.parse(String(init.body));
          if (body.input === "http://itemized.local/go/i/501") {
            return new Response(JSON.stringify({ kind: "item", item: soupItem, product: leftoverProduct }), { status: 200 });
          }
          if (body.input === "http://itemized.local/go/i/502") {
            return new Response(JSON.stringify({ kind: "item", item: chiliItem, product: leftoverProduct }), { status: 200 });
          }
          return new Response(JSON.stringify({ kind: "unknown" }), { status: 200 });
        }
        if (url === "/api/items/502/consume" && init?.method === "POST") {
          return new Response(JSON.stringify({ item: { ...chiliItem, consumed_on_date: "2026-11-28" }, previous: chiliItem }), { status: 200 });
        }
        if (url === "/api/workflows/purchase" && init?.method === "POST") {
          const body = JSON.parse(String(init.body));
          purchaseBodies.push(body);
          return new Response(JSON.stringify({ product: leftoverProduct, items: [{ ...soupItem, name: body.name ?? null }] }), { status: 201 });
        }
        return new Response(JSON.stringify({ products: [], items: [] }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          onClose={() => {}}
          categories={[{ id: 1, name: "Prepared", parent_id: null, hierarchy_name: "Prepared" }]}
          locations={[{ id: 1, name: "Freezer", parent_id: null, is_freezer: true, hierarchy_name: "Freezer" }]}
        />
      </QueryClientProvider>
    );

    const input = screen.getByPlaceholderText("Scan barcode or type to search...");
    fireEvent.change(input, { target: { value: "Leftovers" } });
    fireEvent.submit(input.closest("form")!);

    const hitBtn = await screen.findByRole("button", { name: /Leftovers/i });
    fireEvent.click(hitBtn);

    // Put Away Immediately shows optional Item Name; Add to Cart hides it
    const itemNameInput = await screen.findByLabelText("Item Name") as HTMLInputElement;
    expect(itemNameInput.required).toBe(false);

    fireEvent.click(screen.getByRole("radio", { name: "Add to Cart" }));
    expect(screen.queryByLabelText("Item Name")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: "Put Away Immediately" }));
    fireEvent.change(screen.getByLabelText("Item Name"), { target: { value: "Chicken Tortilla Soup" } });
    fireEvent.click(screen.getByRole("button", { name: /Confirm & Add \(1\)/i }));

    await waitFor(() => expect(purchaseBodies).toHaveLength(1));
    expect(purchaseBodies[0].name).toBe("Chicken Tortilla Soup");
    expect(await screen.findByText(/Added 1 × Leftovers — Chicken Tortilla Soup/i)).toBeInTheDocument();

    // Inline Create New Product never shows Name individual items toggle
    fireEvent.change(input, { target: { value: "BrandNewBatch" } });
    fireEvent.submit(input.closest("form")!);
    expect(await screen.findByText(/Create Product & Add Items/i)).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /Name individual items/i })).not.toBeInTheDocument();

    // Switch to Transfer -> scan named item -> displays product + item name in staged list and status
    fireEvent.click(screen.getByRole("button", { name: "Transfer" }));
    const transferInput = screen.getByPlaceholderText("Scan barcode or type to search...");
    fireEvent.change(transferInput, { target: { value: "http://itemized.local/go/i/501" } });
    fireEvent.submit(transferInput.closest("form")!);
    expect(await screen.findByText(/Added Leftovers — Chicken Tortilla Soup to transfer list\./i)).toBeInTheDocument();
    expect(screen.getByTestId("transfer-staged-list")).toHaveTextContent("— Chicken Tortilla Soup");

    // Switch to Consume -> scan named item -> toast includes product + item name
    fireEvent.click(screen.getByRole("button", { name: "Consume" }));
    const consumeInput = screen.getByPlaceholderText("Scan barcode or type to search...");
    fireEvent.change(consumeInput, { target: { value: "http://itemized.local/go/i/502" } });
    fireEvent.submit(consumeInput.closest("form")!);
    expect(await screen.findByText(/Consumed Leftovers — Beef Chili/i)).toBeInTheDocument();
  });

  it("displays Quick Add chips for barcode-less products in idle Purchase mode and hides them in other modes or when empty", async () => {
    const bananas = {
      id: 201,
      name: "Bananas",
      category_id: 1,
      category_name: "Produce",
      default_location_id: 1,
      default_location_name: "Pantry",
      default_due_days: 5,
      calculated_due_days: null,
      default_due_days_on_open: null,
      default_due_days_on_freeze: null,
      default_due_days_on_thaw: null,
      use_average_for_due_date: false,
      use_item_names: false,
      label_print_mode: "none" as const,
      minimum_value: null,
      manually_added_to_shopping_list: false,
      volume_value: null,
      volume_unit: null,
      weight_value: null,
      weight_unit: null,
      length_value: null,
      length_unit: null,
      count_value: null,
      count_unit: null,
      in_stock_count: 0,
      next_due_on_date: null,
      on_shopping_list: false,
      low_stock: false,
      low_stock_amount: null,
      due_soon: false,
      overdue: false,
    };
    const leftovers = {
      ...bananas,
      id: 202,
      name: "Leftovers",
      use_item_names: true,
    };

    let emptyMode = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/workflows/purchase/shortcuts?limit=8") {
          return new Response(
            JSON.stringify({ products: emptyMode ? [] : [bananas, leftovers] }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ products: [] }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { unmount } = render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          onClose={() => {}}
          categories={[{ id: 1, name: "Produce", parent_id: null, hierarchy_name: "Produce" }]}
          locations={[{ id: 1, name: "Pantry", parent_id: null, is_freezer: false, hierarchy_name: "Pantry" }]}
        />
      </QueryClientProvider>
    );

    const strip = await screen.findByTestId("purchase-quick-add");
    expect(strip).toHaveTextContent("Quick Add");
    const chipButtons = Array.from(strip.querySelectorAll("button"));
    expect(chipButtons.map((b) => b.textContent?.trim())).toEqual(["Bananas", "Leftovers"]);

    // Switching to other modes hides the Quick Add strip.
    fireEvent.click(screen.getByRole("button", { name: "Consume" }));
    expect(screen.queryByTestId("purchase-quick-add")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: "Open" }));
    expect(screen.queryByTestId("purchase-quick-add")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Transfer" }));
    expect(screen.queryByTestId("purchase-quick-add")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Audit" }));
    expect(screen.queryByTestId("purchase-quick-add")).not.toBeInTheDocument();

    // Switching back to Purchase shows it again.
    fireEvent.click(screen.getByRole("button", { name: "Purchase" }));
    expect(await screen.findByTestId("purchase-quick-add")).toBeInTheDocument();

    // Tapping a chip hides the Quick Add strip while PurchaseItemForm is active.
    fireEvent.click(screen.getByRole("button", { name: "Bananas" }));
    expect(await screen.findByText("Confirm & Add: Bananas")).toBeInTheDocument();
    expect(screen.queryByTestId("purchase-quick-add")).not.toBeInTheDocument();

    // When API returns zero barcode-less products, no strip or empty wrapper renders.
    emptyMode = true;
    unmount();
    const qcEmpty = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qcEmpty}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          onClose={() => {}}
          categories={[{ id: 1, name: "Produce", parent_id: null, hierarchy_name: "Produce" }]}
          locations={[{ id: 1, name: "Pantry", parent_id: null, is_freezer: false, hierarchy_name: "Pantry" }]}
        />
      </QueryClientProvider>
    );
    await waitFor(() =>
      expect(screen.queryByTestId("purchase-quick-add")).not.toBeInTheDocument()
    );
    expect(screen.getByTestId("scanner-body").children.length).toBe(2);
  });

  it("opens PurchaseItemForm from a standard shortcut chip (pausing/resuming active camera) and auto-switches use_item_names shortcuts to Put Away Immediately with Item Name focused", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("max-width: 767px"),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));

    const bananas = {
      id: 301,
      name: "Bananas",
      category_id: 1,
      category_name: "Produce",
      default_location_id: 1,
      default_location_name: "Pantry",
      default_due_days: 5,
      calculated_due_days: null,
      default_due_days_on_open: null,
      default_due_days_on_freeze: null,
      default_due_days_on_thaw: null,
      use_average_for_due_date: false,
      use_item_names: false,
      label_print_mode: "none" as const,
      minimum_value: null,
      manually_added_to_shopping_list: false,
      volume_value: null,
      volume_unit: null,
      weight_value: null,
      weight_unit: null,
      length_value: null,
      length_unit: null,
      count_value: null,
      count_unit: null,
      in_stock_count: 0,
      next_due_on_date: null,
      on_shopping_list: false,
      low_stock: false,
      low_stock_amount: null,
      due_soon: false,
      overdue: false,
    };
    const leftovers = {
      ...bananas,
      id: 302,
      name: "Leftovers",
      default_location_id: 2,
      default_location_name: "Freezer",
      default_due_days: 4,
      use_item_names: true,
    };

    const purchaseBodies: Array<Record<string, unknown>> = [];
    let shortcutsCalls = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/status") {
          return new Response(
            JSON.stringify({
              initialized: true,
              oidc_enabled: false,
              oidc_force: false,
              printers_enabled: false,
              user: { id: 1, email: "a@b.c", role: "admin" },
            }),
            { status: 200 }
          );
        }
        if (url === "/api/workflows/purchase/shortcuts?limit=8") {
          shortcutsCalls += 1;
          return new Response(
            JSON.stringify({ products: [bananas, leftovers] }),
            { status: 200 }
          );
        }
        if (url === "/api/store-layouts") {
          return new Response(JSON.stringify({ store_layouts: [] }), { status: 200 });
        }
        if (url === "/api/shopping") {
          return new Response(
            JSON.stringify({ shopping: { cart_items: [], shopping_list: [] } }),
            { status: 200 }
          );
        }
        if (url === "/api/products/301") {
          return new Response(JSON.stringify({ product: bananas, variants: [], items: [] }), { status: 200 });
        }
        if (url === "/api/products/302") {
          return new Response(JSON.stringify({ product: leftovers, variants: [], items: [] }), { status: 200 });
        }
        if (url === "/api/workflows/purchase" && init?.method === "POST") {
          const body = JSON.parse(String(init.body));
          purchaseBodies.push(body);
          const prod = body.product_id === 301 ? bananas : leftovers;
          return new Response(
            JSON.stringify({
              product: prod,
              items: [{ id: 800 + purchaseBodies.length, product_id: prod.id, product_name: prod.name, name: body.name ?? null }],
              print_warnings: [],
            }),
            { status: 201 }
          );
        }
        return new Response(JSON.stringify({ products: [] }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          defaultPurchaseDestination="cart"
          onClose={() => {}}
          categories={[{ id: 1, name: "Produce", parent_id: null, hierarchy_name: "Produce" }]}
          locations={[
            { id: 1, name: "Pantry", parent_id: null, is_freezer: false, hierarchy_name: "Pantry" },
            { id: 2, name: "Freezer", parent_id: null, is_freezer: true, hierarchy_name: "Freezer" },
          ]}
        />
      </QueryClientProvider>
    );

    expect(screen.getByRole("button", { name: "Stop camera" })).toBeInTheDocument();
    const callsBeforeSubmit = await waitFor(() => {
      expect(screen.getByRole("button", { name: "Bananas" })).toBeInTheDocument();
      return shortcutsCalls;
    });

    // 1. Standard barcode-less chip stays in Add to Cart? Wait: test Put Away Immediately after switching or test Cart vs Immediate:
    // Tapping Leftovers (use_item_names: true) while Add to Cart is active switches to Put Away Immediately and focuses Item Name.
    fireEvent.click(screen.getByRole("button", { name: "Leftovers" }));
    await screen.findByText("Confirm & Add: Leftovers");
    expect(screen.getByRole("button", { name: "Start camera" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Put Away Immediately" })).toHaveAttribute("aria-checked", "true");
    const itemNameInput = await screen.findByLabelText("Item Name");
    expect(itemNameInput).toHaveFocus();

    fireEvent.change(itemNameInput, { target: { value: "Beef Chili" } });
    fireEvent.click(screen.getByRole("button", { name: /Confirm & Add \(1\)/i }));

    await waitFor(() => expect(purchaseBodies).toHaveLength(1));
    expect(purchaseBodies[0].product_id).toBe(302);
    expect(purchaseBodies[0].name).toBe("Beef Chili");
    await waitFor(() => expect(screen.getByRole("button", { name: "Stop camera" })).toBeInTheDocument());
    await waitFor(() => expect(shortcutsCalls).toBeGreaterThan(callsBeforeSubmit));

    // 2. Standard barcode-less chip (Bananas) opens Confirm & Add pre-selected and submits in active destination.
    fireEvent.click(await screen.findByRole("button", { name: "Bananas" }));
    await screen.findByText("Confirm & Add: Bananas");
    expect(screen.queryByLabelText("Item Name")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start camera" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Confirm & Add \(1\)/i }));
    await waitFor(() => expect(purchaseBodies).toHaveLength(2));
    expect(purchaseBodies[1].product_id).toBe(301);
    await waitFor(() => expect(screen.getByRole("button", { name: "Stop camera" })).toBeInTheDocument());
  });

  it("reveals opt-in default-location toggle in immediate Purchase when selecting a non-default location and sends set_as_default_location only when checked", async () => {
    const purchaseBodies: Record<string, unknown>[] = [];
    const milkProduct = {
      id: 401,
      name: "Whole Milk",
      category_id: 1,
      category_name: "Dairy",
      default_location_id: 1,
      default_location_name: "Fridge",
      default_due_days: 7,
      calculated_due_days: null,
      default_due_days_on_freeze: 60,
      default_due_days_on_thaw: null,
      use_average_for_due_date: false,
      label_print_mode: "none",
      minimum_value: null,
      manually_added_to_shopping_list: false,
      in_stock_count: 1,
      low_stock: false,
      on_shopping_list: false,
      created_at: "",
      updated_at: "",
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/status") {
          return new Response(JSON.stringify({ printers_enabled: false }), { status: 200 });
        }
        if (url.startsWith("/api/workflows/purchase/shortcuts")) {
          return new Response(JSON.stringify({ products: [] }), { status: 200 });
        }
        if (url === "/api/shopping") {
          return new Response(JSON.stringify({ shopping: { cart_items: [], shopping_list: [] } }), { status: 200 });
        }
        if (url.startsWith("/api/products?status=all&q=")) {
          return new Response(JSON.stringify({ products: [milkProduct] }), { status: 200 });
        }
        if (url === "/api/products/401") {
          return new Response(JSON.stringify({ product: milkProduct, variants: [], items: [] }), { status: 200 });
        }
        if (url === "/api/workflows/purchase" && init?.method === "POST") {
          const body = JSON.parse(String(init.body));
          purchaseBodies.push(body);
          return new Response(
            JSON.stringify({
              product: { ...milkProduct, default_location_id: body.set_as_default_location ? body.location_id : milkProduct.default_location_id },
              items: [{ id: 901, product_id: 401, product_name: "Whole Milk", location_id: body.location_id }],
            }),
            { status: 201 }
          );
        }
        return new Response(JSON.stringify({ products: [], items: [] }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          defaultPurchaseDestination="immediate"
          onClose={() => {}}
          categories={[{ id: 1, name: "Dairy", parent_id: null, hierarchy_name: "Dairy" }]}
          locations={[
            { id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" },
            { id: 2, name: "Chest Freezer", parent_id: null, is_freezer: true, hierarchy_name: "Chest Freezer" },
          ]}
        />
      </QueryClientProvider>
    );

    const searchAndPickMilk = async (query: string) => {
      const input = screen.getByPlaceholderText("Scan barcode or type to search...");
      fireEvent.change(input, { target: { value: query } });
      fireEvent.submit(input.closest("form")!);
      fireEvent.click(await screen.findByRole("button", { name: /Whole Milk/i }));
      await screen.findByText("Confirm & Add: Whole Milk");
    };

    // 1. Matching default hides toggle; switching to Chest Freezer reveals unchecked toggle; submitting unchecked omits flag.
    await searchAndPickMilk("Whole Milk");
    expect(screen.queryByRole("checkbox", { name: /default location/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Purchase location" }));
    fireEvent.click(await screen.findByText("Chest Freezer"));

    const toggle = screen.getByRole("checkbox", {
      name: /Also set as default location for Whole Milk/i,
    });
    expect(toggle).not.toBeChecked();

    fireEvent.click(screen.getByRole("button", { name: /Confirm & Add \(1\)/i }));
    await waitFor(() => expect(purchaseBodies).toHaveLength(1));
    expect(purchaseBodies[0].location_id).toBe(2);
    expect(purchaseBodies[0].set_as_default_location).toBeUndefined();

    // 2. Re-pick Whole Milk (distinct query avoids scanner duplicate-input debounce), select Chest Freezer, check toggle, submit -> sends set_as_default_location: true.
    await searchAndPickMilk("Milk");
    fireEvent.click(screen.getByRole("button", { name: "Purchase location" }));
    fireEvent.click(await screen.findByText("Chest Freezer"));
    fireEvent.click(
      screen.getByRole("checkbox", { name: /Also set as default location for Whole Milk/i })
    );
    fireEvent.click(screen.getByRole("button", { name: /Confirm & Add \(1\)/i }));

    await waitFor(() => expect(purchaseBodies).toHaveLength(2));
    expect(purchaseBodies[1].location_id).toBe(2);
    expect(purchaseBodies[1].set_as_default_location).toBe(true);
  });

  it("honors device-local Scanner Camera On on desktop and Off on mobile with input focus", () => {
    const stubMatchMedia = (isMobile: boolean) => {
      vi.stubGlobal(
        "matchMedia",
        vi.fn((query: string) => ({
          matches: isMobile && (query.includes("max-width: 767px") || query.includes("pointer: coarse")),
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        }))
      );
    };

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    // On on desktop auto-starts camera and still allows manual stop
    window.localStorage.setItem(SCANNER_CAMERA_DEFAULT_STORAGE_KEY, "on");
    stubMatchMedia(false);
    const { unmount } = render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="consume"
          onClose={() => {}}
          categories={[]}
          locations={[]}
        />
      </QueryClientProvider>
    );
    expect(screen.getByRole("button", { name: "Stop camera" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Stop camera" }));
    expect(screen.getByRole("button", { name: "Start camera" })).toBeInTheDocument();

    // Off on mobile keeps camera hidden, focuses input on open, and allows manual start
    unmount();
    window.localStorage.setItem(SCANNER_CAMERA_DEFAULT_STORAGE_KEY, "off");
    stubMatchMedia(true);
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="consume"
          onClose={() => {}}
          categories={[]}
          locations={[]}
        />
      </QueryClientProvider>
    );
    expect(screen.getByRole("button", { name: "Start camera" })).toBeInTheDocument();
    expect(screen.getByLabelText("Barcode or search input")).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Start camera" }));
    expect(screen.getByRole("button", { name: "Stop camera" })).toBeInTheDocument();
  });

  it("pins active workflow actions in scanner-modal-footer, omits footer when idle, and returns focus when camera is off", async () => {
    window.localStorage.setItem(SCANNER_CAMERA_DEFAULT_STORAGE_KEY, "off");
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({
        matches: false,
        media: "",
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }))
    );

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/workflows/purchase/shortcuts?limit=8") {
          return new Response(JSON.stringify({ products: [] }), { status: 200 });
        }
        if (url === "/api/scan/resolve") {
          return new Response(
            JSON.stringify({
              kind: "barcode",
              variant_id: 10,
              variant_name: "1 gal",
              barcode: { barcode: "011110416605", default_quantity: 1 },
              product: {
                id: 1,
                name: "Whole Milk",
                category_id: 1,
                default_location_id: 1,
                label_print_mode: "none",
              },
              items: [
                { id: 101, product_id: 1, product_name: "Whole Milk", variant_id: 10, location_id: 1 },
              ],
            }),
            { status: 200 }
          );
        }
        if (url === "/api/workflows/purchase") {
          return new Response(
            JSON.stringify({
              product: { id: 1, name: "Whole Milk" },
              items: [{ id: 201 }],
            }),
            { status: 200 }
          );
        }
        if (url === "/api/items/bulk") {
          return new Response(JSON.stringify({ processed: 1 }), { status: 200 });
        }
        if (url === "/api/workflows/inventory/summary") {
          return new Response(
            JSON.stringify({ to_consume: [], to_transfer: [], to_confirm: [], to_create: [] }),
            { status: 200 }
          );
        }
        if (url === "/api/workflows/inventory/apply") {
          return new Response(JSON.stringify({ consumed: 0, transferred: 0, created: 0 }), { status: 200 });
        }
        return new Response(JSON.stringify({ store_layouts: [], locations: [] }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          defaultPurchaseDestination="immediate"
          onClose={() => {}}
          categories={[{ id: 1, name: "Dairy", parent_id: null, hierarchy_name: "Dairy" }]}
          locations={[
            { id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" },
            { id: 2, name: "Pantry", parent_id: null, is_freezer: false, hierarchy_name: "Pantry" },
          ]}
        />
      </QueryClientProvider>
    );

    const scanInput = screen.getByLabelText("Barcode or search input");
    const body = screen.getByTestId("scanner-body");
    const scannerSheet = screen.getByRole("dialog", { name: "Scanner" }).firstElementChild!;

    // Idle Purchase omits the footer and still respects bottom safe area
    expect(screen.queryByTestId("scanner-modal-footer")).not.toBeInTheDocument();
    expect(scannerSheet.className).toContain("pb-[env(safe-area-inset-bottom)]");
    expect(scannerSheet.className).toContain("sm:pb-0");

    // Active Purchase renders Confirm & Add in pinned footer outside scanner-body and returns focus after submit
    fireEvent.change(scanInput, { target: { value: "011110416605" } });
    fireEvent.submit(scanInput.closest("form")!);
    const purchaseFooter = await screen.findByTestId("scanner-modal-footer");
    expect(body).not.toContainElement(purchaseFooter);
    expect(scannerSheet.className).toContain("pb-[env(safe-area-inset-bottom)]");
    expect(scannerSheet.className).toContain("sm:pb-0");
    const confirmBtn = within(purchaseFooter).getByRole("button", { name: "Confirm & Add (1)" });
    confirmBtn.focus();
    fireEvent.click(confirmBtn);
    await waitFor(() => expect(screen.getByText(/Added 1 × Whole Milk/)).toBeInTheDocument());
    await waitFor(() => expect(scanInput).toHaveFocus());
    expect(screen.queryByTestId("scanner-modal-footer")).not.toBeInTheDocument();

    // Mode switch to Consume omits footer when idle and keeps focus on scanner input
    fireEvent.click(screen.getByRole("button", { name: "Consume" }));
    expect(screen.queryByTestId("scanner-modal-footer")).not.toBeInTheDocument();
    await waitFor(() => expect(scanInput).toHaveFocus());

    // Consume candidate apply renders in pinned footer and returns focus after apply (distinct barcode avoids debounce)
    fireEvent.change(scanInput, { target: { value: "011110416606" } });
    fireEvent.submit(scanInput.closest("form")!);
    const consumeFooter = await screen.findByTestId("scanner-modal-footer");
    expect(body).not.toContainElement(consumeFooter);
    const applyConsumeBtn = within(consumeFooter).getByRole("button", { name: "Apply consume (1)" });
    applyConsumeBtn.focus();
    fireEvent.click(applyConsumeBtn);
    await waitFor(() => expect(screen.getByText("Updated 1 item(s).")).toBeInTheDocument());
    await waitFor(() => expect(scanInput).toHaveFocus());
    expect(screen.queryByTestId("scanner-modal-footer")).not.toBeInTheDocument();

    // Transfer renders Add to Transfer List and Complete Transfer in pinned footer and returns focus
    fireEvent.click(screen.getByRole("button", { name: "Transfer" }));
    const transferFooterIdle = screen.getByTestId("scanner-modal-footer");
    expect(body).not.toContainElement(transferFooterIdle);
    expect(within(transferFooterIdle).getByRole("button", { name: "Complete Transfer (0)" })).toBeDisabled();

    fireEvent.change(scanInput, { target: { value: "011110416607" } });
    fireEvent.submit(scanInput.closest("form")!);
    const addTransferBtn = await within(screen.getByTestId("scanner-modal-footer")).findByRole("button", {
      name: "Add to Transfer List (1)",
    });
    addTransferBtn.focus();
    fireEvent.click(addTransferBtn);
    await waitFor(() => expect(scanInput).toHaveFocus());

    // Audit omits footer before review, pins Apply Reconciliation during review, and returns focus after apply
    fireEvent.click(screen.getByRole("button", { name: "Audit" }));
    expect(screen.queryByTestId("scanner-modal-footer")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Audit location" }));
    fireEvent.click(await screen.findByText("Fridge"));
    fireEvent.click(screen.getByRole("button", { name: "Review Reconciliation" }));
    const auditFooter = await screen.findByTestId("scanner-modal-footer");
    expect(body).not.toContainElement(auditFooter);
    const applyAuditBtn = within(auditFooter).getByRole("button", { name: "Apply Reconciliation" });
    applyAuditBtn.focus();
    fireEvent.click(applyAuditBtn);
    await waitFor(() => expect(screen.getByText(/Audit applied:/)).toBeInTheDocument());
    await waitFor(() => expect(scanInput).toHaveFocus());
    expect(screen.queryByTestId("scanner-modal-footer")).not.toBeInTheDocument();
  });

  it("auto-fills purchase location and freezer toggle from category default after LLM classification", async () => {
    const categories = [
      {
        id: 1,
        name: "Frozen Foods",
        parent_id: null,
        hierarchy_name: "Frozen Foods",
        default_location_id: 2,
        default_location_name: "Kitchen > Freezer",
        effective_default_location_id: 2,
        effective_default_location_name: "Kitchen > Freezer",
        default_location_inherited: false,
      },
    ];
    const locations = [
      { id: 1, name: "Pantry", parent_id: null, is_freezer: false, hierarchy_name: "Pantry" },
      { id: 2, name: "Freezer", parent_id: null, is_freezer: true, hierarchy_name: "Kitchen > Freezer" },
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/scan/resolve") {
          const body = JSON.parse(String(init?.body || "{}"));
          return new Response(JSON.stringify({ kind: "unknown", barcode: body.input }), { status: 200 });
        }
        if (url === "/api/upc/lookup") {
          return new Response(
            JSON.stringify({
              found: true,
              result: { title: "Frozen Peas", measurement: "12 oz" },
            }),
            { status: 200 }
          );
        }
        if (url === "/api/upc/classify") {
          return new Response(
            JSON.stringify({
              enabled: true,
              classification: {
                product_name: "Peas, Frozen",
                category_id: 1,
              },
            }),
            { status: 200 }
          );
        }
        if (url.startsWith("/api/categories/")) {
          return new Response(JSON.stringify({ fields: [] }), { status: 200 });
        }
        return new Response(JSON.stringify({ products: [] }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          defaultPurchaseDestination="cart"
          onClose={() => {}}
          categories={categories}
          locations={locations}
        />
      </QueryClientProvider>
    );

    const scanInput = screen.getByLabelText("Barcode or search input");
    fireEvent.change(scanInput, { target: { value: "012345678905" } });
    fireEvent.submit(scanInput.closest("form")!);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "New product category" })).toHaveTextContent("Frozen Foods");
    });
    expect(screen.getByRole("button", { name: "Default location" })).toHaveTextContent("Freezer");
    expect(screen.getByRole("checkbox", { name: /Going to freezer/i })).toBeChecked();
  });

  it("preserves manual location choice when a late LLM classification response arrives", async () => {
    let resolveClassify!: (value: Response) => void;
    const classifyPromise = new Promise<Response>((resolve) => {
      resolveClassify = resolve;
    });
    const categories = [
      {
        id: 1,
        name: "Frozen Foods",
        parent_id: null,
        hierarchy_name: "Frozen Foods",
        default_location_id: 2,
        default_location_name: "Freezer",
        effective_default_location_id: 2,
        effective_default_location_name: "Freezer",
        default_location_inherited: false,
      },
    ];
    const locations = [
      { id: 1, name: "Pantry", parent_id: null, is_freezer: false, hierarchy_name: "Pantry" },
      { id: 2, name: "Freezer", parent_id: null, is_freezer: true, hierarchy_name: "Freezer" },
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/scan/resolve") {
          const body = JSON.parse(String(init?.body || "{}"));
          return new Response(JSON.stringify({ kind: "unknown", barcode: body.input }), { status: 200 });
        }
        if (url === "/api/upc/lookup") {
          return new Response(JSON.stringify({ found: true, result: { title: "Late Item" } }), { status: 200 });
        }
        if (url === "/api/upc/classify") {
          return classifyPromise;
        }
        if (url.startsWith("/api/categories/")) {
          return new Response(JSON.stringify({ fields: [] }), { status: 200 });
        }
        return new Response(JSON.stringify({ products: [] }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          defaultPurchaseDestination="cart"
          onClose={() => {}}
          categories={categories}
          locations={locations}
        />
      </QueryClientProvider>
    );

    const scanInput = screen.getByLabelText("Barcode or search input");
    fireEvent.change(scanInput, { target: { value: "099888777666" } });
    fireEvent.submit(scanInput.closest("form")!);

    // User manually picks Pantry before LLM finishes.
    const locBtn = await screen.findByRole("button", { name: "Default location" });
    fireEvent.click(locBtn);
    fireEvent.click(within(screen.getByTestId("hierarchy-portal-menu")).getByRole("button", { name: "Pantry" }));
    expect(screen.getByRole("button", { name: "Default location" })).toHaveTextContent("Pantry");

    // Late LLM response arrives assigning Frozen Foods (Freezer).
    resolveClassify(
      new Response(
        JSON.stringify({
          enabled: true,
          classification: { product_name: "Late Item", category_id: 1 },
        }),
        { status: 200 }
      )
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "New product category" })).toHaveTextContent("Frozen Foods");
    });
    expect(screen.getByRole("button", { name: "Default location" })).toHaveTextContent("Pantry");
    expect(screen.getByRole("checkbox", { name: /Going to freezer/i })).not.toBeChecked();
  });

  it("hides Due Date and omits due_on_date for disabled products and inline new products with Track due dates OFF", async () => {
    const submittedPayloads: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/scan/resolve") {
          const body = JSON.parse(String(init?.body || "{}"));
          if (body.input === "000111222333") {
            return new Response(
              JSON.stringify({
                kind: "barcode",
                variant_id: 10,
                variant_name: "6-Roll",
                barcode: { id: 1, variant_id: 10, barcode: "000111222333", default_quantity: 1 },
                product: {
                  id: 77,
                  name: "Paper Towels",
                  category_id: 1,
                  category_name: "Household",
                  default_location_id: 1,
                  default_location_name: "Closet",
                  default_due_days: 14,
                  calculated_due_days: null,
                  default_due_days_on_open: null,
                  default_due_days_on_freeze: null,
                  default_due_days_on_thaw: null,
                  use_average_for_due_date: false,
                  disable_due_date: true,
                  label_print_mode: "per_item",
                  minimum_value: null,
                  manually_added_to_shopping_list: false,
                  volume_value: null,
                  volume_unit: null,
                  weight_value: null,
                  weight_unit: null,
                  length_value: null,
                  length_unit: null,
                  count_value: null,
                  count_unit: null,
                  in_stock_count: 1,
                  next_due_on_date: null,
                  on_shopping_list: false,
                  low_stock: false,
                  due_soon: false,
                  overdue: false,
                },
              }),
              { status: 200 }
            );
          }
          return new Response(JSON.stringify({ kind: "unknown" }), { status: 200 });
        }
        if (url === "/api/upc/lookup") {
          return new Response(JSON.stringify({ found: false }), { status: 200 });
        }
        if (url === "/api/upc/classify") {
          return new Response(JSON.stringify({ enabled: false }), { status: 200 });
        }
        if (url === "/api/workflows/purchase" && init?.method === "POST") {
          submittedPayloads.push(JSON.parse(String(init.body)));
          return new Response(JSON.stringify({ items: [{ id: 1 }], print_warnings: [] }), { status: 201 });
        }
        return new Response(JSON.stringify({ products: [], categories: [], locations: [] }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ScannerDrawer
          open={true}
          initialMode="purchase"
          defaultPurchaseDestination="immediate"
          onClose={() => {}}
          categories={[{ id: 1, name: "Household", parent_id: null, hierarchy_name: "Household" }]}
          locations={[{ id: 1, name: "Closet", parent_id: null, is_freezer: false, hierarchy_name: "Closet" }]}
        />
      </QueryClientProvider>
    );

    // (a) Existing disabled product hides Due Date and omits due_on_date.
    const scanInput = screen.getByLabelText("Barcode or search input");
    fireEvent.change(scanInput, { target: { value: "000111222333" } });
    fireEvent.submit(scanInput.closest("form")!);

    expect(await screen.findByText(/Confirm & Add: Paper Towels/i)).toBeInTheDocument();
    expect(screen.queryByLabelText("Due Date")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Confirm & Add/i }));
    await waitFor(() => expect(submittedPayloads).toHaveLength(1));
    expect(submittedPayloads[0]).not.toHaveProperty("due_on_date");

    // (b) Inline new product with Track due dates OFF hides Due Date and sends disable_due_date: true.
    fireEvent.change(scanInput, { target: { value: "000999888777" } });
    fireEvent.submit(scanInput.closest("form")!);

    fireEvent.change(await screen.findByLabelText("Product name"), { target: { value: "Foil" } });
    fireEvent.click(screen.getByRole("button", { name: "New product category" }));
    fireEvent.click(within(screen.getByTestId("hierarchy-portal-menu")).getByRole("button", { name: "Household" }));
    fireEvent.click(screen.getByRole("button", { name: "Purchase location" }));
    fireEvent.click(within(screen.getByTestId("hierarchy-portal-menu")).getByRole("button", { name: "Closet" }));

    fireEvent.click(screen.getByRole("checkbox", { name: "Track due dates" }));
    expect(screen.queryByLabelText("Due Date")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Confirm & Add/i }));
    await waitFor(() => expect(submittedPayloads).toHaveLength(2));
    expect(submittedPayloads[1]).not.toHaveProperty("due_on_date");
    expect(submittedPayloads[1].new_product).toMatchObject({
      name: "Foil",
      disable_due_date: true,
    });
  });

  describe("variant measurement pre-fill in Purchase workflow", () => {
    const varProduct = {
      id: 88,
      name: "Olive Oil",
      category_id: 1,
      category_name: "Pantry",
      default_location_id: 1,
      default_location_name: "Pantry",
      default_due_days: 180,
      calculated_due_days: null,
      default_due_days_on_open: null,
      default_due_days_on_freeze: null,
      default_due_days_on_thaw: null,
      use_average_for_due_date: false,
      disable_due_date: false,
      use_item_measurements: true,
      label_print_mode: "none" as const,
      minimum_value: null,
      manually_added_to_shopping_list: false,
      volume_value: null,
      volume_unit: "ml",
      weight_value: null,
      weight_unit: null,
      length_value: null,
      length_unit: null,
      count_value: null,
      count_unit: null,
      in_stock_count: 0,
      next_due_on_date: null,
      on_shopping_list: false,
      low_stock: false,
      due_soon: false,
      overdue: false,
    };

    const varVariants = [
      {
        id: 201,
        product_id: 88,
        name: "Bottle 750ml",
        volume_value: 750,
        volume_unit: "ml",
        weight_value: null,
        weight_unit: null,
        length_value: null,
        length_unit: null,
        count_value: null,
        count_unit: null,
        barcodes: [],
      },
      {
        id: 202,
        product_id: 88,
        name: "Tin 1L",
        volume_value: 1,
        volume_unit: "l",
        weight_value: null,
        weight_unit: null,
        length_value: null,
        length_unit: null,
        count_value: null,
        count_unit: null,
        barcodes: [],
      },
      {
        id: 203,
        product_id: 88,
        name: "Unmeasured Refill",
        volume_value: null,
        volume_unit: null,
        weight_value: null,
        weight_unit: null,
        length_value: null,
        length_unit: null,
        count_value: null,
        count_unit: null,
        barcodes: [],
      },
    ];

    const renderScanner = () => {
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      return render(
        <QueryClientProvider client={qc}>
          <ScannerDrawer
            open={true}
            initialMode="purchase"
            defaultPurchaseDestination="immediate"
            onClose={() => {}}
            categories={[{ id: 1, name: "Pantry", parent_id: null, hierarchy_name: "Pantry" }]}
            locations={[{ id: 1, name: "Pantry", parent_id: null, is_freezer: false, hierarchy_name: "Pantry" }]}
          />
        </QueryClientProvider>
      );
    };

    it("pre-fills Item Measurement immediately from res.variant on barcode scan and submits in Unit price mode", async () => {
      const submittedPayloads: Array<Record<string, unknown>> = [];
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string, init?: RequestInit) => {
          if (url === "/api/scan/resolve") {
            return new Response(
              JSON.stringify({
                kind: "barcode",
                variant_id: 201,
                variant_name: "Bottle 750ml",
                variant: varVariants[0],
                barcode: { id: 1, variant_id: 201, barcode: "076543210987", default_quantity: 1 },
                product: varProduct,
                items: [],
              }),
              { status: 200 }
            );
          }
          if (url === "/api/products/88") {
            return new Response(JSON.stringify({ product: varProduct, variants: varVariants }), { status: 200 });
          }
          if (url === "/api/workflows/purchase" && init?.method === "POST") {
            submittedPayloads.push(JSON.parse(String(init.body)));
            return new Response(JSON.stringify({ product: varProduct, items: [{ id: 1 }], print_warnings: [] }), { status: 201 });
          }
          return new Response(JSON.stringify({ products: [], categories: [], locations: [], store_layouts: [] }), { status: 200 });
        })
      );

      renderScanner();
      const scanInput = screen.getByLabelText("Barcode or search input");
      fireEvent.change(scanInput, { target: { value: "076543210987" } });
      fireEvent.submit(scanInput.closest("form")!);

      await screen.findByText(/Confirm & Add: Olive Oil/i);
      const measVal = screen.getByLabelText("Item measurement value") as HTMLInputElement;
      const measUnit = screen.getByLabelText("Item measurement unit") as HTMLSelectElement;
      expect(measVal.value).toBe("750");
      expect(measUnit.value).toBe("ml");

      fireEvent.change(screen.getByLabelText("Unit price"), { target: { value: "0.02" } });
      fireEvent.click(screen.getByRole("button", { name: /Confirm & Add/i }));
      await waitFor(() => expect(submittedPayloads).toHaveLength(1));
      expect(submittedPayloads[0]).toMatchObject({
        product_id: 88,
        variant_id: 201,
        volume_value: 750,
        volume_unit: "ml",
        price_cents: 1500,
      });
    });

    it("falls back to async product variants when scan resolve omits variant, and supports switching/reverting/manual edit preservation", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) => {
          if (url === "/api/scan/resolve") {
            return new Response(
              JSON.stringify({
                kind: "barcode",
                variant_id: 201,
                variant_name: "Bottle 750ml",
                barcode: { id: 1, variant_id: 201, barcode: "076543210987", default_quantity: 1 },
                product: varProduct,
                items: [],
              }),
              { status: 200 }
            );
          }
          if (url === "/api/products/88") {
            return new Response(JSON.stringify({ product: varProduct, variants: varVariants }), { status: 200 });
          }
          return new Response(JSON.stringify({ products: [], categories: [], locations: [], store_layouts: [] }), { status: 200 });
        })
      );

      renderScanner();
      const scanInput = screen.getByLabelText("Barcode or search input");
      fireEvent.change(scanInput, { target: { value: "076543210987" } });
      fireEvent.submit(scanInput.closest("form")!);

      await screen.findByText(/Confirm & Add: Olive Oil/i);
      const measVal = screen.getByLabelText("Item measurement value") as HTMLInputElement;
      const measUnit = screen.getByLabelText("Item measurement unit") as HTMLSelectElement;

      await waitFor(() => {
        expect(measVal.value).toBe("750");
        expect(measUnit.value).toBe("ml");
      });

      fireEvent.click(screen.getByRole("button", { name: /Variant & Barcode Details/i }));
      const variantSelect = screen.getByLabelText("Existing variant");

      // Switch to Tin 1L -> updates
      fireEvent.change(variantSelect, { target: { value: "202" } });
      expect(measVal.value).toBe("1");
      expect(measUnit.value).toBe("l");

      // Switch to unmeasured variant -> reverts to product default unit (ml, empty value)
      fireEvent.change(variantSelect, { target: { value: "203" } });
      expect(measVal.value).toBe("");
      expect(measUnit.value).toBe("ml");

      // Clear selection -> stays on default unit, then pick 750ml, edit manually, and switch
      fireEvent.change(variantSelect, { target: { value: "" } });
      expect(measVal.value).toBe("");
      expect(measUnit.value).toBe("ml");

      fireEvent.change(variantSelect, { target: { value: "201" } });
      expect(measVal.value).toBe("750");
      fireEvent.change(measVal, { target: { value: "700" } });
      fireEvent.change(variantSelect, { target: { value: "202" } });
      expect(measVal.value).toBe("700");
      expect(measUnit.value).toBe("ml");
    });

    it("pre-fills Item Measurement from UPC+LLM match on an existing variable-measurement product", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) => {
          if (url === "/api/scan/resolve") {
            return new Response(JSON.stringify({ kind: "unknown", barcode: "011122233344" }), { status: 200 });
          }
          if (url === "/api/upc/lookup") {
            return new Response(
              JSON.stringify({
                found: true,
                result: { title: "Organic Olive Oil", description: "Extra virgin", measurement: "750 ml" },
              }),
              { status: 200 }
            );
          }
          if (url === "/api/upc/classify") {
            return new Response(
              JSON.stringify({
                enabled: true,
                classification: {
                  product_name: "Olive Oil",
                  matched_product_id: 88,
                  category_id: 1,
                  product_value: 750,
                  product_unit_type: "volume",
                  product_unit: "ml",
                },
                matched_product: varProduct,
              }),
              { status: 200 }
            );
          }
          if (url === "/api/products/88") {
            return new Response(JSON.stringify({ product: varProduct, variants: varVariants }), { status: 200 });
          }
          return new Response(JSON.stringify({ products: [], categories: [], locations: [], store_layouts: [] }), { status: 200 });
        })
      );

      renderScanner();
      const scanInput = screen.getByLabelText("Barcode or search input");
      fireEvent.change(scanInput, { target: { value: "011122233344" } });
      fireEvent.submit(scanInput.closest("form")!);

      await screen.findByText(/Confirm & Add: Olive Oil/i);
      const measVal = screen.getByLabelText("Item measurement value") as HTMLInputElement;
      const measUnit = screen.getByLabelText("Item measurement unit") as HTMLSelectElement;
      await waitFor(() => {
        expect(measVal.value).toBe("750");
        expect(measUnit.value).toBe("ml");
      });
    });

    it("keeps Item Measurement hidden for fixed-measurement products on barcode scan and variant selection", async () => {
      const fixedProduct = { ...varProduct, id: 89, name: "Fixed Juice", use_item_measurements: false, volume_value: 500, volume_unit: "ml" };
      const fixedVariants = [{ ...varVariants[0], id: 211, product_id: 89 }];
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) => {
          if (url === "/api/scan/resolve") {
            return new Response(
              JSON.stringify({
                kind: "barcode",
                variant_id: 211,
                variant_name: "Bottle 750ml",
                variant: fixedVariants[0],
                barcode: { id: 2, variant_id: 211, barcode: "076543210999", default_quantity: 1 },
                product: fixedProduct,
                items: [],
              }),
              { status: 200 }
            );
          }
          if (url === "/api/products/89") {
            return new Response(JSON.stringify({ product: fixedProduct, variants: fixedVariants }), { status: 200 });
          }
          return new Response(JSON.stringify({ products: [], categories: [], locations: [], store_layouts: [] }), { status: 200 });
        })
      );

      renderScanner();
      const scanInput = screen.getByLabelText("Barcode or search input");
      fireEvent.change(scanInput, { target: { value: "076543210999" } });
      fireEvent.submit(scanInput.closest("form")!);

      await screen.findByText(/Confirm & Add: Fixed Juice/i);
      expect(screen.queryByLabelText("Item measurement type")).not.toBeInTheDocument();
      expect(screen.queryByRole("radio", { name: "Unit" })).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: /Variant & Barcode Details/i }));
      fireEvent.change(screen.getByLabelText("Existing variant"), { target: { value: "211" } });
      expect(screen.queryByLabelText("Item measurement type")).not.toBeInTheDocument();
    });
  });

  describe("Household default label print mode", () => {
    it("resets Label Mode to default_label_print_mode on Create new product instead while preserving existing product mode", async () => {
      const matchedProduct = {
        id: 42,
        name: "Mustard, Dijon",
        category_id: 1,
        category_name: "Condiments",
        default_location_id: 1,
        default_location_name: "Fridge",
        use_average_for_due_date: false,
        label_print_mode: "per_item",
        manually_added_to_shopping_list: false,
      };
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) => {
          if (url === "/api/auth/status") {
            return new Response(
              JSON.stringify({
                initialized: true,
                oidc_enabled: false,
                oidc_force: false,
                printers_enabled: true,
                default_label_print_mode: "none",
                user: null,
              }),
              { status: 200 }
            );
          }
          if (url === "/api/scan/resolve") {
            return new Response(JSON.stringify({ kind: "unknown", barcode: "041303001127" }), { status: 200 });
          }
          if (url === "/api/upc/lookup") {
            return new Response(
              JSON.stringify({
                found: true,
                result: { title: "Dijon Mustard", description: "Mustard", measurement: "12 oz" },
              }),
              { status: 200 }
            );
          }
          if (url === "/api/upc/classify") {
            return new Response(
              JSON.stringify({
                classification: { product_name: "Mustard, Dijon", category_id: 1, matched_product_id: 42 },
                matched_product: matchedProduct,
              }),
              { status: 200 }
            );
          }
          if (url === "/api/products/42") {
            return new Response(JSON.stringify({ product: matchedProduct, variants: [] }), { status: 200 });
          }
          return new Response(JSON.stringify({ products: [], categories: [], locations: [], store_layouts: [] }), { status: 200 });
        })
      );

      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <QueryClientProvider client={qc}>
          <ScannerDrawer
            open={true}
            initialMode="purchase"
            onClose={() => {}}
            categories={[{ id: 1, name: "Condiments", parent_id: null, hierarchy_name: "Condiments" }]}
            locations={[{ id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" }]}
          />
        </QueryClientProvider>
      );

      const input = screen.getByLabelText("Barcode or search input");
      fireEvent.change(input, { target: { value: "041303001127" } });
      fireEvent.submit(input.closest("form")!);

      // Existing LLM-matched product retains its own stored mode (per_item).
      await waitFor(() => expect(screen.getByTestId("llm-matched-product-banner")).toBeInTheDocument());
      expect(screen.getByLabelText("Label Mode")).toHaveValue("per_item");

      // Switching to Create new product instead resets Label Mode to household default (none).
      fireEvent.click(screen.getByRole("button", { name: "Create new product instead" }));
      expect(screen.getByLabelText("Label Mode")).toHaveValue("none");
    });

    it("submits household default_label_print_mode when printers_enabled is false and Label Mode is hidden", async () => {
      let purchaseBody: Record<string, unknown> | null = null;
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string, init?: RequestInit) => {
          if (url === "/api/auth/status") {
            return new Response(
              JSON.stringify({
                initialized: true,
                oidc_enabled: false,
                oidc_force: false,
                printers_enabled: false,
                default_label_print_mode: "single",
                user: null,
              }),
              { status: 200 }
            );
          }
          if (url === "/api/scan/resolve") {
            return new Response(JSON.stringify({ kind: "unknown", barcode: "000012345678" }), { status: 200 });
          }
          if (url === "/api/upc/lookup") {
            return new Response(JSON.stringify({ found: false }), { status: 200 });
          }
          if (url === "/api/workflows/purchase") {
            purchaseBody = JSON.parse(String(init?.body || "{}")) as Record<string, unknown>;
            return new Response(JSON.stringify({ product: { id: 10, name: "New Item" }, items: [{ id: 1 }] }), { status: 201 });
          }
          return new Response(JSON.stringify({ products: [], categories: [], locations: [], store_layouts: [] }), { status: 200 });
        })
      );

      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <QueryClientProvider client={qc}>
          <ScannerDrawer
            open={true}
            initialMode="purchase"
            onClose={() => {}}
            categories={[{ id: 1, name: "Pantry", parent_id: null, hierarchy_name: "Pantry" }]}
            locations={[{ id: 1, name: "Shelf", parent_id: null, is_freezer: false, hierarchy_name: "Shelf" }]}
          />
        </QueryClientProvider>
      );

      const input = screen.getByLabelText("Barcode or search input");
      fireEvent.change(input, { target: { value: "000012345678" } });
      fireEvent.submit(input.closest("form")!);

      await screen.findByText("Create Product & Add Items");
      expect(screen.queryByLabelText("Label Mode")).not.toBeInTheDocument();

      fireEvent.change(screen.getByPlaceholderText("Product name"), { target: { value: "Crackers, Sea Salt" } });
      fireEvent.click(screen.getByRole("button", { name: "New product category" }));
      fireEvent.click(within(screen.getByTestId("hierarchy-portal-menu")).getByRole("button", { name: "Pantry" }));
      fireEvent.click(screen.getByRole("button", { name: "Purchase location" }));
      fireEvent.click(within(screen.getByTestId("hierarchy-portal-menu")).getByRole("button", { name: "Shelf" }));
      fireEvent.click(screen.getByRole("button", { name: /Confirm & Add/i }));

      await waitFor(() => expect(purchaseBody).not.toBeNull());
      expect(purchaseBody).toMatchObject({
        label_print_mode: "single",
        new_product: { label_print_mode: "single" },
      });
    });

    it("submits inline Min stock, Track partial stock, and gated Lead days on new_product for purchase and cart", async () => {
      let purchaseBody: Record<string, unknown> | null = null;
      let cartBody: Record<string, unknown> | null = null;
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string, init?: RequestInit) => {
          if (url === "/api/auth/status") {
            return new Response(
              JSON.stringify({ initialized: true, oidc_enabled: false, oidc_force: false, printers_enabled: false, user: { id: 1, email: "a@b.c", role: "admin" } }),
              { status: 200 }
            );
          }
          if (url === "/api/scan/resolve") {
            return new Response(JSON.stringify({ kind: "unknown", input: "000099999999" }), { status: 200 });
          }
          if (url === "/api/workflows/purchase") {
            purchaseBody = JSON.parse(String(init?.body || "{}")) as Record<string, unknown>;
            return new Response(JSON.stringify({ product: { id: 11, name: "Flour" }, items: [{ id: 1 }] }), { status: 201 });
          }
          if (url === "/api/shopping/cart") {
            cartBody = JSON.parse(String(init?.body || "{}")) as Record<string, unknown>;
            return new Response(JSON.stringify({ cart_item_id: 2, shopping: { groups: [], cart_items: [], put_away_items: [], dismissed_items: [], counts: { to_buy: 0, in_cart: 1, needs_details: 0, put_away: 0 } } }), { status: 201 });
          }
          return new Response(JSON.stringify({ products: [], categories: [], locations: [], store_layouts: [] }), { status: 200 });
        })
      );

      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <QueryClientProvider client={qc}>
          <ScannerDrawer
            open={true}
            initialMode="purchase"
            onClose={() => {}}
            categories={[{ id: 1, name: "Pantry", parent_id: null, hierarchy_name: "Pantry" }]}
            locations={[{ id: 1, name: "Shelf", parent_id: null, is_freezer: false, hierarchy_name: "Shelf" }]}
          />
        </QueryClientProvider>
      );

      const input = screen.getByLabelText("Barcode or search input");
      fireEvent.change(input, { target: { value: "000099999999" } });
      fireEvent.submit(input.closest("form")!);

      await screen.findByText("Create Product & Add Items");
      fireEvent.change(screen.getByPlaceholderText("Product name"), { target: { value: "Flour" } });
      fireEvent.click(screen.getByRole("button", { name: "New product category" }));
      fireEvent.click(within(screen.getByTestId("hierarchy-portal-menu")).getByRole("button", { name: "Pantry" }));
      fireEvent.click(screen.getByRole("button", { name: "Purchase location" }));
      fireEvent.click(within(screen.getByTestId("hierarchy-portal-menu")).getByRole("button", { name: "Shelf" }));

      const stockRow = screen.getByTestId("purchase-new-product-stock-settings");
      fireEvent.change(within(stockRow).getByLabelText("Minimum stock threshold"), { target: { value: "1" } });
      fireEvent.click(within(stockRow).getByRole("checkbox", { name: "Track partial stock" }));
      fireEvent.change(within(stockRow).getByLabelText("Replenish lead days"), { target: { value: "7" } });
      fireEvent.click(screen.getByRole("button", { name: /Confirm & Add/i }));

      await waitFor(() => expect(purchaseBody).not.toBeNull());
      expect(purchaseBody).toMatchObject({
        new_product: {
          minimum_value: 1,
          track_partial_stock: true,
          replenish_lead_days: 7,
        },
      });

      // Now add another new product to Cart with Min stock only (partial tracking OFF).
      fireEvent.change(screen.getByLabelText("Barcode or search input"), { target: { value: "000099999998" } });
      fireEvent.submit(screen.getByLabelText("Barcode or search input").closest("form")!);
      await screen.findByText("Create Product & Add Items");
      fireEvent.click(screen.getByRole("radio", { name: "Add to Cart" }));
      fireEvent.change(screen.getByPlaceholderText("Product name"), { target: { value: "Sugar" } });
      fireEvent.click(screen.getByRole("button", { name: "New product category" }));
      fireEvent.click(within(screen.getByTestId("hierarchy-portal-menu")).getByRole("button", { name: "Pantry" }));
      fireEvent.click(screen.getByRole("button", { name: "Default location" }));
      fireEvent.click(within(screen.getByTestId("hierarchy-portal-menu")).getByRole("button", { name: "Shelf" }));
      const cartStockRow = screen.getByTestId("purchase-new-product-stock-settings");
      fireEvent.change(within(cartStockRow).getByLabelText("Minimum stock threshold"), { target: { value: "2" } });
      fireEvent.click(screen.getByRole("button", { name: /Add to Cart \(1\)/i }));

      await waitFor(() => expect(cartBody).not.toBeNull());
      expect(cartBody).toMatchObject({
        new_product: {
          minimum_value: 2,
          track_partial_stock: false,
          replenish_lead_days: null,
        },
      });
    });
  });

  describe("Style B underline tabs and merged Consume -> Open workflow", () => {
    it("renders underline top tabs, places segmented controls in the body, migrates legacy 'open', and resets to Used on reopen", () => {
      window.localStorage.setItem(SCAN_MODE_STORAGE_KEY, "open");
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const { rerender } = render(
        <QueryClientProvider client={qc}>
          <ScannerDrawer open={true} onClose={() => {}} categories={[]} locations={[]} />
        </QueryClientProvider>
      );

      // 4 top underline tabs only: Purchase, Consume, Transfer, Audit
      const consumeTab = screen.getByRole("button", { name: "Consume" });
      expect(consumeTab.className).toContain("border-amber-600");
      expect(consumeTab).toHaveAttribute("aria-current", "page");
      expect(screen.queryByRole("button", { name: "Open" })).not.toBeInTheDocument();

      // 3-way sub-action bar sits inside scanner-body in order: Used | Open | Spoiled
      const body = screen.getByTestId("scanner-body");
      const group = within(body).getByRole("radiogroup", { name: "Consume action" });
      const radios = within(group).getAllByRole("radio");
      expect(radios.map((r) => r.textContent?.trim())).toEqual(["Used", "Open", "Spoiled"]);
      expect(radios[0]).toHaveAttribute("aria-checked", "true");
      expect(radios[0].className).toContain("text-amber-700");

      // Switch to Open (amber) and Spoiled (rose)
      fireEvent.click(radios[1]);
      expect(radios[1].className).toContain("text-amber-700");
      fireEvent.click(radios[2]);
      expect(radios[2].className).toContain("text-rose-700");

      // Purchase places its destination toggle inside scanner-body too
      fireEvent.click(screen.getByRole("button", { name: "Purchase" }));
      expect(screen.getByRole("button", { name: "Purchase" }).className).toContain("border-emerald-600");
      expect(within(body).getByRole("radiogroup", { name: "Purchase destination" })).toBeInTheDocument();

      // Closing and reopening resets Consume sub-action back to Used
      fireEvent.click(screen.getByRole("button", { name: "Consume" }));
      fireEvent.click(screen.getByRole("radio", { name: "Open" }));
      rerender(
        <QueryClientProvider client={qc}>
          <ScannerDrawer open={false} onClose={() => {}} categories={[]} locations={[]} />
        </QueryClientProvider>
      );
      rerender(
        <QueryClientProvider client={qc}>
          <ScannerDrawer open={true} onClose={() => {}} categories={[]} locations={[]} />
        </QueryClientProvider>
      );
      expect(screen.getByRole("radio", { name: "Used" })).toHaveAttribute("aria-checked", "true");
    });

    it("zero-tap opens unopened tracked Item QR with clean toast, adjusts already-opened tracked Item QR with Undo, and guards consumed items", async () => {
      const patchCalls: Array<{ url: string; body: Record<string, unknown> }> = [];
      const openCalls: string[] = [];
      const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/scan/resolve") {
          const body = JSON.parse(String(init?.body || "{}"));
          if (body.input === "/go/i/10") {
            return new Response(
              JSON.stringify({
                kind: "item",
                product: { id: 1, name: "Whole Milk", track_partial_stock: true },
                item: {
                  id: 10,
                  product_id: 1,
                  product_name: "Whole Milk",
                  name: "Jug A",
                  variant_name: "1 gal",
                  location_name: "Fridge",
                  opened_on_date: "2026-12-20",
                  due_on_date: "2027-01-05",
                  consumed_on_date: null,
                  remaining_percent: 50,
                  remaining_updated_at: "2026-12-25",
                  track_partial_stock: true,
                  depletion_forecast: {
                    estimated_remaining_percent: 45,
                    estimated_depletion_date: "2027-01-03",
                    days_until_depletion: 4,
                  },
                },
              }),
              { status: 200 }
            );
          }
          if (body.input === "/go/i/11") {
            return new Response(
              JSON.stringify({
                kind: "item",
                product: { id: 1, name: "Whole Milk", track_partial_stock: true },
                item: {
                  id: 11,
                  product_id: 1,
                  product_name: "Whole Milk",
                  location_name: "Fridge",
                  opened_on_date: null,
                  due_on_date: "2027-01-12",
                  consumed_on_date: null,
                  remaining_percent: null,
                  remaining_updated_at: null,
                  track_partial_stock: true,
                },
              }),
              { status: 200 }
            );
          }
          if (body.input === "/go/i/12") {
            return new Response(
              JSON.stringify({
                kind: "item",
                product: { id: 1, name: "Whole Milk", track_partial_stock: true },
                item: {
                  id: 12,
                  product_id: 1,
                  product_name: "Whole Milk",
                  consumed_on_date: "2026-12-28",
                  track_partial_stock: true,
                },
              }),
              { status: 200 }
            );
          }
        }
        if (url.endsWith("/open") && init?.method === "POST") {
          openCalls.push(url);
          return new Response(
            JSON.stringify({
              item: { id: 11, product_id: 1, product_name: "Whole Milk", opened_on_date: "2026-12-30" },
              previous: { id: 11, product_id: 1, product_name: "Whole Milk", opened_on_date: null, due_on_date: "2027-01-12" },
            }),
            { status: 200 }
          );
        }
        if (url.startsWith("/api/items/") && init?.method === "PATCH") {
          const body = JSON.parse(String(init.body || "{}"));
          patchCalls.push({ url, body });
          return new Response(
            JSON.stringify({ item: { id: Number(url.split("/").pop()), product_name: "Whole Milk" } }),
            { status: 200 }
          );
        }
        return new Response("{}", { status: 200 });
      });
      vi.stubGlobal("fetch", fetchMock);

      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <QueryClientProvider client={qc}>
          <ScannerDrawer open={true} initialMode="consume" onClose={() => {}} categories={[]} locations={[]} />
        </QueryClientProvider>
      );
      fireEvent.click(screen.getByRole("radio", { name: "Open" }));
      const input = screen.getByLabelText("Barcode or search input");

      // 1. Unopened tracked Item QR opens immediately with clean Undo toast (no % pills on toast)
      fireEvent.change(input, { target: { value: "/go/i/11" } });
      fireEvent.submit(input.closest("form")!);
      await waitFor(() => expect(openCalls).toEqual(["/api/items/11/open"]));
      expect(screen.getByText("Opened Whole Milk")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "75%" })).not.toBeInTheDocument();
      expect(screen.queryByTestId("scanner-open-level-list")).not.toBeInTheDocument();

      // 2. Already-opened tracked Item QR does NOT call /open, displays live forecast ~45% left
      fireEvent.change(input, { target: { value: "/go/i/10" } });
      fireEvent.submit(input.closest("form")!);
      const card = await screen.findByTestId("scanner-level-item-10");
      expect(openCalls).toHaveLength(1);
      expect(card).toHaveTextContent("Whole Milk");
      expect(card).toHaveTextContent("Jug A");
      expect(card).toHaveTextContent("~45% left");
      expect(card).toHaveTextContent("Est. empty in 4d");
      expect(screen.queryByTestId("scanner-modal-footer")).not.toBeInTheDocument();

      // Clicking 25% saves immediately, clears card, returns focus to input, and shows Undo toast
      fireEvent.click(screen.getByRole("button", { name: /Set item #10 to 25% remaining/i }));
      await waitFor(() => expect(patchCalls).toHaveLength(1));
      expect(patchCalls[0]).toEqual({ url: "/api/items/10", body: { remaining_percent: 25 } });
      expect(screen.queryByTestId("scanner-open-level-list")).not.toBeInTheDocument();
      expect(screen.getByText(/Updated Whole Milk — Jug A to 25% remaining\./)).toBeInTheDocument();
      await waitFor(() => expect(input).toHaveFocus());

      // Undo restores all prior fields
      fireEvent.click(screen.getByRole("button", { name: /Undo/i }));
      await waitFor(() => expect(patchCalls).toHaveLength(2));
      expect(patchCalls[1]).toEqual({
        url: "/api/items/10",
        body: {
          opened_on_date: "2026-12-20",
          due_on_date: "2027-01-05",
          remaining_percent: 50,
          remaining_updated_at: "2026-12-25",
        },
      });

      // 3. Already-consumed item shows error and no level control
      fireEvent.change(input, { target: { value: "/go/i/12" } });
      fireEvent.submit(input.closest("form")!);
      await waitFor(() =>
        expect(screen.getByText(/Whole Milk was already consumed \(2026-12-28\)\./)).toBeInTheDocument()
      );
      expect(screen.queryByTestId("scanner-open-level-list")).not.toBeInTheDocument();
    });

    it("orders opened items before unopened on tracked product/location scans with inline Open + level controls", async () => {
      const openCalls: string[] = [];
      const patchCalls: Array<{ url: string; body: Record<string, unknown> }> = [];
      const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/scan/resolve") {
          const body = JSON.parse(String(init?.body || "{}"));
          if (body.input === "/go/p/1" || body.input === "/go/p/2") {
            return new Response(
              JSON.stringify({
                kind: "product",
                product: { id: 1, name: "Whole Milk", track_partial_stock: true },
                items: [
                  { id: 201, product_id: 1, product_name: "Whole Milk", location_name: "Fridge", opened_on_date: null, due_on_date: "2027-01-01", track_partial_stock: true },
                  { id: 202, product_id: 1, product_name: "Whole Milk", location_name: "Fridge", opened_on_date: "2026-12-20", due_on_date: "2027-01-05", remaining_percent: 40, track_partial_stock: true },
                  { id: 203, product_id: 1, product_name: "Whole Milk", location_name: "Fridge", opened_on_date: null, due_on_date: "2027-01-10", track_partial_stock: true },
                ],
              }),
              { status: 200 }
            );
          }
          if (body.input === "/go/l/5") {
            return new Response(
              JSON.stringify({
                kind: "location",
                location: { id: 5, name: "Fridge", hierarchy_name: "Fridge" },
                items: [
                  { id: 301, product_id: 2, product_name: "Carrots", location_name: "Fridge", opened_on_date: "2026-12-18", track_partial_stock: false },
                  { id: 302, product_id: 1, product_name: "Whole Milk", location_name: "Fridge", opened_on_date: "2026-12-20", remaining_percent: 60, track_partial_stock: true },
                  { id: 303, product_id: 3, product_name: "Pickles", location_name: "Fridge", opened_on_date: null, track_partial_stock: false },
                ],
              }),
              { status: 200 }
            );
          }
          if (body.input === "/go/l/6") {
            return new Response(
              JSON.stringify({
                kind: "location",
                location: { id: 6, name: "Pantry", hierarchy_name: "Pantry" },
                items: [
                  { id: 401, product_id: 4, product_name: "Rice", location_name: "Pantry", opened_on_date: null, track_partial_stock: false },
                ],
              }),
              { status: 200 }
            );
          }
          if (body.input === "/go/l/7") {
            return new Response(
              JSON.stringify({
                kind: "location",
                location: { id: 7, name: "Shelf", hierarchy_name: "Shelf" },
                items: [
                  { id: 501, product_id: 5, product_name: "Crackers", location_name: "Shelf", opened_on_date: "2026-12-10", track_partial_stock: false },
                ],
              }),
              { status: 200 }
            );
          }
        }
        if (url.endsWith("/open") && init?.method === "POST") {
          openCalls.push(url);
          return new Response(
            JSON.stringify({
              item: { id: 201, product_id: 1, product_name: "Whole Milk", opened_on_date: "2026-12-30" },
              previous: { id: 201, product_id: 1, product_name: "Whole Milk", opened_on_date: null, due_on_date: "2027-01-01" },
            }),
            { status: 200 }
          );
        }
        if (url.startsWith("/api/items/") && init?.method === "PATCH") {
          patchCalls.push({ url, body: JSON.parse(String(init.body || "{}")) });
          return new Response(
            JSON.stringify({ item: { id: 201, product_name: "Whole Milk" } }),
            { status: 200 }
          );
        }
        return new Response("{}", { status: 200 });
      });
      vi.stubGlobal("fetch", fetchMock);

      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <QueryClientProvider client={qc}>
          <ScannerDrawer open={true} initialMode="consume" onClose={() => {}} categories={[]} locations={[]} />
        </QueryClientProvider>
      );
      fireEvent.click(screen.getByRole("radio", { name: "Open" }));
      const input = screen.getByLabelText("Barcode or search input");

      // Product scan: opened #202 first (slider only), unopened #201 & #203 below (Open button + slider)
      fireEvent.change(input, { target: { value: "/go/p/1" } });
      fireEvent.submit(input.closest("form")!);
      const list = await screen.findByTestId("scanner-open-level-list");
      const rows = Array.from(list.querySelectorAll("[data-testid^='scanner-level-item-']"));
      expect(rows.map((r) => r.getAttribute("data-testid"))).toEqual([
        "scanner-level-item-202",
        "scanner-level-item-201",
        "scanner-level-item-203",
      ]);
      expect(within(rows[0] as HTMLElement).queryByRole("button", { name: /^Open /i })).not.toBeInTheDocument();
      expect(within(rows[1] as HTMLElement).getByRole("button", { name: /^Open Whole Milk$/i })).toBeInTheDocument();
      expect(list.querySelectorAll("input[type='checkbox']")).toHaveLength(0);
      expect(screen.queryByTestId("scanner-modal-footer")).not.toBeInTheDocument();

      // Clicking inline Open on unopened item #201 calls /open and clears list
      fireEvent.click(within(rows[1] as HTMLElement).getByRole("button", { name: /^Open Whole Milk$/i }));
      await waitFor(() => expect(openCalls).toEqual(["/api/items/201/open"]));
      expect(screen.queryByTestId("scanner-open-level-list")).not.toBeInTheDocument();
      expect(screen.getByText("Opened Whole Milk")).toBeInTheDocument();

      // Setting 75% on unopened item #201 auto-opens it via PATCH
      fireEvent.change(input, { target: { value: "/go/p/2" } });
      fireEvent.submit(input.closest("form")!);
      const card201 = await screen.findByTestId("scanner-level-item-201");
      fireEvent.click(within(card201).getByRole("button", { name: /Set item #201 to 75% remaining/i }));
      await waitFor(() => expect(patchCalls).toEqual([{ url: "/api/items/201", body: { remaining_percent: 75 } }]));
      expect(screen.getByText(/Opened Whole Milk today at 75% remaining\./)).toBeInTheDocument();

      // Mixed Location QR: tracked opened #302 first, unopened #303 second (Open btn only), non-tracked opened #301 excluded
      fireEvent.change(input, { target: { value: "/go/l/5" } });
      fireEvent.submit(input.closest("form")!);
      await waitFor(() => expect(screen.getByText("Items in Fridge")).toBeInTheDocument());
      const locList = screen.getByTestId("scanner-open-level-list");
      const locRows = Array.from(locList.querySelectorAll("[data-testid^='scanner-level-item-']"));
      expect(locRows.map((r) => r.getAttribute("data-testid"))).toEqual([
        "scanner-level-item-302",
        "scanner-level-item-303",
      ]);
      expect(within(locRows[1] as HTMLElement).getByRole("button", { name: /^Open Pickles$/i })).toBeInTheDocument();
      expect(within(locRows[1] as HTMLElement).queryByRole("slider")).not.toBeInTheDocument();

      // Location with only unopened non-tracked items uses classic checklist + Apply open footer
      fireEvent.change(input, { target: { value: "/go/l/6" } });
      fireEvent.submit(input.closest("form")!);
      await waitFor(() => expect(screen.getByRole("button", { name: /Apply open \(1\)/i })).toBeInTheDocument());

      // Location with only already-opened non-tracked items shows allOpenedLocation error
      fireEvent.change(input, { target: { value: "/go/l/7" } });
      fireEvent.submit(input.closest("form")!);
      await waitFor(() =>
        expect(screen.getByText("All in-stock items in Shelf were already opened.")).toBeInTheDocument()
      );
    });

    it("routes unknown barcode inline association into the merged Open flow", async () => {
      const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/scan/resolve") {
          return new Response(JSON.stringify({ kind: "unknown", barcode: "012345678905" }), { status: 200 });
        }
        if (url.startsWith("/api/products?status=all&q=")) {
          return new Response(
            JSON.stringify({
              products: [{ id: 9, name: "Olive Oil", track_partial_stock: true }],
            }),
            { status: 200 }
          );
        }
        if (url === "/api/products/9") {
          return new Response(
            JSON.stringify({
              product: { id: 9, name: "Olive Oil", track_partial_stock: true },
              variants: [{ id: 90 }],
              items: [
                {
                  id: 901,
                  product_id: 9,
                  product_name: "Olive Oil",
                  location_name: "Pantry",
                  opened_on_date: "2026-12-15",
                  remaining_percent: 30,
                  track_partial_stock: true,
                },
              ],
            }),
            { status: 200 }
          );
        }
        if (url === "/api/variants/90/barcodes" && init?.method === "POST") {
          return new Response(JSON.stringify({ barcode: { id: 1 } }), { status: 201 });
        }
        return new Response("{}", { status: 200 });
      });
      vi.stubGlobal("fetch", fetchMock);

      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <QueryClientProvider client={qc}>
          <ScannerDrawer open={true} initialMode="consume" onClose={() => {}} categories={[]} locations={[]} />
        </QueryClientProvider>
      );
      fireEvent.click(screen.getByRole("radio", { name: "Open" }));

      const input = screen.getByLabelText("Barcode or search input");
      fireEvent.change(input, { target: { value: "012345678905" } });
      fireEvent.submit(input.closest("form")!);

      await waitFor(() =>
        expect(screen.getByText(/Unrecognized barcode 012345678905/)).toBeInTheDocument()
      );
      fireEvent.change(screen.getByPlaceholderText("Search product name..."), {
        target: { value: "Olive" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Find" }));
      fireEvent.click(await screen.findByRole("button", { name: /Olive Oil/ }));

      await waitFor(() => expect(screen.getByTestId("scanner-level-item-901")).toBeInTheDocument());
      expect(screen.getByText("Linked barcode to Olive Oil")).toBeInTheDocument();
    });

    it("offers inline enablement for already-opened non-tracked items in Open, keeping camera on until enabled and pausing/resuming afterward", async () => {
      const stopTrack = vi.fn();
      const stream = {
        getVideoTracks: () => [
          {
            getSettings: () => ({ deviceId: "cam-1" }),
            getCapabilities: () => ({}),
            stop: stopTrack,
          },
        ],
        getTracks: () => [{ stop: stopTrack }],
      } as unknown as MediaStream;

      const origSecure = Object.getOwnPropertyDescriptor(window, "isSecureContext");
      const origMediaDevices = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
      Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
      Object.defineProperty(navigator, "mediaDevices", {
        value: {
          getUserMedia: vi.fn().mockResolvedValue(stream),
          enumerateDevices: vi.fn().mockResolvedValue([]),
        },
        configurable: true,
      });
      vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
      vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});

      const productBulkBodies: Array<Record<string, unknown>> = [];
      const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/scan/resolve") {
          const body = JSON.parse(String(init?.body || "{}"));
          if (body.input === "/go/i/55") {
            return new Response(
              JSON.stringify({
                kind: "item",
                product: { id: 5, name: "Soy Sauce", track_partial_stock: false },
                item: {
                  id: 55,
                  product_id: 5,
                  product_name: "Soy Sauce",
                  location_name: "Fridge",
                  opened_on_date: "2026-12-22",
                  consumed_on_date: null,
                  track_partial_stock: false,
                },
              }),
              { status: 200 }
            );
          }
          if (body.input === "/go/i/56") {
            return new Response(
              JSON.stringify({
                kind: "item",
                product: { id: 5, name: "Soy Sauce", track_partial_stock: true },
                item: {
                  id: 56,
                  product_id: 5,
                  product_name: "Soy Sauce",
                  location_name: "Fridge",
                  opened_on_date: "2026-12-20",
                  remaining_percent: 60,
                  consumed_on_date: null,
                  track_partial_stock: true,
                },
              }),
              { status: 200 }
            );
          }
        }
        if (url === "/api/products/bulk" && init?.method === "POST") {
          productBulkBodies.push(JSON.parse(String(init.body || "{}")));
          return new Response(JSON.stringify({ processed: 1 }), { status: 200 });
        }
        if (url === "/api/products/5") {
          return new Response(
            JSON.stringify({
              product: { id: 5, name: "Soy Sauce", track_partial_stock: true },
              items: [
                {
                  id: 55,
                  product_id: 5,
                  product_name: "Soy Sauce",
                  location_name: "Fridge",
                  opened_on_date: "2026-12-22",
                  consumed_on_date: null,
                  track_partial_stock: true,
                  depletion_forecast: {
                    estimated_remaining_percent: 65,
                    estimated_depletion_date: "2027-01-10",
                    days_until_depletion: 11,
                  },
                },
              ],
            }),
            { status: 200 }
          );
        }
        if (url === "/api/items/55" && init?.method === "PATCH") {
          return new Response(
            JSON.stringify({ item: { id: 55, product_name: "Soy Sauce" } }),
            { status: 200 }
          );
        }
        return new Response("{}", { status: 200 });
      });
      vi.stubGlobal("fetch", fetchMock);

      try {
        const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        render(
          <QueryClientProvider client={qc}>
            <ScannerDrawer open={true} initialMode="consume" onClose={() => {}} categories={[]} locations={[]} />
          </QueryClientProvider>
        );
        fireEvent.click(screen.getByRole("radio", { name: "Open" }));
        fireEvent.click(screen.getByRole("button", { name: "Start camera" }));
        await waitFor(() => expect(screen.getByRole("button", { name: "Stop camera" })).toBeInTheDocument());

        const input = screen.getByLabelText("Barcode or search input");
        fireEvent.change(input, { target: { value: "/go/i/55" } });
        fireEvent.submit(input.closest("form")!);

        // Already-opened non-tracked notice keeps camera running
        const prompt = await screen.findByTestId("open-enable-partial-stock-prompt");
        expect(prompt).toHaveTextContent("Soy Sauce was already opened (2026-12-22).");
        expect(screen.getByRole("button", { name: "Stop camera" })).toBeInTheDocument();

        // Clicking Enable partial stock tracking calls POST /api/products/bulk, refreshes forecast, shows slider, and pauses camera
        fireEvent.click(screen.getByRole("button", { name: "Enable partial stock tracking" }));
        await waitFor(() =>
          expect(productBulkBodies).toEqual([
            {
              action: "update",
              product_ids: [5],
              fields: { track_partial_stock: true },
            },
          ])
        );
        expect(screen.queryByTestId("open-enable-partial-stock-prompt")).not.toBeInTheDocument();
        const enabledCard = await screen.findByTestId("scanner-level-item-55");
        expect(enabledCard).toHaveTextContent("~65% left");
        await waitFor(() => expect(screen.getByRole("button", { name: "Start camera" })).toBeInTheDocument());

        // Saving level resumes camera automatically
        fireEvent.click(screen.getByRole("button", { name: /Set item #55 to 50% remaining/i }));
        await waitFor(() => expect(screen.getByRole("button", { name: "Stop camera" })).toBeInTheDocument());

        // Tracked already-opened scan pauses camera; switching sub-action restores it
        fireEvent.change(input, { target: { value: "/go/i/56" } });
        fireEvent.submit(input.closest("form")!);
        await screen.findByTestId("scanner-level-item-56");
        await waitFor(() => expect(screen.getByRole("button", { name: "Start camera" })).toBeInTheDocument());
        fireEvent.click(screen.getByRole("radio", { name: "Used" }));
        await waitFor(() => expect(screen.getByRole("button", { name: "Stop camera" })).toBeInTheDocument());
      } finally {
        if (origSecure) Object.defineProperty(window, "isSecureContext", origSecure);
        if (origMediaDevices) Object.defineProperty(navigator, "mediaDevices", origMediaDevices);
      }
    });
  });

  describe("default measurement unit for variable products (#110)", () => {
    it("seeds inline Variant Measurement from variable product default unit, resets on fixed switch, and ignores unit-only drafts in isCreatingVariant", async () => {
      let submittedPurchase: Record<string, unknown> | null = null;
      const varProduct = {
        id: 201,
        name: "Bulk Flour",
        category_id: 1,
        category_name: "Pantry",
        default_location_id: 1,
        default_location_name: "Shelf",
        use_item_measurements: true,
        volume_value: null,
        volume_unit: null,
        weight_value: null,
        weight_unit: "kg",
        length_value: null,
        length_unit: null,
        count_value: null,
        count_unit: null,
        label_print_mode: "none",
        disable_due_date: true,
        custom_fields: {},
        sensitive_fields_set: [],
      };
      const fixedProduct = {
        ...varProduct,
        id: 202,
        name: "Canned Beans",
        use_item_measurements: false,
        weight_value: 400,
        weight_unit: "g",
      };

      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = typeof input === "string" ? input : input.toString();
          if (url === "/api/workflows/purchase/shortcuts?limit=8") {
            return new Response(JSON.stringify({ products: [varProduct, fixedProduct] }), { status: 200 });
          }
          if (url === "/api/products/201") {
            return new Response(
              JSON.stringify({
                product: varProduct,
                variants: [],
                category_custom_fields: [
                  {
                    id: 71,
                    category_id: 1,
                    key: "supplier",
                    name: "Supplier",
                    scope: "product",
                    field_type: "text",
                    required: true,
                    sensitive: false,
                    sort_order: 0,
                    inherited: false,
                  },
                ],
              }),
              { status: 200 }
            );
          }
          if (url === "/api/products/202") {
            return new Response(JSON.stringify({ product: fixedProduct, variants: [], category_custom_fields: [] }), { status: 200 });
          }
          if (url === "/api/workflows/purchase" && init?.method === "POST") {
            submittedPurchase = JSON.parse(String(init.body)) as Record<string, unknown>;
            return new Response(JSON.stringify({ product: varProduct, items: [{ id: 1 }] }), { status: 201 });
          }
          return new Response(JSON.stringify({ products: [], categories: [], locations: [], store_layouts: [] }), { status: 200 });
        })
      );

      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <QueryClientProvider client={qc}>
          <ScannerDrawer
            open={true}
            initialMode="purchase"
            onClose={() => {}}
            categories={[{ id: 1, name: "Pantry", parent_id: null, hierarchy_name: "Pantry" }]}
            locations={[{ id: 1, name: "Shelf", parent_id: null, is_freezer: false, hierarchy_name: "Shelf" }]}
          />
        </QueryClientProvider>
      );

      // Select variable product via shortcut chip
      fireEvent.click(await screen.findByRole("button", { name: "Bulk Flour" }));
      fireEvent.click(screen.getByRole("button", { name: /Variant & Barcode Details/i }));
      fireEvent.click(screen.getByRole("button", { name: /Variant Measurement/i }));
      expect(screen.getByLabelText("Variant measurement type")).toHaveValue("weight");
      expect(screen.getByLabelText("Variant measurement value")).toHaveValue("");
      expect(screen.getByLabelText("Variant measurement unit")).toHaveValue("kg");

      // Submit without entering variant name/barcode/positive measurement -> must NOT fail required variant custom field
      fireEvent.click(screen.getByRole("button", { name: /Confirm & Add/i }));
      await waitFor(() => expect(submittedPurchase).not.toBeNull());
      expect(submittedPurchase).toMatchObject({
        product_id: 201,
        variant_weight_value: null,
        variant_weight_unit: null,
      });

      // Switch to fixed product -> resets inline Variant Measurement to empty
      fireEvent.click(await screen.findByRole("button", { name: "Canned Beans" }));
      fireEvent.click(screen.getByRole("button", { name: /Variant & Barcode Details/i }));
      fireEvent.click(screen.getByRole("button", { name: /Variant Measurement/i }));
      expect(screen.getByLabelText("Variant measurement type")).toHaveValue("");
      expect(screen.getByLabelText("Variant measurement value")).toHaveValue("");
      expect(screen.getByLabelText("Variant measurement unit")).toHaveValue("");
    });

    it("clears hidden new-product measurement value when enabling Variable measurement per item inline and syncs Variant Measurement", async () => {
      let submittedPurchase: Record<string, unknown> | null = null;
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = typeof input === "string" ? input : input.toString();
          if (url === "/api/scan/resolve") {
            return new Response(JSON.stringify({ kind: "unknown", input: "000012345678" }), { status: 200 });
          }
          if (url === "/api/upc/lookup") {
            return new Response(JSON.stringify({ found: false }), { status: 200 });
          }
          if (url === "/api/workflows/purchase" && init?.method === "POST") {
            submittedPurchase = JSON.parse(String(init.body)) as Record<string, unknown>;
            return new Response(JSON.stringify({ product: { id: 300, name: "Bulk Nuts" }, items: [{ id: 1 }] }), { status: 201 });
          }
          return new Response(JSON.stringify({ products: [], categories: [], locations: [], store_layouts: [] }), { status: 200 });
        })
      );

      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <QueryClientProvider client={qc}>
          <ScannerDrawer
            open={true}
            initialMode="purchase"
            onClose={() => {}}
            categories={[{ id: 1, name: "Pantry", parent_id: null, hierarchy_name: "Pantry" }]}
            locations={[{ id: 1, name: "Shelf", parent_id: null, is_freezer: false, hierarchy_name: "Shelf" }]}
          />
        </QueryClientProvider>
      );

      const input = screen.getByLabelText("Barcode or search input");
      fireEvent.change(input, { target: { value: "000012345678" } });
      fireEvent.submit(input.closest("form")!);

      await screen.findByText("Create Product & Add Items");
      fireEvent.change(screen.getByPlaceholderText("Product name"), { target: { value: "Bulk Nuts" } });
      fireEvent.click(screen.getByRole("button", { name: "New product category" }));
      fireEvent.click(within(screen.getByTestId("hierarchy-portal-menu")).getByRole("button", { name: "Pantry" }));
      fireEvent.click(screen.getByRole("button", { name: "Purchase location" }));
      fireEvent.click(within(screen.getByTestId("hierarchy-portal-menu")).getByRole("button", { name: "Shelf" }));

      // Enter fixed 500 g first
      fireEvent.click(screen.getByRole("button", { name: /Product Measurement/i }));
      fireEvent.change(screen.getByLabelText("Product measurement type"), { target: { value: "weight" } });
      fireEvent.change(screen.getByLabelText("Product measurement value"), { target: { value: "500" } });
      fireEvent.change(screen.getByLabelText("Product measurement unit"), { target: { value: "g" } });

      // Toggle Variable measurement per item ON -> clears hidden value & syncs Variant Measurement
      fireEvent.click(screen.getByLabelText("Variable measurement per item"));
      fireEvent.click(screen.getByRole("button", { name: /Variant Measurement/i }));
      expect(screen.getByLabelText("Variant measurement type")).toHaveValue("weight");
      expect(screen.getByLabelText("Variant measurement value")).toHaveValue("");
      expect(screen.getByLabelText("Variant measurement unit")).toHaveValue("g");

      fireEvent.click(screen.getByRole("button", { name: /Confirm & Add/i }));
      await waitFor(() => expect(submittedPurchase).not.toBeNull());
      expect(submittedPurchase).toMatchObject({
        new_product: {
          name: "Bulk Nuts",
          use_item_measurements: true,
          weight_value: null,
          weight_unit: "g",
        },
      });
    });
  });
});

