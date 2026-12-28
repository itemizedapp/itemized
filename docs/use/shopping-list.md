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

When **Track partial stock** is enabled and **Minimum Stock** is `1` or higher, you can also set **Replenish lead days** (for example, `7`). Itemized counts unopened backup units first, then adds the product with a depletion indicator (`Est. empty in 5d · ~20% left`) whenever projected stock drops below your minimum within that window. Raising an item's remaining percentage so depletion moves beyond the lead window removes it automatically unless pinned or physically low stock.

## Adding items manually

Even if a product has no minimum stock set (or is still above its minimum), you can add items to your list in three ways:

- Click **+ Add to List** at the top of the **List** tab in **Shopping** to search existing products or create a new catalog item on the spot.
- Toggle a product onto the list with one click from its product detail page.
- Select products on any inventory list and click **Add to List** in the bulk action bar.

To remove a manually pinned item, step its **Need** quantity down to `0` with the **-** button on its card, or use **Remove from List** in any inventory bulk bar. Low-stock items show a **Low stock** indicator and stop at the replenishment floor (`Minimum Stock` minus current stock).

Every **List** card shows a **Need [- N +]** stepper on the bottom-right before **Quick +N** and **Add to Cart**. Use **+** to request more units and **-** to reduce the target; the saved quantity drives **Quick +N** and the **Add to Cart** pre-fill. The bottom-left badge shows amber **Min need N** (hover for stock counts) for low-stock items or **Manually added** for pinned items. Stepping a pinned item from `1` to `0` removes it and its staged **In Cart** entries.

## Adding to cart and enrichment

On the **List** tab in **Shopping**, tap **Add to Cart** to set quantity, variant, freezer status, and expiration upfront (staging directly into **Ready**), or tap **Quick +N** for 1-tap default staging of the remaining needed quantity. Adding items from the bulk action bar on any inventory view—or checking items off via Home Assistant or the `/api/shopping-list` integration—also stages them into **In Cart** with defaults. Once an item's needed quantity is in **In Cart**, it leaves the **List** tab (along with empty category sections) so you do not have to scroll past picked items; removing or reducing it in **In Cart** returns it to **List**. When every item on your list is in the cart, **List** shows a **View In Cart** shortcut.

When a product has price history, its **List** card shows the latest paid price and store (`~$4.29 · Costco`), plus a quiet **Cheaper at <Store>** hint when a selected store's latest price is at least 10% higher than another store's recent price. The **Add to Cart** and **Add Details** forms show a muted **Last** / **Lowest** price reference beneath the price field.

Because one-tap check-offs skip barcode scanning, those cart entries appear at the top of **In Cart** under **Needs details**. You can:

- Tap **Add Details** on an item (or use **Review items** on **Finish & Print**) to confirm its variant, expiration date, freezer storage, or scan a barcode using the same unified form as **Scan**.
- Scan that same product later with **Scan** (`Add to Cart`) to automatically enrich and replace the unreviewed cart row without creating duplicates.
- Tap **Use defaults & Print anyway** when prompted by **Finish & Print** to proceed immediately with each product's default due-date and printer settings.

## Automatic clearing on restock

When you commit items via **Finish & Print** (or log a **Purchase** directly via **Scan** or the product detail page) and stock reaches or exceeds the product's minimum, itemized automatically clears its manual shopping-list flag so it leaves your **List**.
