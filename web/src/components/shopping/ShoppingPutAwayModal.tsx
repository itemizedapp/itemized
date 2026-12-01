import React, { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Snowflake, X } from "lucide-react";
import {
  apiFetch,
  ApiError,
  Location,
  ShoppingListItem,
  ShoppingListPutAwayResponse,
  usePrintersEnabled,
} from "../../api";
import { computeDefaultDueISO, todayISO } from "../../utils/dueDate";
import { HierarchyCreateInput, HierarchySelect } from "../HierarchySelect";
import { ModalBackdrop } from "../ModalBackdrop";
import { NumberInput } from "../NumberInput";

export interface ShoppingPutAwayModalProps {
  item: ShoppingListItem;
  locations: Location[];
  onClose: () => void;
  onSaved: (result: ShoppingListPutAwayResponse) => void;
  onConflict: () => void;
}

function initialLocationId(item: ShoppingListItem): number | null {
  return typeof item.default_location_id === "number" && item.default_location_id > 0
    ? item.default_location_id
    : null;
}

export const ShoppingPutAwayModal: React.FC<ShoppingPutAwayModalProps> = ({
  item,
  locations,
  onClose,
  onSaved,
  onConflict,
}) => {
  const qc = useQueryClient();
  const printersEnabled = usePrintersEnabled();
  const [createdLocations, setCreatedLocations] = useState<Location[]>([]);

  const effectiveLocations = useMemo(() => {
    const map = new Map<number, Location>();
    for (const loc of locations) map.set(loc.id, loc);
    for (const loc of createdLocations) if (!map.has(loc.id)) map.set(loc.id, loc);
    return Array.from(map.values());
  }, [locations, createdLocations]);

  const defaultLocationId = initialLocationId(item);
  const initialPurchasedOn = item.pending_purchased_on_date || todayISO();
  const defaultDueDays = item.default_due_days ?? null;
  const calculatedDueDays = item.calculated_due_days ?? null;
  const freezeDays = item.default_due_days_on_freeze ?? null;

  const [quantity, setQuantity] = useState(() => Math.max(1, item.pending_quantity));
  const [locationId, setLocationId] = useState<number | null>(defaultLocationId);
  const [purchasedOn, setPurchasedOn] = useState(initialPurchasedOn);
  const [dueOn, setDueOn] = useState(() => {
    const initialLocation = effectiveLocations.find((loc) => loc.id === defaultLocationId);
    return computeDefaultDueISO(
      initialPurchasedOn,
      Boolean(initialLocation?.is_freezer),
      defaultDueDays,
      calculatedDueDays,
      freezeDays
    );
  });
  const [dueManuallyEdited, setDueManuallyEdited] = useState(false);
  const [notes, setNotes] = useState("");
  const [labelPrintMode, setLabelPrintMode] = useState<"none" | "single" | "per_item">(
    item.label_print_mode
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedLocation =
    locationId != null ? effectiveLocations.find((loc) => loc.id === locationId) ?? null : null;
  const goingToFreezer = Boolean(selectedLocation?.is_freezer);

  useEffect(() => {
    if (dueManuallyEdited) return;
    setDueOn(
      computeDefaultDueISO(
        purchasedOn,
        goingToFreezer,
        defaultDueDays,
        calculatedDueDays,
        freezeDays
      )
    );
  }, [purchasedOn, goingToFreezer, defaultDueDays, calculatedDueDays, freezeDays, dueManuallyEdited]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || saving) return;
      event.stopPropagation();
      onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose, saving]);

  const handleCreateLocation = async (input: HierarchyCreateInput): Promise<Location> => {
    const res = await apiFetch<{ location: Location }>("/api/locations", {
      method: "POST",
      body: JSON.stringify({
        name: input.name,
        parent_id: input.parent_id,
        is_freezer: Boolean(input.is_freezer),
      }),
    });
    setCreatedLocations((prev) => [...prev, res.location]);
    void qc.invalidateQueries({ queryKey: ["locations"] });
    return res.location;
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setError(null);
    setSaving(true);
    try {
      const res = await apiFetch<ShoppingListPutAwayResponse>(
        `/api/shopping-list/${item.id}/put-away`,
        {
          method: "POST",
          body: JSON.stringify({
            quantity,
            ...(locationId != null && locationId > 0 ? { location_id: locationId } : {}),
            purchased_on_date: purchasedOn || undefined,
            due_on_date: dueOn || undefined,
            notes: notes.trim() || undefined,
            label_print_mode: labelPrintMode,
          }),
        }
      );
      onSaved(res);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        onConflict();
        return;
      }
      setError(err instanceof Error ? err.message : "Unable to put this item away.");
    } finally {
      setSaving(false);
    }
  };

  const handleClose = () => {
    if (!saving) onClose();
  };

  return (
    <ModalBackdrop
      onClose={handleClose}
      ariaLabel={`Put away ${item.name}`}
      className="flex items-end justify-center sm:items-center"
    >
      <form
        onSubmit={(event) => void handleSubmit(event)}
        className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950 sm:rounded-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold text-slate-900 dark:text-white">
              Put away {item.name}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {item.pending_quantity} item{item.pending_quantity === 1 ? "" : "s"} pending
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={saving}
            aria-label="Close"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-200"
            >
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-xs text-slate-600 dark:text-slate-400">
              Quantity
              <NumberInput
                autoFocus
                min={1}
                max={Math.max(1, item.pending_quantity)}
                required
                value={quantity}
                onChange={(value) => setQuantity(Math.max(1, Math.round(value ?? 1)))}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <span className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400">
                Up to {item.pending_quantity}
              </span>
            </label>
            <label className="block text-xs text-slate-600 dark:text-slate-400">
              Purchased Date
              <input
                type="date"
                value={purchasedOn}
                onChange={(event) => setPurchasedOn(event.target.value)}
                className="mt-1 block h-10 w-full appearance-none rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </label>
          </div>

          <div>
            <div className="mb-1 text-xs text-slate-600 dark:text-slate-400">Location</div>
            <HierarchySelect
              items={effectiveLocations}
              value={locationId}
              onChange={setLocationId}
              placeholder="Select location"
              ariaLabel="Put-away location"
              onCreate={handleCreateLocation}
              createEntityLabel="location"
              showFreezerOption
            />
            {goingToFreezer && (
              <p className="mt-1 flex items-center gap-1 text-[11px] text-sky-700 dark:text-sky-300">
                <Snowflake className="h-3 w-3" />
                Going to the freezer — due date uses the freezer value.
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-xs text-slate-600 dark:text-slate-400">
              Due Date
              <input
                type="date"
                value={dueOn}
                onChange={(event) => {
                  setDueOn(event.target.value);
                  setDueManuallyEdited(true);
                }}
                className="mt-1 block h-10 w-full appearance-none rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </label>
            {printersEnabled && (
              <label className="block text-xs text-slate-600 dark:text-slate-400">
                Label Mode
                <select
                  value={labelPrintMode}
                  onChange={(event) =>
                    setLabelPrintMode(event.target.value as "none" | "single" | "per_item")
                  }
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                >
                  <option value="per_item">Per Item</option>
                  <option value="single">Single Label</option>
                  <option value="none">No Label</option>
                </select>
              </label>
            )}
          </div>

          <label className="block text-xs text-slate-600 dark:text-slate-400">
            Notes (optional)
            <input
              type="text"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="e.g., Opened, split into containers"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-4 py-3 dark:border-slate-800">
          <button
            type="button"
            disabled={saving}
            onClick={handleClose}
            className="rounded-xl border border-slate-300 bg-slate-100 px-3.5 py-2 text-sm font-medium text-slate-800 hover:bg-slate-200 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            {saving ? "Putting away..." : "Put away"}
          </button>
        </div>
      </form>
    </ModalBackdrop>
  );
};
