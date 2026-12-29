import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { CheckSquare, Loader2, MoreHorizontal, X } from "lucide-react";
import {
  ActionMenuGroup,
  ActionMenuGroups,
  ActionMenuItem,
  ActionMenuSheet,
} from "./ActionMenu";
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

export type BulkOverflowItem = ActionMenuItem;
export type BulkOverflowGroup = ActionMenuGroup;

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
  mobileSheetAriaLabel,
  primaryActions,
  overflowGroups,
  onClearSelection,
  onToggleSelectAll,
}) => {
  const { t } = useTranslation();
  const resolvedMobileSheetAriaLabel = mobileSheetAriaLabel ?? t("bulk.ariaLabel");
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
          aria-label={t("bulk.clearSelection")}
          onClick={() => onClearSelectionRef.current()}
          className="flex flex-col items-center justify-center gap-0.5 border-r border-slate-200 px-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <X className="h-5 w-5 shrink-0" />
          <span className="truncate">{t("bulk.clearCount", { count: selectedCount })}</span>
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
          aria-label={t("bulk.moreActions")}
          aria-expanded={mobileSheetOpen}
          onClick={() => setMobileSheetOpen((open) => !open)}
          className="flex flex-col items-center justify-center gap-0.5 border-l border-slate-200 px-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <MoreHorizontal className="h-5 w-5 shrink-0" />
          <span>{t("bulk.more")}</span>
        </button>
      </div>
    );

    return () => setMobileDock(null);
  }, [selectedCount, busy, mobileSheetOpen, primaryKeysSignature, testIds.mobileDock, setMobileDock, t]);

  if (selectedCount === 0) return null;

  const entityText = selectedCount === 1 ? entityLabel.singular : entityLabel.plural;

  return (
    <>
      {/* Desktop sticky floating bulk bar (>= 896px) */}
      <div
        data-testid={testIds.desktopBar}
        className="sticky bottom-4 z-20 mx-auto hidden w-fit items-center gap-2 rounded-xl border border-indigo-200 bg-white/95 px-3 py-2 text-xs shadow-2xl backdrop-blur dark:border-indigo-500/40 dark:bg-slate-900/95 nav:flex"
      >
        <button
          type="button"
          disabled={busy}
          aria-label={t("bulk.clearSelection")}
          title={t("bulk.clearSelection")}
          onClick={onClearSelection}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
        <span className="pr-1 font-semibold text-indigo-800 dark:text-indigo-200">
          {t("bulk.selectedCount", { count: selectedCount })}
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
              <span>{t("bulk.more")}</span>
            </button>

            {desktopMoreOpen && (
              <div
                ref={desktopMoreMenuRef}
                role="menu"
                data-testid={testIds.desktopMoreMenu}
                aria-label={t("bulk.moreActions")}
                style={desktopMoreMaxHeight !== undefined ? { maxHeight: desktopMoreMaxHeight } : undefined}
                className={`absolute right-0 w-48 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-2xl dark:border-slate-700 dark:bg-slate-900 ${
                  desktopMorePlacement === "up" ? "bottom-full mb-2" : "top-full mt-2"
                }`}
              >
                <button
                  type="button"
                  role="menuitem"
                  disabled={busy}
                  onClick={onToggleSelectAll}
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <CheckSquare className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
                  <span>{allSelected ? t("bulk.deselectAll") : t("bulk.selectAllCount", { count: totalCount })}</span>
                </button>
                <div className="my-1 border-t border-slate-200 dark:border-slate-800" />
                <ActionMenuGroups
                  groups={overflowGroups}
                  variant="desktop"
                  busy={busy}
                  onItemClick={() => setDesktopMoreOpen(false)}
                />
              </div>
            )}
          </div>
        )}
      </div>

      {/* Mobile & tablet upward More action sheet (< 896px) */}
      {mobileSheetOpen && (
        <ActionMenuSheet
          title={t("bulk.sheetTitle", { count: selectedCount, entity: entityText })}
          ariaLabel={resolvedMobileSheetAriaLabel}
          closeAriaLabel={t("bulk.closeActions")}
          testId={testIds.mobileSheet}
          busy={busy}
          groups={overflowGroups}
          onClose={() => setMobileSheetOpen(false)}
          leadingItem={
            <button
              type="button"
              disabled={busy}
              onClick={onToggleSelectAll}
              className="flex w-full items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-left text-sm font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <CheckSquare className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
              <span>{allSelected ? t("bulk.deselectAll") : t("bulk.selectAllCount", { count: totalCount })}</span>
            </button>
          }
        />
      )}
    </>
  );
};
