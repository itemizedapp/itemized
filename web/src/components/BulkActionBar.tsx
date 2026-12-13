import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CheckSquare, Loader2, MoreHorizontal, X } from "lucide-react";
import { useMobileDock } from "./Layout";

export interface BulkPrimaryAction {
  key: string;
  label: string;
  mobileLabel?: string;
  busyLabel?: string;
  icon: React.ComponentType<{ className?: string }>;
  desktopColorClass: string;
  mobileColorClass: string;
  mobileAriaLabel?: string;
  isBusy: boolean;
  onClick: () => void;
}

export interface BulkOverflowItem {
  key: string;
  label: string;
  busyLabel?: string;
  icon: React.ComponentType<{ className?: string }>;
  destructive?: boolean;
  isBusy?: boolean;
  onClick: () => void;
}

export interface BulkOverflowGroup {
  key: string;
  items: BulkOverflowItem[];
}

export interface BulkActionBarTestIds {
  desktopBar: string;
  desktopMoreMenu: string;
  mobileDock: string;
  mobileSheet: string;
}

export interface BulkActionBarProps {
  selectedCount: number;
  totalCount: number;
  allSelected: boolean;
  entityLabel: { singular: string; plural: string };
  busy: boolean;
  testIds: BulkActionBarTestIds;
  mobileSheetAriaLabel?: string;
  primaryActions: BulkPrimaryAction[];
  overflowGroups: BulkOverflowGroup[];
  onClearSelection: () => void;
  onToggleSelectAll: () => void;
}

export const BulkActionBar: React.FC<BulkActionBarProps> = ({
  selectedCount,
  totalCount,
  allSelected,
  entityLabel,
  busy,
  testIds,
  mobileSheetAriaLabel = "Bulk actions",
  primaryActions,
  overflowGroups,
  onClearSelection,
  onToggleSelectAll,
}) => {
  const { setMobileDock } = useMobileDock();
  const [desktopMoreOpen, setDesktopMoreOpen] = useState(false);
  const [desktopMorePlacement, setDesktopMorePlacement] = useState<"up" | "down">("up");
  const [desktopMoreMaxHeight, setDesktopMoreMaxHeight] = useState<number | undefined>(undefined);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const desktopMoreRef = useRef<HTMLDivElement>(null);
  const desktopMoreTriggerRef = useRef<HTMLButtonElement>(null);
  const desktopMoreMenuRef = useRef<HTMLDivElement>(null);

  const onClearSelectionRef = useRef(onClearSelection);
  const primaryActionsRef = useRef(primaryActions);
  onClearSelectionRef.current = onClearSelection;
  primaryActionsRef.current = primaryActions;

  const visibleGroups = overflowGroups.filter((g) => g.items.length > 0);
  const hasOverflow = visibleGroups.length > 0;
  const primaryKeysSignature = primaryActions
    .map((a) => `${a.key}:${a.isBusy ? 1 : 0}:${a.mobileLabel ?? a.label}`)
    .join("|");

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

  // Adaptively place desktop More popover upward or downward inside #main-content.
  useLayoutEffect(() => {
    if (!desktopMoreOpen) {
      setDesktopMorePlacement("up");
      setDesktopMoreMaxHeight(undefined);
      return;
    }

    const scrollContainer = document.getElementById("main-content");

    const updatePlacement = () => {
      const triggerEl = desktopMoreTriggerRef.current;
      const menuEl = desktopMoreMenuRef.current;
      if (!triggerEl || !menuEl) return;

      const triggerRect = triggerEl.getBoundingClientRect();
      const containerRect = scrollContainer?.getBoundingClientRect();
      const containerTop = containerRect ? containerRect.top : 0;
      const containerBottom = containerRect ? containerRect.bottom : window.innerHeight;
      const menuHeight = menuEl.scrollHeight || menuEl.getBoundingClientRect().height;

      if (menuHeight === 0 || (containerTop === 0 && containerBottom === 0)) {
        setDesktopMorePlacement("up");
        setDesktopMoreMaxHeight(undefined);
        return;
      }

      const availableAbove = triggerRect.top - containerTop;
      const availableBelow = containerBottom - triggerRect.bottom;
      const placement: "up" | "down" =
        availableAbove >= menuHeight + 8 || availableAbove >= availableBelow ? "up" : "down";
      const chosenSpace = placement === "up" ? availableAbove : availableBelow;

      setDesktopMorePlacement(placement);
      setDesktopMoreMaxHeight(
        chosenSpace < menuHeight + 8 ? Math.max(120, Math.floor(chosenSpace - 8)) : undefined
      );
    };

    updatePlacement();
    window.addEventListener("resize", updatePlacement);
    scrollContainer?.addEventListener("scroll", updatePlacement, { passive: true });
    return () => {
      window.removeEventListener("resize", updatePlacement);
      scrollContainer?.removeEventListener("scroll", updatePlacement);
    };
  }, [desktopMoreOpen, visibleGroups.length]);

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

    const actions = primaryActionsRef.current;
    const singleCenterTile = actions.length === 1;

    setMobileDock(
      <div
        data-testid={testIds.mobileDock}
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

        {actions.map((action, idx) => {
          const Icon = action.icon;
          const spanClass = singleCenterTile ? "col-span-2" : "";
          const label = action.isBusy
            ? action.busyLabel ?? action.mobileLabel ?? action.label
            : action.mobileLabel ?? action.label;
          return (
            <button
              key={action.key}
              type="button"
              disabled={busy}
              aria-label={action.mobileAriaLabel}
              onClick={() => primaryActionsRef.current[idx]?.onClick()}
              className={`flex flex-col items-center justify-center gap-0.5 px-1.5 text-xs font-semibold text-white transition disabled:opacity-50 ${action.mobileColorClass} ${spanClass}`}
            >
              {action.isBusy ? (
                <Loader2 className="h-5 w-5 animate-spin shrink-0" />
              ) : (
                <Icon className="h-5 w-5 shrink-0" />
              )}
              <span className="truncate">{label}</span>
            </button>
          );
        })}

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
  }, [selectedCount, busy, mobileSheetOpen, primaryKeysSignature, testIds.mobileDock, setMobileDock]);

  if (selectedCount === 0) return null;

  const entityText = selectedCount === 1 ? entityLabel.singular : entityLabel.plural;
  const menuItemClass =
    "flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:text-slate-200 dark:hover:bg-slate-800";
  const destructiveMenuItemClass =
    "flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50 dark:text-rose-300 dark:hover:bg-rose-500/15";
  const sheetItemClass =
    "flex w-full items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-left text-sm font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:text-slate-200 dark:hover:bg-slate-800";
  const destructiveSheetItemClass =
    "flex w-full items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-left text-sm font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50 dark:text-rose-300 dark:hover:bg-rose-500/15";

  return (
    <>
      {/* Desktop sticky floating bulk bar (>= 1024px) */}
      <div
        data-testid={testIds.desktopBar}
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

        {primaryActions.map((action) => {
          const Icon = action.icon;
          const label = action.isBusy ? action.busyLabel ?? action.label : action.label;
          return (
            <button
              key={action.key}
              type="button"
              disabled={busy}
              onClick={action.onClick}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 font-medium text-white disabled:opacity-50 ${action.desktopColorClass}`}
            >
              {action.isBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Icon className="h-3.5 w-3.5" />
              )}
              {label}
            </button>
          );
        })}

        {hasOverflow && (
          <div ref={desktopMoreRef} className="relative">
            <button
              ref={desktopMoreTriggerRef}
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
                ref={desktopMoreMenuRef}
                role="menu"
                data-testid={testIds.desktopMoreMenu}
                aria-label="More bulk actions"
                style={desktopMoreMaxHeight !== undefined ? { maxHeight: desktopMoreMaxHeight } : undefined}
                className={`absolute right-0 w-48 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-2xl dark:border-slate-700 dark:bg-slate-900 ${
                  desktopMorePlacement === "up" ? "bottom-full mb-2" : "top-full mt-2"
                }`}
              >
                {visibleGroups.map((group, groupIdx) => (
                  <React.Fragment key={group.key}>
                    {groupIdx > 0 && (
                      <div className="my-1 border-t border-slate-200 dark:border-slate-800" />
                    )}
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const label = item.isBusy ? item.busyLabel ?? item.label : item.label;
                      return (
                        <button
                          key={item.key}
                          type="button"
                          role="menuitem"
                          disabled={busy}
                          onClick={() => {
                            setDesktopMoreOpen(false);
                            item.onClick();
                          }}
                          className={item.destructive ? destructiveMenuItemClass : menuItemClass}
                        >
                          <Icon
                            className={`h-3.5 w-3.5 shrink-0 ${
                              item.destructive ? "" : "text-slate-500 dark:text-slate-400"
                            }`}
                          />
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </React.Fragment>
                ))}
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
            aria-label={mobileSheetAriaLabel}
            data-testid={testIds.mobileSheet}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-t-2xl border-t border-slate-200 bg-white pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <span className="text-sm font-semibold text-slate-900 dark:text-white">
                Actions for {selectedCount} selected {entityText}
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
                <CheckSquare className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
                <span>{allSelected ? "Deselect all" : `Select all (${totalCount})`}</span>
              </button>

              {visibleGroups.map((group) => (
                <React.Fragment key={group.key}>
                  <div className="my-1 border-t border-slate-200 dark:border-slate-800" />
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const label = item.isBusy ? item.busyLabel ?? item.label : item.label;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setMobileSheetOpen(false);
                          item.onClick();
                        }}
                        className={item.destructive ? destructiveSheetItemClass : sheetItemClass}
                      >
                        <Icon
                          className={`h-4 w-4 shrink-0 ${
                            item.destructive ? "" : "text-slate-500 dark:text-slate-400"
                          }`}
                        />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </React.Fragment>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
