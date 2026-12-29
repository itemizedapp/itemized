import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { MoreHorizontal, X } from "lucide-react";

export interface ActionMenuItem {
  key: string;
  label: string;
  busyLabel?: string;
  icon?: React.ComponentType<{ className?: string }>;
  destructive?: boolean;
  isBusy?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

export interface ActionMenuGroup {
  key: string;
  items: ActionMenuItem[];
}

const DESKTOP_MENU_WIDTH = 192; // w-48
const VIEWPORT_PADDING = 8;
const TRIGGER_GAP = 8;

const desktopMenuItemClass =
  "flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:text-slate-200 dark:hover:bg-slate-800";
const desktopDestructiveMenuItemClass =
  "flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50 dark:text-rose-300 dark:hover:bg-rose-500/15";
const sheetMenuItemClass =
  "flex w-full items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-left text-sm font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:text-slate-200 dark:hover:bg-slate-800";
const sheetDestructiveMenuItemClass =
  "flex w-full items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-left text-sm font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50 dark:text-rose-300 dark:hover:bg-rose-500/15";
const dividerClass = "my-1 border-t border-slate-200 dark:border-slate-800";

export function visibleActionGroups(groups: ActionMenuGroup[]): ActionMenuGroup[] {
  return groups.filter((group) => group.items.length > 0);
}

export interface ActionMenuGroupsProps {
  groups: ActionMenuGroup[];
  variant?: "desktop" | "sheet";
  busy?: boolean;
  onItemClick?: (item: ActionMenuItem) => void;
  className?: string;
}

export const ActionMenuGroups: React.FC<ActionMenuGroupsProps> = ({
  groups,
  variant = "desktop",
  busy = false,
  onItemClick,
  className,
}) => {
  const visibleGroups = visibleActionGroups(groups);
  const isSheet = variant === "sheet";
  return (
    <div className={className}>
      {visibleGroups.map((group, groupIdx) => (
        <React.Fragment key={group.key}>
          {groupIdx > 0 && <div className={dividerClass} />}
          {group.items.map((item) => {
            const Icon = item.icon;
            const label = item.isBusy ? item.busyLabel ?? item.label : item.label;
            const disabled = busy || Boolean(item.disabled);
            const itemClass = isSheet
              ? item.destructive
                ? sheetDestructiveMenuItemClass
                : sheetMenuItemClass
              : item.destructive
                ? desktopDestructiveMenuItemClass
                : desktopMenuItemClass;
            return (
              <button
                key={item.key}
                type="button"
                {...(isSheet ? {} : { role: "menuitem" })}
                disabled={disabled}
                onClick={() => {
                  onItemClick?.(item);
                  item.onClick();
                }}
                className={itemClass}
              >
                {Icon && (
                  <Icon
                    className={`${isSheet ? "h-4 w-4" : "h-3.5 w-3.5"} shrink-0 ${
                      item.destructive ? "" : "text-slate-500 dark:text-slate-400"
                    }`}
                  />
                )}
                <span>{label}</span>
              </button>
            );
          })}
        </React.Fragment>
      ))}
    </div>
  );
};

export interface ActionMenuSheetProps {
  title: string;
  onClose: () => void;
  groups: ActionMenuGroup[];
  busy?: boolean;
  leadingItem?: React.ReactNode;
  ariaLabel?: string;
  closeAriaLabel?: string;
  testId?: string;
  dialogRef?: React.RefObject<HTMLDivElement | null>;
  onItemClick?: (item: ActionMenuItem) => void;
}

export const ActionMenuSheet: React.FC<ActionMenuSheetProps> = ({
  title,
  onClose,
  groups,
  busy = false,
  leadingItem,
  ariaLabel,
  closeAriaLabel,
  testId,
  dialogRef,
  onItemClick,
}) => {
  const { t } = useTranslation();
  const visibleGroups = visibleActionGroups(groups);
  const resolvedCloseAriaLabel = closeAriaLabel ?? t("actionMenu.closeActions");
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 backdrop-blur-xs nav:hidden"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel ?? title}
        data-testid={testId}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-t-2xl border-t border-slate-200 bg-white pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <span className="text-sm font-semibold text-slate-900 dark:text-white">{title}</span>
          <button
            type="button"
            aria-label={resolvedCloseAriaLabel}
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-1 p-2">
          {leadingItem && (
            <>
              {leadingItem}
              {visibleGroups.length > 0 && <div className={dividerClass} />}
            </>
          )}
          <ActionMenuGroups
            groups={groups}
            variant="sheet"
            busy={busy}
            onItemClick={(item) => {
              onClose();
              onItemClick?.(item);
            }}
          />
        </div>
      </div>
    </div>
  );
};

export interface ActionMenuProps {
  triggerAriaLabel: string;
  sheetTitle: string;
  groups: ActionMenuGroup[];
  preferredPlacement?: "down" | "up";
  triggerClassName?: string;
  triggerContent?: React.ReactNode;
  disabled?: boolean;
  busy?: boolean;
  leadingItem?: React.ReactNode;
  sheetAriaLabel?: string;
  closeSheetAriaLabel?: string;
  menuTestId?: string;
  sheetTestId?: string;
  menuAriaLabel?: string;
}

interface PopoverCoords {
  top?: number;
  bottom?: number;
  left: number;
  maxHeight?: number;
  placement: "up" | "down";
}

export const ActionMenu: React.FC<ActionMenuProps> = ({
  triggerAriaLabel,
  sheetTitle,
  groups,
  preferredPlacement = "down",
  triggerClassName,
  triggerContent,
  disabled = false,
  busy = false,
  leadingItem,
  sheetAriaLabel,
  closeSheetAriaLabel,
  menuTestId,
  sheetTestId,
  menuAriaLabel,
}) => {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<PopoverCoords | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const sheetDialogRef = useRef<HTMLDivElement>(null);
  const visibleGroups = visibleActionGroups(groups);
  const hasActions = visibleGroups.length > 0;

  useEffect(() => {
    if (!open) setCoords(null);
  }, [open]);

  // Reposition the desktop popover on open, scroll, and resize.
  useLayoutEffect(() => {
    if (!open) return;

    const scrollContainer = document.getElementById("main-content");

    const updatePosition = () => {
      const triggerEl = triggerRef.current;
      const menuEl = menuRef.current;
      if (!triggerEl) return;

      const triggerRect = triggerEl.getBoundingClientRect();
      const containerRect = scrollContainer?.getBoundingClientRect();
      const containerTop = containerRect ? containerRect.top : 0;
      const containerBottom =
        containerRect && containerRect.height > 0 ? containerRect.bottom : window.innerHeight;
      const menuHeight = menuEl?.scrollHeight || menuEl?.getBoundingClientRect().height || 0;

      const availableAbove = triggerRect.top - containerTop - TRIGGER_GAP;
      const availableBelow = containerBottom - triggerRect.bottom - TRIGGER_GAP;

      let placement: "up" | "down";
      if (preferredPlacement === "up") {
        placement =
          availableAbove >= menuHeight + TRIGGER_GAP || availableAbove >= availableBelow
            ? "up"
            : "down";
      } else {
        placement =
          availableBelow >= menuHeight + TRIGGER_GAP
            ? "down"
            : availableAbove >= menuHeight + TRIGGER_GAP
              ? "up"
              : availableAbove >= availableBelow
                ? "up"
                : "down";
      }

      const chosenSpace = placement === "up" ? availableAbove : availableBelow;
      const maxHeight =
        menuHeight > 0 && chosenSpace < menuHeight
          ? Math.max(120, Math.floor(chosenSpace))
          : undefined;

      const maxLeft = Math.max(
        VIEWPORT_PADDING,
        window.innerWidth - DESKTOP_MENU_WIDTH - VIEWPORT_PADDING
      );
      const left = Math.min(
        maxLeft,
        Math.max(VIEWPORT_PADDING, Math.round(triggerRect.right - DESKTOP_MENU_WIDTH))
      );

      setCoords({
        placement,
        left,
        maxHeight,
        ...(placement === "up"
          ? { bottom: Math.max(VIEWPORT_PADDING, Math.round(window.innerHeight - triggerRect.top + TRIGGER_GAP)) }
          : { top: Math.max(VIEWPORT_PADDING, Math.round(triggerRect.bottom + TRIGGER_GAP)) }),
      });
    };

    updatePosition();

    const onScroll = () => updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    scrollContainer?.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", onScroll, { capture: true });
      scrollContainer?.removeEventListener("scroll", onScroll);
    };
  }, [open, preferredPlacement, visibleGroups.length]);

  // Dismiss on Escape or outside click.
  useEffect(() => {
    if (!open) return;
    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target) ||
        sheetDialogRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  if (!hasActions && !leadingItem) return null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled || busy}
        aria-label={triggerAriaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={
          triggerClassName ??
          "inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 bg-slate-50 text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        }
      >
        {triggerContent ?? <MoreHorizontal className="h-4 w-4" />}
      </button>

      {open &&
        createPortal(
          <>
            <div className="hidden nav:block">
              <div
                ref={menuRef}
                role="menu"
                data-testid={menuTestId}
                data-placement={coords?.placement ?? preferredPlacement}
                aria-label={menuAriaLabel ?? triggerAriaLabel}
                style={
                  coords
                    ? {
                        position: "fixed",
                        left: coords.left,
                        top: coords.top,
                        bottom: coords.bottom,
                        maxHeight: coords.maxHeight,
                      }
                    : { position: "fixed", left: 0, top: 0, visibility: "hidden" }
                }
                className="z-50 w-48 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
              >
                <ActionMenuGroups
                  groups={groups}
                  variant="desktop"
                  busy={busy}
                  onItemClick={() => setOpen(false)}
                />
              </div>
            </div>
            <ActionMenuSheet
              title={sheetTitle}
              onClose={() => setOpen(false)}
              groups={groups}
              busy={busy}
              leadingItem={leadingItem}
              ariaLabel={sheetAriaLabel}
              closeAriaLabel={closeSheetAriaLabel}
              testId={sheetTestId}
              dialogRef={sheetDialogRef}
            />
          </>,
          document.body
        )}
    </>
  );
};
