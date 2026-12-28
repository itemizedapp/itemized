import React from "react";
import { useTranslation } from "react-i18next";
import {
  GitMerge,
  ListMinus,
  ListPlus,
  PackageCheck,
  PackageMinus,
  PackageOpen,
  PackageX,
  Pencil,
  ShoppingBag,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  BulkActionBar,
  BulkOverflowGroup,
  BulkOverflowItem,
  BulkPrimaryAction,
} from "./BulkActionBar";

export type BulkBusyAction =
  | "open"
  | "consume"
  | "consume_all"
  | "mark_spoiled"
  | "mark_bought"
  | "add_to_list"
  | "remove_from_list"
  | "edit"
  | "delete"
  | "merge"
  | "reclassify"
  | null;

export interface ProductsBulkBarProps {
  selectedCount: number;
  totalVisibleCount: number;
  allSelected: boolean;
  inStockSelectedCount: number;
  unopenedSelectedCount: number;
  hasMultiStockSelected: boolean;
  removableManualCount: number;
  addableToListCount: number;
  llmEnabled: boolean;
  busyAction: BulkBusyAction;
  onClearSelection: () => void;
  onToggleSelectAll: () => void;
  onOpen: () => void;
  onConsume: () => void;
  onConsumeAll: () => void;
  onMarkSpoiled: () => void;
  onMarkBought: () => void;
  onAddToList: () => void;
  onRemoveFromList: () => void;
  onEdit: () => void;
  onMerge: () => void;
  onReclassify: () => void;
  onDelete: () => void;
}

const PRODUCTS_BULK_TEST_IDS = {
  desktopBar: "products-bulk-bar",
  desktopMoreMenu: "bulk-more-menu",
  mobileDock: "products-mobile-bulk-dock",
  mobileSheet: "bulk-mobile-sheet",
};

export const ProductsBulkBar: React.FC<ProductsBulkBarProps> = ({
  selectedCount,
  totalVisibleCount,
  allSelected,
  inStockSelectedCount,
  unopenedSelectedCount,
  hasMultiStockSelected,
  removableManualCount,
  addableToListCount,
  llmEnabled,
  busyAction,
  onClearSelection,
  onToggleSelectAll,
  onOpen,
  onConsume,
  onConsumeAll,
  onMarkSpoiled,
  onMarkBought,
  onAddToList,
  onRemoveFromList,
  onEdit,
  onMerge,
  onReclassify,
  onDelete,
}) => {
  const { t } = useTranslation();
  const busy = busyAction !== null;
  const canConsume = inStockSelectedCount > 0;
  const canAddToList = addableToListCount > 0;
  const canRemoveFromList = removableManualCount > 0;
  const canMerge = selectedCount >= 2;
  const canReclassify = llmEnabled;

  // Resolve up to two primary actions shared by mobile dock & desktop floating bar.
  type PrimaryActionKind = "consume" | "add_to_list" | "mark_bought" | "remove_from_list";
  const primaryKinds: PrimaryActionKind[] = [];
  if (canConsume) {
    primaryKinds.push("consume");
    primaryKinds.push(canAddToList ? "add_to_list" : "mark_bought");
  } else {
    if (canAddToList) {
      primaryKinds.push("add_to_list");
    } else if (canRemoveFromList) {
      primaryKinds.push("remove_from_list");
    }
    primaryKinds.push("mark_bought");
  }
  const hasMarkBoughtPrimary = primaryKinds.includes("mark_bought");
  const hasAddToListPrimary = primaryKinds.includes("add_to_list");
  const hasRemoveFromListPrimary = primaryKinds.includes("remove_from_list");

  const primaryActions: BulkPrimaryAction[] = primaryKinds.map((kind) => {
    if (kind === "consume") {
      return {
        key: "consume",
        label: t("products.bulk.consume"),
        busyLabel: t("products.bulk.consuming"),
        icon: PackageCheck,
        desktopColorClass: "bg-amber-600 hover:bg-amber-700 dark:hover:bg-amber-500",
        mobileColorClass: "bg-amber-600 active:bg-amber-700",
        isBusy: busyAction === "consume",
        onClick: onConsume,
      };
    }
    if (kind === "add_to_list") {
      return {
        key: "add_to_list",
        label: t("products.bulk.addToList"),
        busyLabel: t("products.bulk.adding"),
        icon: ListPlus,
        desktopColorClass: "bg-indigo-600 hover:bg-indigo-700 dark:hover:bg-indigo-500",
        mobileColorClass: "bg-indigo-600 active:bg-indigo-700",
        isBusy: busyAction === "add_to_list",
        onClick: onAddToList,
      };
    }
    if (kind === "remove_from_list") {
      return {
        key: "remove_from_list",
        label: t("products.bulk.removeFromList"),
        mobileLabel: t("products.bulk.removeShort"),
        busyLabel: t("products.bulk.removing"),
        icon: ListMinus,
        desktopColorClass: "bg-slate-600 hover:bg-slate-700",
        mobileColorClass: "bg-slate-600 active:bg-slate-700",
        mobileAriaLabel: t("products.bulk.removeFromList"),
        isBusy: busyAction === "remove_from_list",
        onClick: onRemoveFromList,
      };
    }
    return {
      key: "mark_bought",
      label: t("products.bulk.addToCart"),
      busyLabel: t("products.bulk.adding"),
      icon: ShoppingBag,
      desktopColorClass: "bg-emerald-600 hover:bg-emerald-700",
      mobileColorClass: "bg-emerald-600 active:bg-emerald-700",
      isBusy: busyAction === "mark_bought",
      onClick: onMarkBought,
    };
  });

  const stockItems: BulkOverflowItem[] = [];
  if (unopenedSelectedCount > 0) {
    stockItems.push({
      key: "open",
      label: t("products.bulk.open"),
      busyLabel: t("products.bulk.opening"),
      icon: PackageOpen,
      isBusy: busyAction === "open",
      onClick: onOpen,
    });
  }
  if (canConsume && hasMultiStockSelected) {
    stockItems.push({
      key: "consume_all",
      label: t("products.bulk.consumeAll"),
      busyLabel: t("products.bulk.consumingAll"),
      icon: PackageMinus,
      isBusy: busyAction === "consume_all",
      onClick: onConsumeAll,
    });
  }
  if (canConsume) {
    stockItems.push({
      key: "mark_spoiled",
      label: t("products.bulk.markSpoiled"),
      icon: PackageX,
      onClick: onMarkSpoiled,
    });
  }

  const shoppingItems: BulkOverflowItem[] = [];
  if (!hasMarkBoughtPrimary) {
    shoppingItems.push({
      key: "mark_bought",
      label: t("products.bulk.addToCart"),
      icon: ShoppingBag,
      onClick: onMarkBought,
    });
  }
  if (canAddToList && !hasAddToListPrimary) {
    shoppingItems.push({
      key: "add_to_list",
      label: t("products.bulk.addToList"),
      icon: ListPlus,
      onClick: onAddToList,
    });
  }
  if (canRemoveFromList && !hasRemoveFromListPrimary) {
    shoppingItems.push({
      key: "remove_from_list",
      label: t("products.bulk.removeFromList"),
      icon: ListMinus,
      onClick: onRemoveFromList,
    });
  }

  const catalogItems: BulkOverflowItem[] = [
    {
      key: "edit",
      label: t("common.edit"),
      busyLabel: t("common.saving"),
      icon: Pencil,
      isBusy: busyAction === "edit",
      onClick: onEdit,
    },
  ];
  if (canMerge) {
    catalogItems.push({
      key: "merge",
      label: t("products.bulk.merge"),
      icon: GitMerge,
      onClick: onMerge,
    });
  }
  if (canReclassify) {
    catalogItems.push({
      key: "reclassify",
      label: t("products.bulk.reclassify"),
      icon: Sparkles,
      onClick: onReclassify,
    });
  }

  const overflowGroups: BulkOverflowGroup[] = [
    { key: "stock", items: stockItems },
    { key: "shopping", items: shoppingItems },
    { key: "catalog", items: catalogItems },
    {
      key: "destructive",
      items: [
        {
          key: "delete",
          label: t("products.bulk.deleteProduct"),
          busyLabel: t("products.bulk.deleting"),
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
      totalCount={totalVisibleCount}
      allSelected={allSelected}
      entityLabel={{
        singular: t("products.bulk.entitySingular"),
        plural: t("products.bulk.entityPlural"),
      }}
      busy={busy}
      testIds={PRODUCTS_BULK_TEST_IDS}
      primaryActions={primaryActions}
      overflowGroups={overflowGroups}
      onClearSelection={onClearSelection}
      onToggleSelectAll={onToggleSelectAll}
    />
  );
};
