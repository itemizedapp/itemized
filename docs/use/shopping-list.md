---
title: Shopping list and minimum stock
summary: Surface low-stock items automatically, check items off, and put purchases away with or without a store layout.
audience: user
entry_point: use
order: 5
capabilities:
  - shopping-list-auto-clear
screens: []
---

![Shopping List view showing the active to-buy list and the Ready to put away section](../assets/shopping-list.png)

Itemized maintains an automatic **Shopping List** so you never have to copy low-stock items into a separate grocery app.

## Automatic low-stock triggers

Set a **Minimum Stock** count on any product (for example, `2` for milk or `4` for diced tomatoes). Whenever the number of unconsumed items drops below that minimum, the product appears automatically on the **Shopping List** (`g s`) and updates the sidebar badge count.

## Checking items off

Click the **Mark Bought** quick-action button beside an item when you buy it (when **Quick Actions** are enabled), or select one or more items via their checkboxes and click **Mark Bought** in the bulk action bar. This marks the full needed amount as bought and moves the selected items into **Ready to put away**. Checking off works without a store layout, so it is useful for quick trips, Home Assistant grocery alerts, or a household that has not set up Shopping Mode.

If you bought a different amount, open the **Ready to put away** section and change the quantity there. Press **Save** to correct the pending amount without creating a second entry. **Undo** returns a manual or low-stock item to the to-buy list; an item that is no longer needed disappears from the list.

## Putting items away

Open **Put away** on a pending item and choose the quantity, location, purchase date, due date, and optional notes. The due date follows the product's due-day settings and the selected location, including freezer-specific days, until you edit it yourself.

A partial put-away stores only the quantity you choose and leaves the rest pending, so you can put a large purchase away in batches. If a printer is configured, labels print or open as a PDF after saving; printer problems appear as warnings without losing the put-away.

If the same item was already put away on another device, the list refreshes and shows a short notice instead of duplicating it.

## Shopping Mode or the Shopping List?

**Shopping Mode** (`/shopping`) keeps its store-layout shopping list, cart, batch checkout, and Transfer Mode. It is the best fit for a full grocery trip through a known store layout.

The **Shopping List** check-off is the lighter path: one item or batch at a time, no cart, and no store layout required. Both paths add items to your inventory and clear them from the shopping list, so use whichever matches the trip rather than running both for the same purchase.

## Adding or removing items manually

Even if a product has no minimum stock set (or is still above its minimum), you can toggle it onto the Shopping List with one click from its product detail page or select products on any inventory list and choose **Add to Shopping List** from **More** in the bulk action bar.

On the Shopping List, select one or more manual items and click **Remove from List** in the bulk action bar (or in **More** on mobile) to remove them without deleting the product. Low-stock items show a **Low stock** badge instead and remain until stock meets the minimum or you change the minimum.

## Automatic clearing on restock

When you record a **Purchase** (via **Scan / Action** or by adding items on the product page) and the product's in-stock count meets or exceeds its minimum stock, itemized automatically clears its manual shopping-list flag so it disappears from your Shopping List without extra taps.
