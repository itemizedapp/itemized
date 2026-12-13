---
title: Shopping workspace and stores
summary: Organize your shopping list by store aisles, stage purchases with optional store and price details into In Cart, batch-print labels, and Put Away groceries.
audience: user
entry_point: use
order: 6
capabilities:
  - shopping-mode
  - store-and-price-tracking
  - receipt-price-scanning
screens:
  - shopping
  - shopping-stores
---

![Shopping workspace showing the In Cart tab with Needs details enrichment and ready items](../assets/shopping-mode.png)

Itemized brings your shopping list, barcode purchasing, label printing, and pantry placement into one synced **Shopping** workspace at `/shopping` with three tabs: **List**, **In Cart**, and **Put Away**.

## Shared stores

On the **List** tab toolbar, pick a saved store (`All Stores` by default), tap the gear (**Manage Stores**) to add, edit, or delete stores at `/shopping/stores`, and tap **+ Add to List** to add items. The selected store is remembered when staging via **Quick +N**, **Add to Cart**, or **Scan to Cart**. Each store can optionally define:

- **Category order** matching the aisles of that store.
- **Excluded categories** you prefer to buy elsewhere (excluding a parent category automatically hides its subcategories).
- **Automatic visibility for new categories**, which appear at the bottom under **Unordered** so nothing is silently hidden.

## Real-time household sync

All household devices share the same live **List**, **In Cart**, and **Put Away** state over Server-Sent Events (`GET /api/shopping/events`), so changes appear immediately.

## Shopping from List to In Cart

On the **List** tab:

- Tap **Add to Cart** to set quantity, store, unit price (math like `9.99 / 3`, plus **Each | Total**), freezer status, variant, and expiration upfront (**Ready**), or **Quick +N** to stage the needed quantity with the selected store (`Needs Details`).
- Tap **Hide for now** on any card to hide it for this trip without removing it from your Shopping List.
- Every card shows a **Need [- N +]** stepper before **Quick +N** / **Add to Cart**. Use **+** to raise the target or **-** to lower it to the low-stock floor. The bottom-left badge shows amber **Min need N** for low-stock items or **Manually added** for pinned items. Stepping a pinned item from `1` to `0` removes it and its staged **In Cart** entries.
- When price history exists, cards show the latest paid price (`~$4.29` or `~$4.29 · Costco`) plus a quiet **Cheaper at <Store>** hint when a selected store's recent price is at least 10% higher than another store's.
- On mobile, the bottom dock highlights **Scan** (defaulted to **Add to Cart**) and an **In Cart** shortcut with a count badge; the **Inventory** tab returns to your last inventory list.

On the **In Cart** tab:

- Unreviewed check-offs float to the top under **Needs Details** with an **Add Details** action.
- Confirmed items appear under **Ready** with their variant, store and unit price (when recorded), effective expiration date, **Freezer** badge (applying `default_due_days_on_freeze` before labels print), and +/- quantity controls.
- When a receipt model is configured, the **Match Receipt** action (marked **Beta**) opens a review sheet to attach 1–4 photos, confirm the store, assign **Unmatched Receipt Lines**, and adjust **Each | Total** prices. A single printed price with no printed quantity defaults to **Total**; explicit quantities can use **Each**.

## Finish & Print and Put Away

![Put Away tab listing newly committed inventory items with Set Location and Done controls](../assets/shopping-mode-transfer.png)

When you tap **Finish & Print** (or **Finish Shopping** without a printer), itemized offers a guided **Review items (N)** queue (`Skip`, `Save & Next`, `Save & Finish & Print`) or **Use defaults & Print anyway** for any **Needs Details** entries. Committing creates inventory items, clears manual list flags, prints labels in one batch (or opens a consolidated PDF), and opens **Put Away**.

On **Put Away**, items appear in label print order (matching first-printed-first tags) and keep their default locations unless you move them: check items to tap **Set Location** (scan a location QR or choose a destination) or **Default Location** (to clear checked items off the list at their default locations), tap **Reprint Labels** to reprint tags, or tap **Done** with nothing checked to finish all remaining items at their default locations and return to **List**. If an item's destination location freezer setting differs from what was selected in **In Cart**, its due date updates automatically and per-item labels reprint if needed.
