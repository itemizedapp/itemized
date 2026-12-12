import React, { useEffect, useRef, useState } from "react";
import {
  CheckSquare,
  Loader2,
  PackageX,
  MoreHorizontal,
  PackageCheck,
  PackageOpen,
  Pencil,
  Printer,
  Trash2,
  X,
} from "lucide-react";
import { useMobileDock } from "./Layout";

export type ItemBulkBusyAction = "consume" | "open" | "print_label" | "edit" | "delete" | null;

export interface ItemsBulkBarProps {
  selectedCount: number;
  totalCount: number;
  allSelected: boolean;
  hasUnopenedSelected: boolean;
  printersEnabled: boolean;
  busyAction: ItemBulkBusyAction;
  onClearSelection: () => void;
  onToggleSelectAll: () => void;
  onConsume: () => void;
  onMarkSpoiled: () => void;
  onEdit: () => void;
  onOpen: () => void;
  onReprintLabels: () => void;
  onDelete: () => void;
}

export const ItemsBulkBar: React.FC<ItemsBulkBarProps> = ({
  selectedCount,
  totalCount,
  allSelected,
  hasUnopenedSelected,
  printersEnabled,
  busyAction,
  onClearSelection,
  onToggleSelectAll,
  onConsume,
  onMarkSpoiled,
  onEdit,
  onOpen,
  onReprintLabels,
  onDelete,
}) => {
  const { setMobileDock } = useMobileDock();
  const [desktopMoreOpen, setDesktopMoreOpen] = useState(false);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const desktopMoreRef = useRef<HTMLDivElement>(null);

  const onClearSelectionRef = useRef(onClearSelection);
  const onConsumeRef = useRef(onConsume);
  const onEditRef = useRef(onEdit);
  onClearSelectionRef.current = onClearSelection;
  onConsumeRef.current = onConsume;
  onEditRef.current = onEdit;

  const busy = busyAction !== null;
  // Mark Spoiled is always available, so the More surface is always present.
  const hasSecondaryActions = true;

  useEffect(() => {
    if (selectedCount === 0) {
      setDesktopMoreOpen(false);
      setMobileSheetOpen(false);
    }
  }, [selectedCount]);

  useEffect(() => {
    if (!desktopMoreOpen) return;
    const handleMouseDown = (e: MouseEvent) => {
      if (desktopMoreRef.current && !desktopMoreRef.current.contains(e.target as Node)) {
        setDesktopMoreOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setDesktopMoreOpen(false);
      }
    };
    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [desktopMoreOpen]);

  useEffect(() => {
    if (!mobileSheetOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setMobileSheetOpen(false);
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [mobileSheetOpen]);

  useEffect(() => {
    if (selectedCount === 0) {
      setMobileDock(null);
      return;
    }

    setMobileDock(
      <div
        data-testid="items-mobile-bulk-dock"
        className="grid h-full w-full grid-cols-[4.5rem_1fr_1fr_4.5rem] items-stretch"
      >
        <button
          type="button"
          disabled={busy}
          aria-label="Clear selection"
          onClick={() => onClearSelectionRef.current()}
          className="flex flex-col items-center justify-center gap-0.5 border-r border-slate-200 px-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <X className="h-5 w-5 shrink-0" />
          <span className="truncate">Clear ({selectedCount})</span>
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={() => onConsumeRef.current()}
          className="flex flex-col items-center justify-center gap-0.5 bg-amber-600 px-1.5 text-xs font-semibold text-white transition active:bg-amber-700 disabled:opacity-50"
        >
          {busyAction === "consume" ? (
            <Loader2 className="h-5 w-5 animate-spin shrink-0" />
          ) : (
            <PackageCheck className="h-5 w-5 shrink-0" />
          )}
          <span className="truncate">
            {busyAction === "consume" ? "Consuming..." : "Consume"}
          </span>
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={() => onEditRef.current()}
          className="flex flex-col items-center justify-center gap-0.5 bg-indigo-600 px-1.5 text-xs font-semibold text-white transition active:bg-indigo-700 disabled:opacity-50"
        >
          {busyAction === "edit" ? (
            <Loader2 className="h-5 w-5 animate-spin shrink-0" />
          ) : (
            <Pencil className="h-5 w-5 shrink-0" />
          )}
          <span className="truncate">
            {busyAction === "edit" ? "Saving..." : "Edit"}
          </span>
        </button>

        <button
          type="button"
          disabled={busy}
          aria-label="More bulk actions"
          aria-expanded={mobileSheetOpen}
          onClick={() => setMobileSheetOpen((open) => !open)}
          className="flex flex-col items-center justify-center gap-0.5 border-l border-slate-200 px-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <MoreHorizontal className="h-5 w-5 shrink-0" />
          <span>More</span>
        </button>
      </div>
    );

    return () => setMobileDock(null);
  }, [selectedCount, busy, busyAction, mobileSheetOpen, setMobileDock]);

  if (selectedCount === 0) return null;

  const menuItemClass =
    "flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:text-slate-200 dark:hover:bg-slate-800";
  const sheetItemClass =
    "flex w-full items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-left text-sm font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:text-slate-200 dark:hover:bg-slate-800";

  return (
    <>
      {/* Desktop sticky floating bulk bar (>= 1024px) */}
      <div
        data-testid="items-bulk-bar"
        className="sticky bottom-4 z-20 mx-auto hidden w-fit items-center gap-2 rounded-xl border border-indigo-200 bg-white/95 px-3 py-2 text-xs shadow-2xl backdrop-blur dark:border-indigo-500/40 dark:bg-slate-900/95 lg:flex"
      >
        <button
          type="button"
          disabled={busy}
          aria-label="Clear selection"
          title="Clear selection"
          onClick={onClearSelection}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
        <span className="pr-1 font-semibold text-indigo-800 dark:text-indigo-200">
          {selectedCount} selected:
        </span>

        <button
          type="button"
          disabled={busy}
          onClick={onConsume}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-amber-600 px-3 font-medium text-white hover:bg-amber-700 disabled:opacity-50 dark:hover:bg-amber-500"
        >
          {busyAction === "consume" ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <PackageCheck className="h-3.5 w-3.5" />
          )}
          {busyAction === "consume" ? "Consuming..." : "Consume"}
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={onEdit}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 font-medium text-white hover:bg-indigo-700 disabled:opacity-50 dark:hover:bg-indigo-500"
        >
          {busyAction === "edit" ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Pencil className="h-3.5 w-3.5" />
          )}
          {busyAction === "edit" ? "Saving..." : "Edit"}
        </button>

        {hasSecondaryActions && (
          <div ref={desktopMoreRef} className="relative">
            <button
              type="button"
              disabled={busy}
              aria-haspopup="menu"
              aria-expanded={desktopMoreOpen}
              onClick={() => setDesktopMoreOpen((open) => !open)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-2.5 font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <MoreHorizontal className="h-3.5 w-3.5" />
              <span>More</span>
            </button>

            {desktopMoreOpen && (
              <div
                role="menu"
                data-testid="items-bulk-more-menu"
                aria-label="More bulk actions"
                className="absolute bottom-full right-0 mb-2 w-48 rounded-xl border border-slate-200 bg-white p-1.5 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
              >
                <button
                  type="button"
                  role="menuitem"
                  disabled={busy}
                  onClick={() => {
                    setDesktopMoreOpen(false);
                    onMarkSpoiled();
                  }}
                  className={menuItemClass}
                >
                  <PackageX className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                  <span>Mark Spoiled</span>
                </button>

                {hasUnopenedSelected && (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={busy}
                    onClick={() => {
                      setDesktopMoreOpen(false);
                      onOpen();
                    }}
                    className={menuItemClass}
                  >
                    <PackageOpen className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                    <span>{busyAction === "open" ? "Opening..." : "Open"}</span>
                  </button>
                )}

                {printersEnabled && (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={busy}
                    onClick={() => {
                      setDesktopMoreOpen(false);
                      onReprintLabels();
                    }}
                    className={menuItemClass}
                  >
                    <Printer className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                    <span>{busyAction === "print_label" ? "Printing..." : "Reprint Labels"}</span>
                  </button>
                )}

                <div className="my-1 border-t border-slate-200 dark:border-slate-800" />

                <button
                  type="button"
                  role="menuitem"
                  disabled={busy}
                  onClick={() => {
                    setDesktopMoreOpen(false);
                    onDelete();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50 dark:text-rose-300 dark:hover:bg-rose-500/15"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{busyAction === "delete" ? "Deleting..." : "Delete Item"}</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Mobile & tablet upward More action sheet (< 1024px) */}
      {mobileSheetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 backdrop-blur-xs lg:hidden"
          onClick={() => setMobileSheetOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Bulk item actions"
            data-testid="items-bulk-mobile-sheet"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-t-2xl border-t border-slate-200 bg-white pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <span className="text-sm font-semibold text-slate-900 dark:text-white">
                Actions for {selectedCount} selected item{selectedCount === 1 ? "" : "s"}
              </span>
              <button
                type="button"
                aria-label="Close bulk actions"
                onClick={() => setMobileSheetOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-1 p-2">
              <button
                type="button"
                disabled={busy}
                onClick={onToggleSelectAll}
                className={sheetItemClass}
              >
                <CheckSquare className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <span>{allSelected ? "Deselect all" : `Select all (${totalCount})`}</span>
              </button>

              {hasSecondaryActions && (
                <div className="my-1 border-t border-slate-200 dark:border-slate-800" />
              )}

              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setMobileSheetOpen(false);
                  onMarkSpoiled();
                }}
                className={sheetItemClass}
              >
                <PackageX className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                <span>Mark Spoiled</span>
              </button>

              {hasUnopenedSelected && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setMobileSheetOpen(false);
                    onOpen();
                  }}
                  className={sheetItemClass}
                >
                  <PackageOpen className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                  <span>{busyAction === "open" ? "Opening..." : "Open"}</span>
                </button>
              )}

              {printersEnabled && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setMobileSheetOpen(false);
                    onReprintLabels();
                  }}
                  className={sheetItemClass}
                >
                  <Printer className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  <span>{busyAction === "print_label" ? "Printing..." : "Reprint Labels"}</span>
                </button>
              )}

              <div className="my-1 border-t border-slate-200 dark:border-slate-800" />

              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setMobileSheetOpen(false);
                  onDelete();
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-left text-sm font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50 dark:text-rose-300 dark:hover:bg-rose-500/15"
              >
                <Trash2 className="h-4 w-4" />
                <span>{busyAction === "delete" ? "Deleting..." : "Delete Item"}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
