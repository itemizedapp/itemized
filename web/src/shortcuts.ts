export interface KeyboardShortcut {
  keys: string;
  label: string;
  description: string;
  category: "Navigation" | "Actions" | "Help";
  prefix?: "g";
  key: string;
  route?: string;
}

export const KEYBOARD_SHORTCUTS: KeyboardShortcut[] = [
  {
    keys: "g i",
    label: "In Stock",
    description: "Open the In Stock inventory view",
    category: "Navigation",
    prefix: "g",
    key: "i",
    route: "/?status=in_stock",
  },
  {
    keys: "g s",
    label: "Shopping",
    description: "Open the Shopping workspace",
    category: "Navigation",
    prefix: "g",
    key: "s",
    route: "/shopping",
  },
  {
    keys: "g d",
    label: "Due Soon",
    description: "Open the Due Soon inventory view",
    category: "Navigation",
    prefix: "g",
    key: "d",
    route: "/?status=due_soon",
  },
  {
    keys: "g o",
    label: "Overdue",
    description: "Open the Overdue inventory view",
    category: "Navigation",
    prefix: "g",
    key: "o",
    route: "/?status=overdue",
  },
  {
    keys: "g a",
    label: "All Items",
    description: "Open the All Items inventory view",
    category: "Navigation",
    prefix: "g",
    key: "a",
    route: "/?status=all",
  },
  {
    keys: "g ?",
    label: "Open User Guide",
    description: "Open the in-app User Guide",
    category: "Help",
    prefix: "g",
    key: "?",
    route: "/help",
  },
  {
    keys: "Cmd/Ctrl+K or /",
    label: "Quick Search",
    description: "Open global Quick Search across all products, variants, and named items",
    category: "Actions",
    key: "k",
  },
  {
    keys: "n",
    label: "New Product",
    description: "Create a new product",
    category: "Actions",
    key: "n",
    route: "/products/new",
  },
  {
    keys: "Esc",
    label: "Back / Close",
    description: "Close open dialogs or return to Inventory",
    category: "Actions",
    key: "Escape",
  },
  {
    keys: "?",
    label: "Shortcuts Cheat Sheet",
    description: "Toggle the keyboard shortcuts cheat sheet",
    category: "Help",
    key: "?",
  },
];
