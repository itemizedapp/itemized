---
title: Shopping list and minimum stock
summary: Surface low-stock items automatically, add items with Add to Cart, and keep household inventory synced.
audience: user
entry_point: use
order: 5
capabilities:
  - shopping-list-auto-clear
screens: []
---

![Shopping List view showing store-organized categories and Add to Cart actions](../assets/shopping-list.png)

Itemized maintains an automatic shopping list inside the unified **Shopping** workspace (`/shopping`, shortcut `g s`), so you never have to copy low-stock items into a separate app.

## Automatic low-stock triggers

Set a **Minimum Stock** count on any product (for example, `2` for milk or `4` for diced tomatoes). Whenever the number of unconsumed items drops below that minimum, the product appears automatically on the **List** tab in **Shopping** and updates the sidebar badge count.

## Adding items manually

Even if a product has no minimum stock set (or is still above its minimum), you can add items to your list in three ways:

- Click **+ Add to List** at the top of the **List** tab in **Shopping** to search existing products or create a new catalog item on the spot.
- Toggle a product onto the list with one click from its product detail page.
- Select products on any inventory list and click **Add to List** in the bulk action bar.

To remove a manually pinned item, step its **Need** quantity down to `0` with the **-** button on its card on the **List** tab in **Shopping**, or select it in any inventory list and click **Remove from List** in the bulk bar. Low-stock items show a **Low stock** indicator and their **Need** stepper stops at the replenishment floor (`Minimum Stock` minus current stock), so they stay on the list until stock meets the minimum or you adjust the minimum.

Every **List** card shows a **Need [- N +]** stepper on the bottom-right, ahead of **Quick +N** and **Add to Cart**. Use **+** to ask for more units than the default and **-** to reduce the target; the quantity is saved per product and used by **Quick +N** and the **Add to Cart** quantity pre-fill. Each card's bottom-left badge explains why it is listed: an amber **Min need N** badge (hover for the minimum stock and current stock counts) for low-stock items, or **Manually added** for items you pinned yourself. On narrow phones the badges and **Need** stepper share the upper row with the **Quick +N** / **Add to Cart** actions wrapping onto a right-aligned row below, while wider screens keep everything on one line. Reducing a low-stock item back to its floor clears the custom target, while stepping a manually added item from `1` to `0` removes it and any staged **In Cart** entries.

## Adding to cart and enrichment

On the **List** tab in **Shopping**, tap **Add to Cart** to set quantity, variant, freezer status, and expiration upfront (staging directly into **Ready**), or tap **Quick +N** for 1-tap default staging of the remaining needed quantity. Adding items from the bulk action bar on any inventory view—or checking items off via Home Assistant or the `/api/shopping-list` integration—also stages them into **In Cart** with defaults.

Because one-tap check-offs skip barcode scanning, those cart entries appear at the top of **In Cart** under **Needs details**. You can:

- Tap **Add Details** on an item (or use **Review items** on **Finish & Print**) to confirm its variant, expiration date, freezer storage, or scan a barcode using the same unified form as **Scan**.
- Scan that same product later with **Scan** (`Add to Cart`) to automatically enrich and replace the unreviewed cart row without creating duplicates.
- Tap **Use defaults & Print anyway** when prompted by **Finish & Print** to proceed immediately with each product's default due-date and printer settings.

## Automatic clearing on restock

When you commit items via **Finish & Print** (or log a **Purchase** directly via **Scan** or the product detail page) and stock reaches or exceeds the product's minimum, itemized automatically clears its manual shopping-list flag so it leaves your **List**.
