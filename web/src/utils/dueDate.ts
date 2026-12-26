export function addDaysISO(baseISO: string, days: number): string {
  const parts = baseISO.split("-").map(Number);
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + days));
  return dt.toISOString().slice(0, 10);
}

export function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export function localTodayISO(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export function formatLocalDateISO(isoTimestamp: string): string {
  const trimmed = isoTimestamp.trim();
  if (!trimmed) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return trimmed.slice(0, 10);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export function computeDefaultDueISO(
  purchasedOn: string,
  goingToFreezer: boolean,
  defaultDueDays: number | null,
  calculatedDueDays: number | null,
  freezeDays: number | null
): string {
  if (!purchasedOn) return "";
  if (goingToFreezer && freezeDays != null && freezeDays > 0) {
    return addDaysISO(purchasedOn, freezeDays);
  }
  const days =
    calculatedDueDays != null && calculatedDueDays > 0
      ? calculatedDueDays
      : defaultDueDays != null && defaultDueDays > 0
      ? defaultDueDays
      : null;
  if (days == null) return "";
  return addDaysISO(purchasedOn, days);
}
