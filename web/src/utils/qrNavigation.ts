import type { ScanResolution } from "../api";

export type ItemizedQrKind = "i" | "p" | "l";

export interface ItemizedQrTarget {
  kind: ItemizedQrKind;
  token: string;
  path: string;
}

// Mirrors qrPathRegex and uuidRegex in internal/api/workflows.go.
const QR_PATH_REGEX = /\/go\/([ipl])\/([0-9a-f-]+)(?:[/?#]|$)/i;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseItemizedQrTarget(raw: string): ItemizedQrTarget | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const match = QR_PATH_REGEX.exec(trimmed);
  if (!match) return null;
  const kind = match[1].toLowerCase() as ItemizedQrKind;
  const token = match[2];
  return {
    kind,
    token,
    path: `/go/${kind}/${token}`,
  };
}

export function isBareUuid(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  return UUID_REGEX.test(trimmed);
}

export function qrPathFromScanResolution(resolved: ScanResolution): string | null {
  switch (resolved.kind) {
    case "item": {
      const params = new URLSearchParams({ item: String(resolved.item.id) });
      if (resolved.item.consumed_on_date) {
        params.set("notice", "item_already_consumed");
      }
      return `/products/${resolved.item.product_id}?${params.toString()}`;
    }
    case "product":
      return `/products/${resolved.product.id}`;
    case "location":
      return `/locations/${resolved.location.id}`;
    default:
      return null;
  }
}
