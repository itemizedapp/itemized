const savedScrollPositions = new Map<string, number>();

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
