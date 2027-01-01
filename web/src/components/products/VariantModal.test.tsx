import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { VariantModal } from "./VariantModal";
import { SCANNER_CAMERA_DEFAULT_STORAGE_KEY } from "../../utils/scannerPreferences";

function renderVariantModal(
  props: Partial<React.ComponentProps<typeof VariantModal>> = {}
) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onClose = props.onClose ?? vi.fn();
  const onSaved = props.onSaved ?? vi.fn();
  return {
    onClose,
    onSaved,
    ...render(
      <QueryClientProvider client={qc}>
        <VariantModal
          productId={1}
          variant={null}
          onClose={onClose}
          onSaved={onSaved}
          {...props}
        />
      </QueryClientProvider>
    ),
  };
}

describe("VariantModal", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("enables 1D camera by default on mobile, auto-pauses on capture, runs UPC+LLM lookup, and submits multiple barcodes atomically", async () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        matches: query.includes("max-width: 767px") || query.includes("pointer: coarse"),
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }))
    );

    let postBody: Record<string, unknown> | null = null;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/scan/resolve") {
        return new Response(JSON.stringify({ kind: "unknown" }), { status: 200 });
      }
      if (url === "/api/upc/lookup") {
        return new Response(
          JSON.stringify({
            found: true,
            result: { title: "16 oz Bottle", measurement: "16 oz", source: "OpenFoodFacts" },
          }),
          { status: 200 }
        );
      }
      if (url === "/api/upc/classify") {
        return new Response(
          JSON.stringify({
            enabled: true,
            classification: {
              product_name: "Cola 16 oz",
              product_value: 16,
              product_unit_type: "volume",
              product_unit: "fl_oz",
            },
          }),
          { status: 200 }
        );
      }
      if (url === "/api/products/1/variants" && init?.method === "POST") {
        postBody = JSON.parse(String(init.body)) as Record<string, unknown>;
        return new Response(JSON.stringify({ variant: { id: 30 } }), { status: 201 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const { onClose, onSaved } = renderVariantModal();

    // Mobile starts camera active in 1D-only mode
    expect(screen.getByRole("button", { name: "Stop camera" })).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Scan or enter barcode to look up variant...")).toBeInTheDocument();

    // Scan first UPC -> camera auto-pauses, primary barcode fills, UPC + classify populate name & measurement
    const scanInput = screen.getByLabelText("Barcode or search input");
    fireEvent.change(scanInput, { target: { value: "049000028904" } });
    fireEvent.submit(scanInput.closest("form")!);

    await waitFor(() => expect(screen.getByLabelText("Variant name")).toHaveValue("16 oz Bottle"));
    expect(screen.getByRole("button", { name: "Start camera" })).toBeInTheDocument();
    expect(screen.getByLabelText("Primary barcode")).toHaveValue("049000028904");
    expect(screen.getByText(/OpenFoodFacts: 16 oz Bottle/)).toBeInTheDocument();

    // MeasurementFields auto-expanded and populated from classification
    await waitFor(() => expect(screen.getByLabelText("Variant measurement type")).toHaveValue("volume"));
    expect(screen.getByLabelText("Variant measurement value")).toHaveValue("16");
    expect(screen.getByLabelText("Variant measurement unit")).toHaveValue("fl_oz");

    // User manually refines name; second barcode scan appends row without overwriting manual name
    fireEvent.change(screen.getByLabelText("Variant name"), { target: { value: "16 oz Glass Bottle" } });
    fireEvent.change(scanInput, { target: { value: "049000028911" } });
    fireEvent.submit(scanInput.closest("form")!);

    await waitFor(() => expect(screen.getByLabelText("Barcode 2")).toHaveValue("049000028911"));
    expect(screen.getByLabelText("Variant name")).toHaveValue("16 oz Glass Bottle");

    // Adjust pack quantities and add a third row via + Add another barcode
    fireEvent.change(screen.getByLabelText("Primary pack quantity"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("Pack quantity 2"), { target: { value: "6" } });
    fireEvent.click(screen.getByRole("button", { name: /Add another barcode/i }));
    fireEvent.change(screen.getByLabelText("Barcode 3"), { target: { value: "049000028928" } });
    fireEvent.change(screen.getByLabelText("Pack quantity 3"), { target: { value: "12" } });

    fireEvent.click(screen.getByRole("button", { name: "Save Variant" }));

    await waitFor(() => expect(postBody).not.toBeNull());
    expect(postBody).toEqual({
      name: "16 oz Glass Bottle",
      volume_value: 16,
      volume_unit: "fl_oz",
      weight_value: null,
      weight_unit: null,
      length_value: null,
      length_unit: null,
      count_value: null,
      count_unit: null,
      barcodes: [
        { barcode: "049000028904", default_quantity: 1 },
        { barcode: "049000028911", default_quantity: 6 },
        { barcode: "049000028928", default_quantity: 12 },
      ],
    });
    expect(onSaved).toHaveBeenCalledWith("Variant created.");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("keeps camera off by default on desktop and surfaces duplicate barcode conflicts on scan and save", async () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        matches: false,
        media: query,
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
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/scan/resolve") {
          const body = JSON.parse(String(init?.body)) as { input: string };
          if (body.input === "111111111111") {
            return new Response(
              JSON.stringify({
                kind: "barcode",
                product: { id: 9, name: "Pepsi" },
                variant_name: "12-Pack",
              }),
              { status: 200 }
            );
          }
          return new Response(JSON.stringify({ kind: "unknown" }), { status: 200 });
        }
        if (url === "/api/products/1/variants" && init?.method === "POST") {
          return new Response(JSON.stringify({ error: "barcode already exists" }), { status: 409 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      })
    );

    const { onClose } = renderVariantModal();

    expect(screen.getByRole("button", { name: "Start camera" })).toBeInTheDocument();

    // Scanning an already-linked barcode surfaces a clear conflict warning without adding it
    const scanInput = screen.getByLabelText("Barcode or search input");
    fireEvent.change(scanInput, { target: { value: "111111111111" } });
    fireEvent.submit(scanInput.closest("form")!);

    expect(
      await screen.findByText("Barcode 111111111111 is already linked to Pepsi (12-Pack).")
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Primary barcode")).toHaveValue("");

    // Manual entry hitting server 409 shows error and keeps modal open
    fireEvent.change(screen.getByLabelText("Variant name"), { target: { value: "6-Pack" } });
    fireEvent.change(screen.getByLabelText("Primary barcode"), { target: { value: "222222222222" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Variant" }));

    expect(await screen.findByText("barcode already exists")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("omits scanner and barcode rows in Edit Variant mode", async () => {
    let patchBody: Record<string, unknown> | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/variants/10" && init?.method === "PATCH") {
          patchBody = JSON.parse(String(init.body)) as Record<string, unknown>;
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      })
    );

    const { onClose, onSaved } = renderVariantModal({
      variant: {
        id: 10,
        product_id: 1,
        name: "Old Name",
        volume_value: 12,
        volume_unit: "fl_oz",
        weight_value: null,
        weight_unit: null,
        length_value: null,
        length_unit: null,
        count_value: null,
        count_unit: null,
        barcodes: [],
      },
    });

    const modal = screen.getByTestId("variant-modal");
    expect(modal.className).toContain("pb-[env(safe-area-inset-bottom)]");
    expect(modal.className).toContain("sm:pb-0");
    expect(within(modal).queryByLabelText("Barcode or search input")).not.toBeInTheDocument();
    expect(within(modal).queryByLabelText("Primary barcode")).not.toBeInTheDocument();

    fireEvent.change(within(modal).getByLabelText("Variant name"), { target: { value: "12 oz Can" } });
    fireEvent.click(within(modal).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(patchBody).not.toBeNull());
    expect(patchBody).toMatchObject({ name: "12 oz Can", volume_value: 12, volume_unit: "fl_oz" });
    expect(onSaved).toHaveBeenCalledWith("Variant updated.");
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("VariantModal count measurement", () => {
  it("auto-selects ct for Count and submits count fields", async () => {
    vi.restoreAllMocks();
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }))
    );

    let postBody: Record<string, unknown> | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/products/1/variants" && init?.method === "POST") {
          postBody = JSON.parse(String(init.body)) as Record<string, unknown>;
          return new Response(JSON.stringify({ variant: { id: 31 } }), { status: 201 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      })
    );

    const { onSaved } = renderVariantModal();
    fireEvent.change(screen.getByLabelText("Variant name"), { target: { value: "18 Count" } });
    fireEvent.click(screen.getByRole("button", { name: /Measurement \(Optional\)/i }));
    fireEvent.change(screen.getByLabelText("Variant measurement type"), { target: { value: "count" } });
    expect(screen.getByLabelText("Variant measurement unit")).toHaveValue("ct");
    fireEvent.change(screen.getByLabelText("Variant measurement value"), { target: { value: "18" } });
    expect(screen.getByText("18 ct")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Save Variant" }));

    await waitFor(() => expect(postBody).not.toBeNull());
    expect(postBody).toMatchObject({
      name: "18 Count",
      count_value: 18,
      count_unit: "ct",
      volume_value: null,
      weight_value: null,
      length_value: null,
    });
    expect(onSaved).toHaveBeenCalledWith("Variant created.");
  });

  it("shows inherited product default placeholder and clears variant override to null", async () => {
    let patchBody: Record<string, unknown> | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/variants/10" && init?.method === "PATCH") {
          patchBody = JSON.parse(String(init.body));
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    const { onSaved } = renderVariantModal({
      variant: {
        id: 10,
        product_id: 1,
        name: "Family Size",
        volume_value: null,
        volume_unit: null,
        weight_value: null,
        weight_unit: null,
        length_value: null,
        length_unit: null,
        count_value: null,
        count_unit: null,
        barcodes: [],
        custom_fields: { calories: 220 },
      },
      productFields: [
        {
          id: 1,
          category_id: 1,
          key: "calories",
          name: "Calories",
          scope: "product",
          field_type: "number",
          required: false,
          sensitive: false,
          sort_order: 0,
          inherited: false,
        },
      ],
      productCustomFields: { calories: 180 },
    });

    const input = screen.getByLabelText("Variant custom field Calories") as HTMLInputElement;
    expect(input.placeholder).toBe("Inherit (180)");
    expect(input.value).toBe("220");

    // Clear override back to inherit product default.
    fireEvent.click(screen.getByRole("button", { name: "Clear override for Calories" }));
    expect(input.value).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(patchBody).not.toBeNull());
    expect(patchBody).toMatchObject({
      name: "Family Size",
      custom_fields: { calories: null },
    });
    expect(onSaved).toHaveBeenCalledWith("Variant updated.");
  });

  it("requires a required product field on variant only when parent product lacks a value", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ variant: { id: 32 } }), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);

    const requiredField = {
      id: 2,
      category_id: 1,
      key: "organic",
      name: "Organic",
      scope: "product" as const,
      field_type: "boolean" as const,
      required: true,
      sensitive: false,
      sort_order: 0,
      inherited: false,
    };

    const { unmount } = renderVariantModal({
      productFields: [requiredField],
      productCustomFields: {},
    });

    const missingSelect = screen.getByLabelText("Variant custom field Organic") as HTMLSelectElement;
    expect(missingSelect.required).toBe(true);
    expect(screen.getByRole("option", { name: "Select Yes or No" })).toHaveValue("");
    fireEvent.change(screen.getByLabelText("Variant name"), { target: { value: "Bag" } });
    fireEvent.submit(document.getElementById("variant-modal-form")!);
    expect(await screen.findByText("Organic is required.")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    unmount();

    // When parent product already has a value, variant may leave it unset/inherited.
    renderVariantModal({
      productFields: [requiredField],
      productCustomFields: { organic: true },
    });
    const inheritedSelect = screen.getByLabelText("Variant custom field Organic") as HTMLSelectElement;
    expect(inheritedSelect.required).toBe(false);
    expect(screen.getByRole("option", { name: "Inherit (Yes)" })).toHaveValue("");
    fireEvent.change(screen.getByLabelText("Variant name"), { target: { value: "Bag" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Variant" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  });

  it("honors device-local Scanner Camera Off on mobile and On on desktop in Add Variant", () => {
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

    // Off on mobile keeps camera hidden, focuses scanner input, keeps manual toggle working, and doesn't force camera on row scan click
    window.localStorage.setItem(SCANNER_CAMERA_DEFAULT_STORAGE_KEY, "off");
    stubMatchMedia(true);
    const { unmount } = renderVariantModal();

    expect(screen.getByRole("button", { name: "Start camera" })).toBeInTheDocument();
    expect(screen.getByLabelText("Barcode or search input")).toHaveFocus();

    fireEvent.click(screen.getByRole("button", { name: "Scan barcode 1" }));
    expect(screen.getByRole("button", { name: "Start camera" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Start camera" }));
    expect(screen.getByRole("button", { name: "Stop camera" })).toBeInTheDocument();

    // On on desktop auto-starts camera by default and remains toggleable off
    unmount();
    window.localStorage.setItem(SCANNER_CAMERA_DEFAULT_STORAGE_KEY, "on");
    stubMatchMedia(false);
    renderVariantModal();

    expect(screen.getByRole("button", { name: "Stop camera" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Stop camera" }));
    expect(screen.getByRole("button", { name: "Start camera" })).toBeInTheDocument();
  });

  it("pre-fills and auto-expands Measurement (Optional) from defaultMeasurement on new and unmeasured edit variants", async () => {
    const submitted: Array<{ url: string; method?: string; body: Record<string, unknown> }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/scan/resolve") {
          return new Response(JSON.stringify({ kind: "unknown" }), { status: 200 });
        }
        if (url === "/api/upc/lookup") {
          return new Response(
            JSON.stringify({
              found: true,
              result: { title: "Olive Bottle", measurement: "750 ml", source: "OpenFoodFacts" },
            }),
            { status: 200 }
          );
        }
        if (url === "/api/upc/classify") {
          return new Response(
            JSON.stringify({
              enabled: true,
              classification: {
                product_name: "Olive Oil 750 ml",
                product_value: 750,
                product_unit_type: "volume",
                product_unit: "ml",
              },
            }),
            { status: 200 }
          );
        }
        if (init?.method === "POST" || init?.method === "PATCH") {
          submitted.push({
            url,
            method: init.method,
            body: JSON.parse(String(init.body)) as Record<string, unknown>,
          });
          return new Response(JSON.stringify({ variant: { id: 40, barcodes: [] } }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      })
    );

    const defaultMeas = { type: "weight" as const, value: "", unit: "kg" };

    // 1. New variant pre-fills weight / "" / kg and submits entered value
    const { unmount } = renderVariantModal({ defaultMeasurement: defaultMeas });
    expect(screen.getByLabelText("Variant measurement type")).toHaveValue("weight");
    expect(screen.getByLabelText("Variant measurement value")).toHaveValue("");
    expect(screen.getByLabelText("Variant measurement unit")).toHaveValue("kg");
    fireEvent.change(screen.getByLabelText("Variant name"), { target: { value: "Bag 2.5kg" } });
    fireEvent.change(screen.getByLabelText("Variant measurement value"), { target: { value: "2.5" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Variant" }));
    await waitFor(() => expect(submitted).toHaveLength(1));
    expect(submitted[0].body).toMatchObject({
      name: "Bag 2.5kg",
      weight_value: 2.5,
      weight_unit: "kg",
      volume_value: null,
      volume_unit: null,
    });
    unmount();

    // 2. Saving new variant with blank numeric value submits all measurement fields as null
    const { unmount: u2 } = renderVariantModal({ defaultMeasurement: defaultMeas });
    expect(screen.getByLabelText("Variant measurement unit")).toHaveValue("kg");
    fireEvent.change(screen.getByLabelText("Variant name"), { target: { value: "Unmeasured Bag" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Variant" }));
    await waitFor(() => expect(submitted).toHaveLength(2));
    expect(submitted[1].body).toMatchObject({
      name: "Unmeasured Bag",
      weight_value: null,
      weight_unit: null,
      volume_value: null,
      volume_unit: null,
      length_value: null,
      length_unit: null,
      count_value: null,
      count_unit: null,
    });
    u2();

    // 3. UPC+LLM lookup overrides untouched defaultMeasurement pre-fill
    const { unmount: u3 } = renderVariantModal({ defaultMeasurement: defaultMeas });
    expect(screen.getByLabelText("Variant measurement unit")).toHaveValue("kg");
    const scanInput = screen.getByLabelText("Barcode or search input");
    fireEvent.change(scanInput, { target: { value: "049000028904" } });
    fireEvent.submit(scanInput.closest("form")!);
    await waitFor(() => expect(screen.getByLabelText("Variant measurement type")).toHaveValue("volume"));
    expect(screen.getByLabelText("Variant measurement value")).toHaveValue("750");
    expect(screen.getByLabelText("Variant measurement unit")).toHaveValue("ml");
    u3();

    // 4. Editing an unmeasured variant pre-fills defaultMeasurement
    const { unmount: u4 } = renderVariantModal({
      defaultMeasurement: defaultMeas,
      variant: {
        id: 11,
        product_id: 1,
        name: "Loose",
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
    });
    expect(screen.getByLabelText("Variant measurement type")).toHaveValue("weight");
    expect(screen.getByLabelText("Variant measurement value")).toHaveValue("");
    expect(screen.getByLabelText("Variant measurement unit")).toHaveValue("kg");
    u4();

    // 5. Editing a measured variant preserves its existing measurement
    const { unmount: u5 } = renderVariantModal({
      defaultMeasurement: defaultMeas,
      variant: {
        id: 12,
        product_id: 1,
        name: "500 g Pack",
        volume_value: null,
        volume_unit: null,
        weight_value: 500,
        weight_unit: "g",
        length_value: null,
        length_unit: null,
        count_value: null,
        count_unit: null,
        barcodes: [],
      },
    });
    expect(screen.getByLabelText("Variant measurement type")).toHaveValue("weight");
    expect(screen.getByLabelText("Variant measurement value")).toHaveValue("500");
    expect(screen.getByLabelText("Variant measurement unit")).toHaveValue("g");
    u5();

    // 6. Without defaultMeasurement (fixed-measurement products), section stays collapsed and empty
    renderVariantModal();
    expect(screen.queryByLabelText("Variant measurement type")).not.toBeInTheDocument();
  });
});
