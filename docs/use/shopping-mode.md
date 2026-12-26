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

Combine shopping lists, barcode purchasing, label printing, and pantry placement in one synced **Shopping** workspace at `/shopping` with **List**, **In Cart**, and **Put Away** tabs.

## Shared stores

On the **List** toolbar, pick a saved store (`All Stores` default), tap the gear to manage stores at `/shopping/stores`, or tap **+ Add to List**; the selected store applies to **Quick +N**, **Add to Cart**, and **Scan to Cart**. Stores can define:

- **Category order** matching that store's aisles.
- **Excluded categories** bought elsewhere (a parent hides subcategories).
- **Automatic visibility for new categories**, shown under **Unordered** so nothing is hidden.

## Household sync

Household devices share live **List**, **In Cart**, and **Put Away** state via Server-Sent Events (`GET /api/shopping/events`).

## List to In Cart

On the **List** tab:

- Tap **Add to Cart** to set quantity, store, price (math like `9.99 / 3`, **Each | Total**, or **Unit** on variable-measurement products), measurement, freezer status, variant, and expiration (**Ready**), or **Quick +N** to stage a quantity under the selected store (`Needs Details`). Variable-measurement additions default to **Unit** with a required measurement; priced entries open in **Each**.
- Once an item's needed quantity is staged in **In Cart**, it leaves the **List** tab (along with empty category sections) so you only see remaining items. Partially staged items stay visible with **X in cart** and **Quick +N** until fulfilled. Removing or reducing an item in **In Cart** returns it to **List**, and when all list items are in the cart, **List** displays a **View In Cart** shortcut.
- Tap **Hide for now** to temporarily hide a card without removing it.
- Each card has a **Need [- N +]** stepper: **+** raises the target and **-** lowers it to the low-stock floor. Badges show **Min need N** or **Manually added** (pinned; stepping to `0` removes it and its **In Cart** entries).
- With price history, cards show the latest paid price (`~$4.29` or `~$4.29 · Costco`) and a quiet **Cheaper at <Store>** hint when the selected store is at least 10% higher.
- On mobile, the dock highlights **Scan** (default **Add to Cart**) and an **In Cart** shortcut with a count badge; **Inventory** returns to your last list.

On the **In Cart** tab:

- Unreviewed check-offs float to **Needs Details** with an **Add Details** action.
- Confirmed **Ready** items show variant, store, price, per-item measurement (`1.44 lb`), effective expiration, **Freezer** badge (applying `default_due_days_on_freeze` before printing), and +/- controls; **Put Away** cards show measurements too.
- With a receipt model, **Match Receipt** (**Beta**) attaches 1–4 photos, confirms the store, folds item rebates and discounts (such as Costco instant savings) into net line prices with a callout, assigns **Unmatched Receipt Lines**, and adjusts **Each | Total** prices (default **Total**; quantities can use **Each**). Weighed lines (such as `ROMA TOMATOES 1.44 LB`) extract `1.44 lb` rather than quantity; review edits measurements and switches variable-measurement rows to **Unit** (`USD / lb`).

## Finish and Put Away

![Put Away tab listing newly committed inventory items with Set Location and Done controls](../assets/shopping-mode-transfer.png)

Tap **Finish & Print** (or **Finish Shopping** without a printer) for a guided **Review items (N)** queue (`Skip`, `Save & Next`, `Save & Finish & Print`) or **Use defaults & Print anyway** for **Needs Details** entries. Committing creates items, clears manual list flags, batch-prints labels (or a consolidated PDF), and opens **Put Away**.

On **Put Away**, items appear in print order at their default locations unless moved: check items to tap **Set Location** (scan a QR or pick a destination, optionally **Also set as default location** for non-defaults) or **Default Location** (clearing checked items at defaults), tap **Reprint Labels**, or tap **Done** with nothing checked to finish at defaults. Measurements (`1.44 lb`) appear on Put Away cards. If the destination's freezer setting differs from **In Cart**, due dates update and labels reprint.
