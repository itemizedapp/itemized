import React, { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { apiFetch, Location } from "../../api";
import { collectDescendantIds, HierarchySelect } from "../HierarchySelect";
import { ModalBackdrop } from "../ModalBackdrop";

export interface LocationModalProps {
  location: Location | null;
  locations: Location[];
  defaultParentId?: number | null;
  defaultIsFreezer?: boolean;
  onClose: () => void;
  onSaved: () => void;
}

export const LocationModal: React.FC<LocationModalProps> = ({
  location,
  locations,
  defaultParentId = null,
  defaultIsFreezer = false,
  onClose,
  onSaved,
}) => {
  const isEdit = location !== null;
  const [name, setName] = useState(location?.name ?? "");
  const [parentId, setParentId] = useState<number | null>(
    isEdit ? location.parent_id : defaultParentId
  );
  const [isFreezer, setIsFreezer] = useState(
    isEdit ? location.is_freezer : defaultIsFreezer
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addedNotice, setAddedNotice] = useState<string | null>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);

  const parentOptions = useMemo(() => {
    if (!isEdit || !location) return locations;
    const excluded = collectDescendantIds(location.id, locations);
    return locations.filter((l) => !excluded.has(l.id));
  }, [locations, location, isEdit]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (document.querySelector('[data-testid="hierarchy-portal-menu"]')) return;
      e.stopPropagation();
      if (!saving) {
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [saving, onClose]);

  const submit = async (addAnother: boolean) => {
    if (saving) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Location name is required.");
      nameInputRef.current?.focus();
      return;
    }

    setSaving(true);
    setError(null);
    setAddedNotice(null);
    try {
      if (isEdit && location) {
        await apiFetch(`/api/locations/${location.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            name: trimmed,
            parent_id: parentId,
            is_freezer: isFreezer,
          }),
        });
        onSaved();
        onClose();
      } else {
        await apiFetch("/api/locations", {
          method: "POST",
          body: JSON.stringify({
            name: trimmed,
            parent_id: parentId,
            is_freezer: isFreezer,
          }),
        });
        onSaved();
        if (addAnother) {
          setName("");
          setAddedNotice(`Added "${trimmed}".`);
          requestAnimationFrame(() => nameInputRef.current?.focus());
        } else {
          onClose();
        }
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isEdit
            ? "Failed to update location"
            : "Failed to create location"
      );
    } finally {
      setSaving(false);
    }
  };

  const title = isEdit ? "Edit Location" : "New Location";

  return (
    <ModalBackdrop
      onClose={() => {
        if (!saving) onClose();
      }}
      ariaLabel={title}
      className="flex items-end justify-center sm:items-center sm:p-4"
    >
      <div className="flex w-full max-w-md flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] shadow-2xl dark:border-slate-800 dark:bg-slate-900 sm:rounded-2xl sm:pb-0">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">{title}</h2>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Close location modal"
            className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form
          id="location-modal-form"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(false);
          }}
          className="space-y-3 p-4"
        >
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-200"
            >
              {error}
            </div>
          )}

          {addedNotice && (
            <div
              role="status"
              className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-200"
            >
              {addedNotice}
            </div>
          )}

          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            Name
            <input
              ref={nameInputRef}
              required
              autoFocus
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError(null);
              }}
              placeholder="e.g. Top Shelf"
              aria-label={isEdit ? "Edit location name" : "Location name"}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>

          <div className="space-y-1">
            <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Parent
            </span>
            <HierarchySelect
              items={parentOptions}
              value={parentId}
              onChange={setParentId}
              allowEmpty
              emptyLabel="Top-level"
              ariaLabel={isEdit ? "Edit parent location" : "Parent location"}
            />
          </div>

          <label className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={isFreezer}
              onChange={(e) => setIsFreezer(e.target.checked)}
              aria-label={isEdit ? "Edit freezer flag" : "Freezer location"}
            />
            Freezer location
          </label>
        </form>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-4 py-3 dark:border-slate-800">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          {!isEdit && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void submit(true)}
              className="rounded-lg border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-500/40 dark:bg-indigo-500/15 dark:text-indigo-200 dark:hover:bg-indigo-500/25"
            >
              Save &amp; Add Another
            </button>
          )}
          <button
            type="submit"
            form="location-modal-form"
            disabled={saving}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 dark:hover:bg-indigo-500"
          >
            {saving ? "Saving..." : isEdit ? "Save" : "Create"}
          </button>
        </div>
      </div>
    </ModalBackdrop>
  );
};
