import React, { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CategoryCustomField } from "../api";
import { CustomFieldInputs } from "./CustomFieldsInputs";
import { downscaleImage } from "../utils/imageResize";

vi.mock("../utils/imageResize", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../utils/imageResize")>();
  return {
    ...actual,
    downscaleImage: vi.fn(async (file: File) =>
      new File([new Uint8Array(file.size)], "custom-field-image.jpg", {
        type: "image/jpeg",
      })
    ),
  };
});

const imageField: CategoryCustomField = {
  id: 1,
  category_id: 1,
  key: "photo",
  name: "Photo",
  scope: "product",
  field_type: "image",
  required: false,
  sensitive: false,
  sort_order: 0,
  inherited: false,
};

function mockAuthStatus(overrides: Record<string, unknown> = {}) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/auth/status") {
      return new Response(
        JSON.stringify({
          initialized: true,
          oidc_enabled: false,
          oidc_force: false,
          media_uploads_enabled: true,
          media_max_file_size: 5_000_000,
          user: { id: 1, email: "a@b.c", role: "admin" },
          ...overrides,
        }),
        { status: 200 }
      );
    }
    if (url === "/api/custom-field-images" && init?.method === "POST") {
      return new Response(
        JSON.stringify({ image: { id: "0123456789abcdef0123456789abcdef", mime_type: "image/jpeg", size_bytes: 123 } }),
        { status: 201 }
      );
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function renderWithQuery(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return { qc, ...render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>) };
}

function ImageHarness({
  fields = [imageField],
  initialDraft = {},
  inheritedValues,
  inheritedSensitiveSet,
  sensitiveSet,
  onClearSpy,
}: {
  fields?: CategoryCustomField[];
  initialDraft?: Record<string, string>;
  inheritedValues?: Record<string, string | number | boolean>;
  inheritedSensitiveSet?: string[];
  sensitiveSet?: string[];
  onClearSpy?: (key: string) => void;
}) {
  const [draft, setDraft] = useState<Record<string, string>>(initialDraft);
  return (
    <CustomFieldInputs
      fields={fields}
      draft={draft}
      onChange={(key, value) => setDraft((prev) => ({ ...prev, [key]: value }))}
      onClear={(key) => {
        onClearSpy?.(key);
        setDraft((prev) => ({ ...prev, [key]: "" }));
      }}
      inheritedValues={inheritedValues}
      inheritedSensitiveSet={inheritedSensitiveSet}
      sensitiveSet={sensitiveSet}
      onRevealSensitive={() => {}}
    />
  );
}

describe("CustomFieldInputs image fields", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.mocked(downscaleImage).mockClear();
  });

  it("uploads a downscaled photo, shows a thumbnail preview, and uses the uploaded image id", async () => {
    const fetchMock = mockAuthStatus();
    const file = new File([new Uint8Array(1500)], "camera.png", { type: "image/png" });
    renderWithQuery(<ImageHarness />);

    const input = screen.getByLabelText("Photo photo") as HTMLInputElement;
    expect(input).toHaveAttribute("accept", "image/*");
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => expect(screen.getByTestId("image-preview-photo")).toBeInTheDocument());
    expect(downscaleImage).toHaveBeenCalledWith(file, { fallbackName: "custom-field-image" });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/custom-field-images",
      expect.objectContaining({ method: "POST", credentials: "include" })
    );
    expect(screen.getByTestId("image-preview-photo")).toHaveAttribute(
      "src",
      "/api/custom-field-images/0123456789abcdef0123456789abcdef"
    );
  });

  it("rejects files above media_max_file_size before uploading", async () => {
    const fetchMock = mockAuthStatus({ media_max_file_size: 100 });
    const file = new File([new Uint8Array(500)], "huge.png", { type: "image/png" });
    const { qc } = renderWithQuery(<ImageHarness />);

    await waitFor(() => expect(qc.getQueryData(["auth-status"])).toBeDefined());
    const input = screen.getByLabelText("Photo photo");
    fireEvent.change(input, { target: { files: [file] } });

    expect(await screen.findByRole("alert")).toHaveTextContent(/too large/i);
    expect(
      fetchMock.mock.calls.some(([url]) => url === "/api/custom-field-images")
    ).toBe(false);
    expect(screen.queryByTestId("image-preview-photo")).not.toBeInTheDocument();
  });

  it("disables uploads and explains that image uploads are disabled in demo mode", async () => {
    mockAuthStatus({ media_uploads_enabled: false });
    renderWithQuery(<ImageHarness />);

    expect(await screen.findByTestId("image-uploads-disabled-photo")).toHaveTextContent(
      "Image uploads are disabled in demo mode."
    );
    expect(screen.getByLabelText("Photo photo")).toBeDisabled();
  });

  it("shows inherited product thumbnail and clears a variant override back to inherit", async () => {
    mockAuthStatus();
    const onClearSpy = vi.fn();
    renderWithQuery(
      <ImageHarness
        initialDraft={{ photo: "fedcba9876543210fedcba9876543210" }}
        inheritedValues={{ photo: "0123456789abcdef0123456789abcdef" }}
        onClearSpy={onClearSpy}
      />
    );

    expect(screen.getByTestId("image-preview-photo")).toHaveAttribute(
      "src",
      "/api/custom-field-images/fedcba9876543210fedcba9876543210"
    );
    expect(screen.queryByTestId("inherited-image-photo")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Clear override for Photo" }));
    expect(onClearSpy).toHaveBeenCalledWith("photo");
    expect(screen.getByTestId("inherited-image-photo")).toBeInTheDocument();
    expect(screen.getByText("Inherited from product")).toBeInTheDocument();
    expect(screen.getByLabelText("Photo photo")).toBeInTheDocument();
    expect(screen.getByText("Override photo")).toBeInTheDocument();
    expect(screen.queryByTestId("image-preview-photo")).not.toBeInTheDocument();
  });

  it("masks populated sensitive image fields with a frosted placeholder and Reveal control", async () => {
    mockAuthStatus();
    const sensitiveField: CategoryCustomField = { ...imageField, sensitive: true };
    const { qc } = renderWithQuery(<ImageHarness fields={[sensitiveField]} sensitiveSet={["photo"]} />);
    await waitFor(() => expect(qc.getQueryData(["auth-status"])).toBeDefined());

    expect(screen.getByTestId("sensitive-image-placeholder-photo")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reveal Photo" })).toBeInTheDocument();
    expect(screen.getByText("Replace photo")).toBeInTheDocument();
    expect(screen.queryByTestId("image-preview-photo")).not.toBeInTheDocument();
  });
});
