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

Itemized combines your shopping list, barcode purchasing, label printing, and pantry placement in one synced **Shopping** workspace at `/shopping` with **List**, **In Cart**, and **Put Away** tabs.

## Shared stores

On the **List** toolbar, pick a saved store (`All Stores` by default), tap the gear (**Manage Stores**) to manage stores at `/shopping/stores`, and tap **+ Add to List**. The selected store is remembered for **Quick +N**, **Add to Cart**, and **Scan to Cart**. Each store can optionally define:

- **Category order** matching that store's aisles.
- **Excluded categories** bought elsewhere (excluding a parent hides its subcategories).
- **Automatic visibility for new categories**, shown under **Unordered** so nothing is silently hidden.

## Real-time household sync

Household devices share live **List**, **In Cart**, and **Put Away** state over Server-Sent Events (`GET /api/shopping/events`).

## Shopping from List to In Cart

On the **List** tab:

- Tap **Add to Cart** to set quantity, store, price (math like `9.99 / 3`, **Each | Total**, plus **Unit** on variable-measurement products), per-item measurement (pre-filled from the product's default unit), freezer status, variant, and expiration (**Ready**), or **Quick +N** to stage needed quantity with the selected store (`Needs Details`). Variable-measurement additions default to **Unit** price entry and require a positive measurement value; existing priced entries open in **Each** to preserve saved prices.
- Tap **Hide for now** to temporarily hide a card without removing it.
- Each card has a **Need [- N +]** stepper before **Quick +N** / **Add to Cart**: **+** raises the target and **-** lowers it to the low-stock floor. Badges show amber **Min need N** (low stock) or **Manually added** (pinned; stepping `1` to `0` removes it and its **In Cart** entries).
- With price history, cards show the latest paid price (`~$4.29` or `~$4.29 · Costco`) and a quiet **Cheaper at <Store>** hint when the selected store is at least 10% higher.
- On mobile, the dock highlights **Scan** (default **Add to Cart**) and an **In Cart** shortcut with a count badge; **Inventory** returns to your last list.

On the **In Cart** tab:

- Unreviewed check-offs float to **Needs Details** with an **Add Details** action.
- Confirmed items under **Ready** show variant, store and price, per-item measurement (for example `1.44 lb`), effective expiration, **Freezer** badge (applying `default_due_days_on_freeze` before printing), and +/- controls. **Put Away** cards also display recorded measurements.
- When a receipt model is configured, **Match Receipt** (**Beta**) attaches 1–4 photos, confirms the store, automatically folds item-level rebates and discounts (such as Costco instant savings) into net line prices with a visible discount callout during review, assigns **Unmatched Receipt Lines**, and adjusts **Each | Total** prices (single prices default to **Total**; explicit quantities can use **Each**). Weighed or measured lines (such as `ROMA TOMATOES 1.44 LB @ 1.99/LB 2.87`) extract `1.44 lb` without treating the decimal weight as quantity; review rows let you edit the measurement and switch variable-measurement rows to **Unit** (`USD / lb`) before applying prices and measurements.

## Finish & Print and Put Away

![Put Away tab listing newly committed inventory items with Set Location and Done controls](../assets/shopping-mode-transfer.png)

Tap **Finish & Print** (or **Finish Shopping** without a printer) to get a guided **Review items (N)** queue (`Skip`, `Save & Next`, `Save & Finish & Print`) or **Use defaults & Print anyway** for **Needs Details** entries. Committing creates inventory items, clears manual list flags, batch-prints labels (or opens a consolidated PDF), and opens **Put Away**.

On **Put Away**, items appear in label print order at their default locations unless moved: check items to tap **Set Location** (scan a location QR or pick a destination, optionally checking **Also set as default location** when picking a non-default location) or **Default Location** (clearing checked items at defaults), tap **Reprint Labels**, or tap **Done** with nothing checked to finish remaining items at defaults and return to **List**. Recorded per-item measurements (such as `1.44 lb`) are shown on Put Away cards. If a destination's freezer setting differs from **In Cart**, due dates update and labels reprint if needed.
