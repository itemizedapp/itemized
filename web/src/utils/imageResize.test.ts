import { afterEach, describe, expect, it, vi } from "vitest";
import { downscaleImage, RECEIPT_IMAGE_JPEG_QUALITY, RECEIPT_IMAGE_MAX_EDGE } from "./imageResize";

const originalGetContext = HTMLCanvasElement.prototype.getContext;
const originalToBlob = HTMLCanvasElement.prototype.toBlob;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  HTMLCanvasElement.prototype.getContext = originalGetContext;
  HTMLCanvasElement.prototype.toBlob = originalToBlob;
});

function stubCanvas(drawImage = vi.fn()) {
  let canvasWidth = 0;
  let canvasHeight = 0;
  HTMLCanvasElement.prototype.getContext = vi.fn(() => ({ drawImage })) as unknown as typeof originalGetContext;
  HTMLCanvasElement.prototype.toBlob = vi.fn(function (
    this: HTMLCanvasElement,
    callback: BlobCallback,
    type?: string,
    quality?: number
  ) {
    canvasWidth = this.width;
    canvasHeight = this.height;
    expect(type).toBe("image/jpeg");
    expect(quality).toBe(RECEIPT_IMAGE_JPEG_QUALITY);
    callback(new Blob(["resized"], { type: "image/jpeg" }));
  }) as unknown as typeof originalToBlob;
  return {
    drawImage,
    getSize: () => ({ canvasWidth, canvasHeight }),
  };
}

describe("downscaleImage", () => {
  it("scales images whose longest edge exceeds 1600px to JPEG quality 0.82", async () => {
    const close = vi.fn();
    vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 3200, height: 2400, close })));
    const canvas = stubCanvas();
    const original = new File([new Uint8Array([1, 2, 3])], "receipt.PNG", {
      type: "image/png",
      lastModified: 123,
    });

    const result = await downscaleImage(original);

    expect(RECEIPT_IMAGE_MAX_EDGE).toBe(1600);
    expect(canvas.drawImage).toHaveBeenCalledTimes(1);
    expect(canvas.getSize()).toEqual({ canvasWidth: 1600, canvasHeight: 1200 });
    expect(result).not.toBe(original);
    expect(result.name).toBe("receipt.jpg");
    expect(result.type).toBe("image/jpeg");
    expect(result.lastModified).toBe(123);
    expect(result.size).toBeGreaterThan(0);
    expect(close).toHaveBeenCalled();
  });

  it("uses a custom fallback filename when the source has no usable name", async () => {
    const close = vi.fn();
    vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 3200, height: 2400, close })));
    stubCanvas();
    const original = new File([new Uint8Array([1, 2, 3])], ".png", { type: "image/png" });

    const result = await downscaleImage(original, { fallbackName: "custom-field-image" });

    expect(result.name).toBe("custom-field-image.jpg");
  });

  it("returns the original file when the image already fits", async () => {
    const close = vi.fn();
    vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 800, height: 1200, close })));
    const getContext = vi.fn();
    HTMLCanvasElement.prototype.getContext = getContext as unknown as typeof originalGetContext;
    const original = new File(["small"], "small.png", { type: "image/png" });

    const result = await downscaleImage(original);

    expect(result).toBe(original);
    expect(getContext).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalled();
  });

  it("falls back to the original file when decoding or Canvas is unavailable", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn(async () => {
      throw new Error("decode failed");
    }));
    const original = new File(["broken"], "broken.jpg", { type: "image/jpeg" });
    await expect(downscaleImage(original)).resolves.toBe(original);

    vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 3200, height: 2400, close: vi.fn() })));
    HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as unknown as typeof originalGetContext;
    await expect(downscaleImage(original)).resolves.toBe(original);
  });

  it("leaves non-image files untouched", async () => {
    const createBitmap = vi.fn();
    vi.stubGlobal("createImageBitmap", createBitmap);
    const original = new File(["notes"], "notes.txt", { type: "text/plain" });

    await expect(downscaleImage(original)).resolves.toBe(original);
    expect(createBitmap).not.toHaveBeenCalled();
  });
});
