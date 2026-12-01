import type { Category, Location, ShoppingListItem } from "../api";
import { collectDescendantIds } from "../components/HierarchySelect";
import type { HierarchyItem } from "../components/HierarchySelect";

export interface ShoppingListFilterOptions {
  q: string;
  categoryId: string;
  locationId: string;
  categories: Category[];
  locations: Location[];
}

function matchesDescendantFilter(
  itemId: number | null,
  rawFilter: string,
  items: HierarchyItem[]
): boolean {
  if (!rawFilter) return true;
  const rootId = Number(rawFilter);
  if (!Number.isFinite(rootId)) return true;
  if (itemId == null) return false;
  return collectDescendantIds(rootId, items).has(itemId);
}

export function filterShoppingListItems(
  items: ShoppingListItem[],
  opts: ShoppingListFilterOptions
): ShoppingListItem[] {
  const q = opts.q.trim().toLowerCase();
  return items.filter((item) => {
    if (
      q &&
      !item.name.toLowerCase().includes(q) &&
      !(item.category_name || "").toLowerCase().includes(q) &&
      !(item.default_location_name || "").toLowerCase().includes(q)
    ) {
      return false;
    }
    if (!matchesDescendantFilter(item.category_id, opts.categoryId, opts.categories)) {
      return false;
    }
    if (!matchesDescendantFilter(item.default_location_id, opts.locationId, opts.locations)) {
      return false;
    }
    return true;
  });
}

function compareName(a: ShoppingListItem, b: ShoppingListItem): number {
  return a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.id - b.id;
}

function compareNullableStrings(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return a.localeCompare(b);
}

export function sortShoppingListItems(
  items: ShoppingListItem[],
  sort: string
): ShoppingListItem[] {
  const sorted = [...items];
  sorted.sort((a, b) => {
    switch (sort) {
      case "category": {
        const byCategory = (a.category_name || "").localeCompare(b.category_name || "", undefined, {
          sensitivity: "base",
        });
        return byCategory || compareName(a, b);
      }
      case "location": {
        const byLocation = (a.default_location_name || "").localeCompare(
          b.default_location_name || "",
          undefined,
          { sensitivity: "base" }
        );
        return byLocation || compareName(a, b);
      }
      case "stock":
        return b.in_stock_count - a.in_stock_count || compareName(a, b);
      case "due_date":
        return compareNullableStrings(a.next_due_on_date, b.next_due_on_date) || compareName(a, b);
      case "shopping_list":
        if (a.checked !== b.checked) return a.checked ? 1 : -1;
        if (a.needed_quantity !== b.needed_quantity) {
          return b.needed_quantity - a.needed_quantity;
        }
        return compareName(a, b);
      case "name":
      default:
        return compareName(a, b);
    }
  });
  return sorted;
}
