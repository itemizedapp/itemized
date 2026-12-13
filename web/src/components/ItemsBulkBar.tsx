import React from "react";
import {
  PackageCheck,
  PackageOpen,
  PackageX,
  Pencil,
  Printer,
  Trash2,
} from "lucide-react";
import {
  BulkActionBar,
  BulkOverflowGroup,
  BulkOverflowItem,
  BulkPrimaryAction,
} from "./BulkActionBar";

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

const ITEMS_BULK_TEST_IDS = {
  desktopBar: "items-bulk-bar",
  desktopMoreMenu: "items-bulk-more-menu",
  mobileDock: "items-mobile-bulk-dock",
  mobileSheet: "items-bulk-mobile-sheet",
};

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
  const busy = busyAction !== null;

  const primaryActions: BulkPrimaryAction[] = [
    {
      key: "consume",
      label: "Consume",
      busyLabel: "Consuming...",
      icon: PackageCheck,
      desktopColorClass: "bg-amber-600 hover:bg-amber-700 dark:hover:bg-amber-500",
      mobileColorClass: "bg-amber-600 active:bg-amber-700",
      isBusy: busyAction === "consume",
      onClick: onConsume,
    },
    {
      key: "edit",
      label: "Edit",
      busyLabel: "Saving...",
      icon: Pencil,
      desktopColorClass: "bg-indigo-600 hover:bg-indigo-700 dark:hover:bg-indigo-500",
      mobileColorClass: "bg-indigo-600 active:bg-indigo-700",
      isBusy: busyAction === "edit",
      onClick: onEdit,
    },
  ];

  const stockItems: BulkOverflowItem[] = [];
  if (hasUnopenedSelected) {
    stockItems.push({
      key: "open",
      label: "Open",
      busyLabel: "Opening...",
      icon: PackageOpen,
      isBusy: busyAction === "open",
      onClick: onOpen,
    });
  }
  stockItems.push({
    key: "mark_spoiled",
    label: "Mark Spoiled",
    icon: PackageX,
    onClick: onMarkSpoiled,
  });

  const labelItems: BulkOverflowItem[] = [];
  if (printersEnabled) {
    labelItems.push({
      key: "print_label",
      label: "Reprint Labels",
      busyLabel: "Printing...",
      icon: Printer,
      isBusy: busyAction === "print_label",
      onClick: onReprintLabels,
    });
  }

  const overflowGroups: BulkOverflowGroup[] = [
    { key: "stock", items: stockItems },
    { key: "labels", items: labelItems },
    {
      key: "destructive",
      items: [
        {
          key: "delete",
          label: "Delete Item",
          busyLabel: "Deleting...",
          icon: Trash2,
          destructive: true,
          isBusy: busyAction === "delete",
          onClick: onDelete,
        },
      ],
    },
  ];

  return (
    <BulkActionBar
      selectedCount={selectedCount}
      totalCount={totalCount}
      allSelected={allSelected}
      entityLabel={{ singular: "item", plural: "items" }}
      busy={busy}
      testIds={ITEMS_BULK_TEST_IDS}
      mobileSheetAriaLabel="Bulk item actions"
      primaryActions={primaryActions}
      overflowGroups={overflowGroups}
      onClearSelection={onClearSelection}
      onToggleSelectAll={onToggleSelectAll}
    />
  );
};
