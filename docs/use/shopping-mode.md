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

Itemized combines your shopping list, barcode purchasing, label printing, and pantry placement in one synced **Shopping** workspace at `/shopping` with three tabs: **List**, **In Cart**, and **Put Away**.

## Shared stores

On the **List** toolbar, pick a saved store (`All Stores` by default), tap the gear (**Manage Stores**) to manage stores at `/shopping/stores`, and tap **+ Add to List**. The selected store is remembered for **Quick +N**, **Add to Cart**, and **Scan to Cart**. Each store can optionally define:

- **Category order** matching the aisles of that store.
- **Excluded categories** you prefer to buy elsewhere (excluding a parent category automatically hides its subcategories).
- **Automatic visibility for new categories**, which appear under **Unordered** so nothing is silently hidden.

## Real-time household sync

All household devices share live **List**, **In Cart**, and **Put Away** state over Server-Sent Events (`GET /api/shopping/events`).

## Shopping from List to In Cart

On the **List** tab:

- Tap **Add to Cart** to set quantity, store, item price (math like `9.99 / 3`, plus **Each | Total**), freezer status, variant, and expiration upfront (**Ready**), or **Quick +N** to stage the needed quantity with the selected store (`Needs Details`).
- Tap **Hide for now** to hide a card for this trip without removing it from the list.
- Every card has a **Need [- N +]** stepper before **Quick +N** / **Add to Cart**: **+** raises the target and **-** lowers it to the low-stock floor. The badge shows amber **Min need N** for low-stock items or **Manually added** for pinned items; stepping a pinned item from `1` to `0` removes it and its staged **In Cart** entries.
- When price history exists, cards show the latest paid price (`~$4.29` or `~$4.29 · Costco`) and a quiet **Cheaper at <Store>** hint when the selected store's recent price is at least 10% higher.
- On mobile, the dock highlights **Scan** (default **Add to Cart**) and an **In Cart** shortcut with a count badge; **Inventory** returns to your last list.

On the **In Cart** tab:

- Unreviewed check-offs float to **Needs Details** with an **Add Details** action.
- Confirmed items appear under **Ready** with their variant, store and item price (when recorded), effective expiration date, **Freezer** badge (applying `default_due_days_on_freeze` before labels print), and +/- quantity controls.
- When a receipt model is configured, **Match Receipt** (**Beta**) opens a review sheet to attach 1–4 photos, confirm the store, assign **Unmatched Receipt Lines**, and adjust **Each | Total** prices. A single printed price defaults to **Total**; explicit quantities can use **Each**.

## Finish & Print and Put Away

![Put Away tab listing newly committed inventory items with Set Location and Done controls](../assets/shopping-mode-transfer.png)

Tap **Finish & Print** (or **Finish Shopping** without a printer) to get a guided **Review items (N)** queue (`Skip`, `Save & Next`, `Save & Finish & Print`) or **Use defaults & Print anyway** for **Needs Details** entries. Committing creates inventory items, clears manual list flags, batch-prints labels (or opens a consolidated PDF), and opens **Put Away**.

On **Put Away**, items appear in label print order and keep their default locations unless you move them: check items to tap **Set Location** (scan a location QR or choose a destination, with an optional **Also set as default location** / **Set as default location** checkbox when choosing a destination different from a product's current default) or **Default Location** (clearing checked items at their default locations), tap **Reprint Labels** to reprint tags, or tap **Done** with nothing checked to finish remaining items at their defaults and return to **List**. If a destination freezer setting differs from **In Cart**, its due date updates automatically and labels reprint if needed.
