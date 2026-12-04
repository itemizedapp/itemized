const savedScrollPositions = new Map<string, number>();
const savedListSelections = new Map<string, number[]>();
let lastInventoryUrl = "/";

export function setLastInventoryUrl(url: string): void {
  lastInventoryUrl = url || "/";
}

export function getLastInventoryUrl(): string {
  return lastInventoryUrl;
}

export function resetLastInventoryUrl(): void {
  lastInventoryUrl = "/";
}

export function saveListSelection(key: string, ids: number[]): void {
  if (ids.length > 0) {
    savedListSelections.set(key, [...ids]);
  } else {
    savedListSelections.delete(key);
  }
}

export function consumeListSelection(key: string): number[] | undefined {
  const ids = savedListSelections.get(key);
  if (ids !== undefined) {
    savedListSelections.delete(key);
  }
  return ids;
}

export function clearListSelection(key?: string): void {
  if (key !== undefined) {
    savedListSelections.delete(key);
  } else {
    savedListSelections.clear();
  }
}

export function saveMainScrollPosition(key: string): void {
  if (typeof document === "undefined") return;
  const main = document.getElementById("main-content");
  if (main) {
    savedScrollPositions.set(key, main.scrollTop);
  }
}

export function consumeMainScrollPosition(key: string): number | undefined {
  const pos = savedScrollPositions.get(key);
  if (pos !== undefined) {
    savedScrollPositions.delete(key);
  }
  return pos;
}

export function restoreMainScrollPosition(key: string): void {
  const pos = consumeMainScrollPosition(key);
  if (pos === undefined || typeof document === "undefined") return;
  const apply = () => {
    const main = document.getElementById("main-content");
    if (main) {
      main.scrollTop = pos;
    }
  };
  if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
    window.requestAnimationFrame(apply);
  } else {
    apply();
  }
}

export function clearSavedScrollPositions(): void {
  savedScrollPositions.clear();
}
