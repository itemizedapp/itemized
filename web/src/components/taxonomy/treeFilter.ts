import { buildHierarchyTree, flattenHierarchyTree, HierarchyItem, TreeNode } from "../HierarchySelect";

export interface FilteredHierarchyEntry<T extends HierarchyItem> {
  item: T;
  depth: number;
  matched: boolean;
}

export function filterHierarchyItems<T extends HierarchyItem>(
  items: T[],
  query: string
): FilteredHierarchyEntry<T>[] {
  const tree = buildHierarchyTree(items);
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return flattenHierarchyTree(tree).map(({ item, depth }) => ({
      item,
      depth,
      matched: true,
    }));
  }

  const out: FilteredHierarchyEntry<T>[] = [];
  const walk = (node: TreeNode<T>): boolean => {
    const directMatch =
      node.item.name.toLowerCase().includes(needle) ||
      (node.item.hierarchy_name ?? "").toLowerCase().includes(needle);
    const childEntries: FilteredHierarchyEntry<T>[] = [];
    let anyChildKept = false;
    for (const child of node.children) {
      const startLen = out.length;
      if (walk(child)) {
        anyChildKept = true;
      }
      if (out.length > startLen) {
        childEntries.push(...out.splice(startLen));
      }
    }
    if (directMatch || anyChildKept) {
      out.push({ item: node.item, depth: node.depth, matched: directMatch });
      out.push(...childEntries);
      return true;
    }
    return false;
  };

  for (const root of tree) {
    walk(root);
  }
  return out;
}
