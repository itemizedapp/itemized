import React, { useEffect, useRef, useState } from "react";
import {
  CheckSquare,
  GitMerge,
  ListMinus,
  ListPlus,
  Loader2,
  MoreHorizontal,
  PackageCheck,
  PackageX,
  ShoppingBag,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useMobileDock } from "./Layout";

export type BulkBusyAction =
  | "consume"
  | "mark_spoiled"
  | "mark_bought"
  | "add_to_list"
  | "remove_from_list"
  | "delete"
  | "merge"
  | "reclassify"
  | null;

export interface ProductsBulkBarProps {
  selectedCount: number;
  totalVisibleCount: number;
  allSelected: boolean;
  inStockSelectedCount: number;
  removableManualCount: number;
  addableToListCount: number;
  llmEnabled: boolean;
  busyAction: BulkBusyAction;
  onClearSelection: () => void;
  onToggleSelectAll: () => void;
  onConsume: () => void;
  onMarkSpoiled: () => void;
  onMarkBought: () => void;
  onAddToList: () => void;
  onRemoveFromList: () => void;
  onMerge: () => void;
  onReclassify: () => void;
  onDelete: () => void;
}

export const ProductsBulkBar: React.FC<ProductsBulkBarProps> = ({
  selectedCount,
  totalVisibleCount,
  allSelected,
  inStockSelectedCount,
  removableManualCount,
  addableToListCount,
  llmEnabled,
  busyAction,
  onClearSelection,
  onToggleSelectAll,
  onConsume,
  onMarkSpoiled,
  onMarkBought,
  onAddToList,
  onRemoveFromList,
  onMerge,
  onReclassify,
  onDelete,
}) => {
  const { setMobileDock } = useMobileDock();
  const [desktopMoreOpen, setDesktopMoreOpen] = useState(false);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const desktopMoreRef = useRef<HTMLDivElement>(null);
  const onClearSelectionRef = useRef(onClearSelection);
  const onConsumeRef = useRef(onConsume);
  const onMarkSpoiledRef = useRef(onMarkSpoiled);
  const onMarkBoughtRef = useRef(onMarkBought);
  const onAddToListRef = useRef(onAddToList);
  const onRemoveFromListRef = useRef(onRemoveFromList);
  onClearSelectionRef.current = onClearSelection;
  onConsumeRef.current = onConsume;
  onMarkSpoiledRef.current = onMarkSpoiled;
  onMarkBoughtRef.current = onMarkBought;
  onAddToListRef.current = onAddToList;
  onRemoveFromListRef.current = onRemoveFromList;

  const busy = busyAction !== null;
  const canConsume = inStockSelectedCount > 0;
  const canAddToList = addableToListCount > 0;
  const canRemoveFromList = removableManualCount > 0;
  const canMerge = selectedCount >= 2;
  const canReclassify = llmEnabled;

  // Resolve up to two primary actions shared by mobile dock & desktop floating bar.
  type PrimaryActionKind = "consume" | "add_to_list" | "mark_bought" | "remove_from_list";
  const primaryActions: PrimaryActionKind[] = [];
  if (canConsume) {
    primaryActions.push("consume");
    primaryActions.push(canAddToList ? "add_to_list" : "mark_bought");
  } else {
    if (canAddToList) {
      primaryActions.push("add_to_list");
    } else if (canRemoveFromList) {
      primaryActions.push("remove_from_list");
    }
    primaryActions.push("mark_bought");
  }
  const hasMarkBoughtPrimary = primaryActions.includes("mark_bought");
  const hasAddToListPrimary = primaryActions.includes("add_to_list");
  const hasRemoveFromListPrimary = primaryActions.includes("remove_from_list");

  useEffect(() => {
    if (selectedCount === 0) {
      setDesktopMoreOpen(false);
      setMobileSheetOpen(false);
    }
  }, [selectedCount]);

  // Close desktop More popover on outside click or Escape.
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

  // Close mobile upward action sheet on Escape.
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

  // Take over the mobile/tablet bottom navigation dock when items are selected.
  useEffect(() => {
    if (selectedCount === 0) {
      setMobileDock(null);
      return;
    }

    const renderMobilePrimaryTile = (kind: PrimaryActionKind, spanTwo: boolean) => {
      const spanClass = spanTwo ? "col-span-2" : "";
      if (kind === "consume") {
        return (
          <button
            key="consume"
            type="button"
            disabled={busy}
            onClick={() => onConsumeRef.current()}
            className={`flex flex-col items-center justify-center gap-0.5 bg-amber-600 px-1.5 text-xs font-semibold text-white transition active:bg-amber-700 disabled:opacity-50 ${spanClass}`}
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
        );
      }
      if (kind === "add_to_list") {
        return (
          <button
            key="add_to_list"
            type="button"
            disabled={busy}
            onClick={() => onAddToListRef.current()}
            className={`flex flex-col items-center justify-center gap-0.5 bg-indigo-600 px-1.5 text-xs font-semibold text-white transition active:bg-indigo-700 disabled:opacity-50 ${spanClass}`}
          >
            {busyAction === "add_to_list" ? (
              <Loader2 className="h-5 w-5 animate-spin shrink-0" />
            ) : (
              <ListPlus className="h-5 w-5 shrink-0" />
            )}
            <span className="truncate">
              {busyAction === "add_to_list" ? "Adding..." : "Add to List"}
            </span>
          </button>
        );
      }
      if (kind === "remove_from_list") {
        return (
          <button
            key="remove_from_list"
            type="button"
            disabled={busy}
            aria-label="Remove from List"
            onClick={() => onRemoveFromListRef.current()}
            className={`flex flex-col items-center justify-center gap-0.5 bg-slate-600 px-1.5 text-xs font-semibold text-white transition active:bg-slate-700 disabled:opacity-50 ${spanClass}`}
          >
            {busyAction === "remove_from_list" ? (
              <Loader2 className="h-5 w-5 animate-spin shrink-0" />
            ) : (
              <ListMinus className="h-5 w-5 shrink-0" />
            )}
            <span className="truncate">
              {busyAction === "remove_from_list" ? "Removing..." : "Remove"}
            </span>
          </button>
        );
      }
      return (
        <button
          key="mark_bought"
          type="button"
          disabled={busy}
          onClick={() => onMarkBoughtRef.current()}
          className={`flex flex-col items-center justify-center gap-0.5 bg-emerald-600 px-1.5 text-xs font-semibold text-white transition active:bg-emerald-700 disabled:opacity-50 ${spanClass}`}
        >
          {busyAction === "mark_bought" ? (
            <Loader2 className="h-5 w-5 animate-spin shrink-0" />
          ) : (
            <ShoppingBag className="h-5 w-5 shrink-0" />
          )}
          <span className="truncate">
            {busyAction === "mark_bought" ? "Adding..." : "Add to Cart"}
          </span>
        </button>
      );
    };

    const singleCenterTile = primaryActions.length === 1;

    setMobileDock(
      <div
        data-testid="products-mobile-bulk-dock"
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

        {primaryActions.map((kind) => renderMobilePrimaryTile(kind, singleCenterTile))}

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
  }, [
    selectedCount,
    canConsume,
    canAddToList,
    canRemoveFromList,
    busy,
    busyAction,
    mobileSheetOpen,
    setMobileDock,
  ]);

  if (selectedCount === 0) return null;

  const showAddToCartInMore = !hasMarkBoughtPrimary;
  const showAddToListInMore = canAddToList && !hasAddToListPrimary;
  const showRemoveInMore = canRemoveFromList && !hasRemoveFromListPrimary;
  const hasDesktopSecondaryItems =
    canConsume ||
    showAddToCartInMore ||
    showAddToListInMore ||
    showRemoveInMore ||
    canMerge ||
    canReclassify;

  const menuItemClass =
    "flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:text-slate-200 dark:hover:bg-slate-800";
  const sheetItemClass =
    "flex w-full items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-left text-sm font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:text-slate-200 dark:hover:bg-slate-800";

  return (
    <>
      {/* Desktop sticky floating bulk bar (>= 1024px) */}
      <div
        data-testid="products-bulk-bar"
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

        {primaryActions.map((kind) => {
          if (kind === "consume") {
            return (
              <button
                key="consume"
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
            );
          }
          if (kind === "add_to_list") {
            return (
              <button
                key="add_to_list"
                type="button"
                disabled={busy}
                onClick={onAddToList}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 font-medium text-white hover:bg-indigo-700 disabled:opacity-50 dark:hover:bg-indigo-500"
              >
                {busyAction === "add_to_list" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ListPlus className="h-3.5 w-3.5" />
                )}
                {busyAction === "add_to_list" ? "Adding..." : "Add to List"}
              </button>
            );
          }
          if (kind === "remove_from_list") {
            return (
              <button
                key="remove_from_list"
                type="button"
                disabled={busy}
                onClick={onRemoveFromList}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-slate-600 px-3 font-medium text-white hover:bg-slate-700 disabled:opacity-50"
              >
                {busyAction === "remove_from_list" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ListMinus className="h-3.5 w-3.5" />
                )}
                {busyAction === "remove_from_list" ? "Removing..." : "Remove from List"}
              </button>
            );
          }
          return (
            <button
              key="mark_bought"
              type="button"
              disabled={busy}
              onClick={onMarkBought}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {busyAction === "mark_bought" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ShoppingBag className="h-3.5 w-3.5" />
              )}
              {busyAction === "mark_bought" ? "Adding..." : "Add to Cart"}
            </button>
          );
        })}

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
              data-testid="bulk-more-menu"
              aria-label="More bulk actions"
              className="absolute bottom-full right-0 mb-2 w-52 rounded-xl border border-slate-200 bg-white p-1.5 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
            >
              {canConsume && (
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
              )}

              {showAddToCartInMore && (
                <button
                  type="button"
                  role="menuitem"
                  disabled={busy}
                  onClick={() => {
                    setDesktopMoreOpen(false);
                    onMarkBought();
                  }}
                  className={menuItemClass}
                >
                  <ShoppingBag className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Add to Cart</span>
                </button>
              )}

              {showAddToListInMore && (
                <button
                  type="button"
                  role="menuitem"
                  disabled={busy}
                  onClick={() => {
                    setDesktopMoreOpen(false);
                    onAddToList();
                  }}
                  className={menuItemClass}
                >
                  <ListPlus className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span>Add to Shopping List</span>
                </button>
              )}

              {showRemoveInMore && (
                <button
                  type="button"
                  role="menuitem"
                  disabled={busy}
                  onClick={() => {
                    setDesktopMoreOpen(false);
                    onRemoveFromList();
                  }}
                  className={menuItemClass}
                >
                  <ListMinus className="h-3.5 w-3.5 text-slate-600 dark:text-slate-400" />
                  <span>Remove from List</span>
                </button>
              )}

              {canMerge && (
                <button
                  type="button"
                  role="menuitem"
                  disabled={busy}
                  onClick={() => {
                    setDesktopMoreOpen(false);
                    onMerge();
                  }}
                  className={menuItemClass}
                >
                  <GitMerge className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span>Merge</span>
                </button>
              )}

              {canReclassify && (
                <button
                  type="button"
                  role="menuitem"
                  disabled={busy}
                  onClick={() => {
                    setDesktopMoreOpen(false);
                    onReclassify();
                  }}
                  className={menuItemClass}
                >
                  <Sparkles className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                  <span>Reclassify</span>
                </button>
              )}

              {hasDesktopSecondaryItems && (
                <div className="my-1 border-t border-slate-200 dark:border-slate-800" />
              )}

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
                <span>{busyAction === "delete" ? "Deleting..." : "Delete Product"}</span>
              </button>
            </div>
          )}
        </div>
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
            aria-label="Bulk actions"
            data-testid="bulk-mobile-sheet"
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
                onClick={() => {
                  onToggleSelectAll();
                }}
                className={sheetItemClass}
              >
                <CheckSquare className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <span>{allSelected ? "Deselect all" : `Select all (${totalVisibleCount})`}</span>
              </button>

              <div className="my-1 border-t border-slate-200 dark:border-slate-800" />

              {canConsume && (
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
              )}

              {showAddToCartInMore && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setMobileSheetOpen(false);
                    onMarkBought();
                  }}
                  className={sheetItemClass}
                >
                  <ShoppingBag className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  <span>Add to Cart</span>
                </button>
              )}

              {showAddToListInMore && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setMobileSheetOpen(false);
                    onAddToList();
                  }}
                  className={sheetItemClass}
                >
                  <ListPlus className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  <span>Add to Shopping List</span>
                </button>
              )}

              {showRemoveInMore && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setMobileSheetOpen(false);
                    onRemoveFromList();
                  }}
                  className={sheetItemClass}
                >
                  <ListMinus className="h-4 w-4 text-slate-600 dark:text-slate-400" />
                  <span>Remove from List</span>
                </button>
              )}

              {canMerge && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setMobileSheetOpen(false);
                    onMerge();
                  }}
                  className={sheetItemClass}
                >
                  <GitMerge className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  <span>Merge</span>
                </button>
              )}

              {canReclassify && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setMobileSheetOpen(false);
                    onReclassify();
                  }}
                  className={sheetItemClass}
                >
                  <Sparkles className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                  <span>Reclassify</span>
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
                <span>{busyAction === "delete" ? "Deleting..." : "Delete Product"}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
