export const RECEIPT_IMAGE_MAX_EDGE = 1600;
export const RECEIPT_IMAGE_JPEG_QUALITY = 0.82;

interface ResizeOptions {
  maxEdge?: number;
  quality?: number;
  /** Base filename used when the source file has no usable name. */
  fallbackName?: string;
}

interface ImageSource {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup?: () => void;
}

async function loadImageSource(file: File): Promise<ImageSource> {
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(file);
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      cleanup: () => bitmap.close?.(),
    };
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("unable to load image"));
      image.src = url;
    });
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      cleanup: () => URL.revokeObjectURL(url),
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), "image/jpeg", quality);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Downscales an image so its longest edge is at most `maxEdge`, encoding the
 * result as a JPEG. Returns the original file unchanged when no resize is
 * needed or when Canvas APIs are unavailable/unusable.
 */
export async function downscaleImage(file: File, options: ResizeOptions = {}): Promise<File> {
  const maxEdge = options.maxEdge ?? RECEIPT_IMAGE_MAX_EDGE;
  const quality = options.quality ?? RECEIPT_IMAGE_JPEG_QUALITY;
  const fallbackName = options.fallbackName ?? "image";
  if (!file.type.startsWith("image/")) return file;

  try {
    const loaded = await loadImageSource(file);
    try {
      const longestEdge = Math.max(loaded.width, loaded.height);
      if (!loaded.width || !loaded.height || longestEdge <= maxEdge) {
        return file;
      }

      const scale = maxEdge / longestEdge;
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(loaded.width * scale));
      canvas.height = Math.max(1, Math.round(loaded.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) return file;
      ctx.drawImage(loaded.source, 0, 0, canvas.width, canvas.height);

      const blob = await canvasToBlob(canvas, quality);
      if (!blob) return file;
      const baseName = file.name.replace(/\.[^./\\]+$/, "") || fallbackName;
      return new File([blob], `${baseName}.jpg`, {
        type: "image/jpeg",
        lastModified: file.lastModified,
      });
    } finally {
      loaded.cleanup?.();
    }
  } catch {
    return file;
  }
}
