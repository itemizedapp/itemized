export const SCANNER_CAMERA_DEFAULT_STORAGE_KEY = "itemized.scannerCameraDefault";

export type ScannerCameraDefault = "auto" | "on" | "off";

export function isMobileDevice(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return (
    window.matchMedia("(max-width: 767px)").matches ||
    window.matchMedia("(pointer: coarse)").matches
  );
}

export function readScannerCameraDefault(): ScannerCameraDefault {
  try {
    if (typeof window === "undefined" || !window.localStorage) return "auto";
    const raw = window.localStorage.getItem(SCANNER_CAMERA_DEFAULT_STORAGE_KEY);
    if (raw === "on" || raw === "off" || raw === "auto") return raw;
    return "auto";
  } catch {
    return "auto";
  }
}

export function writeScannerCameraDefault(pref: ScannerCameraDefault): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(SCANNER_CAMERA_DEFAULT_STORAGE_KEY, pref);
  } catch {
    // Ignore storage errors (e.g., private browsing / quota exceeded)
  }
}

export function shouldAutoStartCamera(): boolean {
  const pref = readScannerCameraDefault();
  if (pref === "on") return true;
  if (pref === "off") return false;
  return isMobileDevice();
}
